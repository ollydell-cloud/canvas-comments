import { WebSocket } from "ws";
import { type FeedEvent, feedInfo } from "../../shared/protocol.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { FeedBuffer } from "./buffer.js";
import { type Clock, realClock } from "./hub.js";
import { type LinkMessage, type LinkRequest, bearer } from "./link.js";

/** What the canvas server asks of whatever runs its feeds: FeedHub in the same process, or RemoteFeeds. */
export interface FeedRunner {
  want(feedIds: Iterable<string>): void;
  snapshot(feedId: string): FeedEvent[];
  trails(feedId: string): Record<string, TrailPoint[]>;
  updatedMsAgo(feedId: string): number | null;
  stopAll(): void;
}

/** The smallest WebSocket RemoteFeeds needs: `ws`'s, replaceable in tests. */
export interface LinkSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  on(event: "open", fn: () => void): unknown;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "close", fn: () => void): unknown;
  on(event: "error", fn: (err: Error) => void): unknown;
}

export interface RemoteFeedsOptions {
  /** The feeds service's address, `http(s)://host:port`: its WebSocket is at `/ws`. */
  url: string;
  /** FEEDS_TOKEN, sent as a bearer token, when the service asks for one. */
  token?: string | null;
  /** A feed's new events, to send to the browsers that show it (as FeedHub's `deliver`). */
  deliver: (feedId: string, events: FeedEvent[]) => void;
  /**
   * A feed's state was replaced by a fresh snapshot from the service (when it was first asked for,
   * or after the link came back): the browsers that show it should get a new feed.snapshot.
   */
  reset: (feedId: string) => void;
  /** The keyed feeds the service can run changed (its hello). */
  keyedFeeds?: (feedIds: string[]) => void;
  log?: (message: string, err: unknown) => void;
  clock?: Clock;
  connect?: (url: string, headers: Record<string, string>) => LinkSocket;
}

/** How long to wait before reconnecting, growing with each failure to this most. */
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

/**
 * The feeds, run by the feeds service and mirrored here: one WebSocket to the service, which runs
 * the feeds this server wants. Each wanted feed is kept in a FeedBuffer, filled from the service's
 * snapshot and its batches, so feed.snapshot for a browser is answered here at once, as FeedHub does.
 * If the link drops, the mirrors stay as they were until it's back and new snapshots replace them.
 */
export class RemoteFeeds implements FeedRunner {
  private wanted = new Set<string>();
  private readonly mirrors = new Map<string, { buffer: FeedBuffer; updatedAt: number | null }>();
  private socket: LinkSocket | null = null;
  private failures = 0;
  private retry: (() => void) | null = null;
  private stopped = false;
  private readonly clock: Clock;

  constructor(private readonly options: RemoteFeedsOptions) {
    this.clock = options.clock ?? realClock;
    this.open();
  }

  want(feedIds: Iterable<string>): void {
    const wanted = new Set(feedIds);
    if (wanted.size === this.wanted.size && [...wanted].every((id) => this.wanted.has(id))) return;
    this.wanted = wanted;
    // The service keeps a feed running a while after nobody wants it; a feed asked for again gets a fresh snapshot.
    for (const feedId of this.mirrors.keys()) if (!wanted.has(feedId)) this.mirrors.delete(feedId);
    this.sendWants();
  }

  snapshot(feedId: string): FeedEvent[] {
    const mirror = this.mirrors.get(feedId);
    if (!mirror) return [];
    mirror.buffer.prune(this.clock.now());
    return mirror.buffer.events();
  }

  trails(feedId: string): Record<string, TrailPoint[]> {
    return this.mirrors.get(feedId)?.buffer.trails() ?? {};
  }

  updatedMsAgo(feedId: string): number | null {
    const at = this.mirrors.get(feedId)?.updatedAt;
    return at == null ? null : Math.max(0, this.clock.now() - at);
  }

  /** Whether the link to the service is open now. */
  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  stopAll(): void {
    this.stopped = true;
    this.retry?.();
    this.retry = null;
    this.socket?.close();
    this.socket = null;
    this.mirrors.clear();
  }

