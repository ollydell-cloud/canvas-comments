// The weather layers as both aircraft views draw them, the 3D view (flightScene.ts) and the map
// (MapWeather.tsx): which layers there are, their colours, how they fade out at the area's edge,
// pressure's isobars, and the streaks blowing with the wind. No three.js and no DOM here, so the map
// can use it without loading three.js, and it can be tested. See DECISIONS.md, 113 and 114.
import {
  PRECIPITATION_FIELD,
  PRESSURE_FIELD,
  type WeatherGrid,
  type WeatherSet,
  WEATHER_LEVELS,
  levelOf,
  sampleField,
  sampleWind,
  sampleWindAt,
  cloudField,
  standardTemperature,
  temperatureField,
  windShear,
} from "../../shared/weather.js";
import { groundLatLon } from "./flight3d.js";

export type LayerId = "winds" | "turbulence" | "temperature" | "clouds" | "precipitation" | "pressure";

export interface LayerInfo {
  id: LayerId;
  name: string;
  /** One line about it, in the Layers menu. */
  about: string;
  /** What it's drawn from (GET /api/weather's `set`). */
  set: WeatherSet;
  /** At a flight level the viewer chooses; else at the surface. */
  byLevel: boolean;
}

/** The layers, one shown at a time, in the Layers menu's order. */
export const LAYERS: readonly LayerInfo[] = [
  { id: "winds", name: "Winds", about: "Speed and direction at a flight level", set: "winds", byLevel: true },
  { id: "turbulence", name: "Turbulence", about: "Likely at a flight level, from wind shear: an estimate", set: "winds", byLevel: true },
  { id: "temperature", name: "Temperature", about: "At a flight level: warmer or colder than usual there", set: "air", byLevel: true },
  { id: "clouds", name: "Clouds", about: "How much of the sky is cloud at a flight level", set: "air", byLevel: true },
  { id: "precipitation", name: "Precipitation", about: "Rain and snow in the last hour", set: "surface", byLevel: false },
  { id: "pressure", name: "Pressure", about: "At sea level, with isobars", set: "surface", byLevel: false },
];

export const layerInfo = (id: LayerId): LayerInfo => LAYERS.find((l) => l.id === id)!;

/**
 * Each layer's colours, light theme and dark: winds one blue, from calm to fast; precipitation one
 * aqua, from a drizzle to a downpour; clouds grey, from a few to overcast; temperature and pressure blue to red through grey, colder
 * or lower than the middle to warmer or higher. The dark theme has its own steps, its strongest
 * the lightest. The middle of a diverging scale is grey, not a hue, so "usual" reads as nothing much.
 */
const RAMPS: Record<"winds" | "turbulence" | "clouds" | "precipitation" | "diverging", { light: readonly string[]; dark: readonly string[] }> = {
  winds: {
    light: ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"],
    dark: ["#0e3d7e", "#1b64be", "#338ced", "#84b9f3", "#cce3fd"],
  },
  // Orange, light to dark (dark to light on the dark theme), from light turbulence to severe.
  turbulence: {
    light: ["#f9c98a", "#f4a347", "#e07b14", "#b05410", "#743108"],
    dark: ["#8a3d0c", "#c25e12", "#e8851c", "#f6a54d", "#fcd49a"],
  },
  // Grey, as clouds look: darker on the light theme, lighter (whiter) on the dark.
  clouds: {
    light: ["#c4c4c4", "#a3a3a3", "#808080", "#5e5e5e", "#3d3d3d"],
    dark: ["#3d3d3d", "#5c5c5c", "#858585", "#b5b5b5", "#e8e8e8"],
  },
  precipitation: {
    light: ["#c7f0e5", "#7fdcc3", "#00b894", "#00866b", "#00594a"],
    dark: ["#00594a", "#00866b", "#00a888", "#5fd3b5", "#b8f0e1"],
  },
  diverging: {
    light: ["#1757ac", "#519ced", "#b6d5f8", "#efefef", "#f8c4c4", "#ef7373", "#c42e2f"],
    dark: ["#84b9f3", "#2370cd", "#1a3f6e", "#383838", "#6e2223", "#d63e3f", "#f59b9b"],
  },
};

