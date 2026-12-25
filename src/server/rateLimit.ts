import type { IncomingMessage } from "node:http";

/**
 * A token bucket: holds up to `capacity` tokens and gains `perMinute` a minute. Each action
 * takes one, so short bursts are fine but a steady flood is cut to the refill rate.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly perMinute: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  /** Takes a token if there is one. Otherwise returns how many seconds until there will be. */
  take(): { ok: true } | { ok: false; retryAfterS: number } {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 60_000) * this.perMinute);
    this.last = t;
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return { ok: true };
    }
    return { ok: false, retryAfterS: Math.ceil(((1 - this.tokens) / this.perMinute) * 60) };
  }

  /** Full again, so it can be forgotten. */
  isFull(): boolean {
    const t = this.now();
    return this.tokens + ((t - this.last) / 60_000) * this.perMinute >= this.capacity;
  }
}

/** What each visitor (IP address) may do. Generous for people, tight enough to stop a script. */
export const RATE_LIMITS = {
  /** Open connections at once (browser tabs). */
  connections: 10,
  /** Comments, replies, edits, likes, resolving, deleting, and changing name. */
  actions: { capacity: 30, perMinute: 30 },
  /** New threads (pins). */
  threads: { capacity: 5, perMinute: 5 },
  /** New canvases. */
  canvases: { capacity: 3, perMinute: 3 },
  /** Cursor positions: a client sends up to 20 a second while the mouse moves; room for a few tabs. */
  cursors: { capacity: 120, perMinute: 3600 },
  /** Sticky notes: adding, typing (saved about once a second), colouring, moving, deleting. */
  notes: { capacity: 60, perMinute: 120 },
  /** Connection checks: a client sends one every 25 s, and when its tab or network comes back. */
  pings: { capacity: 10, perMinute: 10 },
  /** Flight searches (GET /api/flight, one per pause in typing; each may fetch route files from GitHub), location lookups (GET /api/locate) and weather (GET /api/weather). */
  lookups: { capacity: 20, perMinute: 20 },
  /** Requests to the MCP endpoint (POST /mcp): an AI assistant lists its tools, then calls a few in a row. */
  mcp: { capacity: 60, perMinute: 60 },
  /** Uploaded pictures (POST /api/images): a handful dropped at once, then a steady few. */
  uploads: { capacity: 20, perMinute: 10 },
  /** The same for the pictures and 3D models of a canvas opened from a file (?for=canvas-file): room for all that one canvas can have. */
  fileUploads: { capacity: 310, perMinute: 60 },
  /** Canvases downloaded as files, and files sent to be opened: each is a lot of work. */
  canvasFiles: { capacity: 6, perMinute: 6 },
  /** Web pages fetched from their addresses (POST /api/pages/fetch), a few tries at a time. */
  pages: { capacity: 10, perMinute: 6 },
} as const;

export type Kind = "actions" | "threads" | "canvases" | "cursors" | "pings" | "notes" | "lookups" | "mcp" | "uploads" | "fileUploads" | "canvasFiles" | "pages";

/** Token buckets per visitor, created on first use and dropped once they're full again. */
export class RateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(private readonly now: () => number = Date.now) {}

  take(visitor: string, kind: Kind): { ok: true } | { ok: false; retryAfterS: number } {
    const key = `${kind}:${visitor}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      const { capacity, perMinute } = RATE_LIMITS[kind];
      bucket = new TokenBucket(capacity, perMinute, this.now);
      this.buckets.set(key, bucket);
    }
    return bucket.take();
  }

  /** Forgets visitors whose buckets have refilled, so the map doesn't grow for ever. */
  sweep(): void {
    for (const [key, bucket] of this.buckets) if (bucket.isFull()) this.buckets.delete(key);
  }

  get size(): number {
    return this.buckets.size;
  }
}

/**
 * Where the visitor's address comes from. Behind a proxy, the connection comes from the proxy,
 * so its address is no use: take it from a header the proxy sets instead.
 * - `railway`: `X-Real-IP`, which Railway's edge sets (its documented client-IP header).
 * - `forwarded`: the last `X-Forwarded-For` entry, the one the nearest proxy added. Earlier
 *   entries come from the client and can be made up.
 * - `socket`: the connection's own address, with no proxy in front.
 */
export type AddressSource = "railway" | "forwarded" | "socket";

export function visitorAddress(req: IncomingMessage, source: AddressSource): string {
  const header = (name: string) => {
    const value = req.headers[name];
    return Array.isArray(value) ? value.join(",") : value;
  };
  if (source === "railway") {
    const real = header("x-real-ip")?.trim();
    if (real) return real;
  } else if (source === "forwarded") {
    const last = header("x-forwarded-for")?.split(",").at(-1)?.trim();
    if (last) return last;
  }
  return req.socket.remoteAddress ?? "unknown";
}
