import { describe, expect, it } from "vitest";
import { EXPLODE_SPREAD, NO_PIECE, explodePositions, findFaces, findPieces } from "./explode.js";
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
    expect(explodePositions(positions, pieces, 0)).toEqual({ positions, grow: 1 });
    const one = new Float32Array(tri(0, 0, 0));
    expect(explodePositions(one, findPieces(one, null), 1)).toEqual({ positions: one, grow: 1 });
  });

  it("moves each piece away from the centre, keeping each piece's own shape, and fits the whole", () => {
    expect(pieces.count).toBe(4);
    const { positions: out, grow } = explodePositions(positions, pieces, 1);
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
    // Drawn `grow` times bigger, each piece is the size it was: before, the shape reached about 1.1 from its
    // centre (fitted to FIT_RADIUS when drawn), so a side's 0.1 is drawn as 0.1 / reach × FIT_RADIUS.
    let reach = 0;
    for (let i = 0; i < positions.length; i += 3) reach = Math.max(reach, Math.hypot(positions[i]! - 0.05, positions[i + 1]! - 0.05, positions[i + 2]!));
    expect(grow).toBeGreaterThan(2);
    expect(side * grow).toBeCloseTo((0.1 / reach) * FIT_RADIUS, 5);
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
    const out = explodePositions(centred, p, 1).positions;
    expect(centreOf(out, p.of, 1)[1]! - centreOf(out, p.of, 0)[1]!).toBeGreaterThan(0.2);
    expect(centreOf(out, p.of, 0)[0]).toBeCloseTo(0, 5);
  });
});

/** A cube from −1 to 1 with its eight corners shared by all its triangles, as a smooth-shaded mesh has them. */
// prettier-ignore
const cube = {
  positions: [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1],
  index: [
    0, 2, 1, 0, 3, 2, // back
    4, 5, 6, 4, 6, 7, // front
    0, 1, 5, 0, 5, 4, // bottom
    3, 7, 6, 3, 6, 2, // top
    0, 4, 7, 0, 7, 3, // left
    1, 2, 6, 1, 6, 5, // right
  ],
};

describe("findFaces", () => {
  it("splits a shape made in one piece into its flat sides, copying the corners they share", () => {
    expect(findPieces(cube.positions, cube.index).count).toBe(1);
    const faces = findFaces(cube.positions, cube.index);
    expect(faces.count).toBe(6);
    const split = faces.split!;
    // Each side has its own four corners, and the triangles are the same, in the same order.
    expect(split.from.length).toBe(24);
    expect([...split.index].map((v) => split.from[v])).toEqual(cube.index);
    // Both triangles of each side are one face, and each side a different one.
    const faceOf = (t: number) => faces.of[split.index[t * 3]!];
    for (let t = 0; t < 12; t += 2) expect(faceOf(t)).toBe(faceOf(t + 1));
    expect(new Set([0, 2, 4, 6, 8, 10].map(faceOf)).size).toBe(6);
  });

  it("pulls the sides apart, each straight out", () => {
    const faces = findFaces(cube.positions, cube.index);
    const split = faces.split!;
    const positions = new Float32Array([...split.from].flatMap((v) => cube.positions.slice(v * 3, v * 3 + 3)));
    const out = explodePositions(positions, faces, 1).positions;
    // The right side (its first vertex is copy of corner 1, at x = 1) moves along x only.
    const right = faces.of[split.index[30]!]!;
    const centre = centreOf(out, faces.of, right);
    expect(centre[0]).toBeGreaterThan(0.5);
    expect(centre[1]).toBeCloseTo(0, 5);
    expect(centre[2]).toBeCloseTo(0, 5);
  });

  it("keeps a curved surface's gentle turns in one face, and parts at sharp ones", () => {
    // Upright squares in a row, each turned 10° from the last: one face. Then one turned 90° more: another.
    const strip: number[] = [];
    const row = (angle: number) => {
      const a = (angle * Math.PI) / 180;
      return [Math.sin(a), 0, Math.cos(a)];
    };
    const points = [0, 10, 20, 30, 120].map(row);
    for (let i = 0; i + 1 < points.length; i++) {
      const [p, q] = [points[i]!, points[i + 1]!];
      const [pTop, qTop] = [
        [p[0]!, 1, p[2]!],
        [q[0]!, 1, q[2]!],
      ];
      strip.push(...p, ...q, ...qTop, ...p, ...qTop, ...pTop);
    }
    // Unindexed: the triangles meet at copies of their corners.
    const faces = findFaces(strip, null);
    expect(faces.count).toBe(2);
  });

  it("follows the normals where the triangles zig-zag, as on a twisted smooth surface", () => {
    // Two triangles sharing an edge, folded 80° to each other, on a surface whose normals all point up.
    const positions = [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0.84, 1];
    const index = [0, 2, 1, 1, 2, 3];
    expect(findFaces(positions, index).count).toBe(2);
    expect(findFaces(positions, index, [], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]).count).toBe(1);
  });

  it("never makes a face across two parts", () => {
    const faces = findFaces(cube.positions, cube.index, [
      { start: 0, count: 3 },
      { start: 3, count: 33 },
    ]);
    // The back's two triangles are in different parts, so different faces.
    expect(faces.count).toBe(7);
  });
});