const rampOf = (layer: LayerId) => RAMPS[layer === "temperature" || layer === "pressure" ? "diverging" : layer];

/** The fastest wind the winds' colours tell apart, km/h; faster is the same. */
export const WIND_TOP_KMH = 200;
/** How far either side of usual a temperature's colours reach, °C, and a pressure's from the standard 1013 hPa. */
export const TEMPERATURE_SPREAD = 20;
export const PRESSURE_MIDDLE = 1013;
export const PRESSURE_SPREAD = 32;
/** Precipitation below this is dry (nothing drawn); at and above the top, the darkest. mm/h. */
export const PRECIPITATION_MIN = 0.1;
export const PRECIPITATION_TOP = 10;
/**
 * Wind shear (kt per 1,000 ft) for light, moderate and severe turbulence, by the usual rule of thumb
 * for clear air; under light (TURBULENCE_MIN) the air is smooth and nothing is drawn.
 */
export const TURBULENCE = { light: 4, moderate: 6, severe: 9 };
export const TURBULENCE_MIN = TURBULENCE.light;
/** Cloud cover below this is clear sky (nothing drawn), %. */
export const CLOUD_MIN = 10;
/** The gap between isobars, hPa. */
export const ISOBAR_STEP = 4;

/**
 * How a layer's haze through every height builds up in the 3D view (hazeColor()): `alpha`, how opaque
 * the air is at the strong end of its colours, looking through `depth` of the haze's slabs of it (fewer
 * for what lies in thin layers), and `from`, how strong it must be to show at all, so what's calm,
 * clear or usual stays see-through.
 */
export const HAZE: Partial<Record<LayerId, { alpha: number; from: number; depth: number }>> = {
  winds: { alpha: 0.9, from: 0.2, depth: 9 },
  turbulence: { alpha: 0.75, from: -0.3, depth: 3 },
  temperature: { alpha: 0.85, from: 0.12, depth: 7 },
  clouds: { alpha: 0.7, from: -0.05, depth: 4 },
};

/**
 * What shows the heights in a layer's haze, as the streaks do in the winds': marks scattered through the
 * air (scatterMotes()), at most `count`, `px` CSS pixels across and `alpha` opaque, `soft` ones fading
 * from their middle. Clouds are puffs; turbulence and temperature specks.
 */
export const MOTES: Partial<Record<LayerId, { count: number; px: number; alpha: number; soft: boolean }>> = {
  turbulence: { count: 1800, px: 3.5, alpha: 0.85, soft: false },
  temperature: { count: 2600, px: 3.5, alpha: 0.8, soft: false },
  clouds: { count: 1500, px: 26, alpha: 0.32, soft: true },
};

/** Tries at placing each mote: where a layer is mostly clear, fewer than `count` are found. */
const MOTE_TRIES = 6;

/** Marks in a layer's air: where each is (km from the centre, and metres up) and its colour (0 to 255) and opacity. */
export interface Mote {
  x: number;
  z: number;
  altitude: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * A layer's motes over an area, at every height between the levels, more of them where it's stronger
 * and none where it's clear. The same each time for the same weather, so a refresh doesn't shuffle them.
 */
export function scatterMotes(grid: WeatherGrid, layer: LayerId, area: LayerArea, dark: boolean): Mote[] {
  const look = MOTES[layer];
  if (!look) return [];
  const [low, high] = [WEATHER_LEVELS[0]!.altitudeM, WEATHER_LEVELS.at(-1)!.altitudeM];
  const motes: Mote[] = [];
  // A small generator of its own (mulberry32), from a fixed seed.
  let seed = 1;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let n = 0; n < look.count * MOTE_TRIES && motes.length < look.count; n++) {
    const angle = random() * Math.PI * 2;
    const d = Math.sqrt(random()) * area.radiusKm;
    const altitude = low + random() * (high - low);
    const chance = random();
    const [x, z] = [Math.cos(angle) * d, Math.sin(angle) * d];
    const value = layerValueAt(grid, layer, altitude, groundLatLon(area, x, z));
    if (value === null) continue;
    const { a, ...color } = hazeColor(layer, value, altitude, dark);
    if (chance >= a) continue;
    motes.push({ x, z, altitude, ...color, a: look.alpha * layerEdge(d, area.radiusKm) });
  }
  return motes;
}

