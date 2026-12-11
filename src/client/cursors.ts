import type { Point, RemoteCursor } from "../shared/protocol.js";

/**
 * Everyone else's cursors on the canvas, outside React state: cursor messages arrive up to 20
 * times a second per person, so only the cursor layer subscribes (useSyncExternalStore), and
 * the board doesn't re-render for them.
 */
export class CursorStore {
  private cursors: ReadonlyMap<string, RemoteCursor> = new Map();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The current cursors, by id; a new Map after every change, so it can be compared by identity. */
  get = (): ReadonlyMap<string, RemoteCursor> => this.cursors;

  /** Replaces them all (after joining a canvas). */
  reset(list: RemoteCursor[]): void {
    this.update(new Map(list.map((c) => [c.id, c])));
  }

  /** One cursor moved, or left (null). */
  move(id: string, author: string, at: Point | null): void {
    this.moveAll([{ id, author, at }]);
  }

  /** Several cursors moved or left: one change, so subscribers re-render once. */
  moveAll(moves: readonly { id: string; author: string; at: Point | null }[]): void {
    let next: Map<string, RemoteCursor> | null = null;
    for (const { id, author, at } of moves) {
      if (!at && !(next ?? this.cursors).has(id)) continue;
      next ??= new Map(this.cursors);
      if (at) next.set(id, { id, author, x: at.x, y: at.y });
      else next.delete(id);
    }
    if (next) this.update(next);
  }

  clear(): void {
    if (this.cursors.size) this.update(new Map());
  }

  private update(next: ReadonlyMap<string, RemoteCursor>): void {
    this.cursors = next;
    for (const listener of this.listeners) listener();
  }
}

/**
 * Sends cursor positions at most once every `interval` ms. The first move goes at once; moves
 * within the interval are merged, and the latest goes when it ends, so the last position always
 * arrives. Leaving (null) goes at once, once.
 */
export function cursorSender(
  send: (at: Point | null) => void,
  interval: number,
  now: () => number = () => performance.now(),
  schedule: (fn: () => void, ms: number) => () => void = (fn, ms) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
): { move(at: Point | null): void; cancel(): void } {
  let last = -Infinity;
  let pending: Point | null = null;
  let cancelTimer: (() => void) | null = null;
  let showing = false;

  const flush = () => {
    cancelTimer = null;
    if (!pending) return;
    last = now();
    send(pending);
    pending = null;
  };

  return {
    move(at) {
      if (!at) {
        cancelTimer?.();
        cancelTimer = null;
        pending = null;
        if (showing) send(null);
        showing = false;
        return;
      }
      showing = true;
      pending = at;
      if (cancelTimer) return; // already due
      const wait = last + interval - now();
      if (wait <= 0) flush();
      else cancelTimer = schedule(flush, wait);
    },
    cancel() {
      cancelTimer?.();
      cancelTimer = null;
      pending = null;
    },
  };
}
