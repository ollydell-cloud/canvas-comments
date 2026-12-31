/**
 * Freeform shapes (type `path`): an outline through points, closed with a fill (an island) or open (a
 * route). Points are flat, x0, y0, x1, y1, …, like a highlighter stroke's, and drawn stretched to the
 * shape's box, w × h, so moving, resizing and turning one is the same as for any other shape and never
 * changes its points. A side is straight, or a cubic Bézier curve: `curves` has each point's two handles, as steps
 * from it, in x, in y, out x, out y, the way it's reached and left; 0, 0 for none. A closed one can have several outlines, such
 * as a letter o's hole: `starts` has the places in the list where each after the first starts. One inside another cuts a hole
 * when it goes round the other way, as in SVG (the nonzero rule).
 * Shared by the client, the server and the item tools. Pure. See DECISIONS.md (153, 155, 184).
 */
import type { Shape } from "./protocol.js";
import { boundsOfPoints, segmentDistance2 } from "./stroke.js";

/** What a path is drawn through: its points, and their handles, or null when every side is straight; and where its other outlines start, or null for one. */
export interface Outline {
  points: readonly number[];
  curves?: readonly number[] | null;
  starts?: readonly number[] | null;
}
type Path = Pick<Shape, "w" | "h"> & { points: readonly number[] | null; curves?: readonly number[] | null; starts?: readonly number[] | null };

/** The place of the first point of the outline that point `i` is in, and the place after its last. */
export function ringAt({ points, starts }: Outline, i: number): { from: number; to: number } {
  const all = [0, ...(starts ?? []), points.length / 2];
  const next = all.findIndex((s) => s > i);
  return { from: all[next - 1]!, to: all[next]! };
}

/** A path's outlines, each on its own. */
export function ringsOf({ points, curves, starts }: Outline): Outline[] {
  if (!starts || starts.length === 0) return [{ points, curves }];
  const ends = [...starts, points.length / 2];
  return [0, ...starts].map((from, k) => ({ points: points.slice(from * 2, ends[k]! * 2), curves: curves?.slice(from * 4, ends[k]! * 4) }));
}

/** Outlines as one path: the other way from ringsOf(). */
export function joined(rings: readonly Outline[]): { points: number[]; curves: number[] | null; starts: number[] | null } {
  const points = rings.flatMap((r) => r.points);
  const curves = rings.some((r) => r.curves) ? rings.flatMap((r) => r.curves ?? r.points.flatMap(() => [0, 0])) : null;
  let at = 0;
  const starts = rings.slice(0, -1).map((r) => (at += r.points.length / 2));
  return { points, curves, starts: starts.length > 0 ? starts : null };
}

/** A path's least width and height: a small part of an icon is under 1. */
export const PATH_SIZE_MIN = 0.1;

const tenth = (n: number) => Math.round(n * 10) / 10;
const hundredth = (n: number) => Math.round(n * 100) / 100;

/** A side as a cubic curve, from point i to point j: its ends and the two controls between, x and y in turn; null when it's straight. */
function side({ points, curves }: Outline, i: number, j: number): number[] | null {
  if (!curves) return null;
  const [ox, oy, ix, iy] = [curves[i * 4 + 2]!, curves[i * 4 + 3]!, curves[j * 4]!, curves[j * 4 + 1]!];
  if (ox === 0 && oy === 0 && ix === 0 && iy === 0) return null;
  const [ax, ay, bx, by] = [points[i * 2]!, points[i * 2 + 1]!, points[j * 2]!, points[j * 2 + 1]!];
  return [ax, ay, ax + ox, ay + oy, bx + ix, by + iy, bx, by];
}