/** How opaque the colours are: faint for calm, dry or usual, so the map shows through, strongest at the ends. */
const ALPHA = { faint: 0.08, strong: 0.5, wetMin: 0.3, cloudMin: 0.2, cloudMax: 0.6, bumpyMin: 0.15, bumpyMax: 0.55 };

/** A level's height, metres. */
const heightOf = (hPa: number) => levelOf(hPa)?.altitudeM ?? 0;

/** Where a value at a level falls on its layer's colours, 0 to 1, or null when nothing is drawn (dry). */
export const layerShare = (layer: LayerId, value: number, hPa: number): number | null => layerShareAt(layer, value, heightOf(hPa));

/** The same at any height, `altitudeM`: only a temperature's colour depends on it, by what's usual there. */
export function layerShareAt(layer: LayerId, value: number, altitudeM: number): number | null {
  switch (layer) {
    case "winds":
      return Math.min(1, Math.max(0, value / WIND_TOP_KMH));
    case "turbulence":
      return value < TURBULENCE_MIN ? null : Math.min(1, (value - TURBULENCE_MIN) / (TURBULENCE.severe - TURBULENCE_MIN));
    case "clouds":
      return value < CLOUD_MIN ? null : Math.min(1, (value - CLOUD_MIN) / (100 - CLOUD_MIN));
    case "precipitation":
      // A log scale: a drizzle and a downpour are both worth seeing.
      return value < PRECIPITATION_MIN ? null : Math.min(1, Math.log(value / PRECIPITATION_MIN) / Math.log(PRECIPITATION_TOP / PRECIPITATION_MIN));
    case "temperature": {
      const usual = standardTemperature(altitudeM);
      return Math.min(1, Math.max(0, 0.5 + (value - usual) / (2 * TEMPERATURE_SPREAD)));
    }
    case "pressure":
      return Math.min(1, Math.max(0, 0.5 + (value - PRESSURE_MIDDLE) / (2 * PRESSURE_SPREAD)));
  }
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const RGB = new Map<readonly string[], [number, number, number][]>();
const rgbOf = (stops: readonly string[]) => {
  let r = RGB.get(stops);
  if (!r) RGB.set(stops, (r = stops.map(rgb)));
  return r;
};

/** A value's colour on its layer (sRGB, 0 to 255) and opacity (0 to 1), before the edge's fade; null where nothing is drawn. */
export function layerColor(layer: LayerId, value: number, hPa: number, dark: boolean): { r: number; g: number; b: number; a: number } | null {
  const share = layerShare(layer, value, hPa);
  if (share === null) return null;
  const strength = strengthOf(layer, share);
  const alpha =
    layer === "precipitation"
      ? ALPHA.wetMin + (ALPHA.strong - ALPHA.wetMin) * strength
      : layer === "clouds"
        ? ALPHA.cloudMin + (ALPHA.cloudMax - ALPHA.cloudMin) * strength
        : layer === "turbulence"
          ? ALPHA.bumpyMin + (ALPHA.bumpyMax - ALPHA.bumpyMin) * strength
          : ALPHA.faint + (ALPHA.strong - ALPHA.faint) * strength;
  return { ...shareColor(layer, share, dark), a: alpha };
}

/** How strong a share of a layer's colours is: sequential layers grow stronger along their scale, diverging ones away from the middle. */
const strengthOf = (layer: LayerId, share: number) => (layer === "temperature" || layer === "pressure" ? Math.abs(share - 0.5) * 2 : share);

/**
 * A value's colour in its layer's haze at a height, and how opaque HAZE's `depth` of slabs of it
 * would be together. Clear air has the scale's first colour, at
 * no opacity, so the haze fades out in its own colour.
 */
export function hazeColor(layer: LayerId, value: number, altitudeM: number, dark: boolean): { r: number; g: number; b: number; a: number } {
  const haze = HAZE[layer];
  const share = layerShareAt(layer, value, altitudeM);
  const a = share === null || !haze ? 0 : haze.alpha * Math.max(0, (strengthOf(layer, share) - haze.from) / (1 - haze.from));
  return { ...shareColor(layer, share ?? 0, dark), a };
}

/** The colour at a share of a layer's scale. */
function shareColor(layer: LayerId, share: number, dark: boolean): { r: number; g: number; b: number } {
  const ramp = rgbOf(rampOf(layer)[dark ? "dark" : "light"]);
  const at = share * (ramp.length - 1);
  const k = Math.min(ramp.length - 2, Math.floor(at));
  const t = at - k;
  const [a, b] = [ramp[k]!, ramp[k + 1]!];
  return { r: a[0] + (b[0] - a[0]) * t, g: a[1] + (b[1] - a[1]) * t, b: a[2] + (b[2] - a[2]) * t };
}

/** A layer's colours as a CSS gradient, left to right, for its key. */
export const layerGradient = (layer: LayerId, dark: boolean): string => `linear-gradient(to right, ${rampOf(layer)[dark ? "dark" : "light"].join(", ")})`;

/** A layer's key: what its colours stand for, as labels placed along the gradient (`at`, 0 to 1), and a line about it. `hPa` null is every height at once. */
export function layerKey(layer: LayerId, hPa: number | null): { ticks: { at: number; label: string }[]; note: string | null } {
  const signed = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(Math.round(v))}`;
  switch (layer) {
    case "winds":
      return {
        ticks: [
          { at: 0, label: "0" },
          { at: 0.5, label: `${WIND_TOP_KMH / 2}` },
          { at: 1, label: `${WIND_TOP_KMH}+ km/h` },
        ],
        note: null,
      };
    case "temperature": {
      // What's usual differs at every height, so together they're told apart by how far from it they are.
      if (hPa === null)
        return {
          ticks: [
            { at: 0, label: `−${TEMPERATURE_SPREAD}` },
            { at: 0.5, label: "Usual" },
            { at: 1, label: `+${TEMPERATURE_SPREAD} °C` },
          ],
          note: "Against what's usual at each height",
        };
      const usual = standardTemperature(heightOf(hPa));
      return {
        ticks: [
          { at: 0, label: signed(usual - TEMPERATURE_SPREAD) },
          { at: 0.5, label: signed(usual) },
          { at: 1, label: `${signed(usual + TEMPERATURE_SPREAD)} °C` },
        ],
        note: "Grey: usual for this height",
      };
    }
    case "turbulence": {
      const at = (v: number) => layerShareAt("turbulence", v, 0)!;
      return {
        ticks: [
          { at: at(TURBULENCE.light), label: "Light" },
          { at: at(TURBULENCE.moderate), label: "Moderate" },
          { at: 1, label: "Severe" },
        ],
        note: "Estimated from wind shear, not reports",
      };
    }
    case "clouds":
      return {
        ticks: [
          { at: 0, label: `${CLOUD_MIN}` },
          { at: (50 - CLOUD_MIN) / (100 - CLOUD_MIN), label: "50" },
          { at: 1, label: "100%" },
        ],
        note: "Share of the sky; under 10% is clear",
      };
    case "precipitation": {
      const at = (v: number) => layerShare("precipitation", v, 0)!;
      return {
        ticks: [
          { at: 0, label: "0.1" },
          { at: at(1), label: "1" },
          { at: 1, label: `${PRECIPITATION_TOP}+ mm/h` },
        ],
        note: "In the last hour, at the surface",
      };
    }
    case "pressure":
      return {
        ticks: [
          { at: 0, label: `${PRESSURE_MIDDLE - PRESSURE_SPREAD}` },
          { at: 0.5, label: `${PRESSURE_MIDDLE}` },
          { at: 1, label: `${PRESSURE_MIDDLE + PRESSURE_SPREAD} hPa` },
        ],
        note: `At sea level · lines every ${ISOBAR_STEP} hPa`,
      };
  }
}

/** A layer's value at `p`: the wind's speed, the wind shear, the temperature, the cloud cover, the precipitation or the pressure; null outside the grid. */
export function layerValue(grid: WeatherGrid, layer: LayerId, hPa: number, p: { lat: number; lon: number }): number | null {
  switch (layer) {
    case "winds": {
      const wind = sampleWind(grid, hPa, p);
      return wind && Math.hypot(wind.east, wind.north);
    }
    case "turbulence":
      return windShear(grid, hPa, p);
    case "temperature":
      return sampleField(grid, temperatureField(hPa), p);
    case "clouds":
      return sampleField(grid, cloudField(hPa), p);
    case "precipitation":
      return sampleField(grid, PRECIPITATION_FIELD, p);
    case "pressure":
      return sampleField(grid, PRESSURE_FIELD, p);
  }
}

/**
 * A layer's value at `p` at any height between the levels: the wind's as sampleWindAt() has it, the
 * others' between the values at the levels above and below. Null outside the grid.
 */
export function layerValueAt(grid: WeatherGrid, layer: LayerId, altitudeM: number, p: { lat: number; lon: number }): number | null {
  if (layer === "winds") {
    const wind = sampleWindAt(grid, altitudeM, p);
    return wind && Math.hypot(wind.east, wind.north);
  }
  const found = WEATHER_LEVELS.findIndex((l) => l.altitudeM >= altitudeM);
  const above = found < 0 ? WEATHER_LEVELS.length - 1 : found;
  const [low, high] = [WEATHER_LEVELS[Math.max(0, above - 1)]!, WEATHER_LEVELS[above]!];
  const a = layerValue(grid, layer, low.hPa, p);
  const b = layerValue(grid, layer, high.hPa, p);
  if (a === null || b === null) return null;
  const t = low === high ? 0 : Math.min(1, (altitudeM - low.altitudeM) / (high.altitudeM - low.altitudeM));
  return a + (b - a) * t;
}

/** The layer fades out between these shares of the area's radius, so a wide scene's slab doesn't reach past the horizon. */
export const EDGE = { in: 0.85, out: 1.05 };

/** How much of the layer shows `distanceKm` from the area's centre: all of it inside, none beyond EDGE.out. */
export const layerEdge = (distanceKm: number, radiusKm: number): number =>
  Math.min(1, Math.max(0, (radiusKm * EDGE.out - distanceKm) / (radiusKm * (EDGE.out - EDGE.in))));

/** A line between two points of a grid of values, in its columns and rows, on the isobar `level`. */
export interface ContourSegment {
  level: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Lines along `step`s of a field sampled on a grid (`values`, `cols` × `rows`, row by row; NaN where
 * there's none), by marching squares: each square of four values that a level passes between gets a
 * line across it, its ends where the level falls along its sides. A square with a NaN gets none.
 */
export function contours(values: ArrayLike<number>, cols: number, rows: number, step: number): ContourSegment[] {
  const segments: ContourSegment[] = [];
  for (let y = 0; y < rows - 1; y++)
    for (let x = 0; x < cols - 1; x++) {
      const a = values[y * cols + x]!;
      const b = values[y * cols + x + 1]!;
      const c = values[(y + 1) * cols + x + 1]!;
      const d = values[(y + 1) * cols + x]!;
      if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d)) continue;
      const low = Math.min(a, b, c, d);
      const high = Math.max(a, b, c, d);
      for (let level = Math.ceil(low / step) * step; level <= high; level += step) {
        // Where the level crosses each side: top (a–b), right (b–c), bottom (d–c), left (a–d).
        const cross: [number, number][] = [];
        // A corner is above the level when it's at it or over it; a side crosses it between one above and one not.
        const edge = (v1: number, v2: number, x1: number, y1: number, x2: number, y2: number) => {
          if (v1 >= level === v2 >= level) return;
          const t = (level - v1) / (v2 - v1);
          cross.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
        };
        edge(a, b, x, y, x + 1, y);
        edge(b, c, x + 1, y, x + 1, y + 1);
        edge(d, c, x, y + 1, x + 1, y + 1);
        edge(a, d, x, y, x, y + 1);
        // Two crossings: one line; four (a saddle): two, pairing neighbours.
        for (let i = 0; i + 1 < cross.length; i += 2) segments.push({ level, x1: cross[i]![0], y1: cross[i]![1], x2: cross[i + 1]![0], y2: cross[i + 1]![1] });
      }
    }
  return segments;
}

/** Streaks: how many, how long each lives (s), and how far a 100 km/h wind carries one in a second, in the area's radii. */
export const STREAKS = 1200;
/** How many when they fill every height at once (the 3D view's **All heights**): more, as they're spread through a volume. */
export const VOLUME_STREAKS = 2400;
export const STREAK_LIFE = { min: 1.5, max: 4 };
export const STREAK_PACE = 0.05;
/** A streak's tail is where its head was this long ago, s. */
export const STREAK_TAIL = 0.9;
/** Its brightest, halfway through its life. */
const STREAK_ALPHA = 0.85;

/** The area a layer covers: its centre and radius, km. */
export interface LayerArea {
  lat: number;
  lon: number;
  radiusKm: number;
}

/**
 * Streaks blowing with the wind at a level over an area, in km from its centre (x east, z south, as
 * the 3D scene's ground): each moves with the wind where it is, at STREAK_PACE, fading in and out
 * over its life, then starts again somewhere else in the circle, or when it blows out of it.
 * `x`, `z`, `vx` and `vz` (km a second, as drawn), `speed` (the wind's, km/h) and `alpha` are read
 * after step(). With `hPa` null, they fill the air from the lowest level to the highest, each at its
 * own height (`altitude`, metres) and blown by the wind there (sampleWindAt()).
 */
export class WindStreaks {
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly altitude: Float32Array;
  readonly vx: Float32Array;
  readonly vz: Float32Array;
  readonly speed: Float32Array;
  readonly alpha: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;

  constructor(
    readonly grid: WeatherGrid,
    readonly hPa: number | null,
    readonly area: LayerArea,
    private readonly random: () => number = Math.random,
  ) {
    const n = (this.count = hPa === null ? VOLUME_STREAKS : STREAKS);
    [this.x, this.z, this.altitude, this.vx, this.vz] = [
      new Float32Array(n),
      new Float32Array(n),
      new Float32Array(n),
      new Float32Array(n),
      new Float32Array(n),
    ];
    [this.speed, this.alpha, this.age, this.life] = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    // Started at random ages, so they don't all appear at once.
    for (let i = 0; i < n; i++) this.spawn(i, true);
    this.step(0);
  }

  private spawn(i: number, anyAge = false): void {
    const a = this.random() * Math.PI * 2;
    const d = Math.sqrt(this.random()) * this.area.radiusKm;
    this.x[i] = Math.cos(a) * d;
    this.z[i] = Math.sin(a) * d;
    if (this.hPa === null) {
      const [low, high] = [WEATHER_LEVELS[0]!.altitudeM, WEATHER_LEVELS.at(-1)!.altitudeM];
      this.altitude[i] = low + this.random() * (high - low);
    } else this.altitude[i] = levelOf(this.hPa)?.altitudeM ?? 0;
    this.life[i] = STREAK_LIFE.min + this.random() * (STREAK_LIFE.max - STREAK_LIFE.min);
    this.age[i] = anyAge ? this.random() * this.life[i]! : 0;
  }

  private windAt(i: number) {
    const p = groundLatLon(this.area, this.x[i]!, this.z[i]!);
    return this.hPa === null ? sampleWindAt(this.grid, this.altitude[i]!, p) : sampleWind(this.grid, this.hPa, p);
  }

  /** Moves every streak on by `dt` seconds (0 only lays them out). */
  step(dt: number): void {
    const r = this.area.radiusKm;
    const pace = (STREAK_PACE * r) / 100;
    for (let i = 0; i < this.count; i++) {
      this.age[i]! += dt;
      let wind = this.windAt(i);
      if (this.age[i]! > this.life[i]! || !wind || Math.hypot(this.x[i]!, this.z[i]!) > r * EDGE.out) {
        this.spawn(i);
        wind = this.windAt(i);
      } else {
        // East is +x, north is −z.
        this.x[i]! += wind.east * pace * dt;
        this.z[i]! -= wind.north * pace * dt;
      }
      this.vx[i] = (wind?.east ?? 0) * pace;
      this.vz[i] = -(wind?.north ?? 0) * pace;
      this.speed[i] = wind ? Math.hypot(wind.east, wind.north) : 0;
      this.alpha[i] = wind ? STREAK_ALPHA * Math.sin((Math.PI * Math.min(this.age[i]!, this.life[i]!)) / this.life[i]!) : 0;
    }
  }
}
