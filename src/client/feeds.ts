import type { FeedEvent, FeedKind } from "../shared/protocol.js";
import { HISTORY_PER_KEY, KEYS_MAX, isCurrent } from "../shared/feeds.js";

/** One feed as the page has it. Mutated in place as batches arrive: read it when drawing, don't keep it. */
export interface FeedData {
  kind: FeedKind;
  /** Each key's events, oldest first, at most HISTORY_PER_KEY; keys in the order they were last updated. */
  readonly keys: ReadonlyMap<string, readonly FeedEvent[]>;
  /**
   * When the feed last had new data, by the page's clock (ms), or null before any: a batch's
   * arrival, or for a snapshot, its arrival less how long ago the server says the feed updated.
   */
  receivedAt: number | null;
  /** Goes up with every change: a widget redraws when it differs from the one it drew. */
  version: number;
  /** A position feed's earlier positions by key (extendTrail()), oldest first: what this page has seen. */
  readonly trails: ReadonlyMap<string, readonly TrailPoint[]>;
}

interface Mutable extends FeedData {
  keys: Map<string, FeedEvent[]>;
  trails: Map<string, TrailPoint[]>;
}

/** Where a moving thing was, and when (the event's ts). */
export interface TrailPoint {
  lat: number;
  lon: number;
  ts: number;
}

/**
 * Trails: the server keeps only each position's latest (HISTORY_PER_KEY), so a page keeps the ones
 * it has seen itself, at most one every TRAIL_STEP_MS and TRAIL_POINTS of them (two minutes), none older than
 * TRAIL_MAX_AGE_MS before the latest. Fast feeds get about two minutes of trail; slow ones (ships
 * reporting every few minutes) their last few reports.
 */
export const TRAIL_STEP_MS = 5_000;
export const TRAIL_POINTS = 24;
export const TRAIL_MAX_AGE_MS = 10 * 60_000;

/**
 * The trail with a new position: added if it's at least TRAIL_STEP_MS after the last one and
 * somewhere else; started again after a gap longer than TRAIL_MAX_AGE_MS. Changes `trail` in place.
 */
export function extendTrail(trail: TrailPoint[], at: TrailPoint): TrailPoint[] {
  const last = trail.at(-1);
  if (last && at.ts - last.ts < TRAIL_STEP_MS) return trail;
  if (last && last.lat === at.lat && last.lon === at.lon) return trail;
  trail.push({ lat: at.lat, lon: at.lon, ts: at.ts });
  const from = trail.findIndex((p) => at.ts - p.ts <= TRAIL_MAX_AGE_MS);
  trail.splice(0, Math.max(from === -1 ? trail.length - 1 : from, trail.length - TRAIL_POINTS));
  return trail;
}

/**
 * The live data of the canvas's feeds, outside React state like the cursors: batches arrive four
 * times a second per feed, so only the widgets showing a feed hear about it. Canvas-drawn views
 * (map, chart) redraw on the next animation frame; tables and numbers re-render.
 */
export class FeedStore {
  private readonly feeds = new Map<string, Mutable>();
  private readonly listeners = new Map<string, Set<() => void>>();
  /** Kept through snapshots and clear() (a reconnection), so trails don't start again. */
  private readonly trails = new Map<string, Map<string, TrailPoint[]>>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  subscribe = (feedId: string, listener: () => void): (() => void) => {
    const set = this.listeners.get(feedId) ?? this.listeners.set(feedId, new Set()).get(feedId)!;
    set.add(listener);
    return () => set.delete(listener);
  };

  get(feedId: string): FeedData | undefined {
    return this.feeds.get(feedId);
  }

  /** A version number for the feed (0 before it has any data): what useSyncExternalStore compares. */
  versionOf = (feedId: string): number => this.feeds.get(feedId)?.version ?? 0;