/** Where a cubic curve's one axis is at t, 0 to 1. */
const along = (a: number, b: number, c: number, d: number, t: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** The t, between 0 and 1, where a cubic curve's one axis turns back: it can reach beyond its ends there. */
function turns(a: number, b: number, c: number, d: number): number[] {
  const [p, q, r] = [d - 3 * c + 3 * b - a, 2 * (c - 2 * b + a), b - a];
  if (Math.abs(p) < 1e-9) return Math.abs(q) < 1e-9 ? [] : [-r / q].filter((t) => t > 0 && t < 1);
  const root = q * q - 4 * p * r;
  return root < 0 ? [] : [(-q + Math.sqrt(root)) / (2 * p), (-q - Math.sqrt(root)) / (2 * p)].filter((t) => t > 0 && t < 1);
}

/** What an outline covers, its curves too: leftmost, topmost, rightmost, bottommost. An open one's last point has no handle on, so nor does it curve back. */
function boundsOf(outline: Outline): [number, number, number, number] {
  const box = boundsOfPoints(outline.points);
  if (outline.starts && outline.curves) {
    const boxes = ringsOf(outline).map(boundsOf);
    return box.map((_, k) => (k < 2 ? Math.min : Math.max)(...boxes.map((b) => b[k]!))) as typeof box;
  }
  const n = outline.points.length / 2;
  for (let i = 0; outline.curves && i < n; i++) {
    const s = side(outline, i, (i + 1) % n);
    if (!s) continue;
    for (const axis of [0, 1]) {
      const [a, b, c, d] = [s[axis]!, s[axis + 2]!, s[axis + 4]!, s[axis + 6]!];
      for (const t of turns(a, b, c, d)) {
        const at = along(a, b, c, d, t);
        box[axis] = Math.min(box[axis]!, at);
        box[axis + 2] = Math.max(box[axis + 2]!, at);
      }
    }
  }
  return box;
}

/** Points moved so that the leftmost of what they draw is at x 0 and the topmost at y 0, as a path keeps them. */
export function fromCorner(points: readonly number[], curves?: readonly number[] | null, starts?: readonly number[] | null): number[] {
  const [minX, minY] = boundsOf({ points, curves, starts });
  return points.map((n, i) => hundredth(n - (i % 2 === 0 ? minX : minY)));
}

/** The box of a path drawn through these points on the canvas. A level or upright line is in the middle of one 1 wide or high. */
export function boxOfPoints(
  points: readonly number[],
  curves?: readonly number[] | null,
  starts?: readonly number[] | null,
): { x: number; y: number; w: number; h: number } {
  const [minX, minY, maxX, maxY] = boundsOf({ points, curves, starts });
  const across = (min: number, max: number) =>
    max === min ? { at: tenth(min - 0.5), size: 1 } : { at: tenth(min), size: Math.max(PATH_SIZE_MIN, tenth(max - min)) };
  const [x, y] = [across(minX, maxX), across(minY, maxY)];
  return { x: x.at, y: y.at, w: x.size, h: y.size };
}

/** A path's points and handles as drawn, from its box's top left corner. */
export function drawnOutline({ points, curves, starts, w, h }: Path): Outline & { curves: number[] | null } {
  if (!points || points.length === 0) return { points: [], curves: null };
  const [minX, minY, maxX, maxY] = boundsOf({ points, curves, starts });
  const [width, height] = [maxX - minX, maxY - minY];
  return {
    // One without a width or height of its own can't be stretched that way: it's drawn in the middle.
    points: points.map((n, i) => (i % 2 === 0 ? (width === 0 ? w / 2 : (n * w) / width) : height === 0 ? h / 2 : (n * h) / height)),
    curves: curves?.map((n, i) => (i % 2 === 0 ? (width === 0 ? 0 : (n * w) / width) : height === 0 ? 0 : (n * h) / height)) ?? null,
    starts,
  };
}

/** An SVG path through an outline's points; `closed`: back to the first. */
export function pathData(outline: Outline, closed: boolean): string {
  if (outline.starts)
    return ringsOf(outline)
      .map((ring) => pathData(ring, closed))
      .join("");
  const { points } = outline;
  const n = points.length / 2;
  let d = "";
  for (let i = 0; i < n; i++) {
    const curve = i > 0 && side(outline, i - 1, i);
    d += curve ? `C${curve.slice(2).map(hundredth).join(" ")}` : `${i === 0 ? "M" : "L"}${hundredth(points[i * 2]!)} ${hundredth(points[i * 2 + 1]!)}`;
  }
  if (!d || !closed) return d;
  const last = side(outline, n - 1, 0);
  return last ? `${d}C${last.slice(2).map(hundredth).join(" ")}Z` : `${d}Z`;
}

/** Straight pieces each curve is drawn with where curves can't be: near enough for a click or the map. */
const PIECES = 12;

/** A path's outlines as straight lines, their curves in short pieces: flat points; a closed one's way back to the first too, if it curves. */
export const flatLines = (outline: Outline, closed: boolean): (readonly number[])[] => ringsOf(outline).map((ring) => flatLine(ring, closed));

function flatLine(outline: Outline, closed: boolean): readonly number[] {
  const { points, curves } = outline;
  if (!curves) return points;
  const n = points.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(points[i * 2]!, points[i * 2 + 1]!);
    const s = i < n - 1 || closed ? side(outline, i, (i + 1) % n) : null;
    if (!s) continue;
    for (let k = 1; k < PIECES; k++) out.push(along(s[0]!, s[2]!, s[4]!, s[6]!, k / PIECES), along(s[1]!, s[3]!, s[5]!, s[7]!, k / PIECES));
  }
  return out;
}

