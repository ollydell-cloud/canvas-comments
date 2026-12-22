import { type ModelShape, isDefaultShape } from "../../shared/modelLibrary.js";

/** Every library model fits in a sphere of this radius around its centre, and so does a reshaped one. */
export const FIT_RADIUS = 1.5;

/** How far pinch and bulge change a model's width, at their strongest (1 or −1). */
const PINCH_STRENGTH = 1.6;
const BULGE_STRENGTH = 0.8;
/** The narrowest pinch leaves: a twentieth of the width, so a shape never folds through itself. */
const MIN_WIDTH = 0.05;

/**
 * A model's vertex positions (x, y, z triples) reshaped: pinched or flared towards the top, bulged
 * or waisted in the middle, twisted around its upright axis, then stretched along each axis, and
 * fitted back into FIT_RADIUS around the centre so it still fills its frame. Up is y. The input
 * isn't changed; with the library's own shape, it's returned as it is.
 */
export function reshapePositions(positions: Float32Array, shape: ModelShape): Float32Array {
  if (isDefaultShape(shape)) return positions;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    minY = Math.min(minY, positions[i]!);
    maxY = Math.max(maxY, positions[i]!);
  }
  const height = maxY - minY || 1;
  const twist = (shape.twist * Math.PI) / 180;
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    // 0 at the bottom, 1 at the top.
    const t = (y - minY) / height;
    // Pinch narrows the top and widens the bottom (or the other way round); bulge swells the middle.
    let k = Math.max(MIN_WIDTH, 1 - shape.pinch * (t - 0.5) * PINCH_STRENGTH);
    k *= Math.max(MIN_WIDTH, 1 + shape.bulge * Math.sin(Math.PI * t) * BULGE_STRENGTH);
    const angle = twist * (t - 0.5);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rx = x * k;
    const rz = z * k;
    out[i] = (rx * cos - rz * sin) * shape.stretchX;
    out[i + 1] = y * shape.stretchY;
    out[i + 2] = (rx * sin + rz * cos) * shape.stretchZ;
  }
  return fitted(out);
}

/** Moves positions so their bounds are centred on the origin, and scales them to fit FIT_RADIUS. In place. */
export function fitted(p: Float32Array): Float32Array {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!);
      max[a] = Math.max(max[a]!, p[i + a]!);
    }
  }
  const centre = [0, 1, 2].map((a) => (min[a]! + max[a]!) / 2);
  let radius = 0;
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) p[i + a]! -= centre[a]!;
    radius = Math.max(radius, Math.hypot(p[i]!, p[i + 1]!, p[i + 2]!));
  }
  if (radius > 0) {
    const s = FIT_RADIUS / radius;
    for (let i = 0; i < p.length; i++) p[i]! *= s;
  }
  return p;
}

/**
 * Gives vertices that were one (the same place and normal before) one normal again, in `normals`,
 * worked out for each on its own after a model was reshaped. A textured model's vertices are doubled
 * where its texture is cut, and those cuts would show as creases. Real edges, whose normals differed, stay.
 */
export function joinSeams(positionsBefore: Float32Array, normalsBefore: Float32Array, normals: Float32Array): void {
  const sums = new Map<string, { at: number[]; x: number; y: number; z: number }>();
  const near = (v: number) => Math.round(v * 1e4);
  for (let i = 0; i < normals.length; i += 3) {
    const key = [0, 1, 2].map((a) => `${near(positionsBefore[i + a]!)},${Math.round(normalsBefore[i + a]! * 50)}`).join(",");
    const sum = sums.get(key) ?? { at: [], x: 0, y: 0, z: 0 };
    sum.at.push(i);
    sum.x += normals[i]!;
    sum.y += normals[i + 1]!;
    sum.z += normals[i + 2]!;
    sums.set(key, sum);
  }
  for (const { at, x, y, z } of sums.values()) {
    const length = Math.hypot(x, y, z);
    if (at.length < 2 || length === 0) continue;
    for (const i of at) normals.set([x / length, y / length, z / length], i);
  }
}
