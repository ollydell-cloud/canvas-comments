import { describe, expect, it } from "vitest";
import { EXPLODE_SPREAD, NO_PIECE, explodePositions, findPieces } from "./explode.js";
import { FIT_RADIUS } from "./reshape.js";

/** A triangle with its corners at (x, y, z) plus a small fixed shape. */
const tri = (x: number, y: number, z: number) => [x, y, z, x + 0.1, y, z, x, y + 0.1, z];

/** The centre of a piece's vertices' bounds. */
function centreOf(positions: Float32Array, of: Uint32Array, piece: number): number[] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < of.length; v++) {
    if (of[v] !== piece) continue;
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, positions[v * 3 + a]!);
      max[a] = Math.max(max[a]!, positions[v * 3 + a]!);
    }
  }
  return [0, 1, 2].map((a) => (min[a]! + max[a]!) / 2);
}

describe("findPieces", () => {
  it("joins triangles that share vertices, and keeps apart those that don't", () => {
    // Two triangles sharing an edge (vertices 1 and 2), and one on its own.
    const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, ...tri(5, 5, 5)];
    const pieces = findPieces(positions, [0, 1, 2, 1, 3, 2, 4, 5, 6]);
    expect(pieces.count).toBe(2);
    expect([...pieces.of]).toEqual([0, 0, 0, 0, 1, 1, 1]);
  });

  it("joins vertices at the same place, as a box's split edges", () => {
    // Two triangles meeting at an edge, each with its own copies of the edge's vertices; no index.
    const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
    expect(findPieces(positions, null).count).toBe(1);
  });

  it("keeps each part apart, even where parts touch", () => {
    const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const pieces = findPieces(positions, null, [
      { start: 0, count: 3 },
      { start: 3, count: 3 },
    ]);
    expect(pieces.count).toBe(2);
    expect([...pieces.of]).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it("leaves out vertices no triangle uses", () => {
    const pieces = findPieces([...tri(0, 0, 0), 9, 9, 9], [0, 1, 2]);
    expect(pieces.count).toBe(1);
    expect(pieces.of[3]).toBe(NO_PIECE);
  });
});

describe("explodePositions", () => {
  // Four small triangles: left, right, top and bottom of the centre.
  const positions = new Float32Array([...tri(-1, 0, 0), ...tri(1, 0, 0), ...tri(0, 1, 0), ...tri(0, -1, 0)]);
  const pieces = findPieces(positions, null);

  it("changes nothing at 0, or with one piece", () => {
    expect(explodePositions(positions, pieces, 0)).toBe(positions);
    const one = new Float32Array(tri(0, 0, 0));
    expect(explodePositions(one, findPieces(one, null), 1)).toBe(one);
  });

  it("moves each piece away from the centre, keeping each piece's own shape, and fits the whole", () => {
    expect(pieces.count).toBe(4);
    const out = explodePositions(positions, pieces, 1);
    const radius = Math.max(...[0, 1, 2, 3].flatMap((p) => [0, 1, 2].map((a) => Math.abs(centreOf(out, pieces.of, p)[a]!))));
    // Pieces spread further apart relative to their size: each triangle's 0.1 side is now smaller next to the distance.
    const side = out[3]! - out[0]!;
    const before = 0.1 / 1;
    expect(side / radius).toBeLessThan(before);
    expect(side / radius).toBeCloseTo(before / (1 + EXPLODE_SPREAD), 1);
    // Left stays left, top stays top.
    expect(centreOf(out, pieces.of, 0)[0]).toBeLessThan(0);
    expect(centreOf(out, pieces.of, 2)[1]).toBeGreaterThan(0);
    let far = 0;
    for (let i = 0; i < out.length; i += 3) far = Math.max(far, Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!));
    expect(far).toBeCloseTo(FIT_RADIUS, 5);
  });

  it("parts pieces around the centre along the upright axis, the largest staying", () => {
    // A big square ring around a small triangle, both centred on the origin.
    const ring = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0];
    const small = [-0.1, -0.1, 0, 0.1, -0.1, 0, 0, 0.1, 0];
    const centred = new Float32Array([...ring, ...small]);
    const p = findPieces(centred, null, [
      { start: 0, count: 6 },
      { start: 6, count: 3 },
    ]);
    const out = explodePositions(centred, p, 1);
    expect(centreOf(out, p.of, 1)[1]! - centreOf(out, p.of, 0)[1]!).toBeGreaterThan(0.2);
    expect(centreOf(out, p.of, 0)[0]).toBeCloseTo(0, 5);
  });
});
