import { byLayer, isFrame, type Layered } from "./layers.js";

/**
 * Lining up and spacing out several items (a selection, or an AI assistant's align_items): pure
 * maths on their boxes, in world units. Each function answers how far each item moves; the caller
 * adds that to the item's own `x` and `y`, so items whose stored point isn't their box's corner (a
 * line pointing up, a highlighter stroke) move the same way as the rest.
 */

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Shift {
  dx: number;
  dy: number;
}

export const ALIGNS = ["left", "center", "right", "top", "middle", "bottom"] as const;
export type Align = (typeof ALIGNS)[number];
export const DISTRIBUTES = ["horizontal", "vertical"] as const;
export type Distribute = (typeof DISTRIBUTES)[number];

/** The box around all the boxes; null for none. */
export function boundsOf(boxes: readonly Omit<Box, "id">[]): Omit<Box, "id"> | null {
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Whether two boxes overlap or touch: what a selection rectangle picks. */
export function touches(a: Omit<Box, "id">, b: Omit<Box, "id">): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/**
 * How far each box moves to line up with the others: their left edges with the leftmost, their
 * centres with the middle of them all, and so on. Only boxes that move are in the answer.
 */
export function alignBoxes(boxes: readonly Box[], to: Align): Map<string, Shift> {
  const all = boundsOf(boxes);
  const moves = new Map<string, Shift>();
  if (!all || boxes.length < 2) return moves;
  for (const b of boxes) {
    let dx = 0;
    let dy = 0;
    if (to === "left") dx = all.x - b.x;
    else if (to === "center") dx = all.x + all.w / 2 - (b.x + b.w / 2);
    else if (to === "right") dx = all.x + all.w - (b.x + b.w);
    else if (to === "top") dy = all.y - b.y;
    else if (to === "middle") dy = all.y + all.h / 2 - (b.y + b.h / 2);
    else dy = all.y + all.h - (b.y + b.h);
    if (dx !== 0 || dy !== 0) moves.set(b.id, { dx, dy });
  }
  return moves;
}

/**
 * How far each box moves so the gaps between them are equal, across or down: the first and last
 * (by their left or top edge) stay put, the others are spaced out between them in that order.
 * Needs three or more. When the boxes are wider than the space, the gaps are negative: they overlap evenly.
 */
export function distributeBoxes(boxes: readonly Box[], axis: Distribute): Map<string, Shift> {
  const moves = new Map<string, Shift>();
  if (boxes.length < 3) return moves;
  const across = axis === "horizontal";
  const start = (b: Box) => (across ? b.x : b.y);
  const size = (b: Box) => (across ? b.w : b.h);
  const order = [...boxes].sort((a, b) => start(a) - start(b) || (a.id < b.id ? -1 : 1));
  const first = order[0]!;
  const last = order.at(-1)!;
  const span = start(last) + size(last) - start(first);
  const gap = (span - order.reduce((sum, b) => sum + size(b), 0)) / (order.length - 1);
  let at = start(first) + size(first) + gap;
  for (const b of order.slice(1, -1)) {
    const d = at - start(b);
    if (d !== 0) moves.set(b.id, across ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    at += size(b) + gap;
  }
  return moves;
}

/** Whether `outer` holds all of `inner`: how a selection rectangle takes a frame, so it can choose what's in one. */
export function encloses(outer: { x: number; y: number; w: number; h: number }, inner: { x: number; y: number; w: number; h: number }): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/**
 * The `z` that brings each of `ids` in front of everything else, or sends them behind it,
 * keeping their order among themselves. Ids not in `items` are left out.
 */
export function groupZ(items: readonly Layered[], ids: readonly string[], to: "front" | "back"): Map<string, number> {
  const chosen = new Set(ids);
  const stack = items.filter((item) => !isFrame(item)).sort(byLayer); // a frame's layer isn't chosen
  const moving = stack.filter((item) => chosen.has(item.id));
  const others = stack.filter((item) => !chosen.has(item.id));
  const z = new Map<string, number>();
  if (moving.length === 0) return z;
  if (to === "front") {
    const top = others.length ? others.at(-1)!.z : moving[0]!.z - 1;
    moving.forEach((item, i) => z.set(item.id, top + 1 + i));
  } else {
    const bottom = others.length ? others[0]!.z : moving.at(-1)!.z + 1;
    moving.forEach((item, i) => z.set(item.id, bottom - moving.length + i));
  }
  return z;
}
