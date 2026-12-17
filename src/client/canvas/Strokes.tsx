import { memo, use, useImperativeHandle, useRef, useState, type Ref } from "react";
import { HIGHLIGHTER_COLORS, type HighlighterColor, LIMITS, type Stroke } from "../../shared/protocol.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { SettledZoomContext, WorldContext } from "./world.js";
import { useDragCursor } from "../dragCursor.js";

/** Each highlighter colour, as drawn: bright, and see-through on the canvas (`.highlight` in styles.css). */
export const HIGHLIGHTER_HEX: Record<HighlighterColor, string> = {
  yellow: "#ffe100",
  green: "#3fd75a",
  pink: "#ff5fa2",
  blue: "#3ea4ff",
  orange: "#ff9233",
  purple: "#b07cff",
};
export const HIGHLIGHTER_NAMES: Record<HighlighterColor, string> = {
  yellow: "Yellow",
  green: "Green",
  pink: "Pink",
  blue: "Blue",
  orange: "Orange",
  purple: "Purple",
};
export { HIGHLIGHTER_COLORS };
/** The sizes' names, in HIGHLIGHTER_SIZES' order. */
export const HIGHLIGHTER_SIZE_NAMES = ["Fine", "Medium", "Thick", "Extra thick"] as const;

/** Strokes as items, for the map, the canvas's bounds and the thumbnail. Comments aren't pinned to them (itemAt skips them). */
export function strokeItems(strokes: readonly Stroke[]): CanvasItem[] {
  return strokes.map((s) => ({
    id: s.id,
    kind: "stroke",
    label: "Highlight",
    color: HIGHLIGHTER_HEX[s.color],
    points: s.points,
    width: s.width,
    x: s.x,
    y: s.y,
    w: s.w,
    h: s.h,
  }));
}

/** An SVG path through flat points (x0, y0, x1, y1, …), moved by (dx, dy). One point draws a dot (round caps). */
export function pathOf(points: readonly number[], dx = 0, dy = 0): string {
  if (points.length < 2) return "";
  const at = (i: number) => `${Math.round((points[i]! + dx) * 100) / 100} ${Math.round((points[i + 1]! + dy) * 100) / 100}`;
  let d = `M${at(0)}`;
  if (points.length === 2) return `${d}l0 0`;
  for (let i = 2; i < points.length; i += 2) d += `L${at(i)}`;
  return d;
}

/** Squared distance from point p to the segment a–b. */
function segmentDistance2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

/** Ramer–Douglas–Peucker on flat points: drops points closer than `tolerance` to the line through their neighbours. */
function simplifyOnce(points: readonly number[], tolerance: number): number[] {
  const n = points.length / 2;
  if (n <= 2) return [...points];
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const t2 = tolerance * tolerance;
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let worst = -1;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance2(points[i * 2]!, points[i * 2 + 1]!, points[first * 2]!, points[first * 2 + 1]!, points[last * 2]!, points[last * 2 + 1]!);
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (index !== -1 && worst > t2) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i * 2]!, points[i * 2 + 1]!);
  return out;
}

/**
 * A drawn line, simplified to send: points within `tolerance` world units of the line are dropped,
 * and the tolerance doubles until it has at most LIMITS.strokePointsMax points.
 */
export function simplifyStroke(points: readonly number[], tolerance: number): number[] {
  let out = simplifyOnce(points, tolerance);
  for (let t = tolerance * 2; out.length / 2 > LIMITS.strokePointsMax; t *= 2) out = simplifyOnce(points, t);
  return out;
}

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** How wide a stroke can be clicked on, in screen pixels, however thin it's drawn. */
const HIT_WIDTH = 14;

