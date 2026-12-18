import { bankAngle } from "../../shared/geo.js";
import type { RouteAirport } from "../../shared/protocol.js";
import type { Clock, FeedSource } from "./hub.js";
import type { RawEvent } from "./normalize.js";
import { ChangeFilter, RetryLater, boundedBody, pollingSource } from "./poll.js";

/** Where to look: a centre and a radius in nautical miles (adsb.lol allows up to 250). */
export interface Area {
  lat: number;
  lon: number;
  radiusNm: number;
}

/** adsb.lol's open API (https://api.adsb.lol/docs). Its data is under the ODbL. */
const API = "https://api.adsb.lol/v2";
/** A response larger than this is refused: one area is tens of KB. */
const MAX_BYTES = 2 * 1024 * 1024;
/** When adsb.lol says to slow down without saying for how long. */
const DEFAULT_RETRY_MS = 5 * 60_000;
const KNOTS_TO_KMH = 1.852;
const FEET_TO_M = 0.3048;
/** Feet a minute as metres a second. */
const FPM_TO_MS = FEET_TO_M / 60;
/** An unchanged aircraft is sent again after this long, well within CURRENT_FOR_MS. */
const RESEND_MS = 2 * 60_000;

/** A flight's route by its callsign and where it is (RouteBook.routeNow()): undefined or null when not known. */
export type RouteLookup = (callsign: string | null, at: { lat: number; lon: number; heading?: number | null }) => RouteAirport[] | null | undefined;

export interface AdsbLolOptions {
  area: Area;
  everyMs: number;
  /** The feed it serves (`aircraft.ARN`, `flight.SAS123`…), named in log lines so a failure says which feed hit it. */
  feedId?: string;
  /** Adds each aircraft's route, when known, to its facts. */
  routes?: RouteLookup;
  /** An adsb.lol API key (ADSBLOL_API_KEY), sent as `x-api-key`: its quota is the key's rather than the server's IP address's. None: the keyless allowance. */
  apiKey?: string | null;
  clock?: Clock;
  fetch?: typeof globalThis.fetch;
  log?: (message: string, error: unknown) => void;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Aircraft as positions, from adsb.lol's answer (readsb's JSON: `ac`, one object per aircraft, and
 * `now`, ms). Key the transponder's address (`hex`), label the callsign (`flight`) or else the
 * registration (`r`), speed from knots (`gs`) to km/h, heading the track; on the ground and not
 * moving is stopped. The time is when the position was seen: `now` less `seen_pos` seconds. Its
 * type (`t`), registration (`r`), ADS-B category and altitude (`alt_baro`, feet, to metres) go in
 * `aircraft`, for its summary and its shape on the map, with its route when `routes` knows it; and,
 * for the 3D view, its bank (`roll`, or else from its turn, `track_rate`) and climb (`baro_rate`, or
 * else `geom_rate`, feet a minute, to metres a second).
 */
export function aircraftToEvents(body: unknown, routes?: RouteLookup): RawEvent[] {
  const { ac, now } = (body ?? {}) as { ac?: unknown; now?: unknown };
  if (!Array.isArray(ac)) return [];
  const at = num(now);
  const events: RawEvent[] = [];
  for (const a of ac as Record<string, unknown>[]) {
    if (typeof a !== "object" || a === null) continue;
    const key = text(a.hex);
    const lat = num(a.lat);
    const lon = num(a.lon);
    if (!key || lat === null || lon === null) continue;
    const knots = num(a.gs);
    const onGround = a.alt_baro === "ground";
    const speed = onGround && (knots === null || knots < 1) ? 0 : knots === null ? null : knots * KNOTS_TO_KMH;
    const seen = num(a.seen_pos);
    const feet = num(a.alt_baro);
    const fpm = num(a.baro_rate) ?? num(a.geom_rate);
    const callsign = text(a.flight) || null;
    // Its track, so a route it's flying the other way is left out (routeFits()); none on the ground, where it says little.
    const route = routes?.(callsign, { lat, lon, heading: onGround ? null : num(a.track) });
    events.push({
      key,
      ts: at === null ? undefined : at - (seen ?? 0) * 1000,
      payload: {
        lat,
        lon,
        heading: num(a.track),
        speed,
        label: text(a.flight) || text(a.r) || null,
        aircraft: {
          type: text(a.t) || null,
          reg: text(a.r) || null,
          category: text(a.category) || null,
          altitude: onGround ? null : feet === null ? null : feet * FEET_TO_M,
          ground: onGround,
          roll: onGround ? null : (num(a.roll) ?? bankAngle(num(a.track_rate), speed)),
          climb: onGround ? null : fpm === null ? null : fpm * FPM_TO_MS,
          ...(route ? { route } : {}),
        },
      },
    });
  }
  return events;
}

