import { LIMITS, type Shape } from "../../shared/protocol.js";
import { fewestPoints, seenPoints, throughPoints } from "../../shared/path.js";

/**
 * Drawing a freeform shape with the Pen tool, one point at a time: what a press does to the points so
 * far. Pure; the drawing on screen is PenPreview and the handler in App.tsx. Points are flat: x0, y0, x1, y1, …
 */

interface Point {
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

/** The points after adding one at `at`: none on top of the last, and no more than a shape can have. */
export function withPoint(points: readonly number[], at: Point): number[] {
  const n = points.length;
  if (n / 2 >= LIMITS.shapePointsMax || (n > 0 && points[n - 2] === at.x && points[n - 1] === at.y)) return [...points];
  return [...points, at.x, at.y];
}

/** Which freeform shape's points are being changed, and the one picked, by its place in the list. */
export interface PointEdit {
  id: string;
  index: number | null;
}

/** The point picked in the shape whose points are being changed, if it's still there; and whether it can go. */
export function pickedIn(shape: Shape | null, edit: PointEdit | null): { index: number | null; canGo: boolean } {
  const n = (shape?.points?.length ?? 0) / 2;
  const index = shape && edit?.id === shape.id && edit.index !== null && edit.index < n ? edit.index : null;
  return { index, canGo: shape !== null && index !== null && n > fewestPoints(shape.closed) };
}

/** A freeform shape's fields without one of its points; the others stay where they are. */
export function withoutPoint(shape: Shape, index: number) {
  return throughPoints(
    seenPoints(shape).filter((_, i) => i >> 1 !== index),
    shape.rotation,
  );
}
