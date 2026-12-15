import { type ModelOrientation, ORIENTATION_LIMITS } from "../../shared/modelLibrary.js";

const DEGREES = Math.PI / 180;

/** An angle in degrees, whole, brought within −180 to 180 (180 becomes −180). */
export function wrapDegrees(a: number): number {
  const { min } = ORIENTATION_LIMITS;
  return ((((Math.round(a) - min) % 360) + 360) % 360) + min;
}

/** An orientation turned by a drag on the turning pad: across turns it about y (up), down and up about x. In degrees, a degree a pixel. */
export function dragged(o: ModelOrientation, dx: number, dy: number): ModelOrientation {
  return { x: wrapDegrees(o.x + dy), y: wrapDegrees(o.y + dx), z: o.z };
}

/**
 * Where each of a model's axes points, as the canvas shows it: x across (right), y up, and z
 * towards you, for a model turned by `o` (three.js's XYZ order: about x, then y, then z, each
 * about the model's own turned axes). For drawing the turning pad's axes.
 */
export function axesOf(o: ModelOrientation): Record<"x" | "y" | "z", [number, number, number]> {
  const [cx, sx] = [Math.cos(o.x * DEGREES), Math.sin(o.x * DEGREES)];
  const [cy, sy] = [Math.cos(o.y * DEGREES), Math.sin(o.y * DEGREES)];
  const [cz, sz] = [Math.cos(o.z * DEGREES), Math.sin(o.z * DEGREES)];
  // The columns of Rx · Ry · Rz: where the model's x, y and z axes end up.
  return {
    x: [cy * cz, cx * sz + sx * sy * cz, sx * sz - cx * sy * cz],
    y: [-cy * sz, cx * cz - sx * sy * sz, sx * cz + cx * sy * sz],
    z: [sy, -sx * cy, cx * cy],
  };
}
