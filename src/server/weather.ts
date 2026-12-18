import { GRID_SIDE, SET_VARIABLES, type GridBounds, type WeatherGrid, type WeatherSet, gridBounds, gridPoints, simulatedWeather } from "../shared/weather.js";
import { boundedBody } from "./feeds/poll.js";

/**
 * Weather for aircraft maps and 3D views (GET /api/weather): a grid of GRID_SIDE × GRID_SIDE points
 * over an area, each with one set's values (SET_VARIABLES: winds, the air's temperature and cloud, or the surface's
 * precipitation and pressure), from Open-Meteo's forecast API (free for non-commercial use, no key;
 * CC BY 4.0, credited in each layer's key). One request per set and grid, asked only when a layer
 * needs it and kept for the model hour, so every viewer of an airport shares it; browsers never ask
 * Open-Meteo themselves. Open-Meteo counts each point as a call (up to ten variables each), and allows
 * 10,000 a day and 5,000 an hour: this stays under its own budgets, below those, and refuses ("busy")
 * beyond them.
 */

const API = "https://api.open-meteo.com/v1/forecast";
/** A grid is fetched again after this: the models update hourly at most. */
const FRESH_MS = 60 * 60_000;
/** A grid that couldn't be fetched isn't asked for again for this long. */
const FAILED_MS = 5 * 60_000;
/** Grids kept at most: the oldest goes first. */
const KEPT = 96;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2_000_000;
/** Points asked of Open-Meteo at most, a day (UTC) and an hour. */
const DAY_BUDGET = 8_000;
const HOUR_BUDGET = 4_000;

export interface WeatherBookOptions {
  fetch?: typeof fetch;
  now?: () => number;
  log?: (message: string, err: unknown) => void;
}

interface Entry {
  grid: WeatherGrid | null;
  at: number;
  pending?: Promise<WeatherGrid | null>;
}

export class WeatherBook {
  private readonly entries = new Map<string, Entry>();
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly log: (message: string, err: unknown) => void;
  private spent = { day: "", dayPoints: 0, hour: "", hourPoints: 0 };

  constructor({ fetch: f = globalThis.fetch, now = Date.now, log = () => {} }: WeatherBookOptions = {}) {
    this.fetch = f;
    this.now = now;
    this.log = log;
  }

  /**
   * One set's values over `reach` km each way from (`lat`, `lon`): made up when `simulated`, else
   * from Open-Meteo (kept for an hour). Null when they couldn't be fetched, "busy" when the day's or
   * the hour's budget is spent.
   */
  async get(set: WeatherSet, lat: number, lon: number, reach: number, simulated = false): Promise<WeatherGrid | null | "busy"> {
    const now = this.now();
    if (simulated) return simulatedWeather(set, lat, lon, reach, hourOf(now));
    const key = `${set} ${lat.toFixed(2)},${lon.toFixed(2)},${reach}`;
    const entry = this.entries.get(key);
    if (entry?.pending) return entry.pending;
    if (entry && now - entry.at < (entry.grid ? FRESH_MS : FAILED_MS)) return entry.grid;
    if (!this.spend(now, GRID_SIDE * GRID_SIDE)) return entry?.grid ?? "busy";
    const pending = this.load(set, lat, lon, reach).then(
      (grid) => {
        this.keep(key, { grid, at: this.now() });
        return grid;
      },
      (error: unknown) => {
        this.log(`Weather: couldn't fetch ${set} from Open-Meteo`, error);
        // Keep the last good grid, if any, until the next try.
        this.keep(key, { grid: entry?.grid ?? null, at: entry?.grid ? this.now() - FRESH_MS + FAILED_MS : this.now() });
        return entry?.grid ?? null;
      },
    );
    this.keep(key, { grid: entry?.grid ?? null, at: entry?.at ?? 0, pending });
    return pending;
  }

  private keep(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > KEPT) this.entries.delete(this.entries.keys().next().value!);
  }

  /** Counts `points` against the budgets: false, and nothing counted, when either would be spent. */
  private spend(now: number, points: number): boolean {
    const iso = new Date(now).toISOString();
    const day = iso.slice(0, 10);
    const hour = iso.slice(0, 13);
    if (this.spent.day !== day) this.spent = { ...this.spent, day, dayPoints: 0 };
    if (this.spent.hour !== hour) this.spent = { ...this.spent, hour, hourPoints: 0 };
    if (this.spent.dayPoints + points > DAY_BUDGET || this.spent.hourPoints + points > HOUR_BUDGET) return false;
    this.spent.dayPoints += points;
    this.spent.hourPoints += points;
    return true;
  }

  private async load(set: WeatherSet, lat: number, lon: number, reach: number): Promise<WeatherGrid> {
    const bounds = gridBounds(lat, lon, reach);
    const points = gridPoints(bounds);
    const url = new URL(API);
    // Longitudes past ±180 wrapped back: Open-Meteo refuses them.
    url.searchParams.set("latitude", points.map((p) => p.lat.toFixed(3)).join(","));
    url.searchParams.set("longitude", points.map((p) => (((((p.lon + 180) % 360) + 360) % 360) - 180).toFixed(3)).join(","));
    url.searchParams.set("hourly", SET_VARIABLES[set].join(","));
    url.searchParams.set("wind_speed_unit", "kmh");
    url.searchParams.set("timezone", "GMT");
    url.searchParams.set("forecast_hours", "1");
    const response = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "canvas-comments" } });
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
    return parseWeather(JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES))), set, bounds, points.length);
  }
}

/** The current hour, UTC, as Open-Meteo gives it ("2026-12-18T15:00Z"). */
const hourOf = (now: number) => `${new Date(now).toISOString().slice(0, 13)}:00Z`;

interface OpenMeteoPoint {
  hourly?: Record<string, unknown>;
}

/** Open-Meteo's answer for the grid's points (one object each, in order) as a WeatherGrid. A missing value is 0 (calm, dry), or for pressure the standard 1013.25 hPa. */
export function parseWeather(body: unknown, set: WeatherSet, bounds: GridBounds, count: number): WeatherGrid {
  if (!Array.isArray(body) || body.length !== count) throw new Error("unexpected answer from Open-Meteo");
  const points = body as OpenMeteoPoint[];
  const value = (p: OpenMeteoPoint, name: string): number => {
    const v = (p.hourly?.[name] as unknown[] | undefined)?.[0];
    return typeof v === "number" && Number.isFinite(v) ? v : name === "pressure_msl" ? 1013.25 : 0;
  };
  const time = (points[0]?.hourly?.time as unknown[] | undefined)?.[0];
  const fields: Record<string, number[]> = {};
  for (const name of SET_VARIABLES[set])
    fields[name] = points.map((p) =>
      name.startsWith("wind_speed") || name.startsWith("cloud_cover") || name === "precipitation" ? Math.max(0, value(p, name)) : value(p, name),
    );
  return { ...bounds, set, side: Math.round(Math.sqrt(count)), time: typeof time === "string" ? `${time}Z` : new Date().toISOString(), fields };
}
