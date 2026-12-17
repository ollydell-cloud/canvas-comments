import { type StopTime, TRAIN_JOURNEY, type TransitRoute, type TransitStop } from "../../shared/protocol.js";
import { encodePolyline } from "../../shared/polyline.js";
import { HEADERS } from "./digitraffic.js";
import { boundedBody } from "./poll.js";

/** Digitraffic's railway API: one train's timetable, and every station. */
export const RATA = {
  train: (date: string, number: string) => `https://rata.digitraffic.fi/api/v1/trains/${date}/${number}`,
  stations: "https://rata.digitraffic.fi/api/v1/metadata/stations",
};
/** A timetable is asked for again after this, for fresh estimates: the client asks as often (refreshMs). */
const FRESH_MS = 60_000;
/** Stations change seldom: kept a day. */
const STATIONS_MS = 24 * 60 * 60 * 1000;
/** After a failure, how long before asking again. */
const RETRY_MS = 30_000;
const TIMEOUT_MS = 15_000;
/** A long-distance train's timetable is about 40 KB; stations about 150 KB. */
const MAX_BYTES = 2 * 1024 * 1024;
const NAME_MAX = 80;

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

export interface Station {
  name: string;
  lat: number;
  lon: number;
}

/** Stations by short code ("JNS"), named as people say them: "Joensuu", not "Joensuu asema". */
export function parseStations(body: unknown): Map<string, Station> {
  const stations = new Map<string, Station>();
  if (!Array.isArray(body)) return stations;
  for (const s of body as Record<string, unknown>[]) {
    const code = text(s?.stationShortCode);
    const name = text(s?.stationName)
      ?.replace(/\s+asema$/i, "")
      .slice(0, NAME_MAX);
    const lat = num(s?.latitude);
    const lon = num(s?.longitude);
    if (!code || !name || lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    stations.set(code, { name, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 });
  }
  return stations;
}

export type Row = Record<string, unknown>;

function stopTime(row: Row | undefined): StopTime | null {
  const scheduled = iso(row?.scheduledTime);
  if (!row || !scheduled) return null;
  return { scheduled, actual: iso(row.actualTime), estimate: iso(row.liveEstimateTime), late: num(row.differenceInMinutes) };
}

/**
 * One train's journey as a route (TransitRoute), from its Digitraffic timetable: its name ("IC 27",
 * "R train"), and the rest as journeyRoute() makes it. Null when the answer has no train.
 */
export function parseTimetable(id: string, body: unknown, stations: ReadonlyMap<string, Station>): TransitRoute | null {
  const train = (Array.isArray(body) ? body[0] : null) as Row | null;
  const rows = Array.isArray(train?.timeTableRows) ? (train.timeTableRows as Row[]) : null;
  if (!train || !rows) return null;
  const number = num(train.trainNumber);
  const line = text(train.commuterLineID);
  const type = text(train.trainType);
  const name = line ? `${line} train` : `${type ?? "Train"} ${number ?? ""}`.trim();
  return journeyRoute(id, name, rows, stations, "Europe/Helsinki");
}

/**
 * A journey as a route (TransitRoute) from its timetable's rows, in order, each as Digitraffic gives
 * them (`stationShortCode`, `type` ARRIVAL or DEPARTURE, `commercialStop`, `scheduledTime`,
 * `actualTime`, `liveEstimateTime`, `differenceInMinutes`, `commercialTrack`, `cancelled`; Sweden's
 * are made into these, trafikverket.ts): one pattern whose shape runs through every station it
 * passes and whose stops are those where passengers get on or off, each with its arrival and
 * departure times, platform and whether it's cancelled, and the stop it's at or going to next (null
 * when it has left every stop, which a timetable doesn't do: the last has no departure). A station
 * it calls at twice (a ring line) is a second stop, "HKI.2". Its times are read in `timeZone`, the
 * country's. Null with fewer than two stops.
 */
export function journeyRoute(id: string, name: string, rows: Row[], stations: ReadonlyMap<string, Station>, timeZone: string): TransitRoute | null {
  // The path: every station in order, each once in a row.
  const path: { lat: number; lon: number }[] = [];
  let lastCode: string | null = null;
  for (const r of rows) {
    const code = text(r.stationShortCode);
    const s = code ? stations.get(code) : undefined;
    if (!s || code === lastCode) continue;
    path.push(s);
    lastCode = code;
  }

  // The stops: a station's arrival and departure rows together, where passengers can get on or off.
  const stops: Record<string, TransitStop> = {};
  const order: string[] = [];
  const seen = new Map<string, number>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const code = text(r.stationShortCode);
    if (!code || r.commercialStop !== true) continue;
    // An arrival followed by its departure at the same station is one stop.
    const next = rows[i + 1];
    const pair = r.type === "ARRIVAL" && next && text(next.stationShortCode) === code && next.type === "DEPARTURE" ? next : undefined;
    if (pair) i++;
    const station = stations.get(code);
    if (!station) continue;
    const times = seen.get(code) ?? 0;
    seen.set(code, times + 1);
    const stopId = times ? `${code}.${times + 1}` : code;
    const arrival = r.type === "ARRIVAL" ? stopTime(r) : null;
    const departure = r.type === "DEPARTURE" ? stopTime(r) : stopTime(pair);
    stops[stopId] = {
      ...station,
      arrival,
      departure,
      track: text(r.commercialTrack)?.slice(0, 8) ?? null,
      cancelled: r.cancelled === true && (!pair || pair.cancelled === true),
    };
    order.push(stopId);
  }
  if (order.length < 2) return null;

  // Where it is by the timetable: the first stop it hasn't left, skipping cancelled ones; at it when
  // it has arrived there (or it's the first, where it starts), else going to it. At the last once it's there.
  let nextStop: string | null = null;
  let at = false;
  for (const stopId of order) {
    const s = stops[stopId]!;
    if (s.cancelled || s.departure?.actual) continue;
    nextStop = stopId;
    at = s.arrival ? s.arrival.actual !== null : true;
    break;
  }

  return {
    id,
    name,
    color: null,
    destinations: null,
    patterns: [{ direction: 0, name, typicality: 1, shape: encodePolyline(path), stops: order }],
    stops,
    next: nextStop,
    at: nextStop !== null && at,
    timeZone,
    refreshMs: FRESH_MS,
  };
}

