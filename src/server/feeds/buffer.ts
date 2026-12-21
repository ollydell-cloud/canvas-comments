import type { FeedEvent, FeedKind } from "../../shared/protocol.js";
import { COALESCE, HISTORY_PER_KEY, KEYS_MAX, type TrailPoint, extendTrail, isCurrent, trailPoint } from "../../shared/feeds.js";

export { COALESCE, HISTORY_PER_KEY, KEYS_MAX };

/**
 * A running feed's recent events, in memory: what a new viewer gets in feed.snapshot. Keys are
 * kept in the order they were last updated, so when there are too many, the stalest go first (a
 * vehicle that stopped reporting).
 */
export class FeedBuffer {
  private readonly keys = new Map<string, FeedEvent[]>();
  /** Each position's earlier places (extendTrail()), for a new viewer's map. */
  private readonly trailsByKey = new Map<string, TrailPoint[]>();

  constructor(readonly kind: FeedKind) {}

  add(event: FeedEvent): void {
    const list = this.keys.get(event.key) ?? [];
    this.keys.delete(event.key); // re-added below: last updated goes last
    list.push(event);
    const keep = HISTORY_PER_KEY[this.kind];
    if (list.length > keep) list.splice(0, list.length - keep);
    this.keys.set(event.key, list);
    if (event.kind === "geo_point") {
      this.trailsByKey.set(event.key, extendTrail(this.trailsByKey.get(event.key) ?? [], trailPoint(event as FeedEvent<"geo_point">)));
    }
    const max = KEYS_MAX[this.kind];
    for (const key of this.keys.keys()) {
      if (this.keys.size <= max) break;
      this.forget(key);
    }
  }

  /**
   * Fills an empty buffer from a feed.snapshot made by another server's buffer (the feeds service,
   * mirrored by RemoteFeeds): its events, then its longer trails in place of those the events give.
   */
  restore(events: readonly FeedEvent[], trails: Readonly<Record<string, readonly TrailPoint[]>> = {}): void {
    for (const event of events) this.add(event);
    for (const [key, trail] of Object.entries(trails))
      if (this.keys.has(key))
        this.trailsByKey.set(
          key,
          trail.map((p) => [...p] as TrailPoint),
        );
  }

  private forget(key: string): void {
    this.keys.delete(key);
    this.trailsByKey.delete(key);
  }

  /** Forgets keys whose latest event no longer counts (isCurrent): a vehicle that stopped reporting. */
  prune(now: number): void {
    for (const [key, list] of this.keys) {
      if (!isCurrent(list[list.length - 1]!, now)) this.forget(key);
    }
  }

  /** Every kept event, oldest first. */
  events(): FeedEvent[] {
    return [...this.keys.values()].flat().sort((a, b) => a.ts - b.ts);
  }

  /** Each kept position's trail with two places or more (one is just where it is), by key: for feed.snapshot. */
  trails(): Record<string, TrailPoint[]> {
    const out: Record<string, TrailPoint[]> = {};
    for (const [key, trail] of this.trailsByKey) if (trail.length > 1) out[key] = trail;
    return out;
  }

  get size(): number {
    return this.keys.size;
  }
}

/**
 * The events waiting for the next batch. For kinds that coalesce, a key's newer event replaces the
 * waiting one; otherwise they queue, up to KEYS_MAX (a flood of alerts keeps the latest).
 */
export class PendingBatch {
  private latest = new Map<string, FeedEvent>();
  private queue: FeedEvent[] = [];

  constructor(readonly kind: FeedKind) {}

  add(event: FeedEvent): void {
    if (COALESCE[this.kind]) {
      this.latest.delete(event.key);
      this.latest.set(event.key, event);
    } else {
      this.queue.push(event);
      if (this.queue.length > KEYS_MAX[this.kind]) this.queue.shift();
    }
  }

  /** The waiting events, oldest first, and empties the batch. */
  take(): FeedEvent[] {
    const events = COALESCE[this.kind] ? [...this.latest.values()] : this.queue;
    this.latest = new Map();
    this.queue = [];
    return events.sort((a, b) => a.ts - b.ts);
  }

  get empty(): boolean {
    return this.latest.size === 0 && this.queue.length === 0;
  }
}
