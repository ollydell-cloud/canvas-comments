import { AGENT_FLASH_MS, type Point, type RemoteCursor, type WorldBox } from "../shared/protocol.js";

/** Items an AI assistant just changed, outlined in its colour for AGENT_FLASH_MS (`items.flash`). */
export interface Flash {
  id: number;
  by: string;
  boxes: readonly WorldBox[];
}

/**
 * Everyone else's cursors on the canvas, outside React state: cursor messages arrive up to 20
 * times a second per person, so only the cursor layer subscribes (useSyncExternalStore), and
 * the board doesn't re-render for them.
 */
export class CursorStore {
  private cursors: ReadonlyMap<string, RemoteCursor> = new Map();
  private flashes: readonly Flash[] = [];
  private nextFlash = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly schedule: (fn: () => void, ms: number) => void = (fn, ms) => {
      setTimeout(fn, ms);
    },
  ) {}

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

  /** Items being outlined after an AI assistant changed them; a new array after every change. */
  getFlashes = (): readonly Flash[] => this.flashes;

  /** One cursor moved, or left (null). */
  move(id: string, author: string, at: Point | null): void {
    this.moveAll([{ id, author, at }]);
  }

  /** Several cursors moved or left: one change, so subscribers re-render once. An assistant's carries its `status` while it has one. */
  moveAll(moves: readonly { id: string; author: string; at: Point | null; status?: string }[]): void {
    let next: Map<string, RemoteCursor> | null = null;
    for (const { id, author, at, status } of moves) {
      if (!at && !(next ?? this.cursors).has(id)) continue;
      next ??= new Map(this.cursors);
      if (at) next.set(id, status ? { id, author, x: at.x, y: at.y, status } : { id, author, x: at.x, y: at.y });
      else next.delete(id);
    }
    if (next) this.update(next);
  }

  /** Outlines boxes an assistant (`by`) just changed, for AGENT_FLASH_MS. */
  flash(by: string, boxes: readonly WorldBox[]): void {
    if (boxes.length === 0) return;
    const id = ++this.nextFlash;
    this.flashes = [...this.flashes, { id, by, boxes }];
    this.notify();
    this.schedule(() => {
      this.flashes = this.flashes.filter((f) => f.id !== id);
      this.notify();
    }, AGENT_FLASH_MS);
  }

  clear(): void {
    if (this.cursors.size) this.update(new Map());
    if (this.flashes.length) {
      this.flashes = [];
      this.notify();
    }
  }

  private update(next: ReadonlyMap<string, RemoteCursor>): void {
    this.cursors = next;
    this.notify();
  }

  private notify(): void {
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
