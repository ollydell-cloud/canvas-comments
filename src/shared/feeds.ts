import { type FeedKind, LIMITS } from "./protocol.js";

/**
 * How much of a feed is kept, by the server (feeds/buffer.ts, for snapshots) and by each page
 * (client/feeds.ts, for drawing): the same, so a page that has just joined sees what one that has
 * been watching sees.
 */

/**
 * Events kept per key, by kind: prices and counters keep a couple of minutes for their charts (at
 * four a second at most, the batch rate); positions and alerts only the latest.
 */
export const HISTORY_PER_KEY: Record<FeedKind, number> = { geo_point: 1, price_tick: 480, status_event: 1, counter: 480 };

/** Keys kept, by kind: every alert is its own key, and a table shows only the latest few. */
export const KEYS_MAX: Record<FeedKind, number> = {
  geo_point: LIMITS.feedKeysMax,
  price_tick: LIMITS.feedKeysMax,
  status_event: 100,
  counter: LIMITS.feedKeysMax,
};

/**
 * Whether a batch keeps only each key's latest event: yes for things that have a current state (a
 * position, a price, a count), where a newer value replaces an older one; no for alerts, each of
 * which matters.
 */
export const COALESCE: Record<FeedKind, boolean> = { geo_point: true, price_tick: true, status_event: false, counter: true };

/**
 * How long a key's latest event counts, by kind; null for always. A vehicle that stops reporting
 * (out of service, out of range) leaves the map after 5 minutes instead of staying where it was
 * last seen. The server drops such keys from its snapshots, and pages hide them, by the same rule.
 */
export const CURRENT_FOR_MS: Record<FeedKind, number | null> = { geo_point: 5 * 60_000, price_tick: null, status_event: null, counter: null };

/** Whether a key whose latest event is `event` still counts at `now`. */
export function isCurrent(event: { kind: FeedKind; ts: number }, now: number): boolean {
  const ms = CURRENT_FOR_MS[event.kind];
  return ms === null || now - event.ts <= ms;
}

/** A widget says Paused after this long without data from a feed that usually sends every `everyMs`. */
export const pausedAfterMs = (everyMs: number): number => Math.max(5000, everyMs * 2.5 + 1000);