/**
 * Whether a point, from the path's box's top left corner (not turned), is on what's drawn: within `reach` of its
 * line, or inside a closed one with a fill. A route's box covers half a map, but only the route is it.
 */
export function onPath(path: Path & Pick<Shape, "closed" | "fill" | "strokeWidth">, x: number, y: number, reach: number): boolean {
  const near = (reach + path.strokeWidth / 2) ** 2;
  let rounds = 0;
  for (const p of flatLines(drawnOutline(path), path.closed)) {
    for (let i = 0; i < p.length; i += 2) {
      const last = i + 2 >= p.length;
      const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, last ? p[0]! : p[i + 2]!, last ? p[1]! : p[i + 3]!];
      if ((!last || path.closed) && segmentDistance2(x, y, ax, ay, bx, by) <= near) return true;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) rounds += by > ay ? 1 : -1;
    }
  }
  return path.closed && path.fill !== null && rounds !== 0;
}

/** A path's points on the canvas, before it's turned: for the item tools. */
export const canvasPoints = (path: Path & Pick<Shape, "x" | "y">): number[] =>
  drawnOutline(path).points.map((n, i) => tenth(n + (i % 2 === 0 ? path.x : path.y)));

/** A point turned by `degrees` about (cx, cy). */
function turned(x: number, y: number, cx: number, cy: number, degrees: number): [number, number] {
  const a = (degrees * Math.PI) / 180;
  const [dx, dy] = [x - cx, y - cy];
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** Each point of `points` turned by `degrees` about (cx, cy). */
function turnAll(points: readonly number[], cx: number, cy: number, degrees: number): number[] {
  if (degrees === 0) return [...points];
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 2) out.push(...turned(points[i]!, points[i + 1]!, cx, cy, degrees));
  return out;
}

/** Handles turned with their points: they're steps, so about no place. */
const turnHandles = (curves: readonly number[] | null | undefined, degrees: number) => (curves ? turnAll(curves, 0, 0, degrees) : null);

/** A path's points and handles where they're seen on the canvas, turned with it: to change them one by one. */
export function seenOutline(path: Path & Pick<Shape, "x" | "y" | "rotation">): { points: number[]; curves: number[] | null; starts: number[] | null } {
  const { x, y, w, h, rotation } = path;
  const { points, curves } = drawnOutline(path);
  const flat = points.map((n, i) => n + (i % 2 === 0 ? x : y));
  return { points: turnAll(flat, x + w / 2, y + h / 2, rotation), curves: turnHandles(curves, rotation), starts: path.starts ? [...path.starts] : null };
}

/** What a path stores to be drawn through an outline: its box, points, handles and where its other outlines start. */
export type PathFields = { x: number; y: number; w: number; h: number; points: number[]; curves: number[] | null; starts: number[] | null };

/** Handles as a path keeps them: rounded, and null when there are none. */
export function keptCurves(curves: readonly number[] | null | undefined): number[] | null {
  const kept = curves?.map((n) => hundredth(n) || 0);
  return kept?.some((n) => n !== 0) ? kept : null;
}

/**
 * The box, points and handles of a path turned by `rotation`, so that it's seen through these on the canvas: the opposite
 * of seenOutline(). Its box, and the middle it turns about, move with its points, but no other point does.
 */
