import { WIND_GRID_SIDE, WIND_LEVELS, type WindGrid, simulatedWinds, windBounds, windGridPoints } from "../shared/winds.js";
import { boundedBody } from "./feeds/poll.js";

/**
 * Winds aloft for the 3D view (GET /api/winds): a grid of WIND_GRID_SIDE × WIND_GRID_SIDE points over
 * a scene, each with its wind at WIND_LEVELS, from Open-Meteo's forecast API (free for non-commercial
 * use, no key; CC BY 4.0, credited under the view). One request per grid, kept for the model hour,
 * so every viewer of an airport's 3D view shares it; browsers never ask Open-Meteo themselves.
 * Open-Meteo counts each point as a call (ten variables each), and allows 10,000 a day and 5,000 an
 * hour: this stays under its own budgets, below those, and refuses ("busy") beyond them.
 */

const API = "https://api.open-meteo.com/v1/forecast";
/** A grid is fetched again after this: the models update hourly at most. */
const FRESH_MS = 60 * 60_000;
/** A grid that couldn't be fetched isn't asked for again for this long. */
const FAILED_MS = 5 * 60_000;
/** Grids kept at most: the oldest goes first. */
const KEPT = 64;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2_000_000;
/** Points asked of Open-Meteo at most, a day (UTC) and an hour. */
const DAY_BUDGET = 8_000;
const HOUR_BUDGET = 4_000;

const VARIABLES = WIND_LEVELS.flatMap(({ hPa }) => [`wind_speed_${hPa}hPa`, `wind_direction_${hPa}hPa`]);

export interface WindBookOptions {
  fetch?: typeof fetch;
  now?: () => number;
  log?: (message: string, err: unknown) => void;
}

interface Entry {
  grid: WindGrid | null;
  at: number;
  pending?: Promise<WindGrid | null>;
}

export class WindBook {
  private readonly entries = new Map<string, Entry>();
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly log: (message: string, err: unknown) => void;
  private spent = { day: "", dayPoints: 0, hour: "", hourPoints: 0 };

  constructor({ fetch: f = globalThis.fetch, now = Date.now, log = () => {} }: WindBookOptions = {}) {
    this.fetch = f;
    this.now = now;
    this.log = log;
  }

  /**
   * The winds over `reachKm` each way from (`lat`, `lon`): made up when `simulated`, else from
   * Open-Meteo (kept for an hour). Null when they couldn't be fetched, "busy" when the day's or the
   * hour's budget is spent.
   */
  async get(lat: number, lon: number, reachKm: number, simulated = false): Promise<WindGrid | null | "busy"> {
    const now = this.now();
    if (simulated) return simulatedWinds(lat, lon, reachKm, hourOf(now));
    const key = `${lat.toFixed(2)},${lon.toFixed(2)},${reachKm}`;
    const entry = this.entries.get(key);
    if (entry?.pending) return entry.pending;
    if (entry && now - entry.at < (entry.grid ? FRESH_MS : FAILED_MS)) return entry.grid;
    if (!this.spend(now, WIND_GRID_SIDE * WIND_GRID_SIDE)) return entry?.grid ?? "busy";
    const pending = this.load(lat, lon, reachKm).then(
      (grid) => {
        this.keep(key, { grid, at: this.now() });
        return grid;
      },
      (error: unknown) => {
        this.log("Winds: couldn't fetch from Open-Meteo", error);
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

  private async load(lat: number, lon: number, reachKm: number): Promise<WindGrid> {
    const bounds = windBounds(lat, lon, reachKm);
    const points = windGridPoints(bounds);
    const url = new URL(API);
    // Longitudes past ±180 wrapped back: Open-Meteo refuses them.
    url.searchParams.set("latitude", points.map((p) => p.lat.toFixed(3)).join(","));
    url.searchParams.set("longitude", points.map((p) => (((((p.lon + 180) % 360) + 360) % 360) - 180).toFixed(3)).join(","));
    url.searchParams.set("hourly", VARIABLES.join(","));
    url.searchParams.set("wind_speed_unit", "kmh");
    url.searchParams.set("timezone", "GMT");
    url.searchParams.set("forecast_hours", "1");
    const response = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "canvas-comments" } });
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
    return parseWinds(JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES))), bounds, points.length);
  }
}

/** The current hour, UTC, as Open-Meteo gives it ("2026-12-18T15:00Z"). */
const hourOf = (now: number) => `${new Date(now).toISOString().slice(0, 13)}:00Z`;

interface OpenMeteoPoint {
  hourly?: Record<string, unknown>;
}

/** Open-Meteo's answer for the grid's points (one object each, in order) as a WindGrid. Missing values are calm. */
export function parseWinds(body: unknown, bounds: ReturnType<typeof windBounds>, count: number): WindGrid {
  if (!Array.isArray(body) || body.length !== count) throw new Error("unexpected answer from Open-Meteo");
  const points = body as OpenMeteoPoint[];
  const value = (p: OpenMeteoPoint, name: string): number => {
    const v = (p.hourly?.[name] as unknown[] | undefined)?.[0];
    return typeof v === "number" && Number.isFinite(v) ? v : 0;
  };
  const time = (points[0]?.hourly?.time as unknown[] | undefined)?.[0];
  return {
    ...bounds,
    side: Math.round(Math.sqrt(count)),
    time: typeof time === "string" ? `${time}Z` : new Date().toISOString(),
    levels: WIND_LEVELS.map(({ hPa }) => ({
      hPa,
      speed: points.map((p) => Math.max(0, value(p, `wind_speed_${hPa}hPa`))),
      direction: points.map((p) => value(p, `wind_direction_${hPa}hPa`)),
    })),
  };
}