interface Entry {
  at: number;
  route?: TransitRoute | null;
  failed?: boolean;
  pending?: Promise<TransitRoute | null>;
}

export interface TrainTimetableOptions {
  /** Looks a journey up, when not Digitraffic's: Trafikverket's for Sweden (trafikverketLookup()). */
  lookup?: (id: string) => Promise<TransitRoute | null>;
  /** Who answers, for the log and errors: "Digitraffic" by default. */
  service?: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  log?: (message: string, error: unknown) => void;
}

/** Thrown when the timetable service couldn't answer: ask again later. */
export class TimetableLookupFailed extends Error {}

/**
 * Trains' journeys as routes: a train's timetable when asked for, kept a minute so everyone watching
 * it shares one request. Finland's from Digitraffic by default, with its stations kept a day; any
 * other country's from `lookup`.
 */
export class TrainTimetables {
  private readonly entries = new Map<string, Entry>();
  private stations: { at: number; map: Promise<Map<string, Station>> } | null = null;
  private readonly fetch: typeof globalThis.fetch;
  private readonly now: () => number;
  private readonly lookup: (id: string) => Promise<TransitRoute | null>;
  private readonly service: string;

  constructor(private readonly options: TrainTimetableOptions = {}) {
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
    this.lookup = options.lookup ?? ((id) => this.request(id));
    this.service = options.service ?? "Digitraffic";
  }

  /** The journey "YYYY-MM-DD_N"; null when there's no such train. Throws TimetableLookupFailed when the service couldn't be asked. */
  async get(id: string): Promise<TransitRoute | null> {
    if (!TRAIN_JOURNEY.test(id)) return null;
    const now = this.now();
    const known = this.entries.get(id);
    if (known?.pending) return known.pending;
    if (known && now - known.at < (known.failed ? RETRY_MS : FRESH_MS)) {
      if (known.failed) throw new TimetableLookupFailed(`${this.service} didn't answer`);
      return known.route ?? null;
    }
    const pending = this.lookup(id).then(
      (route) => {
        this.entries.set(id, { at: this.now(), route });
        return route;
      },
      (error: unknown) => {
        this.entries.set(id, { at: this.now(), failed: true });
        this.options.log?.(`Train timetables: couldn't fetch ${id} from ${this.service}`, error);
        throw new TimetableLookupFailed(`${this.service} didn't answer`);
      },
    );
    this.entries.set(id, { at: now, pending });
    // Journeys from days before aren't asked for again: forget them now and then.
    if (this.entries.size > 500) for (const [key, e] of this.entries) if (!e.pending && now - e.at > FRESH_MS) this.entries.delete(key);
    return pending;
  }

  private async getJson(url: string): Promise<unknown> {
    const response = await this.fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
  }

  private stationsNow(): Promise<Map<string, Station>> {
    const now = this.now();
    if (!this.stations || now - this.stations.at >= STATIONS_MS) {
      const map = this.getJson(RATA.stations).then(parseStations);
      this.stations = { at: now, map };
      // A failure isn't kept: the next lookup tries again.
      map.catch(() => (this.stations = null));
    }
    return this.stations.map;
  }

  private async request(id: string): Promise<TransitRoute | null> {
    const [date, number] = id.split("_") as [string, string];
    const [stations, body] = await Promise.all([this.stationsNow(), this.getJson(RATA.train(date, number))]);
    return parseTimetable(id, body, stations);
  }
}
