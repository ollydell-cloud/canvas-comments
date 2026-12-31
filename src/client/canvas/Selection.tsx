import { use, useRef } from "react";
import { flushSync } from "react-dom";
import type { Rect } from "./camera.js";
import { WorldContext } from "./world.js";
import { useDragCursor } from "../dragCursor.js";

/** The attributes the items' elements carry their ids in (as in InfiniteCanvas's Shift + click). */
const KINDS = ["note", "diagram", "widget", "model", "checklist", "stroke", "video", "image", "shape"];
/** The elements of these items, whatever their kinds. */
export const elementsOf = (ids: readonly string[]) =>
  ids.length ? [...document.querySelectorAll<HTMLElement>(ids.flatMap((id) => KINDS.map((k) => `[data-${k}="${CSS.escape(id)}"]`)).join(", "))] : [];
/** The id of the item an element is in; null for none. */
export function idOf(element: Element): string | null {
  const item = element.closest<HTMLElement>(KINDS.map((k) => `[data-${k}]`).join(", "));
  return item ? KINDS.map((k) => item.dataset[k]).find((id) => id !== undefined)! : null;
}
/** Moves elements by (dx, dy) world units, on top of their own transform, or back with null. */
export function shiftElements(elements: readonly HTMLElement[], by: { dx: number; dy: number } | null) {
  for (const el of elements) el.style.translate = by ? `${by.dx}px ${by.dy}px` : "";
}

/** Elements that are shown larger or smaller with the frame they're in, each with its item's id and where its transform turns about. */
export type ScalingElement = { el: HTMLElement; id: string; x: number; y: number };
export const scalingElements = (ids: readonly string[]): ScalingElement[] =>
  elementsOf(ids).map((el) => {
    const [x, y] = getComputedStyle(el).transformOrigin.split(" ").map(parseFloat) as [number, number];
    return { el, id: idOf(el)!, x, y };
  });
/**
 * Shows elements as they will be: those in `moves` go that far, and the rest are `by` times as large, about the canvas's
 * point that doesn't move. On top of their own transform; back with null.
 */
export function scaleElements(
  elements: readonly ScalingElement[],
  to: { by: number; x: number; y: number; moves: ReadonlyMap<string, { dx: number; dy: number }> } | null,
) {
  for (const { el, id, x, y } of elements) {
    const move = to?.moves.get(id);
    el.style.scale = to && !move ? `${to.by}` : "";
    el.style.translate = !to ? "" : move ? `${move.dx}px ${move.dy}px` : `${(to.x - x) * (1 - to.by)}px ${(to.y - y) * (1 - to.by)}px`;
  }
}

/** A drag in a press: where it started in the world, whether it has moved, and the elements it moves. */
interface Drag {
  pointerId: number;
  start: { x: number; y: number };
  client: { x: number; y: number };
  moved: boolean;
  by: { dx: number; dy: number };
  elements: HTMLElement[];
}

/**
 * Several selected items (`group` in `useSelection.ts`): an outline round each, and a box round them all.
 * Dragging the box moves them all together, as one change; their elements are moved on the page
 * while dragging, and put back once the server has the new places. A click in the box without
 * dragging selects the item under the pointer on its own.
 */
export function SelectionGroup({
  ids,
  boxes,
  bounds,
  readOnly,
  carries,
  onMove,
  onPick,
}: {
  ids: readonly string[];
  /** What moves with them without being selected: the selected frames' contents. */
  carries: readonly string[];
  boxes: readonly Rect[];
  bounds: Rect;
  readOnly: boolean;
  /** The drag ended (dx, dy) world units away: answers once the server has it. */
  onMove: (dx: number, dy: number) => Promise<unknown> | null;
  /** A click in the box: the item under it, if any. */
  onPick: (id: string | null) => void;
}) {
  const world = use(WorldContext);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const dragCursor = useDragCursor();

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.shiftKey || drag.current) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointerId: e.pointerId,
      start: world.toWorld(e.clientX, e.clientY),
      client: { x: e.clientX, y: e.clientY },
      moved: false,
      by: { dx: 0, dy: 0 },
      elements: [],
    };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || readOnly) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y) <= 4) return;
      d.moved = true;
      d.elements = [...elementsOf([...ids, ...carries]), root.current!];
      dragCursor("grabbing");
    }
    const at = world.toWorld(e.clientX, e.clientY);
    // The box's corner goes where the grid says, and every item moves by as much.
    const to = world.place(bounds.x + at.x - d.start.x, bounds.y + at.y - d.start.y);
    d.by = { dx: to.x - bounds.x, dy: to.y - bounds.y };
    shiftElements(d.elements, d.by);
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    dragCursor(null);
    if (!d.moved) {
      if (e.type === "pointerup") onPick(itemUnder(e.clientX, e.clientY, root.current));
      return;
    }
    const put = () => {
      flushSync(() => {}); // the new places are drawn first, so nothing jumps back
      shiftElements(d.elements, null);
    };
    if (e.type !== "pointerup" || (d.by.dx === 0 && d.by.dy === 0)) return put();
    const sent = onMove(d.by.dx, d.by.dy);
    if (!sent) return put();
    void sent.then(put, put);
  };

  return (
    <div ref={root} className="absolute top-0 left-0">
      {boxes.map((b, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-[2px] border-accent"
          style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h, borderWidth: "calc(1.5px / var(--zoom))" }}
        />
      ))}
      <div
        data-no-pan
        data-selection
        role="group"
        aria-label={`${ids.length} selected items`}
        className={`absolute top-0 left-0 touch-none border-dashed border-accent bg-accent/5 ${readOnly ? "" : "cursor-move"}`}
        style={{
          transform: `translate(${bounds.x}px, ${bounds.y}px)`,
          width: bounds.w,
          height: bounds.h,
          borderWidth: "calc(1px / var(--zoom))",
          outline: "calc(6px / var(--zoom)) solid transparent", // a little room to grab round small items
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      />
    </div>
  );
}

/** The item under a client point, looking past the selection's own box. */
function itemUnder(clientX: number, clientY: number, own: HTMLElement | null): string | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (own?.contains(el)) continue;
    const item = el.closest(KINDS.map((k) => `[data-${k}]`).join(", "));
    if (!item) continue;
    for (const k of KINDS) {
      const id = item.getAttribute(`data-${k}`);
      if (id) return id;
    }
  }
  return null;
}
