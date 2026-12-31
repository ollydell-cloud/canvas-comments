import { framesOf, type Framed } from "../../shared/frames.js";
import type { Shape } from "../../shared/protocol.js";
import type { Rect } from "./camera.js";

/**
 * What frames cut off (**Cut off what sticks out**): the part of the canvas each item in one shows in, and that part as a
 * CSS path on the item's own element. Pure; the style sheet is in Cuts.tsx. See DECISIONS.md (187).
 */

/** A box in the world with round corners: top left, top right, bottom right, bottom left. */
export interface Region extends Rect {
  corners: readonly [number, number, number, number];
}

/** What's cut off isn't worked out for an item this far inside: room for shadows, and names above. In world units. */
const ROOM = 32;
/** Two corners this near each other are one. */
const SAME = 0.5;
const NONE: ReadonlyMap<string, Region> = new Map();

type Cutting = Pick<Shape, "x" | "y" | "w" | "h" | "stroke" | "strokeWidth" | "radius">;

/** What shows of the things in a frame: all inside its outline. */
export function regionOf({ x, y, w, h, stroke, strokeWidth, radius }: Cutting): Region {
  const line = stroke ? Math.min(strokeWidth, w / 2, h / 2) : 0;
  const r = Math.max(0, Math.min(radius, w / 2, h / 2) - line);
  return { x: x + line, y: y + line, w: w - 2 * line, h: h - 2 * line, corners: [r, r, r, r] };
}

const cornersAt = ({ x, y, w, h }: Rect) =>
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
  return { ...box, corners: corners as unknown as Region["corners"] };
}

/** Whether a point of the canvas is in a region, its round corners left out. */
export function inRegion({ x, y, w, h, corners }: Region, px: number, py: number): boolean {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const [left, top] = [px < x + w / 2, py < y + h / 2];
  const r = corners[top ? (left ? 0 : 1) : left ? 3 : 2];
  const [dx, dy] = [r - (left ? px - x : x + w - px), r - (top ? py - y : y + h - py)];
  return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= r;
}

/** Whether a box, turned about its middle, is all inside a region, with room round it. */
function wellInside({ x, y, w, h, corners }: Region, box: Rect, rotation: number, room: number): boolean {
  const turn = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const [halfW, halfH] = [(box.w * cos + box.h * sin) / 2 + room, (box.w * sin + box.h * cos) / 2 + room];
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const round = Math.max(...corners) * (1 - Math.SQRT1_2); // how far a round corner comes in
  return cx - halfW >= x + round && cy - halfH >= y + round && cx + halfW <= x + w - round && cy + halfH <= y + h - round;
}

/**
 * The region each item shows in, of those that something could be cut off. `frames`: the shapes that are frames, as they're shown.
 * `whole`: selected items, which show whole, and so does what's in them, apart from what they cut off themselves.
 */
export function cutsOf(
  items: readonly Framed[],
  frames: ReadonlyMap<string, Shape>,
  hidden: ReadonlySet<string>,
  whole: ReadonlySet<string> = new Set(),
): ReadonlyMap<string, Region> {
  const regions = new Map<string, Region>();
  for (const { id, clips } of items) {
    const frame = clips && !hidden.has(id) ? frames.get(id) : undefined; // one that's hidden does nothing
    if (frame) regions.set(id, regionOf(frame));
  }
  if (regions.size === 0) return NONE;
  const owner = framesOf(items);
  const cuts = new Map<string, Region>();
  for (const item of items) {
    let region: Region | null = null;
    for (let at = item.id, f = owner.get(at); f !== undefined && !whole.has(at); at = f, f = owner.get(at)) {
      const own = regions.get(f);
      if (own) region = region ? common(region, own) : own;
    }
    if (!region) continue;
    const shape = frames.get(item.id);
    if (!wellInside(region, item, shape?.rotation ?? 0, ROOM + (shape?.strokeWidth ?? 0))) cuts.set(item.id, region);
  }
  return cuts;
}

const short = (n: number) => `${Math.round(n * 100) / 100}`;

/** A region as a CSS path on the element of an item that has this box, turned about its middle. */
export function cutPath(region: Region, box: Rect, rotation: number): string {
  if (region.w <= 0 || region.h <= 0) return 'path("M0 0Z")';
  const turn = (-rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  // An element is at least 1 wide and high, also a level line's.
  const [halfW, halfH] = [Math.max(box.w, 1) / 2, Math.max(box.h, 1) / 2];
  const at = (px: number, py: number) => {
    const [dx, dy] = [px - box.x - halfW, py - box.y - halfH];
    return `${short(dx * cos - dy * sin + halfW)} ${short(dx * sin + dy * cos + halfH)}`;
  };
  const ways = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  const d = cornersAt(region).map(([cx, cy], i) => {
    const r = region.corners[i]!;
    const [on, back] = [ways[i]!, ways[(i + 3) % 4]!];
    const line = `${i === 0 ? "M" : "L"}${at(cx - back[0] * r, cy - back[1] * r)}`;
    return r > 0 ? `${line}A${short(r)} ${short(r)} 0 0 1 ${at(cx + on[0] * r, cy + on[1] * r)}` : line;
  });
  return `path("${d.join("")}Z")`;
}
