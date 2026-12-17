import { TRAIN_JOURNEY, type TransitRoute } from "../../shared/protocol.js";
import { boundedBody } from "./poll.js";
import { type Row, type Station, journeyRoute } from "./trainTimetables.js";

/**
 * Trafikverket's open API (https://data.trafikverket.se/): Sweden's train timetables and stations,
 * free with a key. Every question is an XML query POSTed to one address, the key inside it.
 */
export const TRAFIKVERKET_URL = "https://api.trafikinfo.trafikverket.se/v2/data.json";
/** Stations change seldom: kept a day. */
const STATIONS_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 15_000;
/** Every station is about 1 MB; a train's announcements over a few days some tens of KB. */
const MAX_BYTES = 8 * 1024 * 1024;
const NAME_MAX = 80;
const DAY_MS = 24 * 60 * 60 * 1000;

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The query for every station's name, signature and position. */
export function stationsQuery(apiKey: string): string {
  return (
    `<REQUEST><LOGIN authenticationkey="${xml(apiKey)}"/>` +
    `<QUERY objecttype="TrainStation" schemaversion="1.5">` +
    `<INCLUDE>LocationSignature</INCLUDE><INCLUDE>AdvertisedLocationName</INCLUDE><INCLUDE>Geometry.WGS84</INCLUDE>` +
    `</QUERY></REQUEST>`
  );
}

/**
 * The query for train `number`'s announcements from the day before `date` to the day after, since a
 * number runs every day: those of the journey that left on `date` are picked out by
 * `ScheduledDepartureDateTime` (timetableRows()), rather than trusting a filter on a date-time.
 */
export function journeyQuery(apiKey: string, date: string, number: string): string {
  const day = Date.parse(`${date}T00:00:00Z`);
  const from = new Date(day - DAY_MS).toISOString().slice(0, 10);
  const to = new Date(day + 2 * DAY_MS).toISOString().slice(0, 10);
  const fields = [
    "ActivityType",
    "Advertised",
    "AdvertisedTimeAtLocation",
    "EstimatedTimeAtLocation",
    "TimeAtLocation",
    "LocationSignature",
    "TrackAtLocation",
    "Canceled",
    "Deleted",
    "ProductInformation",
    "ScheduledDepartureDateTime",
  ];
  return (
    `<REQUEST><LOGIN authenticationkey="${xml(apiKey)}"/>` +
    `<QUERY objecttype="TrainAnnouncement" schemaversion="1.9" orderby="AdvertisedTimeAtLocation">` +
    `<FILTER><AND><EQ name="AdvertisedTrainIdent" value="${xml(number)}"/>` +
    `<GTE name="AdvertisedTimeAtLocation" value="${from}T00:00:00"/><LT name="AdvertisedTimeAtLocation" value="${to}T00:00:00"/></AND></FILTER>` +
    fields.map((f) => `<INCLUDE>${f}</INCLUDE>`).join("") +
    `</QUERY></REQUEST>`
  );
}

/** Trafikverket's answer's first result's objects of `type`; throws with its message when it's an error. */
export function resultOf(body: unknown, type: string): Row[] {
  const result = (body as { RESPONSE?: { RESULT?: unknown } })?.RESPONSE?.RESULT;
  const first = (Array.isArray(result) ? result[0] : null) as Row | null;
  const error = first?.ERROR as Row | undefined;
  if (error) throw new Error(`Trafikverket: ${text(error.MESSAGE) ?? "error"}`.slice(0, 200));
  const objects = first?.[type];
  return Array.isArray(objects) ? (objects as Row[]) : [];
}

/** Stations by signature ("Ks"), from TrainStation objects: their WGS84 position is "POINT (lon lat)". */
export function parseStations(objects: Row[]): Map<string, Station> {
  const stations = new Map<string, Station>();
  for (const s of objects) {
    const code = text(s?.LocationSignature);
    const name = text(s?.AdvertisedLocationName)?.slice(0, NAME_MAX);
    const point = /^POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/.exec(text((s?.Geometry as Row | undefined)?.WGS84) ?? "");
    if (!code || !name || !point) continue;
    const [lon, lat] = [Number(point[1]), Number(point[2])];
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    stations.set(code, { name, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 });
  }
  return stations;
}

