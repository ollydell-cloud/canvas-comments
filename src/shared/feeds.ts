import { type FeedEvent, type FeedKind, LIMITS } from "./protocol.js";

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

/**
 * Where a moving thing was: latitude, longitude, when (the event's ts), and for an aircraft whose
 * altitude is known, that (metres; 0 on the ground), for the 3D view. Compact, as feed.snapshot sends it.
 */
export type TrailPoint = [lat: number, lon: number, ts: number, altitude?: number];

/** A position event's place on its trail (extendTrail()). */
export function trailPoint(event: FeedEvent<"geo_point">): TrailPoint {
  const { lat, lon, aircraft } = event.payload;
  const altitude = aircraft ? (aircraft.ground ? 0 : aircraft.altitude) : null;
  return altitude === null ? [lat, lon, event.ts] : [lat, lon, event.ts, altitude];
}

/**
 * Trails: each position's earlier places, kept by the server (feeds/buffer.ts, sent in
 * feed.snapshot) and by each page as batches arrive (client/feeds.ts), by the same rules: at most
 * one every TRAIL_STEP_MS, the last TRAIL_POINTS of them (a minute for a fast feed), none older
 * than TRAIL_MAX_AGE_MS before the newest, so a slow feed (ships reporting every few minutes) keeps
 * its last few reports.
 */
export const TRAIL_STEP_MS = 5_000;
export const TRAIL_POINTS = 12;
export const TRAIL_MAX_AGE_MS = 10 * 60_000;

/**
 * The trail with a new position: added if it's at least TRAIL_STEP_MS after the last one and
 * somewhere else; started again after a gap longer than TRAIL_MAX_AGE_MS. Changes `trail` in place.
 */
export function extendTrail(trail: TrailPoint[], point: TrailPoint): TrailPoint[] {
  const [lat, lon, ts] = point;
  const last = trail.at(-1);
  if (last && ts - last[2] < TRAIL_STEP_MS) return trail;
  if (last && last[0] === lat && last[1] === lon) return trail;
  trail.push([...point]);
  const from = trail.findIndex((p) => ts - p[2] <= TRAIL_MAX_AGE_MS);
  trail.splice(0, Math.max(from, trail.length - TRAIL_POINTS));
  return trail;
}