/**
 * Aircraft in an area (geo_point), from adsb.lol's open API, polled. It's run by volunteers from
 * their receivers' data, and `/v2/` requests are metered: 500 a day per IP address without a key,
 * more with one (`apiKey`). So ask no more often than needed; a 429 makes the source wait as long
 * as it says (Retry-After) before asking again.
 */
export function adsbLolAircraft({ area, ...options }: AdsbLolOptions): FeedSource {
  return adsbLolSource(`${API}/point/${area.lat}/${area.lon}/${area.radiusNm}`, options);
}

/**
 * One flight wherever it is, by its callsign (`/v2/callsign`): usually one aircraft, or none when
 * it isn't flying or no receiver hears it. As adsbLolAircraft(), from the same metered allowance.
 */
export function adsbLolFlight({ callsign, ...options }: Omit<AdsbLolOptions, "area"> & { callsign: string }): FeedSource {
  return adsbLolSource(`${API}/callsign/${encodeURIComponent(callsign)}`, options);
}

function adsbLolSource(url: string, { feedId, everyMs, apiKey, routes, clock, fetch = globalThis.fetch, log }: Omit<AdsbLolOptions, "area">): FeedSource {
  const headers: Record<string, string> = { Accept: "application/json", ...(apiKey ? { "x-api-key": apiKey } : {}) };
  return pollingSource({
    name: feedId ? `adsb.lol (${feedId})` : "adsb.lol",
    everyMs,
    clock,
    log,
    poller() {
      const filter = new ChangeFilter();
      return async (signal) => {
        const response = await fetch(url, { signal, headers });
        if (response.status === 429) {
          const seconds = Number(response.headers.get("retry-after"));
          throw new RetryLater(seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_MS, "adsb.lol asked to slow down");
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body: unknown = JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
        // Sent when something changed, and every couple of minutes anyway, so an aircraft parked at
        // its gate stays on the map (positions count for 5 minutes, CURRENT_FOR_MS).
        return aircraftToEvents(body, routes).filter((e) =>
          filter.changed(String(e.key), `${JSON.stringify(e.payload)}@${Math.floor(Number(e.ts ?? 0) / RESEND_MS)}`),
        );
      };
    },
  });
}

/** A flight's status now, for the flight search's card (GET /api/flight): where it is, or that no receiver hears it. */
export interface FlightStatus {
  state: "airborne" | "ground" | "unseen";
  /** Metres, km/h and degrees; null when not reported. */
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  lat: number | null;
  lon: number | null;
  type: string | null;
  reg: string | null;
  /** When the position was seen, ms since the epoch. */
  at: number | null;
}

/** adsb.lol's answer for a callsign, as a status. */
export function flightStatusFrom(body: unknown): FlightStatus {
  const [event] = aircraftToEvents(body);
  const p = event?.payload as
    | {
        lat: number;
        lon: number;
        heading: number | null;
        speed: number | null;
        aircraft: { type: string | null; reg: string | null; altitude: number | null; ground: boolean };
      }
    | undefined;
  if (!event || !p) return { state: "unseen", altitude: null, speed: null, heading: null, lat: null, lon: null, type: null, reg: null, at: null };
  return {
    state: p.aircraft.ground ? "ground" : "airborne",
    altitude: p.aircraft.altitude,
    speed: p.speed,
    heading: p.heading,
    lat: p.lat,
    lon: p.lon,
    type: p.aircraft.type,
    reg: p.aircraft.reg,
    at: typeof event.ts === "number" ? event.ts : null,
  };
}

/** Looks a flight's status up once (`/v2/callsign`); null when adsb.lol can't be asked now. Same metered allowance as the feeds. */
export async function fetchFlightStatus(
  callsign: string,
  apiKey: string | null,
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): Promise<FlightStatus | null> {
  try {
    const response = await fetchFn(`${API}/callsign/${encodeURIComponent(callsign)}`, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json", ...(apiKey ? { "x-api-key": apiKey } : {}) },
    });
    if (!response.ok) return null;
    return flightStatusFrom(JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES))));
  } catch {
    return null;
  }
}
