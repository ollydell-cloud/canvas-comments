import { TRANSIT_ID, type TransitRoute } from "../../shared/protocol.js";
import { boundedBody } from "./poll.js";

/** The MBTA's V3 API (https://api-v3.mbta.com/docs/swagger/index.html): free, 20 requests a minute without a key. */
export const MBTA_API = "https://api-v3.mbta.com";
/** How long a route's details are kept: shapes and stops change with the timetable, a few times a year. */
const KEEP_MS = 24 * 60 * 60 * 1000;
/** How long a failed lookup is remembered before asking again. */
const RETRY_MS = 60 * 1000;
/** Between two requests, ms: within 20 a minute without a key, 1000 with one. */
const GAP_MS = 3_100;
const GAP_WITH_KEY_MS = 100;
const TIMEOUT_MS = 15_000;
/** A route's answer larger than this is refused: the biggest bus routes' are about 100 KB. */
const MAX_BYTES = 2 * 1024 * 1024;
/** Patterns less usual than this are left out (MBTA typicality: 1 typical, 2 deviation, 3 atypical, 4 diversion, 5 canonical-only). */
const MAX_TYPICALITY = 3;
const MAX_PATTERNS = 40;
const MAX_POLYLINE = 40_000;
const NAME_MAX = 80;

type JsonApiThing = { id?: unknown; type?: unknown; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: unknown }> };

const str = (v: unknown, max = NAME_MAX): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const idOf = (rel: { data?: unknown } | undefined): string | null => {
  const d = rel?.data as { id?: unknown } | null | undefined;
  return typeof d?.id === "string" ? d.id : null;
};
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** What people call a route: "Route 66" for a numbered bus, else its long name ("Orange Line", "Hingham Ferry"). */
function routeName(id: string, a: Record<string, unknown>): string {
  const short = str(a.short_name);
  const long = str(a.long_name);
  if (a.type === 3 && short) return /^\d/.test(short) ? `Route ${short}` : short;
  return long ?? short ?? id;
}

/**
 * A route's details from the V3 API's route patterns, with each pattern's representative trip, its
 * shape and stops, and the route (`/route_patterns?filter[route]=…&include=…`). Null when the
 * answer has no such route. Unusual patterns (diversions) are left out, and anything malformed skipped.
 */
