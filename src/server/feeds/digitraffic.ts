import { CURRENT_FOR_MS } from "../../shared/feeds.js";
import { TRAIN_JOURNEY, type VehicleKind } from "../../shared/protocol.js";
import { aisShipKind } from "./ais.js";
import { type Clock, realClock, type FeedSource } from "./hub.js";
import type { RawEvent } from "./normalize.js";
import { ChangeFilter, RetryLater, boundedBody, pollingSource } from "./poll.js";

/**
 * Fintraffic's open traffic data, Digitraffic (https://www.digitraffic.fi/en/): no key or account,
 * under CC BY 4.0. It asks every client to name itself in a `Digitraffic-User` header and to accept
 * gzip, and answers 429 to clients that ask too often.
 */
export const DIGITRAFFIC = {
  shipLocations: "https://meri.digitraffic.fi/api/ais/v1/locations",
  ships: "https://meri.digitraffic.fi/api/ais/v1/vessels",
  trainLocations: "https://rata.digitraffic.fi/api/v1/train-locations/latest",
  trainsGraphql: "https://rata.digitraffic.fi/api/v2/graphql/graphql",
};
export const HEADERS = { "Digitraffic-User": "canvas-comments", "Accept-Encoding": "gzip", Accept: "application/json" };
/** All ships' positions are about 350 KB, their names and types about 250 KB. */
const MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_RETRY_MS = 5 * 60_000;
const KNOTS_TO_KMH = 1.852;
/** Under this a ship is stopped (hollow): a ship at anchor or moored drifts a little. */
const STOPPED_KNOTS = 0.5;
/** Ships' names and types change seldom (a new ship, a corrected name): fetched this often. */
const SHIPS_EVERY_MS = 30 * 60_000;
/** Which trains are running and their types: fetched this often, and when an unknown train appears. */
const TRAINS_EVERY_MS = 5 * 60_000;
/** Train labels kept, a few days' worth, before starting again from those running. */
const MAX_LABELS = 10_000;
/** A train must move this far (metres) for its heading to be worked out again. */
const MOVED_M = 20;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

/** A ship's name and AIS type, from Digitraffic's vessels list. */
export interface ShipFacts {
  name: string;
  type: number | null;
}

/** Digitraffic's vessels list as ship facts by MMSI. */
export function shipsByMmsi(body: unknown): Map<number, ShipFacts> {
  const ships = new Map<number, ShipFacts>();
  if (!Array.isArray(body)) return ships;
  for (const v of body as Record<string, unknown>[]) {
    const mmsi = num(v?.mmsi);
    if (mmsi !== null) ships.set(mmsi, { name: text(v.name), type: num(v.shipType) });
  }
  return ships;
}

/**
 * Ships as positions, from Digitraffic's AIS locations (GeoJSON features, `properties` in AIS's own
 * units): key the MMSI, label the ship's name, speed over ground from knots to km/h (unknown at
 * 102.3; stopped under half a knot), heading the ship's own (unknown at 511), else its course (at
 * 360). Its kind is from its AIS type (aisShipKind()), a ship when it isn't known. Positions older
 * than a map shows (CURRENT_FOR_MS) are left out: the list keeps ships that stopped reporting days ago.
 */
export function shipsToEvents(body: unknown, ships: Map<number, ShipFacts>, now: number): RawEvent[] {
  const features = (body as { features?: unknown })?.features;
  if (!Array.isArray(features)) return [];
  const events: RawEvent[] = [];
  for (const f of features as { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }[]) {
    const p = f?.properties;
    const at = f?.geometry?.coordinates;
    const mmsi = num(p?.mmsi);
    const ts = num(p?.timestampExternal);
    if (!p || mmsi === null || ts === null || !Array.isArray(at)) continue;
    const [lon, lat] = [num(at[0]), num(at[1])];
    if (lat === null || lon === null || now - ts > CURRENT_FOR_MS.geo_point!) continue;
    const sog = num(p.sog);
    const heading = num(p.heading);
    const cog = num(p.cog);
    const facts = ships.get(mmsi);
    const vehicle: VehicleKind = aisShipKind(facts?.type) ?? "ship";
    events.push({
      key: String(mmsi),
      ts,
      payload: {
        lat,
        lon,
        heading: heading !== null && heading < 360 ? heading : cog !== null && cog < 360 ? cog : null,
        speed: sog === null || sog > 102 ? null : sog < STOPPED_KNOTS ? 0 : sog * KNOTS_TO_KMH,
        label: facts?.name || null,
        vehicle,
      },
    });
  }
  return events;
}

