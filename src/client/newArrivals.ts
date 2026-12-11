import { useState } from "react";
import type { Thread } from "../shared/protocol.js";
import type { Filter } from "./CommentsPanel.js";

/** What the list last showed of each thread: id → resolved. */
export type Known = ReadonlyMap<string, boolean>;

/**
 * Why a thread is held back: someone else added it, or changed its status so that it now
 * joins the filtered list (reopened under Open, resolved under Resolved).
 */
export type Arrival = "new" | "reopened" | "resolved";

const matches = (resolved: boolean, filter: Filter) => filter === "all" || resolved === (filter === "resolved");

/** The id → resolved map of these threads. */
export const knownFrom = (threads: Thread[]): Known => new Map(threads.map((t) => [t.id, t.resolved]));

/** Whether I made the change that would bring the thread into the list. */
function mine(thread: Thread, arrival: Arrival, me: string): boolean {
  if (arrival === "new") return thread.comments[0]?.author === me;
  if (arrival === "resolved") return thread.resolvedBy === me;
  return [...thread.events].reverse().find((e) => e.type === "reopened")?.by === me;
}

/**
 * Threads that would join the filtered list since it last showed them, because of someone
 * else: they wait behind the "N new" button instead of moving the entries. Mine are never held:
 * they come from my own click. A status change that keeps a thread in the list (All) is not held.
 */
export function heldBack(threads: Thread[], known: Known | null, me: string, filter: Filter): Map<string, Arrival> {
  const held = new Map<string, Arrival>();
  if (!known) return held;
  for (const t of threads) {
    if (!matches(t.resolved, filter)) continue;
    const was = known.get(t.id);
    if (was !== undefined && matches(was, filter)) continue; // already in the list
    const arrival: Arrival = was === undefined ? "new" : t.resolved ? "resolved" : "reopened";
    if (!mine(t, arrival, me)) held.set(t.id, arrival);
  }
  return held;
}

/**
 * `known` brought up to date for every thread that isn't held, so it always says what the list
 * shows. Returns `known` itself when nothing changed.
 */
export function syncKnown(known: Known, threads: Thread[], held: ReadonlyMap<string, Arrival>): Known {
  let next: Map<string, boolean> | null = null;
  for (const t of threads) {
    if (held.has(t.id) || known.get(t.id) === t.resolved) continue;
    next ??= new Map(known);
    next.set(t.id, t.resolved);
  }
  return next ?? known;
}

/**
 * What the list knows of each thread: everything there when it appeared, or when the first
 * threads arrived (the snapshot after connecting), kept up to date for what it shows, plus
 * whatever `reveal()` lets in. State is adjusted during render rather than in an effect, so
 * nothing shows for a frame before being held.
 */
export function useNewArrivals(threads: Thread[], me: string, filter: Filter) {
  const [known, setKnown] = useState<Known | null>(() => (threads.length > 0 ? knownFrom(threads) : null));
  // The first threads to arrive are the snapshot, not news: take them as known.
  if (!known && threads.length > 0) setKnown(knownFrom(threads));
  const held = heldBack(threads, known, me, filter);
  if (known) {
    const synced = syncKnown(known, threads, held);
    if (synced !== known) setKnown(synced);
  }
  return { held, reveal: () => setKnown(knownFrom(threads)) };
}

/** "2 new comments", "1 reopened thread", "1 new comment · 2 reopened". */
export function waitingLabel(arrivals: Arrival[]): string {
  const count = (kind: Arrival) => arrivals.filter((a) => a === kind).length;
  const parts: string[] = [];
  const added = count("new");
  if (added) parts.push(`${added} new ${added === 1 ? "comment" : "comments"}`);
  for (const kind of ["reopened", "resolved"] as const) {
    const n = count(kind);
    if (n) parts.push(parts.length ? `${n} ${kind}` : `${n} ${kind} ${n === 1 ? "thread" : "threads"}`);
  }
  return parts.join(" · ");
}
