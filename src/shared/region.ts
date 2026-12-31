/** A part of the canvas with round corners, that things are cut off to: by a frame (client/canvas/cuts.ts), or on a web page (pageItems.ts). */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** How round each corner is: top left, top right, bottom right, bottom left. */
export type Corners = readonly [number, number, number, number];
export interface Region extends Box {
  corners: Corners;
}

export const SQUARE: Corners = [0, 0, 0, 0];
/** Two corners this near each other are one. */
const SAME = 0.5;

/** A box's corners, in the order of Corners. */
export const cornersAt = ({ x, y, w, h }: Box) =>
  [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ] as const;

/** What's in both. A corner is as round as the ones it's at: one that's elsewhere on their sides is square. */
export function common(a: Region, b: Region): Region {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const box = { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
  const most = Math.min(box.w, box.h) / 2;
  const [ofA, ofB] = [cornersAt(a), cornersAt(b)];
  const corners = cornersAt(box).map(([cx, cy], i) => {
    const at = ([px, py]: readonly [number, number]) => Math.abs(px - cx) <= SAME && Math.abs(py - cy) <= SAME;
    return Math.min(most, Math.max(at(ofA[i]!) ? a.corners[i]! : 0, at(ofB[i]!) ? b.corners[i]! : 0));
  });
  return { ...box, corners: corners as unknown as Corners };
}

/** What's inside a box's outline, with its corners as round as that leaves them. */
export function insideOf({ x, y, w, h }: Box, corners: Corners, outline: number): Region {
  const line = Math.min(outline, w / 2, h / 2);
  const round = corners.map((r) => Math.max(0, Math.min(r, w / 2, h / 2) - line));
  return { x: x + line, y: y + line, w: w - 2 * line, h: h - 2 * line, corners: round as unknown as Corners };
}

/** Whether something of a box, with corners as round as `own`, would be cut off: more than `spare` at a side, or a corner. */
export function sticksOut(region: Region, box: Box, own: Corners, spare: number): boolean {
  const shows = common({ ...box, corners: SQUARE }, region);
  if (shows.w <= 0 || shows.h <= 0) return true;
  if (box.w - shows.w > spare || box.h - shows.h > spare) return true;
  const [ends, ours] = [cornersAt(region), cornersAt(shows)];
  return region.corners.some((r, i) => {
    if (r <= own[i]! + 1) return false;
    const [dx, dy] = [r - Math.abs(ours[i]![0] - ends[i]![0]), r - Math.abs(ours[i]![1] - ends[i]![1])];
    return dx > 0 && dy > 0 && Math.hypot(dx, dy) > r + 0.5;
  });
}
