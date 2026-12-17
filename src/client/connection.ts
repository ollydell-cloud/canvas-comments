/**
 * Keeping the WebSocket honest. A connection can die without the browser noticing for minutes
 * (a laptop that slept, Wi-Fi that dropped, a tab the browser froze), so the client checks it
 * with a `ping` now and then, and at once when the tab or the network comes back.
 */

import { clock } from "./time.js";

/** How often an open connection is checked. */
export const PING_EVERY_MS = 25_000;
/** How long a ping may go unanswered before the connection counts as dead. */
export const PING_TIMEOUT_MS = 8_000;
/** How long a new connection may take to open before it's given up and tried again. */
export const OPEN_TIMEOUT_MS = 10_000;
/** Connections in a row that open but never receive the page's state: then reloading is the way out. */
export const SYNC_FAILURES_BEFORE_RELOAD = 3;
/** How long a disconnection lasts before the page says so; shorter ones (a deploy's restart) pass unnoticed. */
export const SHOW_DISCONNECTED_AFTER_MS = 3_000;

/**
 * How long to wait before reconnecting attempt `attempt` (0 for the first retry): doubling from
 * 0.5 s up to 30 s, give or take a quarter, so tabs that lost the server together don't all
 * come back in the same instant.
 */
export function retryDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(30_000, 500 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.75 + random() * 0.5));
}

/**
 * Checks a connection is alive: `ping` sends a ping and returns a promise of any answer (null if
 * it couldn't be sent). If none comes within PING_TIMEOUT_MS, `onDead` is called, once.
 */
export class Liveness {
  private interval: ReturnType<typeof setInterval> | undefined;
  private waiting: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    private readonly ping: () => Promise<unknown> | null,
    private readonly onDead: () => void,
    private readonly every = PING_EVERY_MS,
    private readonly timeout = PING_TIMEOUT_MS,
  ) {}

  start(): void {
    this.interval = setInterval(() => this.check(), this.every);
  }

  /** Pings now, unless a ping is already waiting for its answer. */
  check(): void {
    if (this.stopped || this.waiting !== undefined) return;
    const answer = this.ping();
    if (!answer) return this.dead();
    this.waiting = setTimeout(() => this.dead(), this.timeout);
    const settle = () => {
      clearTimeout(this.waiting);
      this.waiting = undefined;
    };
    // An error answer (say, the rate limit) still proves the connection works.
    answer.then(settle, settle);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.interval);
    clearTimeout(this.waiting);
    this.waiting = undefined;
  }

  private dead(): void {
    if (this.stopped) return;
    this.stop();
    this.onDead();
  }
}

/** "14:05 GMT", or "12 Dec, 14:05 GMT" if it wasn't today: 24-hour, with the time zone. */
export function sinceLabel(at: number, now = Date.now()): string {
  const then = new Date(at);
  const time = clock(then, { zone: true });
  return then.toDateString() === new Date(now).toDateString() ? time : `${then.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}
