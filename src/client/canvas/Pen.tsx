import { type Ref, use, useImperativeHandle, useRef, useState } from "react";
import { LIMITS, type Shape } from "../../shared/protocol.js";
import { pathData, seenPoints, throughPoints } from "../../shared/path.js";
import type { ShapeFields } from "../undo.js";
import { useDragCursor } from "../dragCursor.js";
import type { ShapePreview } from "./Shapes.js";
import { SettledZoomContext, WorldContext } from "./world.js";

/**
 * Freeform shapes by hand, over the items in the canvas's overlay: the shape being drawn with the Pen
 * tool (PenPreview), and changing a shape's points one by one (PointEditor). See pen.ts,
 * shared/path.ts and docs-site/docs/technical/canvas.md, Freeform shapes.
 */

interface Point {
  x: number;
  y: number;
}

/** Placed at a point on the canvas, the same size on screen at any zoom. */
const placed = (x: number, y: number) => `translate(${x}px, ${y}px) scale(calc(1 / var(--zoom)))`;
const LINE: React.CSSProperties = { strokeWidth: "calc(2px / var(--zoom))" };

export interface PenPreviewHandle {
  /** Shows where the next point would go, and what a press there does; null when the pointer isn't on the canvas. */
  aim(at: Point | null, does: "add" | "close" | "finish"): void;
}

/** The shape being drawn: its points so far, and a line from the last to the pointer, moved without React. */
export function PenPreview({ points, ref }: { points: readonly number[]; ref: Ref<PenPreviewHandle> }) {
  const next = useRef<SVGPathElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const n = points.length;
  useImperativeHandle(
    ref,
    () => ({
      aim(at, does) {
        const to = at && does === "close" ? { x: points[0]!, y: points[1]! } : at;
        next.current?.setAttribute("d", to && n >= 2 && does !== "finish" ? pathData([points[n - 2]!, points[n - 1]!, to.x, to.y], false) : "");
        if (dot.current) {
          dot.current.hidden = !at || does !== "add";
          if (at) dot.current.style.transform = placed(at.x, at.y);
        }
        first.current?.toggleAttribute("data-closes", does === "close" && at !== null);
      },
    }),
    [points, n],
  );
  const dots: React.ReactNode[] = [];
  for (let i = 0; i < n; i += 2) {
    dots.push(
      <div key={i} ref={i === 0 ? first : undefined} className="group absolute top-0 left-0 size-0" style={{ transform: placed(points[i]!, points[i + 1]!) }}>
        <div
          className={`absolute size-2.5 -translate-1/2 rounded-full border-2 border-accent group-data-closes:size-4 group-data-closes:bg-accent ${i === n - 2 ? "bg-accent" : "bg-card"}`}
        />
      </div>,
    );
  }
  return (
    <div data-pen className="pointer-events-none absolute top-0 left-0" aria-hidden="true">
      <svg className="absolute top-0 left-0 overflow-visible" width={1} height={1}>
        <path d={pathData(points, false)} fill="none" stroke="var(--color-accent)" strokeLinejoin="round" strokeLinecap="round" style={LINE} />
        <path
          ref={next}
          fill="none"
          stroke="var(--color-accent)"
          strokeDasharray="4 4"
          opacity={0.7}
          style={{ ...LINE, strokeDasharray: "calc(4px / var(--zoom))" }}
        />
      </svg>
      {dots}
      <div ref={dot} hidden className="absolute top-0 left-0 size-0">
        <div className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-accent bg-card opacity-70" />
      </div>
    </div>
  );
}

/** A side shorter than this on screen has no handle to add a point on it. */
const SIDE_MIN = 44;
/** A press on a handle that moves less than this many screen pixels is a click. */
const CLICK_SLOP = 3;

/**
 * The points of a selected freeform shape: drag one to move it, click one to pick it (Delete then removes it), and press the small one in
 * the middle of a side to add a point there. Each is one change, sent when it's let go; shown on the shape meanwhile (`onPreview`).
 */
