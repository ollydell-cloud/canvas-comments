import type { Clock, FeedSource } from "./hub.js";
import type { RawEvent } from "./normalize.js";
import { ChangeFilter, RetryLater, boundedBody, pollingSource } from "./poll.js";

/** Where to look: a centre and a radius in nautical miles (adsb.lol allows up to 250). */
export interface Area {
  lat: number;
  lon: number;
  radiusNm: number;
}

/** adsb.lol's open API: no key or account (https://api.adsb.lol/docs). Its data is under the ODbL. */
const API = "https://api.adsb.lol/v2/point";
/** A response larger than this is refused: one area is tens of KB. */
const MAX_BYTES = 2 * 1024 * 1024;
/** When adsb.lol says to slow down without saying for how long. */
const DEFAULT_RETRY_MS = 5 * 60_000;
const KNOTS_TO_KMH = 1.852;
const FEET_TO_M = 0.3048;
/** An unchanged aircraft is sent again after this long, well within CURRENT_FOR_MS. */
const RESEND_MS = 2 * 60_000;

export interface AdsbLolOptions {
  area: Area;
  everyMs: number;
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
 * `aircraft`, for its summary and its shape on the map.
 */
export function aircraftToEvents(body: unknown): RawEvent[] {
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
export function adsbLolAircraft({ area, everyMs, apiKey, clock, fetch = globalThis.fetch, log }: AdsbLolOptions): FeedSource {
  const url = `${API}/${area.lat}/${area.lon}/${area.radiusNm}`;
  const headers: Record<string, string> = { Accept: "application/json", ...(apiKey ? { "x-api-key": apiKey } : {}) };
  return pollingSource({
    name: "adsb.lol",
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
        return aircraftToEvents(body).filter((e) => filter.changed(String(e.key), `${JSON.stringify(e.payload)}@${Math.floor(Number(e.ts ?? 0) / RESEND_MS)}`));
      };
    },
  });
}
