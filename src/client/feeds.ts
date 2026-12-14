import type { FeedEvent, FeedKind } from "../shared/protocol.js";
import { HISTORY_PER_KEY, KEYS_MAX } from "../shared/feeds.js";

/** One feed as the page has it. Mutated in place as batches arrive: read it when drawing, don't keep it. */
export interface FeedData {
  kind: FeedKind;
  /** Each key's events, oldest first, at most HISTORY_PER_KEY; keys in the order they were last updated. */
  readonly keys: ReadonlyMap<string, readonly FeedEvent[]>;
  /** When the last event arrived, by the page's clock (ms), or null before any. */
  receivedAt: number | null;
  /** Goes up with every change: a widget redraws when it differs from the one it drew. */
  version: number;
}

interface Mutable extends FeedData {
  keys: Map<string, FeedEvent[]>;
}

/**
 * The live data of the canvas's feeds, outside React state like the cursors: batches arrive four
 * times a second per feed, so only the widgets showing a feed hear about it. Canvas-drawn views
 * (map, chart) redraw on the next animation frame; tables and numbers re-render.
 */
export class FeedStore {
  private readonly feeds = new Map<string, Mutable>();
  private readonly listeners = new Map<string, Set<() => void>>();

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

  /** Everything the feed has now, replacing what the page had (feed.snapshot). */
  snapshot(feedId: string, kind: FeedKind, events: readonly FeedEvent[]): void {
    const feed: Mutable = { kind, keys: new Map(), receivedAt: events.length ? this.now() : null, version: (this.feeds.get(feedId)?.version ?? 0) + 1 };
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
}

/** Each key's latest event, in the order the keys were last updated. */
export function latestEvents<K extends FeedKind>(feed: FeedData, _kind?: K): FeedEvent<K>[] {
  const out: FeedEvent<K>[] = [];
  for (const list of feed.keys.values()) out.push(list[list.length - 1] as FeedEvent<K>);
  return out;
}

/** The feed's keys, sorted: the order that gives each one its colour, whatever is shown. */
export function sortedKeys(feed: FeedData): string[] {
  return [...feed.keys.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}
