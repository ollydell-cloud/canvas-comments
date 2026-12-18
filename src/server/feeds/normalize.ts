import {
  type AircraftFacts,
  ROUTE_MAX_AIRPORTS,
  type RouteAirport,
  type FeedEvent,
  VEHICLE_KINDS,
  type VehicleKind,
  type FeedKind,
  type FeedPayloads,
  LIMITS,
  STATUS_LEVELS,
  type StatusLevel,
  TRANSIT_ID,
  type TransitTrip,
} from "../../shared/protocol.js";
import { CONTROL_CHARS } from "../threads.js";

/**
 * What a feed's source hands over, before it's checked: its own idea of a key, a time and data.
 * Sources wrap outside services (or simulate them), so nothing in here is trusted.
 */
export interface RawEvent {
  key: unknown;
  /** Milliseconds since 1970; missing or far off means "now". */
  ts?: unknown;
  payload: unknown;
}

/** An event's time is "now" if it's further than this from the server's clock: a source's clock can be wrong. */
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
const STATUS_TEXT_MAX = 280;
const LABEL_MAX = 80;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places || 0;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim().slice(0, max);
  return cleaned || null;
}

const AIRCRAFT_TYPE = /^[A-Z0-9]{2,4}$/;
const AIRCRAFT_CATEGORY = /^[A-D][0-7]$/;
/** Higher than any aircraft flies, metres: a larger altitude is a mistake. */
const ALTITUDE_MAX = 30_000;
/** Steeper banks than this, degrees, are a mistake: no airliner, and few aircraft, turn so hard. */
const ROLL_MAX = 90;
/** Faster climbs or descents than this, m/s (about 20,000 feet a minute), are a mistake. */
const CLIMB_MAX = 100;

const AIRPORT_CODE = /^[A-Z0-9]{3,4}$/;
const IATA_CODE = /^[A-Z0-9]{3}$/;
const COUNTRY = /^[A-Z]{2}$/;

/** One airport of a route, checked; null if it's missing its code, name or position. */
function routeAirportOf(value: unknown): RouteAirport | null {
  if (typeof value !== "object" || value === null) return null;
  const a = value as Record<string, unknown>;
  const name = text(a.name, LABEL_MAX);
  const { lat, lon } = a;
  if (typeof a.code !== "string" || !AIRPORT_CODE.test(a.code) || !name) return null;
  if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    code: a.code,
    iata: typeof a.iata === "string" && IATA_CODE.test(a.iata) ? a.iata : null,
    name,
    city: text(a.city, LABEL_MAX),
    country: typeof a.country === "string" && COUNTRY.test(a.country) ? a.country : null,
    lat: round(lat, 4),
    lon: round(lon, 4),
  };
}

/** A route, checked: 2 to ROUTE_MAX_AIRPORTS good airports, or none at all. */
function routeOf(value: unknown): { route?: RouteAirport[] } {
  if (!Array.isArray(value) || value.length < 2 || value.length > ROUTE_MAX_AIRPORTS) return {};
  const route = value.map(routeAirportOf);
  return route.every((a): a is RouteAirport => a !== null) ? { route } : {};
}

/** A transit vehicle's trip, checked: only with a route id that looks like one. */
function transitOf(value: unknown): { transit?: TransitTrip } {
  if (typeof value !== "object" || value === null) return {};
  const t = value as Record<string, unknown>;
  if (typeof t.route !== "string" || !TRANSIT_ID.test(t.route)) return {};
  return {
    transit: {
      route: t.route,
      direction: t.direction === 0 || t.direction === 1 ? t.direction : null,
      stop: typeof t.stop === "string" && TRANSIT_ID.test(t.stop) ? t.stop : null,
      at: t.at === true,
    },
  };
}

/** An aircraft's facts, checked: only when it has some, so other positions keep their shape. */
function aircraftOf(value: unknown): { aircraft?: AircraftFacts } {
  if (typeof value !== "object" || value === null) return {};
  const a = value as Record<string, unknown>;
  const type = typeof a.type === "string" && AIRCRAFT_TYPE.test(a.type) ? a.type : null;
  const category = typeof a.category === "string" && AIRCRAFT_CATEGORY.test(a.category) ? a.category : null;
  const altitude = finite(a.altitude) && Math.abs(a.altitude) <= ALTITUDE_MAX ? Math.round(a.altitude) : null;
  const ground = a.ground === true;
  const roll = !ground && finite(a.roll) && Math.abs(a.roll) <= ROLL_MAX ? round(a.roll, 1) : null;
  const climb = !ground && finite(a.climb) && Math.abs(a.climb) <= CLIMB_MAX ? round(a.climb, 1) : null;
  return { aircraft: { type, reg: text(a.reg, 12), category, altitude, ground, roll, climb, ...routeOf(a.route) } };
}

function payloadOf<K extends FeedKind>(kind: K, value: unknown): FeedPayloads[K] | null {
  if (typeof value !== "object" || value === null) return null;
  const p = value as Record<string, unknown>;
  switch (kind) {
    case "geo_point": {
      const { lat, lon, heading, speed } = p;
      if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return {
        lat: round(lat, 6),
        lon: round(lon, 6),
        heading: finite(heading) ? round(((heading % 360) + 360) % 360, 1) : null,
        speed: finite(speed) && speed >= 0 ? round(speed, 1) : null,
        label: text(p.label, LABEL_MAX),
        ...aircraftOf(p.aircraft),
        ...(VEHICLE_KINDS.includes(p.vehicle as VehicleKind) ? { vehicle: p.vehicle as VehicleKind } : {}),
        ...transitOf(p.transit),
      } satisfies FeedPayloads["geo_point"] as FeedPayloads[K];
    }
    case "price_tick": {
      if (!finite(p.price) || p.price <= 0) return null;
      return { price: Number(p.price.toPrecision(8)) } satisfies FeedPayloads["price_tick"] as FeedPayloads[K];
    }
    case "status_event": {
      const body = text(p.text, STATUS_TEXT_MAX);
      if (!body) return null;
      const level: StatusLevel = STATUS_LEVELS.includes(p.level as StatusLevel) ? (p.level as StatusLevel) : "info";
      return { level, text: body } satisfies FeedPayloads["status_event"] as FeedPayloads[K];
    }
    case "counter": {
      if (!finite(p.value)) return null;
      return { value: round(p.value, 4), label: text(p.label, LABEL_MAX) } satisfies FeedPayloads["counter"] as FeedPayloads[K];
    }
  }
  return null;
}

/**
 * One source event as a FeedEvent: tagged with its feed and kind, its key and payload checked and
 * tidied. Null for anything that doesn't fit the kind (a position off the globe, a negative price):
 * a bad event is dropped, not passed on, so one broken source can't break the widgets.
 */
export function normalize(feedId: string, kind: FeedKind, raw: RawEvent, now = Date.now()): FeedEvent | null {
  const key = text(raw.key, LIMITS.feedKeyMax);
  if (!key) return null;
  const payload = payloadOf(kind, raw.payload);
  if (!payload) return null;
  const ts = finite(raw.ts) && Math.abs(raw.ts - now) <= CLOCK_SKEW_MS ? Math.round(raw.ts) : now;
  return { feedId, kind, key, ts, payload } as FeedEvent;
}
