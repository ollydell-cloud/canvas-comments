/**
 * The maths of resizing a shape by its handles (Shapes.tsx): pure, so it's tested on its own.
 * Boxes resize in their own unrotated frame, from the side or corner dragged; a line's two ends
 * move on their own.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A handle: which sides it moves, -1 (left or top), 0 (neither) or 1 (right or bottom). */
export interface Handle {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

/** The eight handles of a box, corners first, then the middles of its sides. */
export const BOX_HANDLES: readonly Handle[] = [
  { dx: -1, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

/** The CSS cursor for a handle. */
export function handleCursor({ dx, dy }: Handle): string {
  if (dx === 0) return "ns-resize";
  if (dy === 0) return "ew-resize";
  return dx === dy ? "nwse-resize" : "nesw-resize";
}

/**
 * The box after dragging `handle` by (ax, ay) world units: the sides it moves follow, the others
 * stay. Neither side gets smaller than `min`: past it, the moving side stops. With `keepRatio`,
 * a corner keeps the box's shape (the larger change wins).
 */
export function resizeBox(box: Box, handle: Handle, ax: number, ay: number, min: number, keepRatio = false): Box {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  if (handle.dx < 0) left = Math.min(left + ax, right - min);
  if (handle.dx > 0) right = Math.max(right + ax, left + min);
  if (handle.dy < 0) top = Math.min(top + ay, bottom - min);
  if (handle.dy > 0) bottom = Math.max(bottom + ay, top + min);
  if (keepRatio && handle.dx !== 0 && handle.dy !== 0 && box.w > 0 && box.h > 0) {
    const scale = Math.max((right - left) / box.w, (bottom - top) / box.h);
    const w = box.w * scale;
    const h = box.h * scale;
    if (handle.dx < 0) left = right - w;
    else right = left + w;
    if (handle.dy < 0) top = bottom - h;
    else bottom = top + h;
  }
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}

/** A line from (x, y) to (x + w, y + h) after moving its start (`end` false) or its end to (px, py). */
export function moveLineEnd(line: Box, end: boolean, px: number, py: number): Box {
  if (end) return { x: line.x, y: line.y, w: round(px - line.x), h: round(py - line.y) };
  const farX = line.x + line.w;
  const farY = line.y + line.h;
  return { x: round(px), y: round(py), w: round(farX - px), h: round(farY - py) };
}

/** Rounded to a tenth of a world unit, as positions are kept. */
const round = (n: number) => Math.round(n * 10) / 10;