const time = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);
const isoOf = (v: unknown): string | undefined => {
  const t = time(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

/**
 * One journey's announcements as timetable rows in Digitraffic's shape, for journeyRoute(): those of
 * the journey that left on `date` (its `ScheduledDepartureDateTime`, a local midnight), not deleted,
 * in time order with an arrival before the departure at the same time. `Advertised` ones are where
 * passengers get on or off; the others, places it only passes, still draw its path. How late is from
 * the actual time, else the estimate, in whole minutes.
 */
export function timetableRows(objects: Row[], date: string): Row[] {
  const rows: Row[] = [];
  for (const a of objects) {
    if (a?.Deleted === true || !text(a?.ScheduledDepartureDateTime)?.startsWith(date)) continue;
    const scheduled = time(a.AdvertisedTimeAtLocation);
    const type = a.ActivityType === "Ankomst" ? "ARRIVAL" : a.ActivityType === "Avgang" ? "DEPARTURE" : null;
    if (!type || !Number.isFinite(scheduled)) continue;
    const seen = time(a.TimeAtLocation);
    const expected = time(a.EstimatedTimeAtLocation);
    const late = Number.isFinite(seen) ? seen : expected;
    rows.push({
      stationShortCode: text(a.LocationSignature),
      type,
      commercialStop: a.Advertised === true,
      scheduledTime: new Date(scheduled).toISOString(),
      actualTime: isoOf(a.TimeAtLocation),
      liveEstimateTime: isoOf(a.EstimatedTimeAtLocation),
      differenceInMinutes: Number.isFinite(late) ? Math.round((late - scheduled) / 60_000) : undefined,
      commercialTrack: text(a.TrackAtLocation) ?? undefined,
      cancelled: a.Canceled === true,
      product: text(((a.ProductInformation as Row[] | undefined)?.[0] as Row | undefined)?.Description),
    });
  }
  return rows
    .map((r, i) => ({ r, i, t: Date.parse(r.scheduledTime as string) }))
    .sort((a, b) => a.t - b.t || (a.r.type === b.r.type ? a.i - b.i : a.r.type === "ARRIVAL" ? -1 : 1))
    .map(({ r }) => r);
}

/**
 * A Swedish train's journey ("2026-12-17_8955") as a route, from its announcements: named by its
 * operator's product and number ("Värmlandstrafik 8955"), else "Train 8955", its times read in
 * Swedish time. Null when there's no such journey.
 */
export function parseJourney(id: string, objects: Row[], stations: ReadonlyMap<string, Station>): TransitRoute | null {
  const [date, number] = id.split("_") as [string, string];
  const rows = timetableRows(objects, date);
  const product = rows.map((r) => r.product as string | null).find(Boolean);
  return journeyRoute(id, product ? `${product} ${number}` : `Train ${number}`, rows, stations, "Europe/Stockholm");
}

export interface TrafikverketOptions {
  /** Trafikverket's key (TRAFIKVERKET_API_KEY). Never logged. */
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/**
 * Looks Swedish trains' journeys up at Trafikverket, for TrainTimetables' `lookup`: the train's
 * announcements each time, and the stations, kept a day.
 */
export function trafikverketLookup({ apiKey, fetch = globalThis.fetch, now = Date.now }: TrafikverketOptions): (id: string) => Promise<TransitRoute | null> {
  let stations: { at: number; map: Promise<Map<string, Station>> } | null = null;

  const ask = async (query: string, type: string): Promise<Row[]> => {
    const response = await fetch(TRAFIKVERKET_URL, {
      method: "POST",
      headers: { "Content-Type": "text/xml", Accept: "application/json" },
      body: query,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = response.headers.get("content-type")?.includes("json")
      ? (JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES))) as unknown)
      : null;
    // An error's answer says why (a wrong key: "Invalid authentication"), and never quotes the key.
    const objects = resultOf(body, type);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return objects;
  };

  const stationsNow = (): Promise<Map<string, Station>> => {
    const t = now();
    if (!stations || t - stations.at >= STATIONS_MS) {
      const map = ask(stationsQuery(apiKey), "TrainStation").then(parseStations);
      stations = { at: t, map };
      // A failure isn't kept: the next lookup tries again.
      map.catch(() => (stations = null));
    }
    return stations.map;
  };

  return async (id) => {
    if (!TRAIN_JOURNEY.test(id)) return null;
    const [date, number] = id.split("_") as [string, string];
    const [map, objects] = await Promise.all([stationsNow(), ask(journeyQuery(apiKey, date, number), "TrainAnnouncement")]);
    return parseJourney(id, objects, map);
  };
}
