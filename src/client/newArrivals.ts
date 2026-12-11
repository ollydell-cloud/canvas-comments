import { useState } from "react";
import type { Thread } from "../shared/protocol.js";
import type { Filter } from "./CommentsPanel.js";

/**
 * What the list last showed: id → that version of the thread. Kept as the whole thread so a
 * deleted one can still be shown in its place.
 */
export type Known = ReadonlyMap<string, Thread>;

/** What someone else did to a thread: added, reopened, resolved or deleted it. */
export type Arrival = "new" | "reopened" | "resolved" | "deleted";

/** Thread id → who deleted it (`thread.remove`). */
export type RemovedBy = Readonly<Record<string, string>>;

/**
 * A change the list hasn't applied yet. Joining threads wait out of the list; leaving ones
 * (resolved under Open, reopened under Resolved, deleted) stay in their place until the button
 * is selected. `thread` is the version to show: for a deleted thread, the last one known.
 */
export interface Pending {
  change: Arrival;
  leaving: boolean;
  thread: Thread;
}

const matches = (resolved: boolean, filter: Filter) => filter === "all" || resolved === (filter === "resolved");

/** The id → thread map of these threads. */
export const knownFrom = (threads: Thread[]): Known => new Map(threads.map((t) => [t.id, t]));

/** Whether I made the change that would bring the thread into, or take it out of, the list. */
function mine(thread: Thread, change: Arrival, me: string, removedBy: RemovedBy): boolean {
  if (change === "new") return thread.comments[0]?.author === me;
  if (change === "resolved") return thread.resolvedBy === me;
  if (change === "deleted") return removedBy[thread.id] === me;
  return [...thread.events].reverse().find((e) => e.type === "reopened")?.by === me;
}

/**
 * Threads whose place in the filtered list someone else changed since the list last showed them:
 * joining it (added, or reopened under Open, resolved under Resolved) or leaving it (resolved
 * under Open, reopened under Resolved, or deleted). They wait for the button instead of moving
 * the entries. My own changes are never pending: they come from my own click. A status change
 * that keeps a thread in the list (All) isn't either.
 */
export function pendingChanges(
  threads: Thread[],
  known: Known | null,
  me: string,
  filter: Filter,
  removedBy: RemovedBy = {},
): Map<string, Pending> {
  const pending = new Map<string, Pending>();
  if (!known) return pending;
  const current = new Set<string>();
  for (const t of threads) {
    current.add(t.id);
    const was = known.get(t.id);
    const inNow = matches(t.resolved, filter);
    const inBefore = was !== undefined && matches(was.resolved, filter);
    if (inNow === inBefore) continue;
    const change: Arrival = was === undefined ? "new" : t.resolved ? "resolved" : "reopened";
    if (!mine(t, change, me, removedBy)) pending.set(t.id, { change, leaving: inBefore, thread: t });
  }
  // Deleted: known but gone. Kept in place if the list was showing it.
  for (const [id, was] of known) {
    if (current.has(id) || !matches(was.resolved, filter)) continue;
    if (!mine(was, "deleted", me, removedBy)) pending.set(id, { change: "deleted", leaving: true, thread: was });
  }
  return pending;
}

/**
 * `known` brought up to date for every thread without a pending change, so it always says what
 * the list shows: current versions in, deleted threads out. Returns `known` itself when nothing
 * changed.
 */
export function syncKnown(known: Known, threads: Thread[], pending: ReadonlyMap<string, Pending>): Known {
  let next: Map<string, Thread> | null = null;
  const current = new Set<string>();
  for (const t of threads) {
    current.add(t.id);
    if (pending.has(t.id) || known.get(t.id) === t) continue;
    next ??= new Map(known);
    next.set(t.id, t);
  }
  for (const id of known.keys()) {
    if (current.has(id) || pending.has(id)) continue;
    next ??= new Map(known);
    next.delete(id);
  }
  return next ?? known;
}

/**
 * What the list knows of each thread: everything there when it appeared, or when the first
 * threads arrived (the snapshot after connecting), kept up to date for what it shows, plus
 * whatever `reveal()` lets in. State is adjusted during render rather than in an effect, so
 * nothing shows for a frame before being held.
 */
export function useNewArrivals(threads: Thread[], me: string, filter: Filter, removedBy: RemovedBy = {}) {
  const [known, setKnown] = useState<Known | null>(() => (threads.length > 0 ? knownFrom(threads) : null));
  // The first threads to arrive are the snapshot, not news: take them as known.
  if (!known && threads.length > 0) setKnown(knownFrom(threads));
  const pending = pendingChanges(threads, known, me, filter, removedBy);
  if (known) {
    const synced = syncKnown(known, threads, pending);
    if (synced !== known) setKnown(synced);
  }
  return { pending, reveal: () => setKnown(knownFrom(threads)) };
}

/** "2 new comments", "1 reopened thread", "1 new comment · 2 resolved", "1 deleted thread". */
export function waitingLabel(arrivals: Arrival[]): string {
  const count = (kind: Arrival) => arrivals.filter((a) => a === kind).length;
  const parts: string[] = [];
  const added = count("new");
  if (added) parts.push(`${added} new ${added === 1 ? "comment" : "comments"}`);
  for (const kind of ["reopened", "resolved", "deleted"] as const) {
    const n = count(kind);
    if (n) parts.push(parts.length ? `${n} ${kind}` : `${n} ${kind} ${n === 1 ? "thread" : "threads"}`);
  }
  return parts.join(" · ");
}
