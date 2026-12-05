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
} as const;

export type Kind = "actions" | "threads";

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
 * The visitor's IP address. Behind a proxy (Railway), the address the server sees is the
 * proxy's, so use the last X-Forwarded-For entry: the one the proxy added. Earlier entries
 * come from the client and can be made up.
 */
export function visitorAddress(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = req.headers["x-forwarded-for"];
  const header = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  if (trustProxy && header) {
    const last = header.split(",").at(-1)?.trim();
    if (last) return last;
  }
  return req.socket.remoteAddress ?? "unknown";
}
