/**
 * Fading fills: a fill that goes from its own colour to another (`fade`) in a straight line. The angle and the places it starts
 * and ends are CSS's: 0° goes up, 90° to the right, and 0% to 100% is just long enough for the shape's corners to have the
 * colours' own look. Boxes are drawn with CSS and freeform shapes with SVG, which measure differently: this makes them the same.
 * Pure. See DECISIONS.md (186).
 */
import type { Shape } from "./protocol.js";

/** The fields of a fill besides its colour and the name of that: they go together, in linked copies too. */
export const FILL_PARTS = ["fillOpacity", "fade", "fadeName", "fadeOpacity", "fadeAngle", "fadeFrom", "fadeTo"] as const;
export type FillPart = (typeof FILL_PARTS)[number];
/** What they are unless told otherwise; a fade goes down, from edge to edge. */
export const FILL_DEFAULTS = { fillOpacity: 1, fade: null, fadeName: null, fadeOpacity: 1, fadeAngle: 180, fadeFrom: 0, fadeTo: 100 } as const satisfies Record<
  FillPart,
  unknown
>;

/** The way a fade goes over a box: degrees, and where it starts and ends, in percent. */
export interface Way {
  angle: number;
  from: number;
  to: number;
}
type Fading = Pick<Shape, "type" | "closed" | "fill" | "fade" | "fillOpacity" | "fadeOpacity" | "fadeAngle" | "fadeFrom" | "fadeTo">;

/** Whether a shape of this type can fade: anything with an inside. */
export const canFade = ({ type, closed }: Pick<Shape, "type" | "closed">): boolean => type !== "line" && (type !== "path" || closed);
/** Whether its fill fades. */
export const fades = (shape: Fading): shape is Fading & { fill: string; fade: string } => shape.fill !== null && shape.fade !== null && canFade(shape);
export const wayOf = ({ fadeAngle, fadeFrom, fadeTo }: Pick<Shape, "fadeAngle" | "fadeFrom" | "fadeTo">): Way => ({
  angle: fadeAngle,
  from: fadeFrom,
  to: Math.max(fadeFrom, fadeTo),
});

const tenth = (n: number) => Math.round(n * 10) / 10 || 0;
const hundredth = (n: number) => Math.round(n * 100) / 100 || 0;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** How far 0% to 100% is over a box, as CSS has it. */
const lengthOver = (w: number, h: number, angle: number) => Math.abs(w * Math.sin(radians(angle))) + Math.abs(h * Math.cos(radians(angle)));

/** A fade as a CSS image, between colours written as CSS. */
export const fadeCss = (from: string, to: string, way: Way): string =>
  `linear-gradient(${tenth(way.angle)}deg, ${from} ${tenth(way.from)}%, ${to} ${tenth(way.to)}%)`;

/** Where a fade starts and ends in a box w by h, from its corner: for SVG. */
export function fadeLine(w: number, h: number, { angle, from, to }: Way): { x1: number; y1: number; x2: number; y2: number } {
  const [dx, dy, length] = [Math.sin(radians(angle)), -Math.cos(radians(angle)), lengthOver(w, h, angle)];
  const at = (percent: number) => (percent / 100 - 0.5) * length;
  return {
    x1: hundredth(w / 2 + dx * at(from)),
    y1: hundredth(h / 2 + dy * at(from)),
    x2: hundredth(w / 2 + dx * at(to)),
    y2: hundredth(h / 2 + dy * at(to)),
  };
}

/** The other way round: the fade over a box w by h that starts and ends at these points. */
export function wayThrough(w: number, h: number, x1: number, y1: number, x2: number, y2: number): Way {
  const angle = ((Math.atan2(x2 - x1, y1 - y2) * 180) / Math.PI + 360) % 360;
  const [dx, dy, length] = [Math.sin(radians(angle)), -Math.cos(radians(angle)), lengthOver(w, h, angle)];
  const at = (x: number, y: number) => (length > 0 ? tenth((((x - w / 2) * dx + (y - h / 2) * dy) / length + 0.5) * 100) : 0);
  return { angle: tenth(angle) % 360, from: at(x1, y1), to: at(x2, y2) };
}

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const isHex = (colour: string) => /^#[0-9a-f]{6}$/i.test(colour);

