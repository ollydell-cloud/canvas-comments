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
/** OpenSky's OAuth2 token endpoint (client credentials; https://openskynetwork.github.io/opensky-api/rest.html). */
export const OPENSKY_TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token";
/** A token is renewed this long before it expires (they last 30 minutes). */
const TOKEN_MARGIN_MS = 60_000;
/** A token response larger than this is refused. */
const TOKEN_MAX_BYTES = 64 * 1024;
/** A response larger than this is refused: one region is tens of KB. */
const MAX_BYTES = 2 * 1024 * 1024;
/** When OpenSky says no more today without saying until when: try again in an hour. */
const DEFAULT_RETRY_MS = 60 * 60_000;

/** An OpenSky API client's id and secret, from the account page. Read from environment variables, never stored elsewhere. */
export interface OpenSkyCredentials {
  clientId: string;
  clientSecret: string;
}

export interface OpenSkyOptions {
  box: Box;
  /** How often to ask. Anonymous use allows 400 requests a day (per address), an account 4,000. */
  everyMs: number;
  /**
   * Sign in as an API client. Without, requests are anonymous, which OpenSky may refuse from cloud
   * hosts (Railway's included): they then hang until the timeout.
   */
  credentials?: OpenSkyCredentials;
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
 * Bearer tokens for an OpenSky API client: fetched when first needed, kept until a minute before
 * they expire, and dropped when OpenSky refuses one (401). Errors say the HTTP status only, never
 * the secret.
 */
export class OpenSkyTokens {
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly credentials: OpenSkyCredentials,
    private readonly fetch: typeof globalThis.fetch,
    private readonly now: () => number,
  ) {}

  async get(signal: AbortSignal): Promise<string> {
    if (this.token && this.now() < this.token.until) return this.token.value;
    const response = await this.fetch(OPENSKY_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: this.credentials.clientId, client_secret: this.credentials.clientSecret }),
      signal,
    });
    if (!response.ok) throw new Error(`OpenSky sign-in failed: HTTP ${response.status}`);
    const body = JSON.parse(new TextDecoder().decode(await boundedBody(response, TOKEN_MAX_BYTES))) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== "string" || !body.access_token) throw new Error("OpenSky sign-in gave no token");
    const seconds = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 1800;
    this.token = { value: body.access_token, until: this.now() + Math.max(0, seconds * 1000 - TOKEN_MARGIN_MS) };
    return this.token.value;
  }

  /** Forgets the token, after OpenSky refused it. */
  drop(): void {
    this.token = null;
  }
}

/**
 * Aircraft in a region (geo_point), from the OpenSky Network's public API, polled, signed in as an
 * API client when given credentials (OpenSkyTokens) and anonymously otherwise. OpenSky counts requests per address and day: it says how many are left
 * (X-Rate-Limit-Remaining) and, once none are, refuses with 429 and when to try again
 * (X-Rate-Limit-Retry-After-Seconds). The source then stops asking until that time, and the
 * widget says Paused.
 */
export function openSkyAircraft({ box, everyMs, credentials, clock, fetch = globalThis.fetch, log }: OpenSkyOptions): FeedSource {
  const url = `${STATES_URL}?lamin=${box.lamin}&lomin=${box.lomin}&lamax=${box.lamax}&lomax=${box.lomax}`;
  const tokens = credentials ? new OpenSkyTokens(credentials, fetch, () => (clock ?? { now: Date.now }).now()) : null;
  /** One request for the states, signed in if there are credentials: a refused token is renewed once. */
  const states = async (signal: AbortSignal): Promise<Response> => {
    if (!tokens) return fetch(url, { signal });
    const ask = async () => fetch(url, { headers: { Authorization: `Bearer ${await tokens.get(signal)}` }, signal });
    const response = await ask();
    if (response.status !== 401) return response;
    tokens.drop();
    return ask();
  };
  return pollingSource({
    name: "OpenSky",
    everyMs,
    // OpenSky sometimes takes more than 10 s to answer; a minute between polls leaves room to wait.
    timeoutMs: Math.min(30_000, everyMs / 2),
    clock,
    log,
    poller() {
      const filter = new ChangeFilter();
      return async (signal) => {
        const response = await states(signal);
        const retryAfter = Number(response.headers.get("x-rate-limit-retry-after-seconds"));
        if (response.status === 429) {
          throw new RetryLater(retryAfter > 0 ? retryAfter * 1000 : DEFAULT_RETRY_MS, "OpenSky's daily allowance is used up");
        }
        if (response.status === 401) throw new Error("OpenSky refused the sign-in: check OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body: unknown = JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
        // Once the allowance is used up, the next request gets the 429 above: it costs nothing.
        return statesToEvents(body).filter((e) => filter.changed(String(e.key), JSON.stringify(e)));
      };
    },
  });
}
