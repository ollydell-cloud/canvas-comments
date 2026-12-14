import { type Clock, type FeedSource, realClock } from "./hub.js";
import type { RawEvent } from "./normalize.js";

/** A request that hasn't finished by then is abandoned; the next poll tries again. A source can allow longer. */
const TIMEOUT_MS = 10_000;

/** Thrown by a poll when the service says to wait (HTTP 429, a used-up daily allowance): no polls until then. */
export class RetryLater extends Error {
  constructor(
    readonly ms: number,
    message: string,
  ) {
    super(message);
  }
}

export interface PollOptions {
  /** For log lines: the service's address or name. Never include a key. */
  name: string;
  everyMs: number;
  /** How long a request may take before it's abandoned (default 10 s). Keep it under `everyMs`. */
  timeoutMs?: number;
  /**
   * Called at each start: returns one poll, which gives the events to send (only what changed),
   * or none, and throws to report a failure. State a poll keeps (an ETag, what was sent) belongs
   * in here, so a restarted feed, whose buffer the hub dropped, begins again from nothing.
   */
  poller: () => (signal: AbortSignal) => Promise<RawEvent[]>;
  clock?: Clock;
  log?: (message: string, error: unknown) => void;
}

/**
 * A source that polls a service: at once, then every `everyMs`, one request at a time, each
 * abandoned after `timeoutMs` (logged as "timed out", not as the abort it causes). A failure is logged once until a poll succeeds again, and polling goes on;
 * RetryLater skips polls until its time is up. Stopping aborts a request in flight, and nothing
 * is sent after.
 */
export function pollingSource({ name, everyMs, timeoutMs = TIMEOUT_MS, poller, clock = realClock, log = () => {} }: PollOptions): FeedSource {
  return {
    start(emit) {
      const once = poller();
      let stopped = false;
      let failing = false;
      let inFlight: AbortController | null = null;
      let waitUntil = 0;

      const poll = async () => {
        if (inFlight || stopped || clock.now() < waitUntil) return;
        const controller = new AbortController();
        inFlight = controller;
        let timedOut = false;
        const timer = clock.after(timeoutMs, () => {
          timedOut = true;
          controller.abort();
        });
        try {
          const events = await once(controller.signal);
          if (stopped) return;
          if (events.length) emit(events);
          if (failing) log(`Feed ${name} is working again`, null);
          failing = false;
        } catch (err) {
          if (stopped) return;
          if (err instanceof RetryLater) waitUntil = clock.now() + err.ms;
          if (!failing) log(`Feed ${name} failed`, timedOut ? `timed out after ${Math.round(timeoutMs / 1000)} s` : err);
          failing = true;
        } finally {
          timer();
          inFlight = null;
        }
      };

      void poll();
      const stopPolling = clock.every(everyMs, () => void poll());
      return () => {
        stopped = true;
        stopPolling();
        inFlight?.abort();
      };
    },
  };
}

/** A response's body, refusing one larger than `max` bytes (by its Content-Length, then as read). */
export async function boundedBody(response: Response, max: number): Promise<Uint8Array> {
  const length = Number(response.headers.get("content-length"));
  if (length > max) throw new Error(`response too large: ${length} bytes`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > max) throw new Error(`response too large: ${bytes.length} bytes`);
  return bytes;
}

/** Keeps each key's last sent state, so a poll sends only what changed. */
export class ChangeFilter {
  private readonly sent = new Map<string, string>();

  /** Whether `key`'s state differs from the last one let through; remembers it if so. */
  changed(key: string, state: string): boolean {
    if (this.sent.get(key) === state) return false;
    this.sent.set(key, state);
    return true;
  }
}
