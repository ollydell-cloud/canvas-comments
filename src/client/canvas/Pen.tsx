import { type Ref, use, useImperativeHandle, useRef, useState } from "react";
import { LIMITS, type Shape } from "../../shared/protocol.js";
import { type Outline, pathData, seenOutline } from "../../shared/path.js";
import type { ShapeFields } from "../undo.js";
import { useDragCursor } from "../dragCursor.js";
import type { ShapePreview } from "./Shapes.js";
import { type Drawn, type HandleSide, middleOf, type Point, redrawn, withHandle, withMiddle, withMoved } from "./pen.js";
import { SettledZoomContext, WorldContext } from "./world.js";

/**
 * Freeform shapes by hand, over the items in the canvas's overlay: the shape being drawn with the Pen
 * tool (PenPreview), and changing a shape's points and curves one by one (PointEditor). See pen.ts,
 * shared/path.ts and docs-site/docs/technical/canvas.md, Freeform shapes.
 */

/** Placed at a point on the canvas, the same size on screen at any zoom. */
const placed = (x: number, y: number) => `translate(${x}px, ${y}px) scale(calc(1 / var(--zoom)))`;
const LINE: React.CSSProperties = { strokeWidth: "calc(2px / var(--zoom))" };

export interface PenPreviewHandle {
  /**
   * Shows where the next point would go, and what a press there does; null when the pointer isn't on the canvas.
   * `pull`: how far the press has been dragged from it, to curve the line through it.
   */
  aim(at: Point | null, does: "add" | "close" | "finish", pull?: Point | null): void;
}

