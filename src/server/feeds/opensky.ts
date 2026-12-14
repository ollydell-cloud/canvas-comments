import type { Clock, FeedSource } from "./hub.js";
import type { RawEvent } from "./normalize.js";
import { ChangeFilter, RetryLater, boundedBody, pollingSource } from "./poll.js";

/** The area to ask about, in degrees. Under 25 square degrees, a request costs OpenSky's smallest charge. */
export interface Box {
  lamin: number;
  lomin: number;
  lamax: number;
  lomax: number;
}

/** London's airports and their approaches: about 3 square degrees. */
export const LONDON: Box = { lamin: 50.9, lomin: -1.4, lamax: 52.1, lomax: 1.0 };

const STATES_URL = "https://opensky-network.org/api/states/all";
/** A response larger than this is refused: one region is tens of KB. */
const MAX_BYTES = 2 * 1024 * 1024;
/** When OpenSky says no more today without saying until when: try again in an hour. */
const DEFAULT_RETRY_MS = 60 * 60_000;

export interface OpenSkyOptions {
  box: Box;
  /** How often to ask. Anonymous use allows 400 requests a day (per address), so not often. */
  everyMs: number;
  clock?: Clock;
  fetch?: typeof globalThis.fetch;
  log?: (message: string, error: unknown) => void;
}

/**
 * One aircraft from OpenSky's state vectors (https://openskynetwork.github.io/opensky-api/rest.html):
 * an array, by position. Only the fields used here.
 */
const ICAO24 = 0;
const CALLSIGN = 1;
const TIME_POSITION = 3;
const LONGITUDE = 5;
const LATITUDE = 6;
const ON_GROUND = 8;
const VELOCITY = 9;
const TRUE_TRACK = 10;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Aircraft as positions: key the transponder's address, label the callsign, speed in km/h. */
export function statesToEvents(body: unknown): RawEvent[] {
  const states = (body as { states?: unknown } | null)?.states;
  if (!Array.isArray(states)) return [];
  const events: RawEvent[] = [];
  for (const s of states) {
    if (!Array.isArray(s)) continue;
    const key = typeof s[ICAO24] === "string" ? s[ICAO24] : null;
    const lat = num(s[LATITUDE]);
    const lon = num(s[LONGITUDE]);
    if (!key || lat === null || lon === null) continue;
    const velocity = num(s[VELOCITY]);
    const onGround = s[ON_GROUND] === true;
    const speed = velocity === null ? null : onGround && velocity < 1 ? 0 : velocity * 3.6;
    const time = num(s[TIME_POSITION]);
    const callsign = typeof s[CALLSIGN] === "string" ? s[CALLSIGN].trim() : "";
    events.push({
      key,
      ts: time === null ? undefined : time * 1000,
      payload: { lat, lon, heading: num(s[TRUE_TRACK]), speed, label: callsign || null },
    });
  }
  return events;
}

/**
 * Aircraft in a region (geo_point), from the OpenSky Network's public API, polled without an
 * account. OpenSky counts requests per address and day: it says how many are left
 * (X-Rate-Limit-Remaining) and, once none are, refuses with 429 and when to try again
 * (X-Rate-Limit-Retry-After-Seconds). The source then stops asking until that time, and the
 * widget says Paused.
 */
export function openSkyAircraft({ box, everyMs, clock, fetch = globalThis.fetch, log }: OpenSkyOptions): FeedSource {
  const url = `${STATES_URL}?lamin=${box.lamin}&lomin=${box.lomin}&lamax=${box.lamax}&lomax=${box.lomax}`;
  return pollingSource({
    name: "OpenSky",
    everyMs,
    clock,
    log,
    poller() {
      const filter = new ChangeFilter();
      return async (signal) => {
        const response = await fetch(url, { signal });
        const retryAfter = Number(response.headers.get("x-rate-limit-retry-after-seconds"));
        if (response.status === 429) {
          throw new RetryLater(retryAfter > 0 ? retryAfter * 1000 : DEFAULT_RETRY_MS, "OpenSky's daily allowance is used up");
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body: unknown = JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
        // Once the allowance is used up, the next request gets the 429 above: it costs nothing.
        return statesToEvents(body).filter((e) => filter.changed(String(e.key), JSON.stringify(e)));
      };
    },
  });
}