export function PointEditor({
  shape,
  picked,
  onPick,
  onPreview,
  onChange,
}: {
  shape: Shape;
  /** The point picked, by its place in the list. */
  picked: number | null;
  onPick: (index: number | null) => void;
  onPreview: (preview: ShapePreview | null) => void;
  onChange: (id: string, fields: ShapeFields) => Promise<unknown> | null;
}) {
  const world = use(WorldContext);
  const zoom = use(SettledZoomContext);
  const dragCursor = useDragCursor();
  /** The points while they're dragged, and until the server has them. */
  const [draft, setDraft] = useState<number[] | null>(null);
  const drag = useRef<{ index: number; points: number[]; start: Point; moved: boolean; added: boolean } | null>(null);
  const changes = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const points = draft ?? seenPoints(shape);
  const n = points.length / 2;

  const show = (next: number[]) => {
    setDraft(next);
    onPreview({ id: shape.id, ...throughPoints(next, shape.rotation) });
  };
  const start = (e: React.PointerEvent<HTMLButtonElement>, index: number, added: boolean) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // By the whole editor: the handle pressed can go while it's dragged (its side got too short).
    root.current!.setPointerCapture(e.pointerId);
    // A new point is in the middle of the side before it.
    const from = added ? (index * 2) % points.length : 0;
    const middle = [(points[index * 2 - 2]! + points[from]!) / 2, (points[index * 2 - 1]! + points[from + 1]!) / 2];
    const list = added ? [...points.slice(0, index * 2), ...middle, ...points.slice(index * 2)] : [...points];
    drag.current = { index, points: list, start: { x: e.clientX, y: e.clientY }, moved: false, added };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) <= CLICK_SLOP)) return;
    if (!d.moved) dragCursor("grabbing");
    d.moved = true;
    const { x, y } = world.toWorld(e.clientX, e.clientY);
    const at = world.place(x, y);
    d.points = d.points.map((v, i) => (i === d.index * 2 ? at.x : i === d.index * 2 + 1 ? at.y : v));
    show(d.points);
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    dragCursor(null);
    const done = () => {
      setDraft(null);
      onPreview(null);
    };
    if (e.type !== "pointerup") return done();
    onPick(d.index);
    if (!d.moved && !d.added) return;
    show(d.points);
    const change = ++changes.current;
    const settle = () => {
      if (change === changes.current && !drag.current) done(); // not when something newer is shown
    };
    const sent = onChange(shape.id, throughPoints(d.points, shape.rotation));
    if (sent) void sent.then(settle, settle);
    else done();
  };

  /** The middles of the sides long enough to press, each with the place a point there takes. */
  const middles = Array.from({ length: n < LIMITS.shapePointsMax ? (shape.closed ? n : n - 1) : 0 }, (_, k) => {
    const [ax, ay, b] = [points[k * 2]!, points[k * 2 + 1]!, ((k + 1) * 2) % points.length];
    const [bx, by] = [points[b]!, points[b + 1]!];
    return { index: k + 1, x: (ax + bx) / 2, y: (ay + by) / 2, length: Math.hypot(bx - ax, by - ay) * zoom };
  }).filter((m) => m.length >= SIDE_MIN);
  return (
    <div ref={root} data-points className="absolute top-0 left-0" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1} aria-hidden="true">
        <path
          d={pathData(points, shape.closed)}
          fill="none"
          stroke="var(--color-accent)"
          strokeLinejoin="round"
          style={{ strokeWidth: "calc(1px / var(--zoom))" }}
        />
      </svg>
      {middles.map(({ index, x, y }) => (
        <button
          key={`after ${index}`}
          type="button"
          tabIndex={-1}
          aria-label={`Add a point after point ${index}`}
          className="group absolute top-0 left-0 size-5 origin-top-left cursor-copy touch-none"
          style={{ transform: `${placed(x, y)} translate(-50%, -50%)` }}
          onPointerDown={(e) => start(e, index, true)}
        >
          <span className="absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-full border border-card bg-accent/60 group-hover:size-3 group-hover:bg-accent" />
        </button>
      ))}
      {Array.from({ length: n }, (_, i) => (
        <button
          key={i}
          type="button"
          tabIndex={-1}
          aria-label={`Point ${i + 1} of ${n}`}
          aria-pressed={picked === i}
          className="group absolute top-0 left-0 size-7 origin-top-left cursor-move touch-none"
          style={{ transform: `${placed(points[i * 2]!, points[i * 2 + 1]!)} translate(-50%, -50%)` }}
          onPointerDown={(e) => start(e, i, false)}
        >
          <span className="absolute top-1/2 left-1/2 size-3 -translate-1/2 rounded-full border-2 border-accent bg-card group-aria-pressed:bg-accent group-aria-pressed:ring-2 group-aria-pressed:ring-card" />
        </button>
      ))}
    </div>
  );
}
