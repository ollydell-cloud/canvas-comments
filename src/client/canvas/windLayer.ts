// The winds layer as both aircraft views draw it, the 3D view (flightScene.ts) and the map (MapWinds.tsx):
// its colours, how it fades out at the area's edge, and the streaks blowing across it. No three.js
// and no DOM here, so the map can use it without loading three.js, and it can be tested.
import { type WindGrid, type WindLevelData, sampleWind } from "../../shared/winds.js";
import { groundLatLon } from "./flight3d.js";

/**
 * The colours: one blue, from calm to WIND_TOP_KMH and faster, light to dark on the light theme
 * and dark to light on the dark one, so calm air sinks into the map; and calm more transparent than
 * fast (WIND_ALPHA), so the map shows through where nothing much is blowing. The key (WindsLegend)
 * draws the same stops.
 */
export const WIND_TOP_KMH = 200;
export const WIND_RAMP = {
  light: ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"],
  dark: ["#0e3d7e", "#1b64be", "#338ced", "#84b9f3", "#cce3fd"],
} as const;
export const WIND_ALPHA = { calm: 0.08, top: 0.5 };
/** The layer fades out between these shares of the area's radius, so a wide scene's slab doesn't reach past the horizon. */
export const WIND_EDGE = { in: 0.85, out: 1.05 };

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const RAMP_RGB = { light: WIND_RAMP.light.map(rgb), dark: WIND_RAMP.dark.map(rgb) };

/** A wind speed's colour (sRGB, 0 to 255) and opacity (0 to 1), before the edge's fade. */
export function windColor(speed: number, dark: boolean): { r: number; g: number; b: number; a: number } {
  const ramp = RAMP_RGB[dark ? "dark" : "light"];
  const share = Math.min(1, Math.max(0, speed / WIND_TOP_KMH));
  const at = share * (ramp.length - 1);
  const k = Math.min(ramp.length - 2, Math.floor(at));
  const t = at - k;
  const [a, b] = [ramp[k]!, ramp[k + 1]!];
  return {
    r: a[0] + (b[0] - a[0]) * t,
    g: a[1] + (b[1] - a[1]) * t,
    b: a[2] + (b[2] - a[2]) * t,
    a: WIND_ALPHA.calm + (WIND_ALPHA.top - WIND_ALPHA.calm) * share,
  };
}

/** How much of the layer shows `distanceKm` from the area's centre: all of it inside, none beyond WIND_EDGE.out. */
export const windEdge = (distanceKm: number, radiusKm: number): number =>
  Math.min(1, Math.max(0, (radiusKm * WIND_EDGE.out - distanceKm) / (radiusKm * (WIND_EDGE.out - WIND_EDGE.in))));

/** Streaks: how many, how long each lives (s), and how far a 100 km/h wind carries one in a second, in the area's radii. */
export const WIND_STREAKS = 1200;
export const STREAK_LIFE = { min: 1.5, max: 4 };
export const STREAK_PACE = 0.05;
/** A streak's tail is where its head was this long ago, s. */
export const STREAK_TAIL = 0.9;
/** Its brightest, halfway through its life. */
const STREAK_ALPHA = 0.85;

/** The area the layer covers: its centre and radius, km. */
export interface WindArea {
  lat: number;
  lon: number;
  radiusKm: number;
}

/**
 * Streaks blowing with the wind over an area, in km from its centre (x east, z south, as the 3D
 * scene's ground): each moves with the wind where it is, at STREAK_PACE, fading in and out over its
 * life, then starts again somewhere else in the circle, or when it blows out of it.
 * `x`, `z`, `vx` and `vz` (km a second, as drawn) and `alpha` are read after step().
 */
export class WindStreaks {
  readonly x = new Float32Array(WIND_STREAKS);
  readonly z = new Float32Array(WIND_STREAKS);
  readonly vx = new Float32Array(WIND_STREAKS);
  readonly vz = new Float32Array(WIND_STREAKS);
  readonly alpha = new Float32Array(WIND_STREAKS);
  private readonly age = new Float32Array(WIND_STREAKS);
  private readonly life = new Float32Array(WIND_STREAKS);

  constructor(
    readonly grid: WindGrid,
    readonly level: WindLevelData,
    readonly area: WindArea,
    private readonly random: () => number = Math.random,
  ) {
    // Started at random ages, so they don't all appear at once.
    for (let i = 0; i < WIND_STREAKS; i++) this.spawn(i, true);
    this.step(0);
  }

  private spawn(i: number, anyAge = false): void {
    const a = this.random() * Math.PI * 2;
    const d = Math.sqrt(this.random()) * this.area.radiusKm;
    this.x[i] = Math.cos(a) * d;
    this.z[i] = Math.sin(a) * d;
    this.life[i] = STREAK_LIFE.min + this.random() * (STREAK_LIFE.max - STREAK_LIFE.min);
    this.age[i] = anyAge ? this.random() * this.life[i]! : 0;
  }

  private windAt(i: number) {
    return sampleWind(this.grid, this.level, groundLatLon(this.area, this.x[i]!, this.z[i]!));
  }

  /** Moves every streak on by `dt` seconds (0 only lays them out). */
  step(dt: number): void {
    const r = this.area.radiusKm;
    const pace = (STREAK_PACE * r) / 100;
    for (let i = 0; i < WIND_STREAKS; i++) {
      this.age[i]! += dt;
      let wind = this.windAt(i);
      if (this.age[i]! > this.life[i]! || !wind || Math.hypot(this.x[i]!, this.z[i]!) > r * WIND_EDGE.out) {
        this.spawn(i);
        wind = this.windAt(i);
      } else {
        // East is +x, north is −z.
        this.x[i]! += wind.east * pace * dt;
        this.z[i]! -= wind.north * pace * dt;
      }
      this.vx[i] = (wind?.east ?? 0) * pace;
      this.vz[i] = -(wind?.north ?? 0) * pace;
      this.alpha[i] = wind ? STREAK_ALPHA * Math.sin((Math.PI * Math.min(this.age[i]!, this.life[i]!)) / this.life[i]!) : 0;
    }
  }
}
