import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { RATE_LIMITS, RateLimiter, TokenBucket, visitorAddress } from "./rateLimit.js";

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("TokenBucket", () => {
  it("allows a burst up to its capacity, then refuses", () => {
    const c = clock();
    const bucket = new TokenBucket(3, 60, c.now);
    expect([bucket.take().ok, bucket.take().ok, bucket.take().ok]).toEqual([true, true, true]);
    expect(bucket.take()).toEqual({ ok: false, retryAfterS: 1 });
  });

  it("refills at its rate, never above capacity", () => {
    const c = clock();
    const bucket = new TokenBucket(2, 6, c.now); // one token every 10 s
    bucket.take();
    bucket.take();
    expect(bucket.take()).toEqual({ ok: false, retryAfterS: 10 });
    c.advance(10_000);
    expect(bucket.take().ok).toBe(true);
    c.advance(10 * 60_000);
    expect(bucket.isFull()).toBe(true);
    expect([bucket.take().ok, bucket.take().ok, bucket.take().ok]).toEqual([true, true, false]);
  });
});

describe("RateLimiter", () => {
  it("limits each visitor and kind separately", () => {
    const limiter = new RateLimiter(clock().now);
    for (let i = 0; i < RATE_LIMITS.threads.capacity; i++) expect(limiter.take("1.1.1.1", "threads").ok).toBe(true);
    expect(limiter.take("1.1.1.1", "threads").ok).toBe(false);
    expect(limiter.take("1.1.1.1", "actions").ok).toBe(true);
    expect(limiter.take("2.2.2.2", "threads").ok).toBe(true);
  });

  it("forgets visitors once their buckets have refilled", () => {
    const c = clock();
    const limiter = new RateLimiter(c.now);
    limiter.take("1.1.1.1", "actions");
    limiter.sweep();
    expect(limiter.size).toBe(1);
    c.advance(60_000);
    limiter.sweep();
    expect(limiter.size).toBe(0);
  });
});

describe("visitorAddress", () => {
  const req = (forwarded: string | undefined, remote = "10.0.0.1") =>
    ({ headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded }, socket: { remoteAddress: remote } }) as unknown as IncomingMessage;

  it("uses the entry the proxy added, not ones the client could fake", () => {
    expect(visitorAddress(req("6.6.6.6, 203.0.113.7"), true)).toBe("203.0.113.7");
  });

  it("uses the socket address without a trusted proxy", () => {
    expect(visitorAddress(req("6.6.6.6"), false)).toBe("10.0.0.1");
    expect(visitorAddress(req(undefined), true)).toBe("10.0.0.1");
  });
});
