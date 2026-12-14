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
