/**
 * Highlighter lines' geometry, shared by the browser and the server: simplifying a drawn line, and
 * rubbing part of one out with the eraser. Lines are flat lists of points: x0, y0, x1, y1, …
 * The browser shows an erase with eraseStroke() as the eraser moves; the server does the same
 * sum on the eraser's path when it's let go, and its result is what's saved.
 */
import { LIMITS } from "./protocol.js";

/** Squared distance from point p to the segment a–b. */
export function segmentDistance2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

/** Ramer–Douglas–Peucker on flat points: drops points closer than `tolerance` to the line through their neighbours. */
function simplifyOnce(points: readonly number[], tolerance: number): number[] {
  const n = points.length / 2;
  if (n <= 2) return [...points];
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const t2 = tolerance * tolerance;
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let worst = -1;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance2(points[i * 2]!, points[i * 2 + 1]!, points[first * 2]!, points[first * 2 + 1]!, points[last * 2]!, points[last * 2 + 1]!);
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (index !== -1 && worst > t2) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i * 2]!, points[i * 2 + 1]!);
  return out;
}

/**
 * A line, simplified: points within `tolerance` of the line are dropped, and the tolerance doubles
 * until it has at most LIMITS.strokePointsMax points.
 */
export function simplifyStroke(points: readonly number[], tolerance: number): number[] {
  let out = simplifyOnce(points, tolerance);
  for (let t = tolerance * 2; out.length / 2 > LIMITS.strokePointsMax; t *= 2) out = simplifyOnce(points, t);
  return out;
}

/** The box around flat points: [minX, minY, maxX, maxY]. */
export function boundsOfPoints(points: readonly number[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  return [minX, minY, maxX, maxY];
}

/** At most this many points when a line is filled in to be erased: a very long line is filled in more coarsely. */
const DENSE_MAX = 20_000;
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * What's left of a line `width` thick (points in world coordinates) after an eraser of `radius`
 * moved along `path`: the pieces left, each a line of its own (none if it's all rubbed out), or
 * null if the eraser didn't touch it.
 *
 * The line is filled in with points at most a quarter of the eraser's reach apart; a point is
 * rubbed out where the eraser came within `radius` of the line's edge (its centre within
 * radius + width / 2). The runs of points left are the pieces, simplified to a twentieth of the
 * line's thickness. A run of one point is dropped: it would be a dot where the line was cut.
 */
export function eraseStroke(points: readonly number[], width: number, path: readonly number[], radius: number): number[][] | null {
  if (points.length < 2 || path.length < 2) return null;
  const reach = radius + width / 2;
  const reach2 = reach * reach;
  // The eraser's segments near the line (a single point is a segment of no length).
  const [minX, minY, maxX, maxY] = boundsOfPoints(points);
  const segments: number[] = [];
  const segmentCount = Math.max(1, path.length / 2 - 1);
  for (let i = 0; i < segmentCount; i++) {
    const ax = path[i * 2]!;
    const ay = path[i * 2 + 1]!;
    const bx = path.length >= 4 ? path[i * 2 + 2]! : ax;
    const by = path.length >= 4 ? path[i * 2 + 3]! : ay;
    if (Math.max(ax, bx) < minX - reach || Math.min(ax, bx) > maxX + reach || Math.max(ay, by) < minY - reach || Math.min(ay, by) > maxY + reach) continue;
    segments.push(ax, ay, bx, by);
  }
  if (segments.length === 0) return null;
  const rubbed = (x: number, y: number) => {
    for (let s = 0; s < segments.length; s += 4) {
      if (segmentDistance2(x, y, segments[s]!, segments[s + 1]!, segments[s + 2]!, segments[s + 3]!) <= reach2) return true;
    }
    return false;
  };

  if (points.length === 2) return rubbed(points[0]!, points[1]!) ? [] : null; // a dot: all or nothing

  // Filled in, so a cut lands close to the eraser's edge however far apart the drawn points are.
  let length = 0;
  for (let i = 2; i < points.length; i += 2) length += Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!);
  const spacing = Math.max(reach / 4, length / DENSE_MAX, 1e-6);
  const pieces: number[][] = [];
  let run: number[] = [];
  let erased = false;
  const visit = (x: number, y: number) => {
    if (rubbed(x, y)) {
      erased = true;
      if (run.length > 2) pieces.push(run);
      run = [];
    } else run.push(x, y);
  };
  visit(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) {
    const ax = points[i - 2]!;
    const ay = points[i - 1]!;
    const bx = points[i]!;
    const by = points[i + 1]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / spacing));
    for (let k = 1; k <= steps; k++) visit(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps);
  }
  if (run.length > 2) pieces.push(run);
  if (!erased) return null;
  const tolerance = Math.max(0.01, width / 20);
  return pieces.map((piece) => simplifyStroke(piece, tolerance).map(round));
}
