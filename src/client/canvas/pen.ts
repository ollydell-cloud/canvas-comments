import { LIMITS, type Shape } from "../../shared/protocol.js";
import {
  fewestPoints,
  isCurved,
  joined,
  type Outline,
  type PathFields,
  ringAt,
  ringsOf,
  seenOutline,
  smoothCurves,
  smoothHandles,
  throughPoints,
  withoutEnds,
} from "../../shared/path.js";

/**
 * Drawing a freeform shape with the Pen tool, one point at a time, and changing its points and curves
 * afterwards. Pure; what's on screen is PenPreview and PointEditor in Pen.tsx, and the handler in usePen.ts.
 * Points are flat: x0, y0, x1, y1, …, and curves are each point's handles (shared/path.ts).
 */

export interface Point {
  x: number;
  y: number;
}

const isNear = (points: readonly number[], i: number, at: Point, reach: number) => Math.hypot(points[i]! - at.x, points[i + 1]! - at.y) <= reach;

/** What a press at a point would do: close the shape (on its first point), end the line (on its last), or add a point. */
export function penTarget(points: readonly number[], at: Point, reach: number): "close" | "finish" | "add" {
  const n = points.length / 2;
  if (n >= fewestPoints(true) && isNear(points, 0, at, reach)) return "close";
  if (n >= fewestPoints(false) && isNear(points, points.length - 2, at, reach)) return "finish";
  return "add";
}

/** What's drawn so far: its points, and the handles of each, 0, 0 for none. */
export interface Drawn {
  points: readonly number[];
  curves: readonly number[];
}
export const NOTHING_DRAWN: Drawn = { points: [], curves: [] };

/**
 * What's drawn after adding a point at `at`: none on top of the last, and no more than a shape can have. `pull`: how far
 * the press was dragged from it, for a point the line curves through, with a handle that way and one back.
 */
export function withPoint(drawn: Drawn, at: Point, pull: Point | null = null): Drawn {
  const { points, curves } = drawn;
  const n = points.length;
  if (n / 2 >= LIMITS.shapePointsMax || (n > 0 && points[n - 2] === at.x && points[n - 1] === at.y)) return drawn;
  return { points: [...points, at.x, at.y], curves: [...curves, ...(pull ? [-pull.x, -pull.y, pull.x, pull.y] : [0, 0, 0, 0])] };
}

/** What's drawn without its last point. */
export const withoutLast = ({ points, curves }: Drawn): Drawn => ({ points: points.slice(0, -2), curves: curves.slice(0, -4) });

/** Which freeform shape's points are being changed, and the one picked, by its place in the list. */
export interface PointEdit {
  id: string;
  index: number | null;
}

/** The point picked in the shape whose points are being changed, if it's still there; and whether it can go. */
export function pickedIn(shape: Shape | null, edit: PointEdit | null): { index: number | null; canGo: boolean } {
  const n = (shape?.points?.length ?? 0) / 2;
  const index = shape && edit?.id === shape.id && edit.index !== null && edit.index < n ? edit.index : null;
  // A hole with as few points as there can be goes with any of them.
  return { index, canGo: shape !== null && index !== null && (n > fewestPoints(shape.closed) || !!shape.starts) };
}

const distance = (points: readonly number[], i: number, j: number) => Math.hypot(points[i * 2]! - points[j * 2]!, points[i * 2 + 1]! - points[j * 2 + 1]!);

/** A freeform shape's fields with these points and curves on the canvas. */
export const redrawn = (shape: Pick<Shape, "closed" | "rotation">, outline: Outline): PathFields =>
  throughPoints(shape.closed ? outline : withoutEnds(outline), shape.rotation);

/** A freeform shape's fields without one of its points; the others stay where they are, their curves reaching across the gap. */
export function withoutPoint(shape: Shape, index: number): PathFields {
  const outline = seenOutline(shape);
  const { points, curves } = outline;
  const { from, to } = ringAt(outline, index);
  if (shape.starts && to - from <= fewestPoints(true)) return redrawn(shape, joined(ringsOf(outline).filter((_, k) => [0, ...shape.starts!][k] !== from)));
  if (curves) {
    const [before, after] = [index === from ? to - 1 : index - 1, index === to - 1 ? from : index + 1];
    const across = distance(points, before, after);
    const stretch = (from: number, at: number) => {
      const was = distance(points, from, index);
      const by = was > 0 ? Math.min(3, Math.max(1, across / was)) : 1;
      curves[at] = curves[at]! * by;
      curves[at + 1] = curves[at + 1]! * by;
    };
    stretch(before, before * 4 + 2);
    stretch(after, after * 4);
  }
  return redrawn(shape, {
    points: points.filter((_, i) => i >> 1 !== index),
    curves: curves?.filter((_, i) => i >> 2 !== index),
    starts: outline.starts?.map((s) => (s > index ? s - 1 : s)),
  });
}

/** The point that the side from point `i` goes to: round to the first of its outline from the last. */
function nextOf(outline: Outline, i: number): number {
  const { from, to } = ringAt(outline, i);
  return i + 1 === to ? from : i + 1;
}

