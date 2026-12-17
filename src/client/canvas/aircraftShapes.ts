import type { Shape } from "../aircraft.js";

/**
 * Aircraft drawings, made from a type's proportions (its length and Shape) rather than pictures, so
 * every type is drawn the same way: a side view for a point's summary, and a view from above for
 * its marker on the map. Side views are in metres, nose at x 0, up negative, as SVG paths.
 */

/** One part of a side view: how it's filled. "line" parts are stroked only. */
export interface SidePart {
  d: string;
  kind: "body" | "engine" | "window" | "line" | "far" | "fin";
}

/** The fin, for painting an airline's colours on it: its leading edge (root, then tip) and its mean width, metres. */
export interface FinShape {
  lead: [[number, number], [number, number]];
  chord: number;
}

export interface SideView {
  parts: SidePart[];
  /** Its "fin" part's leading edge and width; null for a type drawn without one. */
  fin: FinShape | null;
  /** Its extent, metres: an SVG viewBox. */
  box: { x: number; y: number; w: number; h: number };
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();
/** A closed outline through points. */
const poly = (points: [number, number][]) => `M${points.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}Z`;
const rect = (x: number, y: number, w: number, h: number, r: number) => {
  r = Math.min(r, w / 2, h / 2);
  return `M${f(x + r)},${f(y)}H${f(x + w - r)}A${f(r)},${f(r)} 0 0 1 ${f(x + w)},${f(y + r)}V${f(y + h - r)}A${f(r)},${f(r)} 0 0 1 ${f(x + w - r)},${f(y + h)}H${f(x + r)}A${f(r)},${f(r)} 0 0 1 ${f(x)},${f(y + h - r)}V${f(y + r)}A${f(r)},${f(r)} 0 0 1 ${f(x + r)},${f(y)}Z`;
};
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${f(cx - rx)},${f(cy)}A${f(rx)},${f(ry)} 0 1 0 ${f(cx + rx)},${f(cy)}A${f(rx)},${f(ry)} 0 1 0 ${f(cx - rx)},${f(cy)}Z`;
const line = (x1: number, y1: number, x2: number, y2: number) => `M${f(x1)},${f(y1)}L${f(x2)},${f(y2)}`;

/** A row of windows: small circles from x0 to x1 at y, at least `pitch` apart. */
function windows(x0: number, x1: number, y: number, r: number, pitch: number): string {
  let d = "";
  const n = Math.max(0, Math.floor((x1 - x0) / pitch));
  for (let i = 0; i <= n; i++) d += ellipse(x0 + i * pitch, y, r, r * 1.15);
  return d;
}

/**
 * The side view of an aircraft `length` metres long. `pxPerM` is roughly how many pixels a metre
 * will be drawn at, so windows stay a few pixels apart however long it is.
 */
export function sideView(shape: Shape, length: number, pxPerM: number): SideView {
  const parts: SidePart[] = [];
  const add = (kind: SidePart["kind"], d: string) => d && parts.push({ d, kind });
  let finShape: FinShape | null = null;
  // A fin's outline: root front, tip front, tip back, then back to the root. Its width is the mean of the tip's and the root's.
  const fin = (points: [number, number][]) => {
    add("fin", poly(points));
    const [a, b, c] = points as [[number, number], [number, number], [number, number]];
    const rootBack = points[points.length - 1]![0];
    finShape = { lead: [a, b], chord: (c[0] - b[0] + (rootBack - a[0])) / 2 };
  };
  const L = length;
  const D = shape.body;
  const px = 1 / Math.max(pxPerM, 0.01); // a pixel, in metres

  if (shape.engines === "rotor") helicopter(L, D, add, fin);
  else if (shape.engines === "nose") lightAircraft(shape, L, D, px, add, fin);
  else airliner(shape, L, D, px, add, fin);

  // The extent of everything, from the paths' points (an arc's radii added, so circles count whole).
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const take = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  };
  for (const { d } of parts) {
    for (const m of d.matchAll(/([MLCQA])([^MLHVCQAZ]*)/g)) {
      const n = (m[2]!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      if (m[1] === "A") {
        const [rx = 0, ry = 0, , , , x = 0, y = 0] = n;
        take(x - rx, y - ry);
        take(x + rx, y + ry);
      } else for (let i = 0; i + 1 < n.length; i += 2) take(n[i]!, n[i + 1]!);
    }
  }
  const pad = 3 * px;
  return { parts, fin: finShape, box: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 } };
}

type Point = [number, number];
type Bezier = [Point, Point, Point, Point];

const bezier = ([a, b, c, d]: Bezier, t: number): Point => {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
  ];
};

/** The point on a curve that rises from left to right where it's at height y (up is negative), found by halving. */
function bezierAtY(curve: Bezier, y: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bezier(curve, mid)[1] > y) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Cockpit windows under a nose's curve: `inset` below it, down to the sill at `sill`, back to `end`.
 * The windscreen's front edge follows the curve; then two side windows, the sill rising a little aft.
 */
function cockpit(curve: Bezier, sill: number, inset: number, end: number, D: number): string {
  const t0 = bezierAtY(curve, sill - inset);
  const x0 = bezier(curve, t0)[0];
  const gap = 0.05 * D;
  const width = end - x0;
  // The windscreen takes half, the side windows a quarter each.
  const edges = [x0, x0 + width * 0.5, x0 + width * 0.75, end];
  // The curve's height (inset) at x, or its top past its end.
  const yAt = (x: number) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (bezier(curve, mid)[0] < x) lo = mid;
      else hi = mid;
    }
    return x >= curve[3][0] ? curve[3][1] + inset : bezier(curve, lo)[1] + inset;
  };
  let d = "";
  for (let i = 0; i < 3; i++) {
    const a = edges[i]! + (i ? gap / 2 : 0);
    const b = edges[i + 1]! - gap / 2;
    const sillA = sill - 0.02 * D * i;
    const sillB = sill - 0.02 * D * (i + 0.8);
    const top: Point[] = [];
    for (let k = 0; k <= 6; k++) {
      const x = a + ((b - a) * k) / 6;
      top.push([x, yAt(x)]);
    }
    d += poly(i === 0 ? [...top, [b, sillB], [a + 0.01 * D, sillA]] : [[a, sillA], ...top, [b, sillB]]);
  }
  return d;
}

type Add = (kind: SidePart["kind"], d: string) => void;
type Fin = (points: [number, number][]) => void;

/** Jets and twin turboprops: a long fuselage, a fin, wings, and engines on the wings or the tail. */
function airliner(shape: Shape, L: number, D: number, px: number, add: Add, fin: Fin) {
  const jet = shape.power === "jet";
  const nl = Math.min(1.9 * D, 0.2 * L); // nose
  const tl = Math.min(2.6 * D, 0.3 * L); // tail cone
  const top = -D / 2;
  const bottom = D / 2;
  const finH = D * (shape.tail === "t" ? 1.2 : jet ? 1.45 : 1.4);
  const rearEngines = shape.engines === "tail2" || shape.engines === "tail3";
  const highWing = shape.wing === "high";
  const wingX = L * (rearEngines ? 0.42 : 0.37);
  const chord = L * (jet ? 0.15 : 0.1);
  const wingTipBack = jet ? 0.12 * L : 0.02 * L;

  // The far wing and far engines first: behind the fuselage.
  const farEngine = (x: number, y: number, len: number, h: number) => add("far", rect(x, y, len, h, h * 0.45));
  const nacelle = (x: number, y: number, len: number, h: number) => add("engine", rect(x, y, len, h, h * 0.45));
  const prop = (x: number, cy: number, r: number) => {
    add("line", line(x, cy - r, x, cy + r));
    add("engine", ellipse(x + 0.12 * D, cy, 0.14 * D, 0.14 * D));
  };

  if (shape.engines === "wing4" || shape.engines === "prop4") {
    // The outer engines on the near wing, drawn behind the inner ones: further back, a little higher.
    const ox = wingX + 0.11 * L;
    if (shape.engines === "wing4") farEngine(ox - 0.2 * D, highWing ? -0.95 * D : 0.28 * D, 1.05 * D, 0.5 * D);
    else farEngine(ox - 0.3 * D, -0.78 * D, 0.95 * D, 0.36 * D);
  }

  // Fin, then fuselage over its root.
  // With an engine in it (DC-10, MD-11), the fin stands on the engine.
  const finEngine = shape.engines === "wingTail";
  const finRootFront = finEngine ? L - tl + 0.55 * D : L - tl - 0.35 * D;
  fin([
    [finRootFront, finEngine ? top - 0.5 * D : top + 0.05 * D],
    [L - 1.15 * D, top - finH],
    [L - 0.15 * D, top - finH],
    [L - 0.02 * D, -0.3 * D],
    // Under the engine, a fairing down to the fuselage.
    ...(finEngine ? ([[L - tl + 0.95 * D, top + 0.05 * D]] as [number, number][]) : []),
  ]);
  // An engine in the fin (DC-10, MD-11), or a third on top at the back (Falcon 7X).
  if (finEngine) nacelle(L - tl - 0.45 * D, top - 0.56 * D, 1.5 * D, 0.58 * D);
  if (shape.engines === "tail3") nacelle(L - tl - 0.7 * D, top - 0.35 * D, 1.0 * D, 0.38 * D);

  // Fuselage: nose, cabin, and the tail cone sweeping up.
  add(
    "body",
    `M${f(nl)},${f(top)}L${f(L - tl)},${f(top)}L${f(L)},${f(-0.34 * D)}L${f(L)},${f(-0.14 * D)}L${f(L - tl)},${f(bottom)}L${f(nl * 0.9)},${f(bottom)}` +
      `C${f(nl * 0.35)},${f(bottom)} ${f(0)},${f(0.32 * D)} ${f(0)},${f(0.08 * D)}C${f(0)},${f(-0.22 * D)} ${f(nl * 0.4)},${f(top)} ${f(nl)},${f(top)}Z`,
  );
  // An upper deck that stops part-way: the 747's hump.
  if (shape.upper && shape.upper < 1) {
    const end = L * shape.upper;
    const hy = top - 0.3 * D;
    add(
      "body",
      `M${f(nl * 0.55)},${f(top + 0.12 * D)}C${f(nl * 0.75)},${f(hy)} ${f(nl * 1.1)},${f(hy)} ${f(nl * 1.45)},${f(hy)}L${f(end)},${f(hy)}` +
        `C${f(end + 0.03 * L)},${f(hy)} ${f(end + 0.05 * L)},${f(top)} ${f(end + 0.08 * L)},${f(top)}`,
    );
    add("window", windows(nl * 1.45, end - 0.5, top - 0.14 * D, Math.max(0.1 * D * 0.4, px * 0.9), Math.max(1.0, px * 4)));
  }
  // Cockpit windows, under the nose's upper curve (on a 747, the hump's), as on an airliner seen from the side: a raked
  // windscreen whose front edge follows the curve down to the sill, then two side windows, each a little shorter.
  const hump = shape.upper && shape.upper < 1;
  const curve: Bezier = hump
    ? [
        [nl * 0.55, top + 0.12 * D],
        [nl * 0.75, top - 0.3 * D],
        [nl * 1.1, top - 0.3 * D],
        [nl * 1.45, top - 0.3 * D],
      ]
    : [
        [0, 0.08 * D],
        [0, -0.22 * D],
        [nl * 0.4, top],
        [nl, top],
      ];
  add("window", cockpit(curve, hump ? top - 0.06 * D : -0.17 * D, 0.08 * D, hump ? nl * 1.12 : nl * 0.86, D));
  // Cabin windows: one row, two for a full upper deck.
  const winR = Math.max(0.045 * D, px * 0.9);
  const pitch = Math.max(D < 3 ? 1.0 : 0.53, px * 4);
  if (shape.upper === 1) {
    add("window", windows(nl * 1.2, L - tl - 0.4 * D, -0.24 * D, winR * 0.7, pitch));
    add("window", windows(nl * 1.05, L - tl - 0.2 * D, 0.14 * D, winR * 0.7, pitch));
  } else {
    add("window", windows(nl * 1.15, L - tl - 0.2 * D, -0.12 * D, winR, pitch));
  }

  // Tailplane: on top of the fin, or low on the tail cone.
  if (shape.tail === "t")
    add(
      "body",
      poly([
        [L - 1.65 * D, top - finH + 0.02 * D],
        [L + 0.3 * D, top - finH - 0.06 * D],
        [L + 0.3 * D, top - finH + 0.06 * D],
        [L - 1.5 * D, top - finH + 0.1 * D],
      ]),
    );
  else
    add(
      "body",
      poly([
        [L - tl * 0.75, -0.16 * D],
        [L + 0.25 * D, -0.36 * D],
        [L + 0.3 * D, -0.26 * D],
        [L - tl * 0.55, -0.08 * D],
      ]),
    );

  // The near wing: at the bottom with dihedral, or on top.
  const wy = highWing ? top + 0.02 * D : bottom - 0.12 * D;
  const tipY = highWing ? top - 0.04 * D : bottom - 0.55 * D;
  add(
    "body",
    poly([
      [wingX, wy],
      [wingX + wingTipBack, tipY],
      [wingX + wingTipBack + chord * 0.35, tipY],
      [wingX + chord, wy + 0.06 * D],
    ]),
  );

  // Engines.
  switch (shape.engines) {
    case "wing2":
    case "wing4":
    case "wingTail": {
      if (shape.engines === "wing2" && shape.tail === "t" && D < 2.5) {
        // A small jet with engines over the wings (HondaJet): on pylons above.
        nacelle(wingX + 0.1 * chord, top - 0.45 * D, 1.4 * D, 0.38 * D);
        break;
      }
      const h = 0.5 * D;
      const x = wingX - (highWing ? 0.2 : 0.85) * D;
      const y = highWing ? top - 0.15 * D - h : bottom - 0.2 * D;
      add("line", line(x + 0.7 * D, highWing ? top : y + 0.02 * D, x + 0.95 * D, highWing ? y + h : wy + 0.02 * D));
      nacelle(x, y, 1.15 * D, h);
      add("line", line(x + 0.12 * D, y + h * 0.15, x + 0.12 * D, y + h * 0.85));
      break;
    }
    case "tail2":
    case "tail3":
      nacelle(L - tl - 1.0 * D, -0.42 * D, 1.15 * D, 0.42 * D);
      add("line", line(L - tl - 0.88 * D, -0.36 * D, L - tl - 0.88 * D, -0.06 * D));
      break;
    case "prop2":
    case "prop4": {
      const h = 0.36 * D;
      const x = wingX - 0.5 * D;
      const y = highWing ? top - 0.02 * D : bottom - 0.32 * D - h * 0.3;
      nacelle(x, y, 1.4 * D, h);
      prop(x - 0.08 * D, y + h / 2, Math.min(0.75 * D, 2.2));
      break;
    }
  }
  if (shape.fixedGear) gear(L, D, wingX + chord * 0.5, add);
}

/** Single-engined aircraft with a propeller at the nose: a cabin, a tapering tail, a fin. */
function lightAircraft(shape: Shape, L: number, D: number, px: number, add: Add, fin: Fin) {
  const top = -D / 2;
  const bottom = D / 2;
  const finH = D * 1.05;
  const tTail = shape.tail === "t";
  // Fin first, under the fuselage's outline.
  fin([
    [0.74 * L, -0.28 * D],
    [0.88 * L, top - finH * 0.75],
    [0.97 * L, top - finH * 0.75],
    [L, -0.22 * D],
  ]);
  add(
    "body",
    poly([
      [0.02 * L, -0.24 * D],
      [0.1 * L, -0.36 * D],
      [0.24 * L, -0.4 * D],
      [0.33 * L, top],
      [0.52 * L, top],
      [0.92 * L, -0.26 * D],
      [L, -0.24 * D],
      [L, -0.02 * D],
      [0.9 * L, 0.04 * D],
      [0.46 * L, bottom],
      [0.14 * L, 0.46 * D],
      [0.02 * L, 0.24 * D],
    ]),
  );
  // Windscreen and side windows.
  add(
    "window",
    poly([
      [0.245 * L, -0.38 * D],
      [0.32 * L, -0.47 * D],
      [0.33 * L, -0.12 * D],
      [0.27 * L, -0.12 * D],
    ]),
  );
  add("window", rect(0.355 * L, -0.4 * D, 0.13 * L, 0.26 * D, 0.06 * D));
  if (shape.power === "turboprop" && L > 10) add("window", windows(0.53 * L, 0.66 * L, -0.24 * D, Math.max(0.08 * D, px * 0.9), Math.max(0.9, px * 4)));
  // Tailplane.
  if (tTail)
    add(
      "body",
      poly([
        [0.84 * L, top - finH * 0.72],
        [1.02 * L, top - finH * 0.78],
        [1.02 * L, top - finH * 0.68],
        [0.86 * L, top - finH * 0.64],
      ]),
    );
  else
    add(
      "body",
      poly([
        [0.8 * L, -0.16 * D],
        [1.02 * L, -0.22 * D],
        [1.02 * L, -0.12 * D],
        [0.82 * L, -0.08 * D],
      ]),
    );
  // Wing: on top with a strut, or at the bottom.
  const wx = 0.27 * L;
  const chord = 0.2 * L;
  if (shape.wing === "high") {
    add(
      "body",
      poly([
        [wx, top + 0.02 * D],
        [wx + 0.02 * L, top - 0.08 * D],
        [wx + chord, top - 0.06 * D],
        [wx + chord, top + 0.06 * D],
      ]),
    );
    add("line", line(wx + chord * 0.6, top + 0.06 * D, wx + chord * 0.75, bottom - 0.1 * D));
  } else {
    add(
      "body",
      poly([
        [wx, bottom - 0.1 * D],
        [wx + 0.03 * L, bottom - 0.38 * D],
        [wx + chord * 0.95, bottom - 0.36 * D],
        [wx + chord, bottom - 0.04 * D],
      ]),
    );
  }
  // Propeller and spinner.
  add("engine", `M${f(0.02 * L)},${f(-0.16 * D)}C${f(-0.05 * L)},${f(-0.14 * D)} ${f(-0.05 * L)},${f(0.14 * D)} ${f(0.02 * L)},${f(0.16 * D)}Z`);
  const r = Math.min(0.68 * D, 1.3);
  add("line", line(-0.025 * L, -r, -0.025 * L, r));
  if (shape.fixedGear) gear(L, D, wx + chord * 0.55, add, 0.1 * L);
}

/** Wheels that stay down: a main wheel under the wing, and one at the nose. */
function gear(L: number, D: number, mainX: number, add: (kind: SidePart["kind"], d: string) => void, noseX = 0.12 * L) {
  const r = Math.min(0.2 * D, 0.4);
  const y = D / 2 + 0.55 * D;
  add("line", line(mainX - 0.05 * L, D / 2 - 0.05 * D, mainX, y - r));
  add("engine", ellipse(mainX, y, r, r));
  add("line", line(noseX, D / 2 - 0.15 * D, noseX, y - r * 0.8));
  add("engine", ellipse(noseX, y, r * 0.8, r * 0.8));
}

/** A helicopter: cabin, tail boom, fin, tail rotor, rotor and skids. */
function helicopter(L: number, D: number, add: Add, fin: Fin) {
  const top = -D / 2;
  // Tail boom and fin, behind the cabin.
  add(
    "body",
    poly([
      [0.42 * L, -0.28 * D],
      [0.92 * L, -0.12 * D],
      [0.92 * L, 0.02 * D],
      [0.42 * L, 0.18 * D],
    ]),
  );
  fin([
    [0.86 * L, -0.08 * D],
    [0.94 * L, -0.95 * D],
    [L, -0.95 * D],
    [0.98 * L, 0.05 * D],
  ]);
  add("engine", ellipse(0.93 * L, -0.5 * D, 0.3 * D, 0.3 * D));
  // Cabin.
  add(
    "body",
    `M${f(0.02 * L)},${f(0.12 * D)}C${f(0)},${f(-0.3 * D)} ${f(0.08 * L)},${f(top)} ${f(0.2 * L)},${f(top)}L${f(0.38 * L)},${f(top)}` +
      `C${f(0.46 * L)},${f(top)} ${f(0.5 * L)},${f(-0.2 * D)} ${f(0.5 * L)},${f(0.05 * D)}L${f(0.42 * L)},${f(0.45 * D)}L${f(0.1 * L)},${f(0.45 * D)}` +
      `C${f(0.05 * L)},${f(0.45 * D)} ${f(0.03 * L)},${f(0.35 * D)} ${f(0.02 * L)},${f(0.12 * D)}Z`,
  );
  add(
    "window",
    poly([
      [0.03 * L, 0.02 * D],
      [0.07 * L, -0.3 * D],
      [0.15 * L, -0.4 * D],
      [0.15 * L, 0.05 * D],
    ]),
  );
  add("window", rect(0.18 * L, -0.32 * D, 0.1 * L, 0.36 * D, 0.06 * D));
  // Engine cowling, mast and rotor.
  add("body", rect(0.2 * L, top - 0.16 * D, 0.22 * L, 0.2 * D, 0.06 * D));
  const mastX = 0.29 * L;
  const rotorY = top - 0.4 * D;
  add("line", line(mastX, top - 0.16 * D, mastX, rotorY));
  add("body", rect(mastX - 0.47 * L, rotorY - 0.04 * D, 0.94 * L, 0.08 * D, 0.04 * D));
  // Skids.
  const sy = 0.5 * D + 0.4 * D;
  add("line", `M${f(0.04 * L)},${f(sy - 0.12 * D)}Q${f(0.05 * L)},${f(sy)} ${f(0.1 * L)},${f(sy)}L${f(0.46 * L)},${f(sy)}`);
  add("line", line(0.14 * L, 0.42 * D, 0.13 * L, sy));
  add("line", line(0.38 * L, 0.42 * D, 0.39 * L, sy));
}

/** Which outline an aircraft gets on the map, seen from above, nose up. */
export type MarkerKind = "jet" | "prop" | "heli";

export function markerKind(shape: Shape): MarkerKind {
  if (shape.engines === "rotor") return "heli";
  return shape.power === "jet" ? "jet" : "prop";
}

/**
 * The outline seen from above, in a box from -1 to 1, nose at the top (y -1): swept wings for jets,
 * straight wings for propellers, a rotor disc for helicopters (drawn separately, ROTOR).
 */
export const MARKER_PATHS: Record<MarkerKind, string> = {
  jet:
    "M0,-1C0.08,-0.96 0.11,-0.84 0.11,-0.62L0.11,-0.22L0.95,0.2L0.95,0.33L0.11,0.12L0.08,0.62L0.38,0.82L0.38,0.94L0.05,0.88L0,0.98" +
    "L-0.05,0.88L-0.38,0.94L-0.38,0.82L-0.08,0.62L-0.11,0.12L-0.95,0.33L-0.95,0.2L-0.11,-0.22L-0.11,-0.62C-0.11,-0.84 -0.08,-0.96 0,-1Z",
  prop:
    "M0,-1C0.08,-0.97 0.11,-0.88 0.11,-0.7L0.11,-0.36L1,-0.3L1,-0.1L0.11,-0.12L0.07,0.66L0.38,0.72L0.38,0.88L0.04,0.9L0,0.96" +
    "L-0.04,0.9L-0.38,0.88L-0.38,0.72L-0.07,0.66L-0.11,-0.12L-1,-0.1L-1,-0.3L-0.11,-0.36L-0.11,-0.7C-0.11,-0.88 -0.08,-0.97 0,-1Z",
  heli:
    "M0,-0.55C0.2,-0.55 0.26,-0.38 0.26,-0.2C0.26,0.05 0.14,0.18 0.05,0.22L0.04,0.8L0.22,0.82L0.22,0.92L-0.22,0.92L-0.22,0.82" +
    "L-0.04,0.8L-0.05,0.22C-0.14,0.18 -0.26,0.05 -0.26,-0.2C-0.26,-0.38 -0.2,-0.55 0,-0.55Z",
};

/**
 * How long a marker is on screen, pixels, for an aircraft `length` metres long: an A380 about twice
 * a light aircraft, so the big ones stand out but the small ones are still easy to tap.
 */
export const markerSize = (length: number) => Math.round(Math.min(26, Math.max(13, 10 + length / 4.5)));
