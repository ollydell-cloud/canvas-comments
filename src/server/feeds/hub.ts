import { type FeedEvent, LIMITS, feedInfo } from "../../shared/protocol.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { FeedBuffer, PendingBatch } from "./buffer.js";
import { type RawEvent, normalize } from "./normalize.js";

/**
 * Where a feed's data comes from: an outside service (a WebSocket, an API polled now and then) or
 * a simulation. `start` begins sending events through `emit` and returns how to stop. A source may
 * emit at once, while starting: those events are a new viewer's first picture.
 */
export interface FeedSource {
  start(emit: (events: RawEvent[]) => void): () => void;
}

/** Timers, replaceable in tests. */
export interface Clock {
  now(): number;
  every(ms: number, fn: () => void): () => void;
  after(ms: number, fn: () => void): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  every: (ms, fn) => {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  },
  after: (ms, fn) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
};

export interface FeedHubOptions {
  /**
   * Every feed this server can run, by feed id (see feedInfo()): a list, or a function for feeds
   * that aren't listed one by one (aircraft around any airport). Asked each time a feed starts.
   */
  sources: Readonly<Record<string, FeedSource>> | ((feedId: string) => FeedSource | undefined);
  /** A feed's batch of new events, every LIMITS.feedBatchMs while it has any. */
  deliver: (feedId: string, events: FeedEvent[]) => void;
  batchMs?: number;
  idleMs?: number;
  clock?: Clock;
  log?: (message: string, error: unknown) => void;
}

interface Running {
  stop: () => void;
  buffer: FeedBuffer;
  pending: PendingBatch;
  /** Set while nobody wants the feed: stops it when it runs out. */
  idle: (() => void) | null;
  /** When it last had new data: its first events, then each delivery. */
  updatedAt: number | null;
}

/**
 * The feeds that are running, and only those someone is watching: an outside service is connected
 * to only while a canvas with a widget on it is open, and for LIMITS.feedIdleMs after, so a reload
 * doesn't reconnect. Events from sources are normalised (normalize.ts), dropped if they don't fit,
 * gathered, and delivered in one batch per feed every LIMITS.feedBatchMs.
 */
export class FeedHub {
  private readonly running = new Map<string, Running>();
  private stopTicker: (() => void) | null = null;
  private readonly clock: Clock;
  private readonly batchMs: number;
  private readonly idleMs: number;

  constructor(private readonly options: FeedHubOptions) {
    this.clock = options.clock ?? realClock;
    this.batchMs = options.batchMs ?? LIMITS.feedBatchMs;
    this.idleMs = options.idleMs ?? LIMITS.feedIdleMs;
  }

  /** The feeds wanted now: starts those that aren't running, and stops the others once they've been idle a while. */
  want(feedIds: Iterable<string>): void {
    const wanted = new Set(feedIds);
    for (const feedId of wanted) {
      const feed = this.running.get(feedId);
      if (feed) {
        feed.idle?.();
        feed.idle = null;
      } else {
        this.start(feedId);
      }
    }
    for (const [feedId, feed] of this.running) {
      if (wanted.has(feedId) || feed.idle) continue;
      feed.idle = this.clock.after(this.idleMs, () => this.stop(feedId));
    }
  }

  /** What a feed has now, oldest first: empty if it isn't running. */
  snapshot(feedId: string): FeedEvent[] {
    const feed = this.running.get(feedId);
    if (!feed) return [];
    feed.buffer.prune(this.clock.now());
    return feed.buffer.events();
  }

  /** The trails of a position feed's keys (FeedBuffer.trails()), as of the last snapshot's prune: empty if it isn't running. */
  trails(feedId: string): Record<string, TrailPoint[]> {
    return this.running.get(feedId)?.buffer.trails() ?? {};
  }

  /** How long ago the feed last had new data (ms), or null if it hasn't any or isn't running. */
  updatedMsAgo(feedId: string): number | null {
    const at = this.running.get(feedId)?.updatedAt;
    return at == null ? null : Math.max(0, this.clock.now() - at);
  }

  /** The feeds running now (idle ones included). */
  runningFeeds(): string[] {
    return [...this.running.keys()];
  }

  stopAll(): void {
    for (const feedId of this.running.keys()) this.stop(feedId); // deleting while iterating a Map is safe
  }

  private start(feedId: string): void {
    const { sources } = this.options;
    const source = typeof sources === "function" ? sources(feedId) : sources[feedId];
    const info = feedInfo(feedId);
    if (!source || !info) return;
    const feed: Running = { stop: () => {}, buffer: new FeedBuffer(info.kind), pending: new PendingBatch(info.kind), idle: null, updatedAt: null };
    this.running.set(feedId, feed);
    let starting = true;
    const emit = (raws: RawEvent[]) => {
      if (this.running.get(feedId) !== feed) return; // stopped: a late event from a source that didn't stop at once
      const now = this.clock.now();
      for (const raw of raws) {
        const event = normalize(feedId, info.kind, raw, now);
        if (!event) continue;
        // Sent while starting: straight into the buffer, so the first viewer's snapshot has it.
        if (starting) {
          feed.buffer.add(event);
          feed.updatedAt = now;
        } else feed.pending.add(event);
      }
    };
    try {
      feed.stop = source.start(emit);
    } catch (err) {
      this.running.delete(feedId);
      this.options.log?.(`Feed ${feedId} failed to start`, err);
      return;
    }
    starting = false;
    this.stopTicker ??= this.clock.every(this.batchMs, () => this.flush());
  }

  private stop(feedId: string): void {
    const feed = this.running.get(feedId);
    if (!feed) return;
    this.running.delete(feedId);
    feed.idle?.();
    try {
      feed.stop();
    } catch (err) {
      this.options.log?.(`Feed ${feedId} failed to stop`, err);
    }
    if (this.running.size === 0) {
      this.stopTicker?.();
      this.stopTicker = null;
    }
  }

  /** Sends each feed's waiting events, after adding them to its buffer, so a snapshot taken next includes them. */
  flush(): void {
    for (const [feedId, feed] of this.running) {
      if (feed.pending.empty) continue;
      const events = feed.pending.take();
      for (const event of events) feed.buffer.add(event);
      feed.updatedAt = this.clock.now();
      this.options.deliver(feedId, events);
    }
  }
}