export function parseRoutePatterns(id: string, body: unknown): TransitRoute | null {
  const doc = body as { data?: unknown; included?: unknown };
  const data = Array.isArray(doc?.data) ? (doc.data as JsonApiThing[]) : [];
  const included = Array.isArray(doc?.included) ? (doc.included as JsonApiThing[]) : [];
  const find = (type: string, thingId: string | null) => (thingId ? included.find((i) => i.type === type && i.id === thingId) : undefined);
  const route = find("route", id);
  if (!route?.attributes) return null;
  const a = route.attributes;
  const color = typeof a.color === "string" && /^[0-9A-Fa-f]{6}$/.test(a.color) ? `#${a.color.toUpperCase()}` : null;
  const dests = Array.isArray(a.direction_destinations) ? a.direction_destinations.map((d) => str(d)) : [];
  const destinations: [string, string] | null = dests.length === 2 && dests[0] && dests[1] ? [dests[0], dests[1]] : null;

  const patterns: TransitRoute["patterns"] = [];
  for (const p of data) {
    const pa = p.attributes ?? {};
    const direction = pa.direction_id;
    const typicality = typeof pa.typicality === "number" ? pa.typicality : 9;
    if ((direction !== 0 && direction !== 1) || typicality > MAX_TYPICALITY) continue;
    const trip = find("trip", idOf(p.relationships?.representative_trip));
    const shape = find("shape", idOf(trip?.relationships?.shape));
    const polyline = shape?.attributes?.polyline;
    if (typeof polyline !== "string" || !polyline || polyline.length > MAX_POLYLINE) continue;
    const stopRefs = trip?.relationships?.stops?.data;
    const stops = Array.isArray(stopRefs)
      ? stopRefs.map((s: { id?: unknown }) => s?.id).filter((s): s is string => typeof s === "string" && TRANSIT_ID.test(s))
      : [];
    patterns.push({ direction, name: str(pa.name) ?? routeName(id, a), typicality, shape: polyline, stops });
  }
  patterns.sort((x, y) => x.typicality - y.typicality);
  patterns.splice(MAX_PATTERNS);

  const wanted = new Set(patterns.flatMap((p) => p.stops));
  const stops: TransitRoute["stops"] = {};
  for (const s of included) {
    if (s.type !== "stop" || typeof s.id !== "string" || !wanted.has(s.id)) continue;
    const name = str(s.attributes?.name);
    const { latitude: lat, longitude: lon } = s.attributes ?? {};
    if (!name || typeof lat !== "number" || typeof lon !== "number" || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    stops[s.id] = { name, lat: round(lat), lon: round(lon) };
  }
  return { id, name: routeName(id, a), color, destinations, patterns, stops };
}

interface Entry {
  at: number;
  route?: TransitRoute | null;
  failed?: boolean;
  pending?: Promise<TransitRoute | null>;
}

export interface TransitRouteBookOptions {
  /** MBTA_API_KEY: raises the limit from 20 requests a minute to 1000. */
  apiKey?: string | null;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  log?: (message: string, error: unknown) => void;
}

/** Thrown when the MBTA couldn't answer: the route may exist, so ask again later. */
export class TransitLookupFailed extends Error {}

/**
 * The MBTA's routes' details (TransitRoute), fetched when first asked for and kept a day; one
 * request per route, spaced to stay within the API's limit, and only one at a time for a route.
 * A failed lookup is remembered for a minute, so a broken API isn't asked again on every request.
 */
export class TransitRouteBook {
  private readonly entries = new Map<string, Entry>();
  private queue: Promise<unknown> = Promise.resolve();
  private last = 0;
  private readonly fetch: typeof globalThis.fetch;
  private readonly now: () => number;

  constructor(private readonly options: TransitRouteBookOptions = {}) {
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
  }

  /** The route's details; null when the MBTA has no such route. Throws TransitLookupFailed when it couldn't be asked. */
  async get(id: string): Promise<TransitRoute | null> {
    if (!TRANSIT_ID.test(id)) return null;
    const now = this.now();
    const known = this.entries.get(id);
    if (known?.pending) return known.pending;
    if (known && now - known.at < (known.failed ? RETRY_MS : KEEP_MS)) {
      if (known.failed) throw new TransitLookupFailed("The MBTA didn't answer");
      return known.route ?? null;
    }
    const pending = this.turn(() => this.request(id)).then(
      (route) => {
        this.entries.set(id, { at: this.now(), route });
        return route;
      },
      (error: unknown) => {
        this.entries.set(id, { at: this.now(), failed: true });
        this.options.log?.(`Transit routes: couldn't fetch ${id}`, error);
        throw new TransitLookupFailed("The MBTA didn't answer");
      },
    );
    this.entries.set(id, { at: now, pending });
    return pending;
  }

  /** Runs `job` after the ones before it, at least the API's gap after the last request. */
  private turn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const gap = this.options.apiKey ? GAP_WITH_KEY_MS : GAP_MS;
      const wait = this.last + gap - this.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.last = this.now();
      return job();
    });
    this.queue = run.catch(() => {});
    return run;
  }

  private async request(id: string): Promise<TransitRoute | null> {
    const query = new URLSearchParams({
      "filter[route]": id,
      include: "representative_trip.shape,representative_trip.stops,route",
      "fields[trip]": "",
      "fields[stop]": "name,latitude,longitude",
    });
    const headers: Record<string, string> = { Accept: "application/vnd.api+json", ...(this.options.apiKey ? { "x-api-key": this.options.apiKey } : {}) };
    const response = await this.fetch(`${MBTA_API}/route_patterns?${query}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body: unknown = JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
    return parseRoutePatterns(id, body);
  }
}
