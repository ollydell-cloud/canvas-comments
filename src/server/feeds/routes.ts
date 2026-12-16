import { CALLSIGN, ROUTE_MAX_AIRPORTS, type RouteAirport } from "../../shared/protocol.js";
import { routeFits } from "../../shared/geo.js";
import { boundedBody } from "./poll.js";

/**
 * Flights' routes by callsign, from the VRS standing data (https://github.com/vradarserver/standing-data,
 * public domain, CC0): routes in one CSV file per airline, airports in files by the first two
 * letters of their code, and airlines with their IATA and ICAO codes. Files are fetched from GitHub
 * when first needed, a few at a time, and kept for a day; one that fails is tried again after a while.
 *
 * Feeds ask synchronously (routeNow()): what's known now, starting to fetch what isn't, so a route
 * appears with the aircraft's next update. The flight search asks asynchronously (resolve()).
 */

export const STANDING_DATA = "https://raw.githubusercontent.com/vradarserver/standing-data/main";
/** Kept this long, then fetched again: the data changes daily, a route rarely. */
const KEEP_MS = 24 * 60 * 60 * 1000;
/** A file that couldn't be fetched is tried again after this. */
const RETRY_MS = 30 * 60 * 1000;
/** Larger files are refused: the largest airline's routes are a few hundred KB. */
const MAX_BYTES = 4 * 1024 * 1024;
/** Files fetched at once, at most: an airport's first update can need dozens. */
const AT_ONCE = 4;
const TIMEOUT_MS = 20_000;

/** One CSV file's rows, as arrays of fields: quoted fields may hold commas and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const body = text.replace(/^﻿/, "");
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

/** Rows as objects by the header row's names. */
function records(text: string): Record<string, string>[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  return rows.map((r) => Object.fromEntries(head.map((name, i) => [name.trim(), (r[i] ?? "").trim()])));
}

export interface Airline {
  icao: string;
  iata: string | null;
  name: string;
}

/**
 * A callsign or flight number split as the standing data does: an airline code (three letters ICAO,
 * or two characters IATA) and a number without leading zeros, of up to four characters, the last one
 * or two maybe letters. Spaces and case don't matter ("at 270" is AT 270). Null when it isn't one.
 */
export function splitCallsign(text: string): { code: string; number: string } | null {
  const m = /^([A-Z]{3}|[A-Z]{2}|[A-Z]\d|\d[A-Z])(\d[A-Z0-9]*)$/.exec(text.toUpperCase().replace(/\s+/g, ""));
  if (!m) return null;
  // Leading zeros go, but a number left empty or only letters gets one back (the standing data's rule).
  let number = m[2]!.replace(/^0+/, "");
  if (!/^\d/.test(number)) number = `0${number}`;
  if (!/^(?:\d{1,4}|\d{1,3}[A-Z]|\d{1,2}[A-Z]{2})$/.test(number)) return null;
  return { code: m[1]!, number };
}

interface Entry<T> {
  value: T | null;
  until: number;
  pending: Promise<void> | null;
}

export interface RouteBookOptions {
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  log?: (message: string, error: unknown) => void;
}

/** What the flight search found: the callsign to follow, its airline, and its route when known. */
export interface FlightMatch {
  callsign: string;
  airline: Airline | null;
  route: RouteAirport[] | null;
}

export class RouteBook {
  private readonly fetch: typeof globalThis.fetch;
  private readonly now: () => number;
  private readonly log: (message: string, error: unknown) => void;
  private readonly files = new Map<string, Entry<unknown>>();
  private running = 0;
  private readonly queue: (() => void)[] = [];

  constructor({ fetch = globalThis.fetch, now = Date.now, log = () => {} }: RouteBookOptions = {}) {
    this.fetch = fetch;
    this.now = now;
    this.log = log;
  }

  /**
   * The route of the aircraft calling itself `callsign` at `at`, from what's loaded: its airports,
   * or null when there's none or it doesn't fit where the aircraft is (routeFits()). Undefined while
   * a file it needs is still being fetched, which this starts.
   */
  routeNow(callsign: string | null, at: { lat: number; lon: number }): RouteAirport[] | null | undefined {
    if (!callsign || !CALLSIGN.test(callsign)) return null;
    const route = this.routeOf(callsign);
    if (!route) return route;
    return routeFits(route, at) ? route : null;
  }

  /**
   * A flight number or callsign typed in the search ("AT270", "RAM 270", "ba256"): the callsign to
   * follow, with its airline and route. An IATA airline code is turned into the ICAO one; when
   * several airlines share it, the one with a route for that number. Null when it isn't a flight number.
   */
  async resolve(text: string): Promise<FlightMatch | null> {
    const split = splitCallsign(text);
    if (!split) return null;
    const airlines = await this.load("airlines/schema-01/airlines.csv", parseAirlines);
    let candidates: Airline[];
    if (split.code.length === 3) {
      const known = airlines?.byIcao.get(split.code);
      candidates = [known ?? { icao: split.code, iata: null, name: "" }];
    } else candidates = airlines?.byIata.get(split.code) ?? [];
    if (candidates.length === 0) return null;
    for (const airline of candidates) await this.load(routeFile(airline.icao), parseRoutes);
    const withRoute = candidates.find((a) => this.peek<RouteFile>(routeFile(a.icao))?.has(a.icao + split.number)) ?? candidates[0]!;
    const callsign = withRoute.icao + split.number;
    if (!CALLSIGN.test(callsign)) return null;
    for (let tries = 0; tries < 2; tries++) {
      const route = this.routeOf(callsign);
      if (route !== undefined) return { callsign, airline: withRoute.name ? withRoute : null, route };
      await Promise.all([...this.files.values()].map((e) => e.pending));
    }
    return { callsign, airline: withRoute.name ? withRoute : null, route: null };
  }

