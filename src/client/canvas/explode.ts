import { fitted } from "./reshape.js";

/**
 * A model's pieces: each part (a group of triangles with its own material, as a chair's legs) split
 * into the pieces that don't touch (each leg). Vertices at the same place in the same part are one
 * piece even when the triangles don't share them, so a box with split edges stays one piece.
 */
export interface Pieces {
  /** Each vertex's piece, 0 to count − 1; a vertex no triangle uses is in none (NO_PIECE). With `split`, the split geometry's vertices. */
  of: Uint32Array;
  count: number;
  /**
   * For faces (findFaces()): the geometry the pieces are of, with the vertices faces share copied,
   * so each face can move on its own. `from` is each new vertex's vertex in the original; `index` the
   * triangles, in the same order, so groups keep their ranges. Null for pieces of the original.
   */
  split: { from: Uint32Array; index: Uint32Array } | null;
}

export const NO_PIECE = 0xffffffff;

/** How far apart pieces go at the most (explode 1): each moves this many times its distance from the centre. */
export const EXPLODE_SPREAD = 1.5;

/** Pieces closer to the centre than this, as a share of the model's radius, are around the centre (a ring around a planet). */
const CENTRED = 0.02;

/** Positions closer than this are the same place, for joining pieces. */
const WELD = 1e-4;

/** A face takes in the triangles next to it that face within this many degrees of its first one. */
export const FACE_ANGLE = 40;

/** A position's key, for finding vertices at the same place. */
const placeKey = (p: ArrayLike<number>, v: number) => `${Math.round(p[v * 3]! / WELD)} ${Math.round(p[v * 3 + 1]! / WELD)} ${Math.round(p[v * 3 + 2]! / WELD)}`;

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
    const key = `${part[v]} ${placeKey(positions, v)}`;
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
  return { of, count: numbers.size, split: null };
}

/**
 * Positions with the pieces pulled apart (an exploded view): each piece moves away from the model's
 * centre, `amount` (0 to 1) times EXPLODE_SPREAD its distance from it, so far pieces go further and
 * the layout is kept. Pieces around the centre (a planet and its ring) would not move, so all but
 * the largest of them part along the upright axis instead, above and below in turn. The result is
 * fitted back into FIT_RADIUS around the centre, and `grow` says how many times further out it
 * reaches than before: drawn that many times bigger, its pieces keep their size. With nothing to
 * move, the input is returned as it is, and `grow` is 1.
 */
export function explodePositions(positions: Float32Array, pieces: Pieces, amount: number): { positions: Float32Array; grow: number } {
  if (amount <= 0 || pieces.count < 2) return { positions, grow: 1 };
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
  const grow = radiusOf(out) / (radiusOf(positions) || 1);
  return { positions: fitted(out), grow };
}

/** How far positions reach from the centre of their bounds. */
function radiusOf(p: Float32Array): number {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!);
      max[a] = Math.max(max[a]!, p[i + a]!);
    }
  }
  let radius = 0;
  for (let i = 0; i < p.length; i += 3) {
    radius = Math.max(radius, Math.hypot(p[i]! - (min[0]! + max[0]!) / 2, p[i + 1]! - (min[1]! + max[1]!) / 2, p[i + 2]! - (min[2]! + max[2]!) / 2));
  }
  return radius;
}

/**
 * A model made in one piece split into its faces instead: each face the triangles, joined by their
 * edges, that face within FACE_ANGLE degrees of its first, grown outwards from it. A flat-sided shape
 * comes apart into its flat sides (a cube's six squares); a curved one into patches (a sphere's
 * pieces of peel). Vertices on the edges between faces are copied, one for each face (`split`).
 * Faces never cross from one group (part) to another. A triangle faces the same way as the face's
 * first if its own normal does, or, given `normals`, the average of its corners' (as it's shaded):
 * a smooth surface's thin triangles can zig-zag, as a twisted column's do, while its normals don't;
 * a hard edge's shared vertices have normals halfway between its sides, while its triangles don't.
 */