export function throughPoints(seen: Outline, rotation: number): PathFields {
  const flat = turnAll(seen.points, 0, 0, -rotation);
  const curves = keptCurves(turnHandles(seen.curves, -rotation));
  const starts = seen.starts?.length ? [...seen.starts] : null;
  const box = boxOfPoints(flat, curves, starts);
  const [cx, cy] = turned(box.x + box.w / 2, box.y + box.h / 2, 0, 0, rotation);
  return { x: tenth(cx - box.w / 2), y: tenth(cy - box.h / 2), w: box.w, h: box.h, points: fromCorner(flat, curves, starts), curves, starts };
}

/** An open line's ends have no handle beyond them, or it would cover where its missing side would curve. */
export function withoutEnds({ points, curves }: Outline): Outline {
  if (!curves) return { points, curves: null };
  const n = curves.length;
  return { points, curves: curves.map((v, i) => (i < 2 || i >= n - 2 ? 0 : v)) };
}

/** The handles that make an outline go smoothly through point `i`, on their own, as [in x, in y, out x, out y]. */
export function smoothHandles(points: readonly number[], closed: boolean, i: number): [number, number, number, number] {
  const n = points.length / 2;
  if (n < 3 || (!closed && (i === 0 || i === n - 1))) return [0, 0, 0, 0];
  const [before, after] = [(i + n - 1) % n, (i + 1) % n];
  const [x, y] = [points[i * 2]!, points[i * 2 + 1]!];
  const [ax, ay, bx, by] = [x - points[before * 2]!, y - points[before * 2 + 1]!, points[after * 2]! - x, points[after * 2 + 1]! - y];
  const [a, b] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
  if (a === 0 || b === 0) return [0, 0, 0, 0];
  // The way a circle through the three points goes here; straight across a line that turns right back.
  let [dx, dy] = [(ax / a) * b + (bx / b) * a, (ay / a) * b + (by / b) * a];
  const size = Math.hypot(dx, dy);
  [dx, dy] = size < 1e-6 * (a + b) ? [-ay / a, ax / a] : [dx / size, dy / size];
  // As long as that circle's arc needs, for turns up to 120°: a sharper one would swing out too far.
  const turn = Math.min((Math.PI * 2) / 3, Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (a * b)))));
  const reach = 1 / (3 * Math.cos(turn / 4) ** 2);
  return [-dx * a * reach, -dy * a * reach, dx * b * reach, dy * b * reach];
}

/** Handles for a smooth outline through all its points, but the `corners`, by their place in the list, which stay sharp. */
export function smoothCurves(points: readonly number[], closed: boolean, corners: readonly number[] = [], starts?: readonly number[] | null): number[] | null {
  const sharp = new Set(corners);
  const at = (i: number) => {
    if (sharp.has(i)) return [0, 0, 0, 0];
    const { from, to } = ringAt({ points, starts }, i);
    return smoothHandles(points.slice(from * 2, to * 2), closed, i - from);
  };
  return keptCurves(Array.from({ length: points.length / 2 }, (_, i) => at(i)).flat());
}

/** Whether a point has a handle. */
export const isCurved = (curves: readonly number[] | null | undefined, i: number): boolean => !!curves?.slice(i * 4, i * 4 + 4).some((n) => n !== 0);

/** The points of a path with curves that are sharp, by their place in the list; not an open one's ends, which can't be anything else. */
export function cornersOf({ points, curves, closed }: Pick<Shape, "points" | "curves" | "closed">): number[] {
  const n = (points?.length ?? 0) / 2;
  return Array.from({ length: n }, (_, i) => i).filter((i) => !isCurved(curves, i) && (closed || (i > 0 && i < n - 1)));
}

/** A path's fields after closing or opening it. One with curves is drawn again: an opened one's box no longer has the side that's gone. */
export function closedOutline(shape: Shape, closed: boolean): Partial<PathFields> {
  if (!shape.curves || closed) return {};
  return throughPoints(withoutEnds(seenOutline(shape)), shape.rotation);
}

/** The fewest points a path can have: two make a line, three a shape. */
export const fewestPoints = (closed: boolean): number => (closed ? 3 : 2);
