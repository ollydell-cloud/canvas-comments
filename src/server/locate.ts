// Where a visitor roughly is, from their network's address (IP geolocation), for "Use my location"
// when the device can't say (GET /api/locate). The address goes to ipapi.co and nowhere else; it
// isn't logged or saved, only kept in memory with the answer for a day.

/** A place by latitude and longitude, with the city and country (ISO code) when the service knows them. */
export interface Located {
  lat: number;
  lon: number;
  city: string | null;
  country: string | null;
}

export const IPAPI = "https://ipapi.co";
/** How long an answer is kept: an address rarely moves. A failure is tried again sooner. */
const KEEP_MS = 24 * 60 * 60_000;
const KEEP_FAILURE_MS = 10 * 60_000;
/** Addresses kept at most: the oldest go first. */
const KEEP_MAX = 10_000;
const TIMEOUT_MS = 5_000;

/**
 * Whether an address is on a private or local network (loopback, 10/8, 172.16/12, 192.168/16,
 * link-local, IPv6 unique-local), which no service can place.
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

/** ipapi.co's answer as a place, or null when it has none (an error, or no coordinates). */
export function locatedFrom(body: unknown): Located | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.error) return null;
  const lat = typeof b.latitude === "number" ? b.latitude : Number.NaN;
  const lon = typeof b.longitude === "number" ? b.longitude : Number.NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return { lat, lon, city: text(b.city, 80), country: text(b.country_code, 2) };
}

export interface LocatorOptions {
  fetch?: typeof globalThis.fetch;
  /**
   * An ipapi.co key (IPAPI_KEY), for a paid plan's quota. Without one, lookups count against the
   * free tier's (about 1,000 a day for the server's address), which ipapi.co may refuse sooner for
   * a shared cloud address.
   */
  apiKey?: string | null;
  now?: () => number;
  /**
   * Locally the visitor's address is a private one: look up the server's own instead (ipapi.co's
   * `/json/`), which is the developer's network. Off in production, where that would be Railway's.
   */
  privateAsServer?: boolean;
  log?: (message: string, error: unknown) => void;
}

/** Looks addresses up with ipapi.co, keeping each answer (KEEP_MS) and asking once for each at a time. */
export class IpLocator {
  private readonly kept = new Map<string, { at: number; place: Located | null }>();
  private readonly asking = new Map<string, Promise<Located | null>>();
  private readonly fetch: typeof globalThis.fetch;
  private readonly now: () => number;

  constructor(private readonly options: LocatorOptions = {}) {
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
  }

  /** Where `ip` roughly is, or null if it's private (unless privateAsServer) or the service can't say. */
  locate(ip: string): Promise<Located | null> {
    const own = isPrivateAddress(ip);
    if (own && !this.options.privateAsServer) return Promise.resolve(null);
    const which = own ? "server" : ip;
    const kept = this.kept.get(which);
    if (kept && this.now() - kept.at < (kept.place ? KEEP_MS : KEEP_FAILURE_MS)) return Promise.resolve(kept.place);
    const pending = this.asking.get(which);
    if (pending) return pending;
    const key = this.options.apiKey ? `?key=${encodeURIComponent(this.options.apiKey)}` : "";
    const url = `${own ? `${IPAPI}/json/` : `${IPAPI}/${encodeURIComponent(ip)}/json/`}${key}`;
    const asked = this.ask(url).then((place) => {
      this.asking.delete(which);
      this.kept.delete(which);
      this.kept.set(which, { at: this.now(), place });
      if (this.kept.size > KEEP_MAX) this.kept.delete(this.kept.keys().next().value!);
      return place;
    });
    this.asking.set(which, asked);
    return asked;
  }

  private async ask(url: string): Promise<Located | null> {
    try {
      const response = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
      if (!response.ok) {
        // Not the address: only that the lookup failed (429 is the free tier's daily limit).
        this.options.log?.(`IP location lookup failed: HTTP ${response.status}`, null);
        return null;
      }
      return locatedFrom(await response.json());
    } catch (err) {
      this.options.log?.("IP location lookup failed", err instanceof Error ? err.message : err);
      return null;
    }
  }
}
