/**
 * Reading the outlines of an SVG file's drawings as freeform shapes have them (path.ts): points, with cubic Bézier handles.
 * All of a path's commands are read, arcs and quadratic curves too. Pure. See DECISIONS.md (184).
 */
import { flatLines, type Outline } from "./path.js";

/** One outline of a path. */
export interface Ring {
  points: number[];
  curves: number[] | null;
  closed: boolean;
}
/** An SVG transform: x becomes a x + c y + e, and y becomes b x + d y + f. */
export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** How many numbers each command takes. */
const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
/** Points nearer than this, in the path's own measure, are the same one: numbers in files are rounded. */
const SAME = 1e-4;

/** A path's commands with their numbers, one of each for every group of numbers. As far as it can be read: SVG draws a broken path up to where it breaks. */
function commandsOf(d: string): { type: string; relative: boolean; n: number[] }[] {
  const out: { type: string; relative: boolean; n: number[] }[] = [];
  const number = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy;
  const flag = /[\s,]*([01])/y;
  const letter = /[\s,]*([a-z])/iy;
  let at = 0;
  const next = (kind: RegExp): string | null => {
    kind.lastIndex = at;
    const found = kind.exec(d);
    if (found) at = kind.lastIndex;
    return found?.[1] ?? null;
  };
  for (let found = next(letter); found; found = next(letter)) {
    let type = found.toUpperCase();
    const takes = TAKES[type];
    if (takes === undefined || (out.length === 0 && type !== "M")) return out;
    const relative = found !== type;
    for (let first = true; ; first = false) {
      const n: number[] = [];
      while (n.length < takes) {
        // An arc's two flags may be written with nothing between them and what follows.
        const text = next(type === "A" && (n.length === 3 || n.length === 4) ? flag : number);
        if (text === null) break;
        n.push(Number(text));
      }
      if (n.length < takes) {
        if (first || n.length > 0) return out;
        break;
      }
      out.push({ type, relative, n });
      if (takes === 0) break;
      if (type === "M") type = "L"; // more places after a move are lines
    }
  }
  return out;
}

/** An arc as cubic curves of at most a quarter of its ellipse each: six numbers a curve, two handles and an end, as in C. */
function arcCurves(x1: number, y1: number, [rx, ry, turn, large, sweep]: number[], x2: number, y2: number): number[][] {
  let [a, b] = [Math.abs(rx!), Math.abs(ry!)];
  if (a === 0 || b === 0) return [[x1, y1, x2, y2, x2, y2]];
  // The middle and angles of the ellipse, as in SVG's own notes on arcs.
  const phi = (turn! * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const short = Math.sqrt((px * px) / (a * a) + (py * py) / (b * b));
  if (short > 1) [a, b] = [a * short, b * short];
  const under = a * a * py * py + b * b * px * px;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (a * a * b * b - under) / under));
  const [ox, oy] = [(k * a * py) / b, (-k * b * px) / a];
  const [cx, cy] = [cos * ox - sin * oy + (x1 + x2) / 2, sin * ox + cos * oy + (y1 + y2) / 2];
  const from = Math.atan2((py - oy) / b, (px - ox) / a);
  let by = Math.atan2((-py - oy) / b, (-px - ox) / a) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const count = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6));
  const step = by / count;
  const reach = (4 / 3) * Math.tan(step / 4);
  const place = (x: number, y: number): [number, number] => [cos * a * x - sin * b * y + cx, sin * a * x + cos * b * y + cy];
  return Array.from({ length: count }, (_, i) => {
    const [t, u] = [from + i * step, from + (i + 1) * step];
    const [ct, st, cu, su] = [Math.cos(t), Math.sin(t), Math.cos(u), Math.sin(u)];
    return [
      ...place(ct - reach * st, st + reach * ct),
      ...place(cu + reach * su, su - reach * cu),
      ...(i === count - 1 ? [x2, y2] : place(cu, su)), // exactly where it ends
    ];
  });
}

