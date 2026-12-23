/**
 * Freeform shapes (type `path`): an outline through points, closed with a fill (an island) or open (a
 * route). Points are flat, x0, y0, x1, y1, …, like a highlighter stroke's, and drawn stretched to the
 * shape's box, w × h, so moving, resizing and turning one is the same as for any other shape and never
 * changes its points. Shared by the client, the server and the item tools. Pure. See DECISIONS.md (153).
 */
import type { Shape } from "./protocol.js";
import { boundsOfPoints, segmentDistance2 } from "./stroke.js";

type Path = Pick<Shape, "w" | "h"> & { points: readonly number[] | null };

const tenth = (n: number) => Math.round(n * 10) / 10;
const hundredth = (n: number) => Math.round(n * 100) / 100;

/** Points moved so that the leftmost is at x 0 and the topmost at y 0, as a path keeps them. */
export function fromCorner(points: readonly number[]): number[] {
  const [minX, minY] = boundsOfPoints(points);
  return points.map((n, i) => hundredth(n - (i % 2 === 0 ? minX : minY)));
}

/** The box of a path drawn through these points on the canvas: at least 1 each way, a level or upright line in its middle. */
export function boxOfPoints(points: readonly number[]): { x: number; y: number; w: number; h: number } {
  const [minX, minY, maxX, maxY] = boundsOfPoints(points);
  const side = (min: number, max: number) => (max === min ? { at: tenth(min - 0.5), size: 1 } : { at: tenth(min), size: Math.max(1, tenth(max - min)) });
  const [across, down] = [side(minX, maxX), side(minY, maxY)];
  return { x: across.at, y: down.at, w: across.size, h: down.size };
}

/** A path's points as drawn, from its box's top left corner. */
export function drawnPoints({ points, w, h }: Path): number[] {
  if (!points || points.length === 0) return [];
  const [, , width, height] = boundsOfPoints(points);
  // One without a width or height of its own can't be stretched that way: it's drawn in the middle.
  return points.map((n, i) => (i % 2 === 0 ? (width === 0 ? w / 2 : (n * w) / width) : height === 0 ? h / 2 : (n * h) / height));
}

/** An SVG path through points; `closed`: back to the first. */
export function pathData(points: readonly number[], closed: boolean): string {
  let d = "";
  for (let i = 0; i < points.length; i += 2) d += `${i === 0 ? "M" : "L"}${hundredth(points[i]!)} ${hundredth(points[i + 1]!)}`;
  return d && closed ? `${d}Z` : d;
}

/**
 * Whether a point, from the path's box's top left corner (not turned), is on what's drawn: within `reach` of its
 * line, or inside a closed one with a fill. A route's box covers half a map, but only the route is it.
 */
export function onPath(path: Path & Pick<Shape, "closed" | "fill" | "strokeWidth">, x: number, y: number, reach: number): boolean {
  const p = drawnPoints(path);
  const near = (reach + path.strokeWidth / 2) ** 2;
  let inside = false;
  for (let i = 0; i < p.length; i += 2) {
    const last = i + 2 >= p.length;
    const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, last ? p[0]! : p[i + 2]!, last ? p[1]! : p[i + 3]!];
    if ((!last || path.closed) && segmentDistance2(x, y, ax, ay, bx, by) <= near) return true;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return path.closed && path.fill !== null && inside;
}

/** A path's points on the canvas, before it's turned: for the item tools. */
export const canvasPoints = (path: Path & Pick<Shape, "x" | "y">): number[] => drawnPoints(path).map((n, i) => tenth(n + (i % 2 === 0 ? path.x : path.y)));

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

/** A path's points where they're seen on the canvas, turned with it: to change them one by one. */
export function seenPoints(path: Path & Pick<Shape, "x" | "y" | "rotation">): number[] {
  const { x, y, w, h, rotation } = path;
  const flat = drawnPoints(path).map((n, i) => n + (i % 2 === 0 ? x : y));
  return turnAll(flat, x + w / 2, y + h / 2, rotation);
}

/**
 * The points and box of a path turned by `rotation`, so that it's seen through these points on the canvas: the opposite of
 * seenPoints(). Its box, and the middle it turns about, move with its points, but no other point does.
 */
export function throughPoints(seen: readonly number[], rotation: number): { x: number; y: number; w: number; h: number; points: number[] } {
  const flat = turnAll(seen, 0, 0, -rotation);
  const box = boxOfPoints(flat);
  const [cx, cy] = turned(box.x + box.w / 2, box.y + box.h / 2, 0, 0, rotation);
  return { x: tenth(cx - box.w / 2), y: tenth(cy - box.h / 2), w: box.w, h: box.h, points: fromCorner(flat) };
}

/** The fewest points a path can have: two make a line, three a shape. */
export const fewestPoints = (closed: boolean): number => (closed ? 3 : 2);
