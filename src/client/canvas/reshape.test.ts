import { describe, expect, it } from "vitest";
import { DEFAULT_SHAPE } from "../../shared/modelLibrary.js";
import { FIT_RADIUS, joinSeams, reshapePositions } from "./reshape.js";

/** A square column from y −1 to 1: four corners at the bottom, four at the top. */
// prettier-ignore
const column = new Float32Array([
  -0.5, -1, -0.5, 0.5, -1, -0.5, 0.5, -1, 0.5, -0.5, -1, 0.5,
  -0.5, 1, -0.5, 0.5, 1, -0.5, 0.5, 1, 0.5, -0.5, 1, 0.5,
]);
const point = (p: Float32Array, i: number) => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!] as const;
const radiusOf = (p: Float32Array) => Math.max(...[...Array(p.length / 3).keys()].map((i) => Math.hypot(...point(p, i))));
const widthAt = (p: Float32Array, i: number) => Math.hypot(point(p, i)[0], point(p, i)[2]);

describe("reshapePositions", () => {
  it("leaves the library's own shape as it is", () => {
    expect(reshapePositions(column, DEFAULT_SHAPE)).toBe(column);
  });

  it("fits a reshaped model in the same sphere, without changing the input", () => {
    const copy = column.slice();
    const out = reshapePositions(column, { ...DEFAULT_SHAPE, stretchY: 3 });
    expect(column).toEqual(copy);
    expect(radiusOf(out)).toBeCloseTo(FIT_RADIUS, 5);
  });

  it("stretches along one axis", () => {
    const out = reshapePositions(column, { ...DEFAULT_SHAPE, stretchX: 2 });
    const [x, y] = point(out, 6); // top front right
    expect(x / y).toBeCloseTo(1, 5); // was 0.5 : 1
  });

  it("pinches the top and widens the bottom", () => {
    const out = reshapePositions(column, { ...DEFAULT_SHAPE, pinch: 1 });
    expect(widthAt(out, 4)).toBeLessThan(widthAt(out, 0));
    const flared = reshapePositions(column, { ...DEFAULT_SHAPE, pinch: -1 });
    expect(widthAt(flared, 4)).toBeGreaterThan(widthAt(flared, 0));
  });

  it("never pinches a side through the middle", () => {
    const out = reshapePositions(column, { ...DEFAULT_SHAPE, pinch: 1, bulge: -1 });
    for (let i = 0; i < 8; i++) expect(widthAt(out, i)).toBeGreaterThan(0);
  });

  it("twists the top against the bottom", () => {
    const out = reshapePositions(column, { ...DEFAULT_SHAPE, twist: 90 });
    const angle = (i: number) => Math.atan2(point(out, i)[2], point(out, i)[0]);
    const turn = (((angle(4) - angle(0)) * 180) / Math.PI + 360) % 360;
    expect(turn).toBeCloseTo(90, 3);
  });
});

describe("joinSeams", () => {
  it("gives vertices doubled at a texture's cut one normal again, but keeps real edges", () => {
    // The first two are one vertex, cut by the texture; the third is at the same place, but on another face.
    const positions = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const before = new Float32Array([0, 1, 0, 0, 1, 0, 1, 0, 0]);
    const after = new Float32Array([0.6, 0.8, 0, -0.6, 0.8, 0, 1, 0, 0]);
    joinSeams(positions, before, after);
    expect([...after]).toEqual([0, 1, 0, 0, 1, 0, 1, 0, 0]);
  });
});
