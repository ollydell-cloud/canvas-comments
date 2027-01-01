import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { newFor, type Reads, readTo, withRead } from "../shared/newForYou.js";
import { type ClientMessage, LIMITS, type Thread } from "../shared/protocol.js";
import { READS_KEY } from "./auth.js";

/** How many new comments each thread has for me; threads without any aren't in it. */
export type News = ReadonlyMap<string, number>;

const NOTHING: Reads = { since: "", threads: {} };

/**
 * What I've read, as this page knows it. For a typed name it's kept in this browser, for all its tabs, and begins the first time
 * the name is used here. For someone who signed in it's only what this page adds to what the server has (`threads.read`).
 */
export class ReadsHere {
  private reads: Reads;
  private readonly changed = new Set<() => void>();

  /** `name`: a typed one, or null for someone who signed in. */
  constructor(private readonly name: string | null) {
    this.reads = name === null ? NOTHING : (this.saved() ?? this.keep({ since: new Date().toISOString(), threads: {} }));
  }

  readonly get = (): Reads => this.reads;

  readonly subscribe = (changed: () => void): (() => void) => {
    this.changed.add(changed);
    window.addEventListener("storage", this.onStorage);
    return () => {
      this.changed.delete(changed);
      if (this.changed.size === 0) window.removeEventListener("storage", this.onStorage);
    };
  };

  read(marks: Readonly<Record<string, string>>): void {
    const before = this.saved() ?? this.reads; // with what other tabs have read
    const after = withRead(before, marks);
    if (after !== before) this.keep(after);
    this.set(after);
  }

  private readonly onStorage = (e: StorageEvent) => {
    const saved = e.key === READS_KEY ? this.saved() : null;
    if (saved) this.set(saved);
  };

  private set(reads: Reads): void {
    this.reads = reads;
    this.changed.forEach((tell) => tell());
  }

  private saved(): Reads | null {
    if (this.name === null) return null;
    try {
      const saved = JSON.parse(localStorage.getItem(READS_KEY) ?? "null") as (Partial<Reads> & { name?: string }) | null;
      const isWhole = saved?.name === this.name && typeof saved.since === "string" && typeof saved.threads === "object" && saved.threads !== null;
      return isWhole ? { since: saved.since!, threads: saved.threads! } : null;
    } catch {
      return null;
    }
  }

  private keep(reads: Reads): Reads {
    try {
      if (this.name !== null) localStorage.setItem(READS_KEY, JSON.stringify({ name: this.name, ...reads }));
    } catch {
      // No room, or not allowed: it lasts until the page is closed.
    }
    return reads;
  }
}

const onVisibility = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
const isVisible = () => document.visibilityState === "visible";

interface Options {
  me: string;
  signedIn: boolean;
  /** For someone who signed in: what the server has, null until it has said. */
  onServer: Reads | null;
  threads: readonly Thread[];
  /** The canvas's owner, who hears of new threads. */
  owner: string | null;
  /** The people a mention here can mean. */
  names: readonly string[];
  /** The thread that's open where I can see it. It's read, and stays so as comments come in. */
  open: Thread | null;
  notify: (msg: ClientMessage) => void;
}

/** What's new for me on this canvas, and marking it all as read. */
export function useNews({ me, signedIn, onServer, threads, owner, names, open, notify }: Options): { news: News; markAllRead: () => void } {
  const [store] = useState(() => new ReadsHere(signedIn ? null : me)); // a page is one person's: another name opens another
  const here = useSyncExternalStore(store.subscribe, store.get);
  const reads = useMemo(() => (signedIn ? onServer && withRead(onServer, here.threads) : here), [signedIn, onServer, here]);

  const news = useMemo(() => {
    const found = new Map<string, number>();
    if (reads)
      for (const t of threads) {
        const { length } = newFor(me, t, owner, names, reads);
        if (length > 0) found.set(t.id, length);
      }
    return found;
  }, [reads, threads, me, owner, names]);

  // What the server doesn't have yet: also after a lost connection, when it sends what it has.
  useEffect(() => {
    if (!signedIn || !onServer) return;
    const later = Object.entries(here.threads).filter(([id, at]) => at > onServer.since && at > (onServer.threads[id] ?? ""));
    for (let i = 0; i < later.length; i += LIMITS.batchMax) notify({ type: "threads.read", read: Object.fromEntries(later.slice(i, i + LIMITS.batchMax)) });
  }, [signedIn, onServer, here, notify]);

  const visible = useSyncExternalStore(onVisibility, isVisible);
  const isNew = open !== null && news.has(open.id);
  useEffect(() => {
    if (open && isNew && visible) store.read({ [open.id]: readTo(open) });
  }, [open, isNew, visible, store]);

  const markAllRead = useCallback(
    () => store.read(Object.fromEntries(threads.filter((t) => news.has(t.id)).map((t) => [t.id, readTo(t)]))),
    [store, threads, news],
  );
  return { news, markAllRead };
}

/** On the dashboard: has the server count what's new for me on each canvas, and keep doing so. It answers with `rt.news`. */
export function useNewsByCanvas(me: string, signedIn: boolean, connected: boolean, notify: (msg: ClientMessage) => void): void {
  const [store] = useState(() => new ReadsHere(signedIn ? null : me));
  const here = useSyncExternalStore(store.subscribe, store.get); // changes when another tab reads something
  useEffect(() => {
    if (connected) notify({ type: "news.watch", ...(!signedIn && { reads: here }) });
  }, [connected, signedIn, here, notify]);
}

/** A page's title, with how much is new in front: "(2) Shape study". */
export const titleWith = (n: number, title: string) => (n > 0 ? `(${n}) ${title}` : title);

/** "2 new comments", for what a dot says without words. */
export const newLabel = (n: number) => `${n} new ${n === 1 ? "comment" : "comments"}`;
