/**
 * CSS colour filters (`filter: grayscale(1) invert(1)`), as a web page has on a logo to make it white, worked out by hand: a
 * browser's canvas can't be counted on to have them (Safari's hasn't). Blurs and shadows change no colours, and are left out. Pure.
 */

/** One filter: what red, green and blue become, each from [red, green, blue, what's added], and how much of the solidity is left. */
export interface ColourStep {
  rows: readonly [Row, Row, Row];
  solid: number;
}
type Row = readonly [number, number, number, number];

const PLAIN: ColourStep["rows"] = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
];
/** How bright red, green and blue look, as the filters have it. */
const [R, G, B] = [0.213, 0.715, 0.072];
const same = (by: number, plus = 0): ColourStep["rows"] => [
  [by, 0, 0, plus],
  [0, by, 0, plus],
  [0, 0, by, plus],
];
const saturate = (s: number): ColourStep["rows"] => [
  [R + (1 - R) * s, G - G * s, B - B * s, 0],
  [R - R * s, G + (1 - G) * s, B - B * s, 0],
  [R - R * s, G - G * s, B + (1 - B) * s, 0],
];
const sepia = (n: number): ColourStep["rows"] => {
  const to = [
    [0.393, 0.769, 0.189],
    [0.349, 0.686, 0.168],
    [0.272, 0.534, 0.131],
  ];
  return to.map((row, i) => [...row.map((v, j) => v * n + (i === j ? 1 - n : 0)), 0]) as unknown as ColourStep["rows"];
};
const turn = (degrees: number): ColourStep["rows"] => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [
    [R + c * (1 - R) - s * R, G - c * G - s * G, B - c * B + s * (1 - B), 0],
    [R - c * R + s * 0.143, G + c * (1 - G) + s * 0.14, B - c * B - s * 0.283, 0],
    [R - c * R - s * (1 - R), G - c * G + s * G, B + c * (1 - B) + s * B, 0],
  ];
};

const TURNS: Record<string, number> = { deg: 1, rad: 180 / Math.PI, turn: 360, grad: 0.9 };

/** What a filter does to colours, in order. Empty when it does nothing to them. */
export function readFilter(css: string): ColourStep[] {
  return [...css.matchAll(/([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g)].flatMap(([, name, inner]): ColourStep[] => {
    const [, number, unit] = /^\s*(-?[\d.]+(?:e-?\d+)?)?([a-z%]*)\s*$/.exec(inner!) ?? [];
    if (unit === undefined) return [];
    const n = number === undefined ? 1 : unit === "%" ? Number(number) / 100 : Number(number);
    const share = Math.min(1, n);
    const step = (rows: ColourStep["rows"], solid = 1) => [{ rows, solid }];
    if (name === "brightness") return n === 1 ? [] : step(same(n));
    if (name === "contrast") return n === 1 ? [] : step(same(n, 0.5 - n / 2));
    if (name === "saturate") return n === 1 ? [] : step(saturate(n));
    if (share === 0) return name === "opacity" ? step(PLAIN, 0) : [];
    if (name === "grayscale") return step(saturate(1 - share));
    if (name === "invert") return step(same(1 - 2 * share, share));
    if (name === "sepia") return step(sepia(share));
    if (name === "opacity") return share === 1 ? [] : step(PLAIN, share);
    if (name === "hue-rotate" && number !== undefined) return step(turn(n * (TURNS[unit] ?? 1)));
    return [];
  });
}

/** Changes pixels (red, green, blue and how solid, 0 to 255 each) as the filters do. */
export function filterPixels(pixels: Uint8ClampedArray, steps: readonly ColourStep[]): void {
  const keep = (n: number) => Math.min(1, Math.max(0, n));
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    let [r, g, b] = [pixels[i]! / 255, pixels[i + 1]! / 255, pixels[i + 2]! / 255];
    let solid = 1;
    for (const { rows, solid: by } of steps) {
      const [x, y, z] = rows;
      [r, g, b] = [keep(x[0] * r + x[1] * g + x[2] * b + x[3]), keep(y[0] * r + y[1] * g + y[2] * b + y[3]), keep(z[0] * r + z[1] * g + z[2] * b + z[3])];
      solid *= by;
    }
    pixels[i] = r * 255;
    pixels[i + 1] = g * 255;
    pixels[i + 2] = b * 255;
    pixels[i + 3] = pixels[i + 3]! * solid;
  }
}