  private sendWants(): void {
    if (!this.connected) return; // sent on (re)connecting
    const request: LinkRequest = { type: "feeds.want", feedIds: [...this.wanted] };
    this.socket!.send(JSON.stringify(request));
  }

  private open(): void {
    if (this.stopped) return;
    const url = `${this.options.url.replace(/^http/, "ws").replace(/\/+$/, "")}/ws`;
    const headers: Record<string, string> = this.options.token ? { authorization: bearer(this.options.token) } : {};
    const connect = this.options.connect ?? ((u, h) => new WebSocket(u, { headers: h }) as LinkSocket);
    let socket: LinkSocket;
    try {
      socket = connect(url, headers);
    } catch (err) {
      this.options.log?.(`Couldn't reach the feeds service at ${this.options.url}`, err);
      this.reconnectLater();
      return;
    }
    this.socket = socket;
    socket.on("open", () => {
      if (this.failures > 0) this.options.log?.("Feeds service link back", null);
      this.failures = 0;
      this.sendWants();
    });
    socket.on("message", (data) => this.receive(String(data)));
    socket.on("error", (err) => {
      if (this.failures === 0) this.options.log?.("Feeds service link failed", err);
    });
    socket.on("close", () => {
      if (this.socket !== socket) return;
      if (this.failures === 0) this.options.log?.("Feeds service link lost: reconnecting", null);
      this.socket = null;
      this.reconnectLater();
    });
  }

  private reconnectLater(): void {
    if (this.stopped || this.retry) return;
    const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
    this.failures++;
    this.retry = this.clock.after(wait, () => {
      this.retry = null;
      this.open();
    });
  }

  private receive(text: string): void {
    let msg: LinkMessage;
    try {
      msg = JSON.parse(text) as LinkMessage;
    } catch {
      return;
    }
    switch (msg.type) {
      case "feeds.hello":
        if (Array.isArray(msg.keyedFeeds)) this.options.keyedFeeds?.(msg.keyedFeeds.filter((id) => typeof id === "string"));
        return;
      case "feed.snapshot": {
        const info = feedInfo(msg.feedId);
        if (!info || !this.wanted.has(msg.feedId)) return;
        const buffer = new FeedBuffer(info.kind);
        buffer.restore(msg.events ?? [], msg.trails ?? {});
        const now = this.clock.now();
        this.mirrors.set(msg.feedId, { buffer, updatedAt: msg.updatedMsAgo == null ? null : now - msg.updatedMsAgo });
        this.options.reset(msg.feedId);
        return;
      }
      case "feed.batch": {
        const mirror = this.mirrors.get(msg.feedId);
        if (!mirror || !Array.isArray(msg.events) || msg.events.length === 0) return;
        for (const event of msg.events) mirror.buffer.add(event);
        mirror.updatedAt = this.clock.now();
        this.options.deliver(msg.feedId, msg.events);
        return;
      }
    }
  }
}

/**
 * Feeds from two runners: those LOCAL to this server (`isLocal`, the app's own people online) from
 * `local`, every other from `remote`.
 */
export class SplitFeeds implements FeedRunner {
  constructor(
    private readonly local: FeedRunner,
    private readonly remote: FeedRunner,
    private readonly isLocal: (feedId: string) => boolean,
  ) {}

  private runner(feedId: string): FeedRunner {
    return this.isLocal(feedId) ? this.local : this.remote;
  }

  want(feedIds: Iterable<string>): void {
    const ids = [...feedIds];
    this.local.want(ids.filter(this.isLocal));
    this.remote.want(ids.filter((id) => !this.isLocal(id)));
  }

  snapshot(feedId: string): FeedEvent[] {
    return this.runner(feedId).snapshot(feedId);
  }

  trails(feedId: string): Record<string, TrailPoint[]> {
    return this.runner(feedId).trails(feedId);
  }

  updatedMsAgo(feedId: string): number | null {
    return this.runner(feedId).updatedMsAgo(feedId);
  }

  stopAll(): void {
    this.local.stopAll();
    this.remote.stopAll();
  }
}