/** Train types whose codes don't read as names; others keep their code ("IC 27", "S 47", "HDM 732"). */
const TRAIN_TYPES: Record<string, string> = { T: "Freight", PYO: "Night train", MUS: "Museum train", VET: "Locomotive", VEV: "Locomotive" };

/** The running trains' labels, by departure date and number, from Digitraffic's GraphQL answer. */
export function trainLabels(body: unknown): Map<string, string> {
  const labels = new Map<string, string>();
  const trains = (body as { data?: { currentlyRunningTrains?: unknown } })?.data?.currentlyRunningTrains;
  if (!Array.isArray(trains)) return labels;
  for (const t of trains as Record<string, unknown>[]) {
    const n = num(t?.trainNumber);
    if (n === null) continue;
    const line = text(t.commuterLineid);
    const type = text((t.trainType as { name?: unknown } | undefined)?.name);
    const name = line ? `${line} train` : TRAIN_TYPES[type] ? `${TRAIN_TYPES[type]} ${n}` : type ? `${type} ${n}` : `Train ${n}`;
    labels.set(`${text(t.departureDate)}/${n}`, name);
  }
  return labels;
}

/** Degrees clockwise from north, from one point to another (both degrees). */
export function bearing(from: { lat: number; lon: number }, to: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const [φ1, φ2, Δλ] = [from.lat * rad, to.lat * rad, (to.lon - from.lon) * rad];
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

/** Metres between two nearby points: flat-earth, plenty for a train's last few seconds. */
function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const k = 111_320;
  return Math.hypot((b.lat - a.lat) * k, (b.lon - a.lon) * k * Math.cos((a.lat * Math.PI) / 180));
}

/** Where each train was, for its heading: Digitraffic gives trains' positions and speeds, not headings. */
export type TrainTrail = Map<string, { lat: number; lon: number; heading: number | null }>;

/**
 * Trains as positions, from Digitraffic's latest train locations: key the train number (numbers are
 * reused each day, but a train is seldom still running when the next day's of that number starts),
 * label from `labels` ("IC 27", "A train", "Freight 54702", else "Train 27"), its journey as `transit.route` ("2026-12-16_27"),
 * speed in km/h as given. Their heading is worked out from where each was before (`trail`, which
 * this updates), once it has moved 20 m; until then it's unknown.
 */
export function trainsToEvents(body: unknown, labels: Map<string, string>, trail: TrainTrail): RawEvent[] {
  if (!Array.isArray(body)) return [];
  const events: RawEvent[] = [];
  for (const t of body as Record<string, unknown>[]) {
    const n = num(t?.trainNumber);
    const at = (t?.location as { coordinates?: unknown } | undefined)?.coordinates;
    const ts = Date.parse(text(t?.timestamp));
    if (n === null || !Array.isArray(at) || !Number.isFinite(ts)) continue;
    const [lon, lat] = [num(at[0]), num(at[1])];
    if (lat === null || lon === null) continue;
    const key = String(n);
    const before = trail.get(key);
    const here = { lat, lon };
    const moved = before && metres(before, here) >= MOVED_M;
    const heading = moved ? bearing(before, here) : (before?.heading ?? null);
    if (!before || moved) trail.set(key, { ...here, heading });
    // Its journey, for its timetable (TrainTimetables): its departure date and number.
    const journey = `${text(t.departureDate)}_${n}`;
    events.push({
      key,
      ts,
      payload: {
        lat,
        lon,
        heading,
        speed: num(t.speed),
        label: labels.get(`${text(t.departureDate)}/${n}`) ?? `Train ${n}`,
        vehicle: "train",
        ...(TRAIN_JOURNEY.test(journey) ? { transit: { route: journey, direction: null, stop: null, at: false } } : {}),
      },
    });
  }
  return events;
}

