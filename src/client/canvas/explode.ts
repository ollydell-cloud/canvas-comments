import { fitted } from "./reshape.js";

/**
 * A model's pieces: each part (a group of triangles with its own material, as a chair's legs) split
 * into the pieces that don't touch (each leg). Vertices at the same place in the same part are one
 * piece even when the triangles don't share them, so a box with split edges stays one piece.
 */
export interface Pieces {
  /** Each vertex's piece, 0 to count − 1; a vertex no triangle uses is in none (NO_PIECE). */
  of: Uint32Array;
  count: number;
}

export const NO_PIECE = 0xffffffff;

/** How far apart pieces go at the most (explode 1): each moves this many times its distance from the centre. */
export const EXPLODE_SPREAD = 1.5;

/** Pieces closer to the centre than this, as a share of the model's radius, are around the centre (a ring around a planet). */
const CENTRED = 0.02;

/** Positions closer than this are the same place, for joining pieces. */
const WELD = 1e-4;

/**
 * Finds a model's pieces from its vertex positions (x, y, z triples), triangle indices (none: each
 * three vertices a triangle) and groups (index ranges, one per part; none: one part).
 */
export function findPieces(positions: ArrayLike<number>, index: ArrayLike<number> | null, groups: readonly { start: number; count: number }[] = []): Pieces {
  const vertices = Math.floor(positions.length / 3);
  const parent = new Uint32Array(vertices);
  for (let i = 0; i < vertices; i++) parent[i] = i;
  const root = (v: number): number => {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]!]!;
      v = parent[v]!;
    }
    return v;
  };
  const join = (a: number, b: number) => {
    const ra = root(a);
    const rb = root(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const corner = (i: number) => (index ? index[i]! : i);
  const triangles = index ? index.length : vertices;
  const ranges = groups.length > 0 ? groups : [{ start: 0, count: triangles }];
  // Each vertex's part, from the triangles that use it; -1 if none does.
  const part = new Int32Array(vertices).fill(-1);
  ranges.forEach(({ start, count }, g) => {
    const end = Math.min(triangles, start + count);
    for (let i = start; i + 2 < end; i += 3) {
      const a = corner(i);
      const b = corner(i + 1);
      const c = corner(i + 2);
      part[a] = part[b] = part[c] = g;
      join(a, b);
      join(a, c);
    }
  });
  // Vertices at the same place in the same part.
  const seen = new Map<string, number>();
  for (let v = 0; v < vertices; v++) {
    if (part[v] === -1) continue;
    const key = `${part[v]} ${Math.round(positions[v * 3]! / WELD)} ${Math.round(positions[v * 3 + 1]! / WELD)} ${Math.round(positions[v * 3 + 2]! / WELD)}`;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, v);
    else join(first, v);
  }
  // Number the pieces in the order they first appear.
  const of = new Uint32Array(vertices).fill(NO_PIECE);
  const numbers = new Map<number, number>();
  for (let v = 0; v < vertices; v++) {
    if (part[v] === -1) continue;
    const r = root(v);
    let n = numbers.get(r);
    if (n === undefined) numbers.set(r, (n = numbers.size));
    of[v] = n;
  }
  return { of, count: numbers.size };
}

/**
 * Positions with the pieces pulled apart (an exploded view): each piece moves away from the model's
 * centre, `amount` (0 to 1) times EXPLODE_SPREAD its distance from it, so far pieces go further and
 * the layout is kept. Pieces around the centre (a planet and its ring) would not move, so all but
 * the largest of them part along the upright axis instead, above and below in turn. The result is
 * fitted back into FIT_RADIUS around the centre. With nothing to move, the input is returned as it is.
 */
export function explodePositions(positions: Float32Array, pieces: Pieces, amount: number): Float32Array {
  if (amount <= 0 || pieces.count < 2) return positions;
  const n = pieces.count;
  const min = new Float64Array(n * 3).fill(Infinity);
  const max = new Float64Array(n * 3).fill(-Infinity);
  const all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let v = 0; v * 3 < positions.length; v++) {
    const p = pieces.of[v]!;
    if (p === NO_PIECE) continue;
    for (let a = 0; a < 3; a++) {
      const x = positions[v * 3 + a]!;
      min[p * 3 + a] = Math.min(min[p * 3 + a]!, x);
      max[p * 3 + a] = Math.max(max[p * 3 + a]!, x);
      all[a] = Math.min(all[a]!, x);
      all[a + 3] = Math.max(all[a + 3]!, x);
    }
  }
  const centre = [0, 1, 2].map((a) => (all[a]! + all[a + 3]!) / 2);
  const radius = Math.hypot(all[3]! - all[0]!, all[4]! - all[1]!, all[5]! - all[2]!) / 2 || 1;
  const k = amount * EXPLODE_SPREAD;
  const offset = new Float64Array(n * 3);
  const centred: { piece: number; size: number }[] = [];
  for (let p = 0; p < n; p++) {
    const d = [0, 1, 2].map((a) => (min[p * 3 + a]! + max[p * 3 + a]!) / 2 - centre[a]!);
    if (Math.hypot(d[0]!, d[1]!, d[2]!) < CENTRED * radius) {
      centred.push({ piece: p, size: Math.hypot(max[p * 3]! - min[p * 3]!, max[p * 3 + 1]! - min[p * 3 + 1]!, max[p * 3 + 2]! - min[p * 3 + 2]!) });
    } else for (let a = 0; a < 3; a++) offset[p * 3 + a] = d[a]! * k;
  }
  // The largest stays; the others go up, down, further up…, half the model's radius apart at explode 1.
  centred.sort((a, b) => b.size - a.size || a.piece - b.piece);
  centred.forEach(({ piece }, i) => {
    if (i > 0) offset[piece * 3 + 1] = (i % 2 === 1 ? 1 : -1) * Math.ceil(i / 2) * radius * 0.5 * k;
  });
  const out = new Float32Array(positions.length);
  for (let v = 0; v * 3 < positions.length; v++) {
    const p = pieces.of[v]!;
    for (let a = 0; a < 3; a++) out[v * 3 + a] = positions[v * 3 + a]! + (p === NO_PIECE ? 0 : offset[p * 3 + a]!);
  }
  return fitted(out);
}