/** The middle of the side from point `i` to the next: on its curve, if it has one. `length`: about how long the side is. */
export function middleOf(outline: Outline, i: number): { x: number; y: number; length: number } {
  const { points, curves } = outline;
  const j = nextOf(outline, i);
  const [ax, ay, bx, by] = [points[i * 2]!, points[i * 2 + 1]!, points[j * 2]!, points[j * 2 + 1]!];
  const [ox, oy, ix, iy] = curves ? [curves[i * 4 + 2]!, curves[i * 4 + 3]!, curves[j * 4]!, curves[j * 4 + 1]!] : [0, 0, 0, 0];
  const x = (ax + bx) / 2 + (3 * (ox + ix)) / 8;
  const y = (ay + by) / 2 + (3 * (oy + iy)) / 8;
  return { x, y, length: Math.hypot(x - ax, y - ay) + Math.hypot(bx - x, by - y) };
}

/** An outline with a point more, in the middle of the side from the point before place `index`: it looks the same until the point is moved. */
export function withMiddle(outline: Outline, index: number): Outline {
  const { points, curves } = outline;
  const [i, j] = [index - 1, nextOf(outline, index - 1)];
  const { x, y } = middleOf(outline, i);
  const starts = outline.starts?.map((s) => (s >= index ? s + 1 : s));
  const more = [...points.slice(0, index * 2), x, y, ...points.slice(index * 2)];
  if (!curves) return { points: more, curves: null, starts };
  const next = [...curves];
  const [ox, oy, ix, iy] = [curves[i * 4 + 2]!, curves[i * 4 + 3]!, curves[j * 4]!, curves[j * 4 + 1]!];
  let own = [0, 0, 0, 0];
  if (ox !== 0 || oy !== 0 || ix !== 0 || iy !== 0) {
    // The curve cut in two at its middle (de Casteljau), so each half follows it exactly.
    const cut = (a: number, b: number, o: number, c: number) => (2 * (b - a) + c - o) / 8;
    const [hx, hy] = [cut(points[i * 2]!, points[j * 2]!, ox, ix), cut(points[i * 2 + 1]!, points[j * 2 + 1]!, oy, iy)];
    own = [-hx, -hy, hx, hy];
    [next[i * 4 + 2], next[i * 4 + 3], next[j * 4], next[j * 4 + 1]] = [ox / 2, oy / 2, ix / 2, iy / 2];
  }
  next.splice(index * 4, 0, ...own);
  return { points: more, curves: next, starts };
}

/** An outline with a point moved, its handles with it. */
export const withMoved = ({ points, curves, starts }: Outline, index: number, at: Point): Outline => ({
  points: points.map((v, i) => (i === index * 2 ? at.x : i === index * 2 + 1 ? at.y : v)),
  curves,
  starts,
});

/** Which of a point's handles: the way the line is reached from the point before, or the way it goes on. */
export type HandleSide = "in" | "out";

/**
 * An outline with one of a point's handles pulled to a place on the canvas. While the two are in line the other turns
 * with it, keeping its length, so the line stays smooth there; not when `alone`, nor once they're at an angle.
 */
export function withHandle({ points, curves, starts }: Outline, index: number, which: HandleSide, to: Point, alone: boolean): Outline {
  if (!curves) return { points, curves, starts };
  const next = [...curves];
  const [mine, other] = which === "in" ? [index * 4, index * 4 + 2] : [index * 4 + 2, index * 4];
  const [mx, my, ox, oy] = [curves[mine]!, curves[mine + 1]!, curves[other]!, curves[other + 1]!];
  const [x, y] = [to.x - points[index * 2]!, to.y - points[index * 2 + 1]!];
  const [m, o, now] = [Math.hypot(mx, my), Math.hypot(ox, oy), Math.hypot(x, y)];
  // In line, to about a degree: their places are rounded when they're saved.
  const inLine = m > 0 && o > 0 && mx * ox + my * oy < 0 && Math.abs(mx * oy - my * ox) < 0.02 * m * o;
  [next[mine], next[mine + 1]] = [x, y];
  if (inLine && !alone && now > 0) [next[other], next[other + 1]] = [(-x / now) * o, (-y / now) * o];
  return { points, curves: next, starts };
}

/** What the Smooth button does to a freeform shape: the picked point, or all of them when none is. */
export interface Curving {
  /** It takes curves away rather than adding them. */
  straightens: boolean;
  /** Not for the ends of a line, which nothing goes on from, nor with too few points to curve through. */
  can: boolean;
}

export function curvingOf(shape: Pick<Shape, "points" | "curves" | "closed">, index: number | null): Curving {
  const n = (shape.points?.length ?? 0) / 2;
  if (index === null) return { straightens: shape.curves !== null, can: n >= 3 };
  return { straightens: isCurved(shape.curves, index), can: n >= 3 && (shape.closed || (index > 0 && index < n - 1)) };
}

/** A freeform shape's fields after the Smooth button: a point curved through or made a corner, or all of them. */
export function curved(shape: Shape, index: number | null): PathFields {
  const outline = seenOutline(shape);
  const { points, curves, starts } = outline;
  const { straightens } = curvingOf(shape, index);
  if (index === null) return redrawn(shape, { points, curves: straightens ? null : smoothCurves(points, shape.closed, [], starts), starts });
  const next = curves ?? points.flatMap(() => [0, 0]);
  const { from, to } = ringAt(outline, index);
  next.splice(index * 4, 4, ...(straightens ? [0, 0, 0, 0] : smoothHandles(points.slice(from * 2, to * 2), shape.closed, index - from)));
  return redrawn(shape, { points, curves: next, starts });
}