  /** The route's airports from what's loaded; undefined while loading what's missing (started here). */
  private routeOf(callsign: string): RouteAirport[] | null | undefined {
    const path = routeFile(callsign.slice(0, 3));
    const routes = this.peekOrLoad(path, parseRoutes);
    if (routes === undefined) {
      // Once the airline's routes are in, fetch the airports at once, not at the aircraft's next update.
      void this.load(path, parseRoutes).then(() => this.routeOf(callsign));
      return undefined;
    }
    const codes = routes?.get(callsign);
    if (!codes || codes.length < 2 || codes.length > ROUTE_MAX_AIRPORTS) return null;
    const airports: RouteAirport[] = [];
    let loading = false;
    for (const code of codes) {
      const file = this.peekOrLoad(airportFile(code), parseAirports);
      if (file === undefined) loading = true;
      else {
        const airport = file?.get(code);
        if (!airport) return null;
        airports.push(airport);
      }
    }
    return loading ? undefined : airports;
  }

  /** A loaded file's contents: null if it couldn't be fetched or parsed, undefined if not loaded. */
  private peek<T>(path: string): T | null | undefined {
    const entry = this.files.get(path) as Entry<T> | undefined;
    return entry && entry.until > 0 ? entry.value : undefined;
  }

  /** As peek(), and starts fetching the file if it isn't loaded or is out of date. */
  private peekOrLoad<T>(path: string, parse: (text: string) => T): T | null | undefined {
    const entry = this.files.get(path) as Entry<T> | undefined;
    if (!entry || (entry.until <= this.now() && !entry.pending)) void this.load(path, parse);
    return this.peek<T>(path);
  }

  /** The file's contents, fetching it first if needed (once at a time per file). */
  private async load<T>(path: string, parse: (text: string) => T): Promise<T | null> {
    let entry = this.files.get(path) as Entry<T> | undefined;
    if (entry && entry.until > this.now()) return entry.value;
    if (!entry) this.files.set(path, (entry = { value: null, until: 0, pending: null }));
    entry.pending ??= this.fetchFile(path, parse, entry);
    await entry.pending;
    return entry.value;
  }

  private async fetchFile<T>(path: string, parse: (text: string) => T, entry: Entry<T>): Promise<void> {
    await this.turn();
    try {
      const response = await this.fetch(`${STANDING_DATA}/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      // No file: an airline without routes, or a code without airports. Not an error.
      if (response.status === 404) entry.value = parse("");
      else if (!response.ok) throw new Error(`HTTP ${response.status}`);
      else entry.value = parse(new TextDecoder().decode(await boundedBody(response, MAX_BYTES)));
      entry.until = this.now() + KEEP_MS;
    } catch (error) {
      this.log(`Routes: couldn't fetch ${path}`, error);
      // Keep what was there before, if anything, and try again later.
      entry.until = this.now() + RETRY_MS;
    } finally {
      entry.pending = null;
      this.running--;
      this.queue.shift()?.();
    }
  }

  /** Waits for a free slot: at most AT_ONCE files are fetched at the same time. */
  private turn(): Promise<void> {
    if (this.running < AT_ONCE) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve) =>
      this.queue.push(() => {
        this.running++;
        resolve();
      }),
    );
  }
}

type RouteFile = Map<string, string[]>;

/** The file holding an airline's routes: `routes/schema-01/R/RAM-all.csv`. */
const routeFile = (icao: string) => `routes/schema-01/${icao[0]}/${icao}-all.csv`;
/** The file holding an airport: `airports/schema-01/G/GM.csv` for GMMN. */
const airportFile = (code: string) => `airports/schema-01/${code[0]}/${code.slice(0, 2)}.csv`;

/** Callsign → its airports' codes ("GMMN-HECA"). */
function parseRoutes(text: string): RouteFile {
  const routes: RouteFile = new Map();
  for (const r of records(text)) if (r.Callsign && r.AirportCodes) routes.set(r.Callsign, r.AirportCodes.split("-"));
  return routes;
}

function parseAirports(text: string): Map<string, RouteAirport> {
  const airports = new Map<string, RouteAirport>();
  for (const r of records(text)) {
    const lat = Number(r.Latitude);
    const lon = Number(r.Longitude);
    if (!r.Code || !r.Name || !Number.isFinite(lat) || !Number.isFinite(lon) || r.Latitude === "" || r.Longitude === "") continue;
    airports.set(r.Code, { code: r.Code, iata: r.IATA || null, name: r.Name, city: r.Location || null, country: r.CountryISO2 || null, lat, lon });
  }
  return airports;
}

function parseAirlines(text: string): { byIcao: Map<string, Airline>; byIata: Map<string, Airline[]> } {
  const byIcao = new Map<string, Airline>();
  const byIata = new Map<string, Airline[]>();
  for (const r of records(text)) {
    if (!r.ICAO || !/^[A-Z]{3}$/.test(r.ICAO) || !r.Name) continue;
    const airline: Airline = { icao: r.ICAO, iata: r.IATA || null, name: r.Name };
    if (!byIcao.has(airline.icao)) byIcao.set(airline.icao, airline);
    if (airline.iata) byIata.set(airline.iata, [...(byIata.get(airline.iata) ?? []), airline]);
  }
  return { byIcao, byIata };
}
