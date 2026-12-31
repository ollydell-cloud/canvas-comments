/**
 * The maths of resizing and turning a shape by its handles (Shapes.tsx): pure, so it's tested on its own.
 * Boxes resize in their own unrotated frame, from the side or corner dragged, and turn about their
 * middle; a line's two ends move on their own.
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

/** Cursors by direction, an eighth of a turn apart, from right, clockwise (y is down). */
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const;

/** The CSS cursor for a handle of a box turned by `rotation` degrees: the way it points on the screen. */
export function handleCursor({ dx, dy }: Handle, rotation = 0): string {
  const eighths = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + rotation) / 45);
  return CURSORS[((eighths % 4) + 4) % 4]!;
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

/**
 * How many times larger a box is after dragging one of its corners by (ax, ay), within `limits`, and where its top left
 * goes: the corner opposite stays, and so does its shape.
 */
export function scaledTo(box: Box, handle: Handle, ax: number, ay: number, limits: { min: number; max: number }): Box & { by: number } {
  const wanted = Math.max((box.w + ax * handle.dx) / box.w, (box.h + ay * handle.dy) / box.h);
  const by = Math.min(limits.max, Math.max(limits.min, wanted));
  const [w, h] = [box.w * by, box.h * by];
  return { by, x: round(handle.dx < 0 ? box.x + box.w - w : box.x), y: round(handle.dy < 0 ? box.y + box.h - h : box.y), w: round(w), h: round(h) };
}

/**
 * The box, turned by `rotation` degrees about its middle, after dragging `handle` by (ax, ay) world
 * units: as resizeBox() in the box's own frame, moved so that the side or corner opposite stays where
 * it is on the canvas (the middle it turns about has moved).
 */
export function resizeTurned(box: Box, rotation: number, handle: Handle, ax: number, ay: number, min: number, keepRatio = false): Box {
  if (rotation % 360 === 0) return resizeBox(box, handle, ax, ay, min, keepRatio);
  const angle = (rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const own = resizeBox(box, handle, ax * cos + ay * sin, ay * cos - ax * sin, min, keepRatio);
  // How far its middle moved, in its own frame, then on the canvas.
  const mx = own.x + own.w / 2 - (box.x + box.w / 2);
  const my = own.y + own.h / 2 - (box.y + box.h / 2);
  return {
    x: round(box.x + box.w / 2 + mx * cos - my * sin - own.w / 2),
    y: round(box.y + box.h / 2 + mx * sin + my * cos - own.h / 2),
    w: own.w,
    h: own.h,
  };
}

/** With Shift, a shape turns in steps of this many degrees. */
export const TURN_STEP = 15;

/**
 * A box's rotation, in whole degrees from 0 to 359, after its turning handle is dragged from `from`
 * to `to` (world points): it turns about its middle by the angle between them. `stepped`: to the
 * nearest TURN_STEP.
 */
export function turnedTo(box: Box, rotation: number, from: { x: number; y: number }, to: { x: number; y: number }, stepped = false): number {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const by = ((Math.atan2(to.y - cy, to.x - cx) - Math.atan2(from.y - cy, from.x - cx)) * 180) / Math.PI;
  const step = stepped ? TURN_STEP : 1;
  return (((Math.round((rotation + by) / step) * step) % 360) + 360) % 360;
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