/** The outlines a path's `d` draws. Those with only one place are left out: they draw nothing, or a dot. */
export function readPath(d: string): Ring[] {
  const rings: Ring[] = [];
  let ring: { points: number[]; curves: number[]; closed: boolean } | null = null;
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** The last curve's second handle, which a smooth one goes on from, and whether that was a cubic or a quadratic one. */
  let last: { x: number; y: number; type: "C" | "Q" } | null = null;
  const end = () => {
    if (ring && ring.points.length >= 4) rings.push({ ...ring, curves: ring.curves.some((n) => n !== 0) ? ring.curves : null });
    ring = null;
  };
  const begin = () => (ring ??= { points: [x, y], curves: [0, 0, 0, 0], closed: false });
  const lineTo = (tx: number, ty: number) => {
    const { points, curves } = begin();
    [x, y] = [tx, ty];
    points.push(x, y);
    curves.push(0, 0, 0, 0);
  };
  const curveTo = (n: readonly number[]) => {
    const { points, curves } = begin();
    const [ax, ay, bx, by, tx, ty] = n as [number, number, number, number, number, number];
    curves.splice(-2, 2, ax - x, ay - y);
    [x, y] = [tx, ty];
    points.push(x, y);
    curves.push(bx - x, by - y, 0, 0);
  };
  const quadraticTo = (qx: number, qy: number, tx: number, ty: number) => {
    const third = (from: number, to: number) => from + (2 * (to - from)) / 3;
    curveTo([third(x, qx), third(y, qy), third(tx, qx), third(ty, qy), tx, ty]);
  };
  for (const { type, relative, n } of commandsOf(d)) {
    const [ox, oy] = relative ? [x, y] : [0, 0];
    const before = last as { x: number; y: number; type: "C" | "Q" } | null;
    last = null;
    const places = n.map((v, i) => v + (i % 2 === 0 ? ox : oy));
    const mirrored = (of: "C" | "Q") => (before?.type === of ? [2 * x - before.x, 2 * y - before.y] : [x, y]);
    if (type === "M") {
      end();
      [x, y] = places as [number, number];
      [startX, startY] = [x, y];
    } else if (type === "L") lineTo(places[0]!, places[1]!);
    else if (type === "H") lineTo(n[0]! + ox, y);
    else if (type === "V") lineTo(x, n[0]! + oy);
    else if (type === "C" || type === "S") {
      const six = type === "C" ? places : [...mirrored("C"), ...places];
      curveTo(six);
      last = { x: six[2]!, y: six[3]!, type: "C" };
    } else if (type === "Q" || type === "T") {
      const [qx, qy, tx, ty] = (type === "Q" ? places : [...mirrored("Q"), ...places]) as [number, number, number, number];
      quadraticTo(qx, qy, tx, ty);
      last = { x: qx, y: qy, type: "Q" };
    } else if (type === "A") {
      for (const curve of arcCurves(x, y, n, n[5]! + ox, n[6]! + oy)) curveTo(curve);
    } else if (type === "Z") {
      const open = ring as { points: number[]; curves: number[]; closed: boolean } | null;
      if (open) {
        const { points, curves } = open;
        // Back at its first point already: that's one point, reached the way the last one is.
        if (points.length > 4 && Math.abs(x - startX) < SAME && Math.abs(y - startY) < SAME) {
          [curves[0], curves[1]] = curves.slice(-4, -2) as [number, number];
          points.splice(-2);
          curves.splice(-4);
        }
        open.closed = true;
      }
      end();
      [x, y] = [startX, startY];
    }
  }
  end();
  return rings;
}

/** An outline moved, stretched and turned by a transform. */
export function transformed(ring: Ring, { a, b, c, d, e, f }: Matrix): Ring {
  const by = (list: readonly number[], dx: number, dy: number) => {
    const out: number[] = [];
    for (let i = 0; i < list.length; i += 2) out.push(a * list[i]! + c * list[i + 1]! + dx, b * list[i]! + d * list[i + 1]! + dy);
    return out;
  };
  return { points: by(ring.points, e, f), curves: ring.curves && by(ring.curves, 0, 0), closed: ring.closed };
}

/** Twice the area an outline goes round: above 0 one way round, below it the other. */
function areaOf(points: readonly number[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    area += points[i]! * points[j + 1]! - points[j]! * points[i + 1]!;
  }
  return area;
}

function inside(points: readonly number[], x: number, y: number): boolean {
  let within = false;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    const [ax, ay, bx, by] = [points[i]!, points[i + 1]!, points[j]!, points[j + 1]!];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within;
}

/** An outline gone round the other way. */
function reversed({ points, curves }: Outline): Outline {
  const n = points.length / 2;
  const back = Array.from({ length: n }, (_, i) => n - 1 - i);
  return {
    points: back.flatMap((i) => [points[i * 2]!, points[i * 2 + 1]!]),
    curves: curves && back.flatMap((i) => [curves[i * 4 + 2]!, curves[i * 4 + 3]!, curves[i * 4]!, curves[i * 4 + 1]!]),
  };
}

/**
 * Outlines filled by the even-odd rule, each turned the way round that fills the same by the nonzero one, which freeform shapes
 * go by: every other one, from the outside in, is a hole. Right for outlines that don't cross.
 */
export function asNonzero(rings: readonly Outline[]): Outline[] {
  const flat = rings.map((r) => flatLines(r, true)[0]!);
  return rings.map((ring, i) => {
    const [x, y] = [flat[i]![0]!, flat[i]![1]!];
    const depth = flat.filter((other, k) => k !== i && inside(other, x, y)).length;
    return areaOf(flat[i]!) > 0 === (depth % 2 === 0) ? ring : reversed(ring);
  });
}

/** A rectangle with round corners, or none, as a path; and an ellipse. */
export const roundedRect = (x: number, y: number, w: number, h: number, rx: number, ry: number): string =>
  rx <= 0 || ry <= 0
    ? `M${x} ${y}h${w}v${h}h${-w}z`
    : `M${x + rx} ${y}h${w - 2 * rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${h - 2 * ry}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${2 * rx - w}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${2 * ry - h}a${rx} ${ry} 0 0 1 ${rx} ${-ry}z`;
export const ellipsePath = (cx: number, cy: number, rx: number, ry: number): string =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 0 1 ${2 * rx} 0a${rx} ${ry} 0 0 1 ${-2 * rx} 0z`;
