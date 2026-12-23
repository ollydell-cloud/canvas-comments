import { use, useRef } from "react";
import { flushSync } from "react-dom";
import type { Shape } from "../../shared/protocol.js";
import { useDragCursor } from "../dragCursor.js";
import type { CopyMoves } from "../useComponents.js";
import { elementsOf, idOf, shiftElements } from "./Selection.js";
import { WorldContext } from "./world.js";

/** A press that moves less than this many screen pixels is a click, not a drag: it's the item's own. */
const CLICK_SLOP = 4;
/** What isn't dragged by, in an item: it does something itself. */
const OWN_PRESS = "a, button, input, select, textarea, video, [data-resize], [data-handle], [data-pans], [data-show-on-map]";

interface Props {
  /** The linked copies that follow a component, by the ids of their items and frames. */
  parts: ReadonlyMap<string, Shape>;
  moves: CopyMoves;
  /** The Select tool is chosen, and the canvas can be changed. */
  active: boolean;
  lockedIds: ReadonlySet<string>;
  /** The item being written in, which isn't dragged. */
  writing: string | null;
  /** The selected item is in a linked copy: its size comes from the component, so it has no handles. */
  fixed: boolean;
  onSelect: (id: string) => void;
  children: React.ReactNode;
}

interface Press {
  pointerId: number;
  copy: Shape;
  client: { x: number; y: number };
  grab: { x: number; y: number };
  to: { x: number; y: number } | null;
  elements: HTMLElement[];
}

/**
 * Round the items' layers: dragging any item in a linked copy moves the whole copy. It sees the pointer before the items
 * do, and once the drag has begun keeps it from them, so no kind of item needs to know about linked copies.
 */
export function CopyDrag({ parts, moves, active, lockedIds, writing, fixed, onSelect, children }: Props) {
  const world = use(WorldContext);
  const press = useRef<Press | null>(null);
  const dragCursor = useDragCursor();

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !active || press.current) return;
    const target = e.target as Element;
    const id = idOf(target);
    const copy = id === null ? undefined : parts.get(id);
    if (!copy || id === copy.id || id === writing || lockedIds.has(id!) || target.closest(OWN_PRESS)) return; // a copy's own frame moves as any frame does
    const at = world.toWorld(e.clientX, e.clientY);
    press.current = {
      pointerId: e.pointerId,
      copy,
      client: { x: e.clientX, y: e.clientY },
      grab: { x: at.x - copy.x, y: at.y - copy.y },
      to: null,
      elements: [],
    };
  };
  const onMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (p?.pointerId !== e.pointerId) return;
    if (!p.to && Math.hypot(e.clientX - p.client.x, e.clientY - p.client.y) <= CLICK_SLOP) return;
    e.stopPropagation();
    if (lockedIds.has(p.copy.id)) return;
    if (!p.to) {
      dragCursor("grabbing");
      p.elements = elementsOf([p.copy.id, ...moves.holds(p.copy.id)]);
    }
    const at = world.toWorld(e.clientX, e.clientY);
    p.to = world.place(at.x - p.grab.x, at.y - p.grab.y);
    shiftElements(p.elements, { dx: p.to.x - p.copy.x, dy: p.to.y - p.copy.y });
  };
  const onEnd = (e: React.PointerEvent) => {
    const p = press.current;
    if (p?.pointerId !== e.pointerId) return;
    press.current = null;
    if (!p.to) return;
    // For the item, the press is over without a click or a move.
    e.stopPropagation();
    e.target.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: e.pointerId }));
    dragCursor(null);
    const back = () => shiftElements(p.elements, null);
    const sent = moves.move(p.copy.id, p.to.x, p.to.y);
    const settle = () => {
      flushSync(() => {}); // the new places are drawn first, so nothing jumps back
      back();
    };
    if (sent) void sent.then(settle, settle);
    else back();
    onSelect(p.copy.id);
  };
  return (
    <div
      className={`contents ${fixed ? "[&_[data-resize]]:hidden" : ""}`}
      onPointerDownCapture={onDown}
      onPointerMoveCapture={onMove}
      onPointerUpCapture={onEnd}
      onPointerCancelCapture={onEnd}
    >
      {children}
    </div>
  );
}
