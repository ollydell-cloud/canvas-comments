import { GRID_SIZE } from "../shared/protocol.js";

/**
 * Where things are on a canvas, for AI assistants (mcp.ts): the box around everything, whether
 * boxes overlap, and the nearest empty spot for a new item, so assistants stop stacking items on
 * top of each other. World coordinates throughout. See docs-site/docs/technical/mcp.md, Layout.
 */

/** A rectangle: its top left corner and size. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The smallest box holding every box, or null for none. */
export function boundsOf(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const b of boxes) {
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.w);
    bottom = Math.max(bottom, b.y + b.h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Whether two boxes overlap. Boxes that only touch along an edge don't. */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The most boxes findSpace() looks around: beyond it, only the spot past everything is tried. */
export const FIND_SPACE_MAX_BOXES = 2000;

/**
 * The top left corner, on the grid (GRID_SIZE), of the free spot for a `w` × `h` box nearest to
 * `target` (where its top left corner would ideally go), at least `gap` from every box. Tries the
 * target itself and the spots beside, above and below each box, nearest first; the spot to the
 * right of everything is always free, so there's always an answer.
 */
export function findSpace(boxes: readonly Box[], w: number, h: number, target: { x: number; y: number }, gap = GRID_SIZE): { x: number; y: number } {
  return nearestFree(boxes, w, h, target, gap, null)!;
}

/** As findSpace(), but only inside `frame`, at least `gap` from its sides; null when it has no room. */
export function findSpaceIn(
  frame: Box,
  boxes: readonly Box[],
  w: number,
  h: number,
  target: { x: number; y: number },
  gap = GRID_SIZE,
): { x: number; y: number } | null {
  return nearestFree(
    boxes.filter((b) => overlaps(b, frame)),
    w,
    h,
    target,
    gap,
    { x: frame.x + gap, y: frame.y + gap, w: frame.w - 2 * gap, h: frame.h - 2 * gap },
  );
}

function nearestFree(
  boxes: readonly Box[],
  w: number,
  h: number,
  target: { x: number; y: number },
  gap: number,
  within: Box | null,
): { x: number; y: number } | null {
  const down = (v: number) => Math.floor(v / GRID_SIZE) * GRID_SIZE;
  const up = (v: number) => Math.ceil(v / GRID_SIZE) * GRID_SIZE;
  const taken = boxes.map((b) => ({ x: b.x - gap, y: b.y - gap, w: b.w + 2 * gap, h: b.h + 2 * gap }));
  const all = boundsOf(taken);
  const beyond = all ? { x: up(all.x + all.w), y: down(target.y) } : { x: down(target.x), y: down(target.y) };
  if (taken.length > FIND_SPACE_MAX_BOXES) return within ? null : beyond;

  const spots: { x: number; y: number }[] = [target];
  if (within) spots.push({ x: within.x, y: within.y }, { x: target.x, y: within.y }, { x: within.x, y: target.y });
  for (const b of taken) {
    const right = b.x + b.w;
    const below = b.y + b.h;
    const left = b.x - w;
    const above = b.y - h;
    spots.push(
      { x: right, y: b.y },
      { x: right, y: target.y },
      { x: left, y: b.y },
      { x: left, y: target.y },
      { x: b.x, y: below },
      { x: target.x, y: below },
      { x: b.x, y: above },
      { x: target.x, y: above },
    );
  }
  // Each spot on the grid, rounded each way, since rounding one way may land on a box.
  const onGrid = spots.flatMap((s) => [
    { x: down(s.x), y: down(s.y) },
    { x: up(s.x), y: down(s.y) },
    { x: down(s.x), y: up(s.y) },
    { x: up(s.x), y: up(s.y) },
  ]);
  const distance = (s: { x: number; y: number }) => (s.x - target.x) ** 2 + (s.y - target.y) ** 2;
  onGrid.sort((a, b) => distance(a) - distance(b));
  const free = (s: { x: number; y: number }) => !taken.some((b) => overlaps(b, { x: s.x, y: s.y, w, h }));
  const fits = (s: { x: number; y: number }) =>
    !within || (s.x >= within.x && s.y >= within.y && s.x + w <= within.x + within.w && s.y + h <= within.y + within.h);
  return onGrid.find((s) => fits(s) && free(s)) ?? (within ? null : beyond);
}
