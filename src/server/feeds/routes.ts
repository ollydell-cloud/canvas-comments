import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import nodePath from "node:path";
import { CALLSIGN, ROUTE_MAX_AIRPORTS, type RouteAirport } from "../../shared/protocol.js";
import { routeFits } from "../../shared/geo.js";
import { boundedBody } from "./poll.js";

/**
 * Flights' routes by callsign, from the VRS standing data (https://github.com/vradarserver/standing-data,
 * public domain, CC0): routes in one CSV file per airline, airports in files by the first two
 * letters of their code, and airlines with their IATA and ICAO codes. Files are fetched from GitHub
 * when first needed, a few at a time, and kept for a day; one that fails is tried again after a while.
 * With `dir`, each file is also kept on disk with its ETag and when it was fetched, so a restart reads
 * it back rather than fetching it again; after a day it's asked for with If-None-Match, and an
 * unchanged file costs GitHub's empty 304. A disk copy also stands in when GitHub can't be reached.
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
  /** GitHub's ETag for what's held, to ask whether it changed. */
  etag?: string | null;
}

/** What's kept on disk beside each file: its ETag and when it was fetched or last found unchanged. */
interface DiskMeta {
  etag: string | null;
  fetchedAt: number;
}

/** A standing-data path, safe to put under the cache folder: letters, digits, dashes, dots and slashes, no "..". */
const SAFE_PATH = /^(?!.*\.\.)[A-Za-z0-9/_.-]+$/;

export interface RouteBookOptions {
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  log?: (message: string, error: unknown) => void;
  /** A folder to keep the files in between restarts (DATA_DIR/cache/routes); none: memory only. */
  dir?: string | null;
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
  private readonly dir: string | null;
  private readonly files = new Map<string, Entry<unknown>>();
  private running = 0;
  private readonly queue: (() => void)[] = [];

  constructor({ fetch = globalThis.fetch, now = Date.now, log = () => {}, dir = null }: RouteBookOptions = {}) {
    this.dir = dir;
    this.fetch = fetch;
    this.now = now;
    this.log = log;
  }

  /**
   * The route of the aircraft calling itself `callsign` at `at`, from what's loaded: its airports,
   * or null when there's none or it doesn't fit where the aircraft is (routeFits()). Undefined while
   * a file it needs is still being fetched, which this starts.
   */
  routeNow(callsign: string | null, at: { lat: number; lon: number; heading?: number | null }): RouteAirport[] | null | undefined {
    if (!callsign || !CALLSIGN.test(callsign)) return null;
    const route = this.routeOf(callsign);
    if (!route) return route;
    return routeFits(route, at, at.heading ?? null) ? route : null;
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
    // A copy on disk from before a restart, fresh enough: no request at all.
    const disk = entry.value === null ? await this.readDisk(path) : null;
    if (disk && disk.meta.fetchedAt + KEEP_MS > this.now()) {
      entry.value = parse(disk.text);
      entry.etag = disk.meta.etag;
      entry.until = disk.meta.fetchedAt + KEEP_MS;
      entry.pending = null;
      return;
    }
    await this.turn();
    try {
      const etag = entry.etag ?? disk?.meta.etag ?? null;
      const response = await this.fetch(`${STANDING_DATA}/${path}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: etag ? { "If-None-Match": etag } : {},
      });
      if (response.status === 304) {
        // Unchanged: keep what's held (or on disk), for another day.
        if (entry.value === null) {
          const text = disk?.text ?? (await this.readDisk(path))?.text;
          if (text === undefined) throw new Error("304 without a copy");
          entry.value = parse(text);
        }
        await this.writeDisk(path, null, { etag, fetchedAt: this.now() });
      } else {
        let text: string;
        // No file: an airline without routes, or a code without airports. Not an error.
        if (response.status === 404) text = "";
        else if (!response.ok) throw new Error(`HTTP ${response.status}`);
        else text = new TextDecoder().decode(await boundedBody(response, MAX_BYTES));
        entry.value = parse(text);
        entry.etag = response.status === 404 ? null : response.headers.get("etag");
        await this.writeDisk(path, text, { etag: entry.etag, fetchedAt: this.now() });
      }
      entry.until = this.now() + KEEP_MS;
    } catch (error) {
      this.log(`Routes: couldn't fetch ${path}`, error);
      // Keep what was there before, else an old copy on disk, and try again later.
      if (entry.value === null && disk) entry.value = parse(disk.text);
      entry.until = this.now() + RETRY_MS;
    } finally {
      entry.pending = null;
      this.running--;
      this.queue.shift()?.();
    }
  }

  /** The file kept on disk and its meta, or null when there's none (or no folder). */
  private async readDisk(path: string): Promise<{ text: string; meta: DiskMeta } | null> {
    if (!this.dir || !SAFE_PATH.test(path)) return null;
    const file = nodePath.join(this.dir, path);
    try {
      const [text, meta] = await Promise.all([readFile(file, "utf8"), readFile(`${file}.meta.json`, "utf8")]);
      const parsed = JSON.parse(meta) as Partial<DiskMeta>;
      if (typeof parsed.fetchedAt !== "number") return null;
      return { text, meta: { etag: typeof parsed.etag === "string" ? parsed.etag : null, fetchedAt: parsed.fetchedAt } };
    } catch {
      return null;
    }
  }

  /** Keeps the file (`text`; null: unchanged, only its meta) on disk, each written whole and then renamed. */
  private async writeDisk(path: string, text: string | null, meta: DiskMeta): Promise<void> {
    if (!this.dir || !SAFE_PATH.test(path)) return;
    const file = nodePath.join(this.dir, path);
    const write = async (to: string, data: string) => {
      await writeFile(`${to}.tmp`, data);
      await rename(`${to}.tmp`, to);
    };
    try {
      await mkdir(nodePath.dirname(file), { recursive: true });
      if (text !== null) await write(file, text);
      await write(`${file}.meta.json`, JSON.stringify(meta));
    } catch (error) {
      // Memory still has it: only the next restart fetches it again.
      this.log(`Routes: couldn't keep ${path} on disk`, error);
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