export interface StrokeHandlers {
  /** Selects a stroke (null: none). */
  onSelect: (id: string | null) => void;
  /** Moves a stroke (its box's top left); resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  /** A click on a stroke with the comment tool: comment there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends StrokeHandlers {
  strokes: readonly Stroke[];
  tool: Tool;
  selectedId: string | null;
  /** Locked by someone else, or not connected: strokes can't be changed. */
  readOnly: boolean;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's highlighter strokes, in world space, stacked with the other items by `layers`. */
export function StrokesLayer({ strokes, selectedId, layers, ...rest }: LayerProps) {
  return (
    <>
      {strokes.map((s) => (
        <StrokeView key={s.id} stroke={s} selected={s.id === selectedId} layer={layers.get(s.id) ?? 0} {...rest} />
      ))}
    </>
  );
}

interface ViewProps extends StrokeHandlers {
  stroke: Stroke;
  layer: number;
  selected: boolean;
  tool: Tool;
  readOnly: boolean;
}

const StrokeView = memo(function StrokeView({ stroke, layer, selected, tool, readOnly, onSelect, onMove, onComment }: ViewProps) {
  const world = use(WorldContext);
  const zoom = use(SettledZoomContext);
  /** Where the stroke is shown while it's dragged, and until the server has the move. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? stroke.x;
  const y = dragAt?.y ?? stroke.y;
  const d = pathOf(stroke.points);

  const onPointerDown = (e: React.PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - stroke.x, y: grab.y - stroke.y }, at: null };
  };
  const onPointerMove = (e: React.PointerEvent<SVGElement>) => {
    const p = press.current;
    if (!p || readOnly || tool === "comment") return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = { x: Math.round((at.x - p.grab.x) * 10) / 10, y: Math.round((at.y - p.grab.y) * 10) / 10 };
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<SVGElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.at) {
      const sent = onMove(stroke.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null)); // by then the stroke has its new place (or kept its old one)
      onSelect(stroke.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(stroke.id);
  };

  return (
    <div
      className="pointer-events-none absolute top-0 left-0"
      style={{ width: stroke.w, height: stroke.h, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      data-stroke={stroke.id}
    >
      {selected && (
        // The box around it, just outside the line, the same on screen at any zoom (once the zoom settles).
        <div
          aria-hidden="true"
          className="absolute border-dashed border-accent"
          style={{ inset: -4 / zoom, borderRadius: 4 / zoom, borderWidth: 1.5 / zoom }}
        />
      )}
      <svg className="absolute inset-0 overflow-visible" width={stroke.w} height={stroke.h} aria-hidden="true">
        <path
          className="highlight"
          d={d}
          fill="none"
          stroke={HIGHLIGHTER_HEX[stroke.color]}
          strokeWidth={stroke.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <svg className="absolute inset-0 overflow-visible" width={stroke.w} height={stroke.h}>
        {/* What a click or drag finds: the line, at least HIT_WIDTH screen pixels wide. */}
        <g
          data-no-pan
          role="button"
          aria-label={`Highlight, ${HIGHLIGHTER_NAMES[stroke.color].toLowerCase()}`}
          className={`touch-none ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
          style={{ pointerEvents: "stroke" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <path d={d} fill="none" stroke="transparent" strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />
          <path d={d} fill="none" stroke="transparent" strokeWidth={HIT_WIDTH} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </g>
      </svg>
    </div>
  );
});

/** The line being drawn, shown at once, before the server has it. */
export interface StrokePreviewHandle {
  /** Starts a line at a world point. */
  start(at: { x: number; y: number }, color: HighlighterColor, width: number): void;
  /** Adds a point to the line being drawn. */
  add(at: { x: number; y: number }): void;
  /**
   * Ends the line being drawn: its points (world coordinates, flat), and a function that takes it
   * off the screen, for once the saved stroke is there (or it couldn't be saved). Null if there's no line.
   */
  finish(): { points: number[]; remove: () => void } | null;
  /** Takes the line being drawn away, unsaved. */
  cancel(): void;
}

/**
 * Lines being drawn and lines waiting for the server, above every item: drawn straight into the
 * page (no React state), as each move of the pointer adds to them.
 */
export function StrokePreview({ ref }: { ref: Ref<StrokePreviewHandle> }) {
  const svg = useRef<SVGSVGElement>(null);
  const current = useRef<{ path: SVGPathElement; points: number[] } | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      start(at, color, width) {
        current.current?.path.remove();
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("class", "highlight");
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", HIGHLIGHTER_HEX[color]);
        path.setAttribute("stroke-width", String(width));
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-linejoin", "round");
        const points = [at.x, at.y];
        path.setAttribute("d", pathOf(points));
        svg.current?.append(path);
        current.current = { path, points };
      },
      add(at) {
        const c = current.current;
        if (!c) return;
        const n = c.points.length;
        if (c.points[n - 2] === at.x && c.points[n - 1] === at.y) return;
        c.points.push(at.x, at.y);
        c.path.setAttribute("d", pathOf(c.points));
      },
      finish() {
        const c = current.current;
        current.current = null;
        if (!c) return null;
        return { points: c.points, remove: () => c.path.remove() };
      },
      cancel() {
        current.current?.path.remove();
        current.current = null;
      },
    }),
    [],
  );
  return (
    <svg ref={svg} className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1} style={{ zIndex: 1e6 }} aria-hidden="true" />
  );
}
