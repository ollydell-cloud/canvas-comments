import { useState } from "react";
import type { Thread } from "../shared/protocol.js";

/**
 * Threads from other people that are not in `known`: they arrived while the list was showing,
 * so they wait behind the "N new comments" button instead of pushing the list down.
 * Mine are never held: they come from my own click, and the new thread opens anyway.
 */
export function heldBack(threads: Thread[], known: ReadonlySet<string> | null, me: string): Set<string> {
  const held = new Set<string>();
  if (!known) return held;
  for (const t of threads) {
    if (!known.has(t.id) && t.comments[0]?.author !== me) held.add(t.id);
  }
  return held;
}

/**
 * The list's known threads: everything there when it appeared, or when the first threads
 * arrived (the snapshot after connecting), plus whatever `reveal()` lets in.
 */
export function useNewArrivals(threads: Thread[], me: string) {
  const ids = () => new Set(threads.map((t) => t.id));
  const [known, setKnown] = useState<Set<string> | null>(() => (threads.length > 0 ? ids() : null));
  // The first threads to arrive are the snapshot, not news: take them as known. (Adjusting
  // state during render, rather than in an effect, so they never show as new even for a frame.)
  if (!known && threads.length > 0) setKnown(ids());
  return { held: heldBack(threads, known, me), reveal: () => setKnown(ids()) };
}