/** A colour part of the way between two, `t` from 0 to 1, as CSS mixes them: the less solid one counts for less. */
export function between(from: string, to: string, solidFrom: number, solidTo: number, t: number): { colour: string; solid: number } {
  const solid = solidFrom + (solidTo - solidFrom) * t;
  const [a, b] = [channels(from), channels(to)];
  const mixed = a.map((v, i) => (solid === 0 ? v : Math.round((v * solidFrom * (1 - t) + b[i]! * solidTo * t) / solid)));
  return { colour: `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`, solid: hundredth(solid) };
}

/** A fade's stops for SVG, which mixes colours without a thought for how solid they are: with more of them it looks as in CSS. */
export function fadeStops(from: string, to: string, solidFrom: number, solidTo: number): { at: number; colour: string; solid: number }[] {
  const ends = [
    { at: 0, colour: from, solid: solidFrom },
    { at: 1, colour: to, solid: solidTo },
  ];
  if (solidFrom === solidTo || from === to || !isHex(from) || !isHex(to)) return ends;
  const steps = Array.from({ length: 7 }, (_, i) => (i + 1) / 8);
  return [
    { ...ends[0]!, ...(solidFrom === 0 && { colour: to }) },
    ...steps.map((at) => ({ at, ...between(from, to, solidFrom, solidTo, at) })),
    { ...ends[1]!, ...(solidTo === 0 && { colour: from }) },
  ];
}

/** The same fade from its other end. */
export const turnedRound = ({ angle, from, to }: Way): Way => ({ angle: (angle + 180) % 360, from: tenth(100 - to), to: tenth(100 - from) });

/** Splits CSS at its outer commas. */
function parts(css: string): string[] {
  const out = [""];
  let depth = 0;
  for (const c of css) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((p) => p.trim());
}

const SIDES: Record<string, number> = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270 };

/** A CSS background that's one straight fade between two colours, over a box w by h: the colours as written, and its way. Null for any other. */
export function readFade(css: string, w: number, h: number): (Way & { colours: [string, string] }) | null {
  const list = parts(css);
  const inner = list.length === 1 ? /^linear-gradient\((.*)\)$/s.exec(list[0]!)?.[1] : undefined;
  if (inner === undefined) return null;
  const [first = "", ...rest] = parts(inner);
  let angle: number | undefined = 180;
  let stops = [first, ...rest];
  const degrees = /^(-?[\d.]+)deg$/.exec(first);
  if (degrees || first.startsWith("to ")) {
    stops = rest;
    // To a corner: so that the middle colour goes through the two others.
    const [, up, right] = /^to (top|bottom) (left|right)$/.exec(first) ?? [];
    if (degrees) angle = Number(degrees[1]);
    else angle = up ? (Math.atan2(right === "right" ? h : -h, up === "top" ? w : -w) * 180) / Math.PI : SIDES[first];
  }
  if (angle === undefined || stops.length !== 2) return null;
  const length = lengthOver(w, h, angle);
  const read = stops.map((stop, i) => {
    const [, colour = "", number, unit] = /^(.*?)(?:\s+(-?[\d.]+)(px|%))?$/s.exec(stop) ?? [];
    const at = number === undefined ? i * 100 : unit === "%" ? Number(number) : length > 0 ? (Number(number) / length) * 100 : 0;
    return { colour, at: tenth(at) };
  });
  const [a, b] = read as [(typeof read)[number], (typeof read)[number]];
  if (/\s(?!.*\))/.test(a.colour) || /\s(?!.*\))/.test(b.colour)) return null; // two places for one colour
  return { angle: tenth(((angle % 360) + 360) % 360), from: a.at, to: Math.max(a.at, b.at), colours: [a.colour, b.colour] };
}
