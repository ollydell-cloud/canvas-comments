// Where a visitor roughly is, from their network's address (IP geolocation), for "Use my location"
// when the device can't say (GET /api/locate). Addresses are looked up in DB-IP's free "IP to City
// Lite" database (CC BY 4.0: credit "IP Geolocation by DB-IP"), kept on the server and refreshed
// monthly, so no address leaves the server. Nothing about the visitor is logged or saved.

import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { createGunzip } from "node:zlib";
import { type CityResponse, Reader } from "mmdb-lib";

/** A place by latitude and longitude, with the city and country (ISO code) when the database knows them. */
export interface Located {
  lat: number;
  lon: number;
  city: string | null;
  country: string | null;
}

/** DB-IP publishes a new free city database each month, as dbip-city-lite-YYYY-MM.mmdb.gz. */
export const DBIP = "https://download.db-ip.com/free";
export const dbipUrl = (month: string) => `${DBIP}/dbip-city-lite-${month}.mmdb.gz`;
const FILE = /^dbip-city-lite-(\d{4}-\d{2})\.mmdb$/;
/** How often to look for a newer month's database (a failed download is tried again then too). */
const CHECK_MS = 24 * 60 * 60_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/** "2026-12" for a time in December 2026 (UTC), and the month before it. */
export const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);
export const monthBefore = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/**
 * Whether an address is on a private or local network (loopback, 10/8, 172.16/12, 192.168/16,
 * link-local, IPv6 unique-local), which no database can place.
 */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const parts = v4.split(".").map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts as [number, number, number, number];
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80:") || !v6.includes(":");
}

/** A database record as a place, or null when it has no coordinates. */
export function placeFrom(record: CityResponse | null | undefined): Located | null {
  const lat = record?.location?.latitude;
  const lon = record?.location?.longitude;
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return { lat, lon, city: text(record?.city?.names?.en, 80), country: text(record?.country?.iso_code, 2) };
}

/** What looks addresses up in a database file: mmdb-lib's Reader, or a stand-in in tests. */
export interface Lookup {
  get(ip: string): CityResponse | null;
}

export interface LocatorOptions {
  /** The folder the database is kept in (DATA_DIR/cache, left out of backups). */
  dir: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  open?: (bytes: Buffer) => Lookup;
  log?: (message: string, error?: unknown) => void;
}

/** Looks addresses up in the newest DB-IP city database it has, downloading a newer one each month. */
export class IpLocator {
  private lookup: Lookup | null = null;
  private month: string | null = null;
  private checking: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly fetch: typeof globalThis.fetch;
  private readonly now: () => number;
  private readonly open: (bytes: Buffer) => Lookup;

  constructor(private readonly options: LocatorOptions) {
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
    this.open = options.open ?? ((bytes) => new Reader<CityResponse>(bytes));
  }

  /** The month of the database in use, or null before one is loaded. */
  get loaded(): string | null {
    return this.month;
  }

  /** Loads the database already on disk, gets a newer one if there is one, and checks again daily. */
  start(): Promise<void> {
    this.timer ??= setInterval(() => void this.refresh(), CHECK_MS);
    this.timer.unref?.();
    return this.refresh();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Where `ip` roughly is, or null if it's private, unknown to the database, or there's no database yet. */
  locate(ip: string): Located | null {
    if (!this.lookup || isPrivateAddress(ip)) return null;
    try {
      return placeFrom(this.lookup.get(ip.startsWith("::ffff:") ? ip.slice(7) : ip));
    } catch {
      return null; // not an address the reader can parse
    }
  }

  /** Loads the newest file on disk if none is loaded, then downloads this month's (or last month's) if it's newer. */
  refresh(): Promise<void> {
    this.checking ??= this.check().finally(() => (this.checking = null));
    return this.checking;
  }

  private async check(): Promise<void> {
    const { dir } = this.options;
    if (!this.lookup) {
      const kept = (await this.files()).at(-1);
      if (kept) await this.load(path.join(dir, kept.name), kept.month);
    }
    const current = monthOf(this.now());
    // Early in a month DB-IP may not have published yet: then last month's will do.
    for (const month of [current, monthBefore(current)]) {
      if (this.month && this.month >= month) return;
      if (await this.download(month)) return;
    }
  }

  private async files(): Promise<{ name: string; month: string }[]> {
    try {
      return (await readdir(this.options.dir))
        .map((name) => ({ name, month: FILE.exec(name)?.[1] }))
        .filter((f): f is { name: string; month: string } => !!f.month)
        .sort((a, b) => a.month.localeCompare(b.month));
    } catch {
      return [];
    }
  }

  private async load(file: string, month: string): Promise<boolean> {
    try {
      this.lookup = this.open(await readFile(file));
      this.month = month;
      return true;
    } catch (err) {
      this.options.log?.(`Couldn't read the IP location database ${path.basename(file)}`, err instanceof Error ? err.message : err);
      return false;
    }
  }

  private async download(month: string): Promise<boolean> {
    const { dir } = this.options;
    const name = `dbip-city-lite-${month}.mmdb`;
    const temp = path.join(dir, `${name}.tmp`);
    try {
      await mkdir(dir, { recursive: true });
      const response = await this.fetch(dbipUrl(month), { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok || !response.body) {
        if (response.status !== 404) this.options.log?.(`IP location database download failed: HTTP ${response.status}`);
        return false;
      }
      await pipeline(Readable.fromWeb(response.body as WebReadableStream), createGunzip(), createWriteStream(temp));
      const lookup = this.open(await readFile(temp));
      await rename(temp, path.join(dir, name));
      this.lookup = lookup;
      this.month = month;
      for (const old of await this.files()) if (old.month !== month) await rm(path.join(dir, old.name), { force: true });
      this.options.log?.(`IP location database ${month} loaded`);
      return true;
    } catch (err) {
      await rm(temp, { force: true });
      this.options.log?.("IP location database download failed", err instanceof Error ? err.message : err);
      return false;
    }
  }
}