export function findFaces(
  positions: ArrayLike<number>,
  index: ArrayLike<number> | null,
  groups: readonly { start: number; count: number }[] = [],
  normals: ArrayLike<number> | null = null,
): Pieces {
  const vertices = Math.floor(positions.length / 3);
  const corner = (i: number) => (index ? index[i]! : i);
  const corners = index ? index.length : vertices;
  const triangles = Math.floor(corners / 3);
  // Each vertex's place, so triangles that meet at copies of a vertex are neighbours.
  const place = new Uint32Array(vertices);
  const places = new Map<string, number>();
  for (let v = 0; v < vertices; v++) {
    const key = placeKey(positions, v);
    let n = places.get(key);
    if (n === undefined) places.set(key, (n = places.size));
    place[v] = n;
  }
  // Each triangle's part, and the way it faces (zero for one with no area, or whose normals cancel out).
  const part = new Int32Array(triangles).fill(-1);
  (groups.length > 0 ? groups : [{ start: 0, count: corners }]).forEach(({ start, count }, g) => {
    for (let t = Math.ceil(start / 3); t < Math.min(triangles, (start + count) / 3); t++) part[t] = g;
  });
  // Unit vectors, zero where there's none.
  const normal = new Float64Array(triangles * 3);
  const shade = new Float64Array(triangles * 3);
  const unit = (out: Float64Array, t: number, n: number[]) => {
    const length = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (length > 0) for (let k = 0; k < 3; k++) out[t * 3 + k] = n[k]! / length;
  };
  for (let t = 0; t < triangles; t++) {
    const [a, b, c] = [corner(t * 3), corner(t * 3 + 1), corner(t * 3 + 2)];
    const u = [0, 1, 2].map((k) => positions[b * 3 + k]! - positions[a * 3 + k]!);
    const w = [0, 1, 2].map((k) => positions[c * 3 + k]! - positions[a * 3 + k]!);
    unit(normal, t, [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!]);
    if (normals)
      unit(
        shade,
        t,
        [0, 1, 2].map((k) => normals[a * 3 + k]! + normals[b * 3 + k]! + normals[c * 3 + k]!),
      );
  }
  const dot = (v: Float64Array, a: number, b: number) => v[a * 3]! * v[b * 3]! + v[a * 3 + 1]! * v[b * 3 + 1]! + v[a * 3 + 2]! * v[b * 3 + 2]!;
  const none = (v: Float64Array, t: number) => v[t * 3] === 0 && v[t * 3 + 1] === 0 && v[t * 3 + 2] === 0;
  // The triangles along each edge.
  const edges = new Map<string, number[]>();
  const edgeKey = (a: number, b: number) => (place[a]! < place[b]! ? `${place[a]} ${place[b]}` : `${place[b]} ${place[a]}`);
  for (let t = 0; t < triangles; t++) {
    if (part[t] === -1) continue;
    for (let k = 0; k < 3; k++) {
      const key = edgeKey(corner(t * 3 + k), corner(t * 3 + ((k + 1) % 3)));
      const list = edges.get(key);
      if (list) list.push(t);
      else edges.set(key, [t]);
    }
  }
  // Grow each face from the first triangle not yet in one.
  const face = new Int32Array(triangles).fill(-1);
  const within = Math.cos((FACE_ANGLE * Math.PI) / 180);
  let count = 0;
  for (let seed = 0; seed < triangles; seed++) {
    if (part[seed] === -1 || face[seed] !== -1) continue;
    const f = count++;
    face[seed] = f;
    const queue = [seed];
    while (queue.length > 0) {
      const t = queue.pop()!;
      for (let k = 0; k < 3; k++) {
        for (const next of edges.get(edgeKey(corner(t * 3 + k), corner(t * 3 + ((k + 1) % 3))))!) {
          if (face[next] !== -1 || part[next] !== part[seed]) continue;
          // Facing the same way by either measure; a triangle with no area goes with its neighbours.
          if (none(normal, next) || dot(normal, next, seed) >= within || (normals !== null && !none(shade, seed) && dot(shade, next, seed) >= within)) {
            face[next] = f;
            queue.push(next);
          }
        }
      }
    }
  }
  // A vertex for each face it's in.
  const copies = new Map<number, number>();
  const from: number[] = [];
  const of: number[] = [];
  const split = new Uint32Array(triangles * 3);
  for (let t = 0; t < triangles; t++) {
    for (let k = 0; k < 3; k++) {
      const v = corner(t * 3 + k);
      const f = face[t] === -1 ? NO_PIECE : face[t]!;
      const key = v * (count + 1) + (f === NO_PIECE ? count : f);
      let copy = copies.get(key);
      if (copy === undefined) {
        copies.set(key, (copy = from.length));
        from.push(v);
        of.push(f);
      }
      split[t * 3 + k] = copy;
    }
  }
  return { of: Uint32Array.from(of), count, split: { from: Uint32Array.from(from), index: split } };
}
