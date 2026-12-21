// How the 3D view's sky and light look for the sun's height (skyDome.ts draws it): blue by day,
// warm at sunrise and sunset, through twilight to a dark, starry night. Plain maths, no three.js.

/** A colour, each channel 0 to 1, in sRGB. */
export type Rgb = readonly [number, number, number];

export interface SkyLook {
  /** Straight up. */
  zenith: Rgb;
  /** At the horizon. */
  horizon: Rgb;
  /** Added round the sun, most near the horizon: sunrise's and sunset's warmth. */
  glow: Rgb;
  /** The sun's disc. */
  sun: Rgb;
  /** How bright the stars are, 0 (day) to 1 (full night). */
  stars: number;
  /** How much daylight there is, 0 (night) to 1 (full day): the sunlight's and the sky's light's strength. */
  day: number;
}

const hex = (h: number): Rgb => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

/** The sky at each of these sun heights (degrees), highest first; between them, mixed. */
const KEYS: readonly { at: number; zenith: Rgb; horizon: Rgb; glow: Rgb; sun: Rgb }[] = [
  { at: 25, zenith: hex(0x2f6fcf), horizon: hex(0xaed0ef), glow: hex(0x1a1408), sun: hex(0xfffbef) },
  { at: 8, zenith: hex(0x3a6dba), horizon: hex(0xcadcea), glow: hex(0x4a3014), sun: hex(0xfff2d0) },
  { at: 0, zenith: hex(0x2b4a86), horizon: hex(0xeea56a), glow: hex(0xa0501c), sun: hex(0xffb060) },
  { at: -6, zenith: hex(0x16224a), horizon: hex(0x6b4a6c), glow: hex(0x582a22), sun: hex(0xff7040) },
  { at: -12, zenith: hex(0x0a1230), horizon: hex(0x1d2648), glow: hex(0x140c18), sun: hex(0xff7040) },
  { at: -18, zenith: hex(0x04070f), horizon: hex(0x0c1326), glow: hex(0x000000), sun: hex(0xff7040) },
];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * The sky for a sun `elevation` degrees above the horizon (negative below). In the dark theme the
 * day's sky is a little deeper, so it doesn't glare beside the dark map.
 */
export function skyLook(elevation: number, dark = false): SkyLook {
  const i = KEYS.findIndex((k) => elevation >= k.at);
  let look: { zenith: Rgb; horizon: Rgb; glow: Rgb; sun: Rgb };
  if (i === 0) look = KEYS[0]!;
  else if (i === -1) look = KEYS.at(-1)!;
  else {
    const hi = KEYS[i - 1]!;
    const lo = KEYS[i]!;
    const t = (elevation - lo.at) / (hi.at - lo.at);
    look = { zenith: mix(lo.zenith, hi.zenith, t), horizon: mix(lo.horizon, hi.horizon, t), glow: mix(lo.glow, hi.glow, t), sun: mix(lo.sun, hi.sun, t) };
  }
  const day = smooth(-6, 10, elevation);
  const deepen = dark ? 1 - 0.3 * day : 1;
  return {
    zenith: mix([0, 0, 0], look.zenith, deepen),
    horizon: mix([0, 0, 0], look.horizon, deepen),
    glow: look.glow,
    sun: look.sun,
    stars: smooth(-3, -14, elevation),
    day,
  };
}