  /** Everything the feed has now, replacing what the page had (feed.snapshot), last updated `updatedMsAgo` ago. */
  snapshot(feedId: string, kind: FeedKind, events: readonly FeedEvent[], updatedMsAgo: number | null = 0): void {
    const receivedAt = events.length ? this.now() - Math.max(0, updatedMsAgo ?? 0) : null;
    const trails = this.trails.get(feedId) ?? this.trails.set(feedId, new Map()).get(feedId)!;
    const feed: Mutable = { kind, keys: new Map(), receivedAt, version: (this.feeds.get(feedId)?.version ?? 0) + 1, trails };
    this.feeds.set(feedId, feed);
    for (const event of events) add(feed, event);
    this.changed(feedId);
  }

  /** New events (feed.batch). Ignored for a feed the page hasn't had a snapshot of: one follows. */
  batch(feedId: string, events: readonly FeedEvent[]): void {
    const feed = this.feeds.get(feedId);
    if (!feed || events.length === 0) return;
    for (const event of events) add(feed, event);
    feed.receivedAt = this.now();
    feed.version++;
    this.changed(feedId);
  }

  /** Forgets every feed (a new connection: snapshots follow). */
  clear(): void {
    const ids = [...this.feeds.keys()];
    this.feeds.clear();
    for (const id of ids) this.changed(id);
  }

  private changed(feedId: string): void {
    for (const listener of this.listeners.get(feedId) ?? []) listener();
  }
}

function add(feed: Mutable, event: FeedEvent): void {
  if (event.kind !== feed.kind) return;
  const list = feed.keys.get(event.key) ?? [];
  feed.keys.delete(event.key);
  list.push(event);
  const keep = HISTORY_PER_KEY[feed.kind];
  if (list.length > keep) list.splice(0, list.length - keep);
  feed.keys.set(event.key, list);
  for (const key of feed.keys.keys()) {
    if (feed.keys.size <= KEYS_MAX[feed.kind]) break;
    feed.keys.delete(key);
  }
  if (event.kind === "geo_point") {
    const { lat, lon } = (event as FeedEvent<"geo_point">).payload;
    const trail = feed.trails.get(event.key) ?? [];
    feed.trails.delete(event.key);
    feed.trails.set(event.key, extendTrail(trail, { lat, lon, ts: event.ts }));
    for (const key of feed.trails.keys()) {
      if (feed.trails.size <= KEYS_MAX[feed.kind]) break;
      feed.trails.delete(key);
    }
  }
}

/**
 * Each key's latest event, in the order the keys were last updated, without those that no longer
 * count at `now` (isCurrent: a vehicle that stopped reporting).
 */
export function latestEvents<K extends FeedKind>(feed: FeedData, _kind?: K, now = Date.now()): FeedEvent<K>[] {
  const out: FeedEvent<K>[] = [];
  for (const list of feed.keys.values()) {
    const latest = list[list.length - 1]!;
    if (isCurrent(latest, now)) out.push(latest as FeedEvent<K>);
  }
  return out;
}

/** The feed's keys, sorted: the order that gives each one its colour, whatever is shown. */
export function sortedKeys(feed: FeedData): string[] {
  return [...feed.keys.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

/** A price's or counter's latest number, or null. */
function latestValue(feed: FeedData, key: string): number | null {
  const event = feed.keys.get(key)?.at(-1);
  return event?.kind === "counter" ? event.payload.value : event?.kind === "price_tick" ? event.payload.price : null;
}

/**
 * The keys in the order a widget lists them: a ranked feed's (FeedInfo.ranked) largest latest value
 * first, ties by name; any other feed's by name (sortedKeys).
 */
export function orderedKeys(feed: FeedData, ranked = false): string[] {
  const keys = sortedKeys(feed);
  if (!ranked) return keys;
  return keys.sort((a, b) => (latestValue(feed, b) ?? -Infinity) - (latestValue(feed, a) ?? -Infinity) || a.localeCompare(b, "en", { numeric: true }));
}