/** The shape being drawn: its points so far, and a line from the last to the pointer, moved without React. */
export function PenPreview({ drawn, ref }: { drawn: Drawn; ref: Ref<PenPreviewHandle> }) {
  const next = useRef<SVGPathElement>(null);
  const handles = useRef<SVGPathElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const { points, curves } = drawn;
  const n = points.length;
  useImperativeHandle(
    ref,
    () => ({
      aim(at, does, pull = null) {
        const closes = at !== null && does === "close";
        const to = closes ? { x: points[0]!, y: points[1]! } : at;
        // The way it would be drawn: on from the last point's handle, and into the pull's, or the first point's.
        const into = closes ? curves.slice(0, 2) : pull ? [-pull.x, -pull.y] : [0, 0];
        const line = to &&
          n >= 2 &&
          does !== "finish" && { points: [points[n - 2]!, points[n - 1]!, to.x, to.y], curves: [...curves.slice(-4), ...into, 0, 0] };
        next.current?.setAttribute("d", line ? pathData(line, false) : "");
        handles.current?.setAttribute("d", at && pull ? pathData({ points: [at.x - pull.x, at.y - pull.y, at.x + pull.x, at.y + pull.y] }, false) : "");
        if (dot.current) {
          dot.current.hidden = !at || does !== "add";
          if (at) dot.current.style.transform = placed(at.x, at.y);
        }
        first.current?.toggleAttribute("data-closes", closes);
      },
    }),
    [points, curves, n],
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
        <path d={pathData(drawn, false)} fill="none" stroke="var(--color-accent)" strokeLinejoin="round" strokeLinecap="round" style={LINE} />
        <path
          ref={next}
          fill="none"
          stroke="var(--color-accent)"
          strokeDasharray="4 4"
          opacity={0.7}
          style={{ ...LINE, strokeDasharray: "calc(4px / var(--zoom))" }}
        />
        <path ref={handles} fill="none" stroke="var(--color-accent)" strokeLinecap="round" style={{ strokeWidth: "calc(1px / var(--zoom))" }} />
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
 * the middle of a side to add a point there. The point picked shows its handles, if the line curves through it: drag one to change
 * the curve, with Alt for that side only. Each is one change, sent when it's let go; shown on the shape meanwhile (`onPreview`).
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
  /** The points and curves while they're dragged, and until the server has them. */
  const [draft, setDraft] = useState<Outline | null>(null);
  const drag = useRef<{ index: number; handle: HandleSide | null; outline: Outline; start: Point; moved: boolean; added: boolean } | null>(null);
  const changes = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const outline: Outline = draft ?? seenOutline(shape);
  const { points, curves } = outline;
  const n = points.length / 2;

  const show = (next: Outline) => {
    setDraft(next);
    onPreview({ id: shape.id, ...redrawn(shape, next) });
  };
  /** A press on point `index`, on one of its handles, or on the middle of the side before it (`added`: a new point). */
  const start = (e: React.PointerEvent<HTMLButtonElement>, index: number, { added = false, handle = null as HandleSide | null } = {}) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // By the whole editor: the handle pressed can go while it's dragged (its side got too short).
    root.current!.setPointerCapture(e.pointerId);
    drag.current = { index, handle, outline: added ? withMiddle(outline, index) : outline, start: { x: e.clientX, y: e.clientY }, moved: false, added };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) <= CLICK_SLOP)) return;
    if (!d.moved) dragCursor("grabbing");
    d.moved = true;
    const at = world.toWorld(e.clientX, e.clientY);
    d.outline = d.handle ? withHandle(d.outline, d.index, d.handle, at, e.altKey) : withMoved(d.outline, d.index, world.place(at.x, at.y));
    show(d.outline);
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
    show(d.outline);
    const change = ++changes.current;
    const settle = () => {
      if (change === changes.current && !drag.current) done(); // not when something newer is shown
    };
    const sent = onChange(shape.id, redrawn(shape, d.outline));
    if (sent) void sent.then(settle, settle);
    else done();
  };

  /** The middles of the sides long enough to press, each with the place a point there takes. */
  const middles = Array.from({ length: n < LIMITS.shapePointsMax ? (shape.closed ? n : n - 1) : 0 }, (_, k) => ({
    index: k + 1,
    ...middleOf(outline, k),
  })).filter((m) => m.length * zoom >= SIDE_MIN);
  /** The picked point's handles, where the line has a side that way. */
  const [px, py] = picked === null ? [0, 0] : [points[picked * 2]!, points[picked * 2 + 1]!];
  const handles = (["in", "out"] as const).flatMap((side) => {
    if (picked === null || !curves) return [];
    const at = picked * 4 + (side === "in" ? 0 : 2);
    const [dx, dy] = [curves[at]!, curves[at + 1]!];
    return dx === 0 && dy === 0 ? [] : [{ side, x: px + dx, y: py + dy }];
  });
  return (
    <div ref={root} data-points className="absolute top-0 left-0" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1} aria-hidden="true">
        <path
          d={pathData(outline, shape.closed)}
          fill="none"
          stroke="var(--color-accent)"
          strokeLinejoin="round"
          style={{ strokeWidth: "calc(1px / var(--zoom))" }}
        />
        {handles.map(({ side, x, y }) => (
          <path
            key={side}
            d={pathData({ points: [px, py, x, y] }, false)}
            fill="none"
            stroke="var(--color-accent)"
            style={{ strokeWidth: "calc(1px / var(--zoom))" }}
          />
        ))}
      </svg>
      {middles.map(({ index, x, y }) => (
        <button
          key={`after ${index}`}
          type="button"
          tabIndex={-1}
          aria-label={`Add a point after point ${index}`}
          className="group absolute top-0 left-0 size-5 origin-top-left cursor-copy touch-none"
          style={{ transform: `${placed(x, y)} translate(-50%, -50%)` }}
          onPointerDown={(e) => start(e, index, { added: true })}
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
          onPointerDown={(e) => start(e, i)}
        >
          <span className="absolute top-1/2 left-1/2 size-3 -translate-1/2 rounded-full border-2 border-accent bg-card group-aria-pressed:bg-accent group-aria-pressed:ring-2 group-aria-pressed:ring-card" />
        </button>
      ))}
      {handles.map(({ side, x, y }) => (
        <button
          key={side}
          type="button"
          tabIndex={-1}
          data-handle={side}
          aria-label={side === "in" ? "Curve before the point" : "Curve after the point"}
          className="group absolute top-0 left-0 size-7 origin-top-left cursor-move touch-none"
          style={{ transform: `${placed(x, y)} translate(-50%, -50%)` }}
          onPointerDown={(e) => start(e, picked!, { handle: side })}
        >
          <span className="absolute top-1/2 left-1/2 size-2.5 -translate-1/2 rotate-45 border-2 border-accent bg-card group-hover:bg-accent" />
        </button>
      ))}
    </div>
  );
}