export interface DigitrafficOptions {
  everyMs: number;
  clock?: Clock;
  fetch?: typeof globalThis.fetch;
  log?: (message: string, error: unknown) => void;
}

/** One request to Digitraffic: its JSON, or RetryLater on a 429. */
async function getJson(fetch: typeof globalThis.fetch, url: string, signal: AbortSignal, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, { ...init, signal, headers: { ...HEADERS, ...(init.headers as Record<string, string>) } });
  if (response.status === 429) {
    const seconds = Number(response.headers.get("retry-after"));
    throw new RetryLater(seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_MS, "Digitraffic asked to slow down");
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
}

/**
 * Ships in Finnish waters and the northern Baltic (geo_point), from Digitraffic's AIS data: every
 * ship's latest position each poll, and their names and types every half hour. A ship is sent when
 * it reported again, so one moored, which reports every few minutes, stays on the map.
 */
export function digitrafficShips({ everyMs, clock = realClock, fetch = globalThis.fetch, log }: DigitrafficOptions): FeedSource {
  return pollingSource({
    name: "Digitraffic ships",
    everyMs,
    timeoutMs: 20_000,
    clock,
    log,
    poller() {
      const filter = new ChangeFilter();
      let ships = new Map<number, ShipFacts>();
      let shipsAt = -Infinity;
      return async (signal) => {
        const now = clock.now();
        if (now - shipsAt >= SHIPS_EVERY_MS) {
          ships = shipsByMmsi(await getJson(fetch, DIGITRAFFIC.ships, signal));
          shipsAt = now;
        }
        const from = now - CURRENT_FOR_MS.geo_point!;
        const body = await getJson(fetch, `${DIGITRAFFIC.shipLocations}?from=${from}`, signal);
        return shipsToEvents(body, ships, now).filter((e) => filter.changed(String(e.key), String(e.ts)));
      };
    },
  });
}

const RUNNING_TRAINS = "{ currentlyRunningTrains { trainNumber departureDate commuterLineid trainType { name } } }";

/**
 * Trains in Finland (geo_point), from Digitraffic's railway data: the latest positions each poll
 * (passenger, commuter and freight trains), and which are running, with their types, every 5
 * minutes or when one appears that isn't known yet.
 */
export function digitrafficTrains({ everyMs, clock = realClock, fetch = globalThis.fetch, log }: DigitrafficOptions): FeedSource {
  return pollingSource({
    name: "Digitraffic trains",
    everyMs,
    clock,
    log,
    poller() {
      const filter = new ChangeFilter();
      const trail: TrainTrail = new Map();
      let labels = new Map<string, string>();
      let labelsAt = -Infinity;
      return async (signal) => {
        const body = await getJson(fetch, DIGITRAFFIC.trainLocations, signal);
        const now = clock.now();
        const unknown =
          Array.isArray(body) &&
          body.some((t: { departureDate?: unknown; trainNumber?: unknown }) => !labels.has(`${text(t?.departureDate)}/${num(t?.trainNumber)}`));
        if (now - labelsAt >= TRAINS_EVERY_MS || (unknown && now - labelsAt >= everyMs * 4)) {
          const answer = await getJson(fetch, DIGITRAFFIC.trainsGraphql, signal, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: RUNNING_TRAINS }),
          });
          // Kept once known: a train can still report its position after it's no longer listed as running.
          const fresh = trainLabels(answer);
          labels = labels.size > MAX_LABELS ? fresh : new Map([...labels, ...fresh]);
          labelsAt = now;
        }
        // Forget trains no longer reported, so the trail doesn't grow day after day.
        const reported = new Set(Array.isArray(body) ? body.map((t: { trainNumber?: unknown }) => String(num(t?.trainNumber))) : []);
        for (const key of trail.keys()) if (!reported.has(key)) trail.delete(key);
        return trainsToEvents(body, labels, trail).filter((e) => filter.changed(String(e.key), `${String(e.ts)}`));
      };
    },
  });
}
