import type { Comment, ThreadEvent } from "../shared/protocol.js";

export type TimelineEntry = { kind: "comment"; comment: Comment } | { kind: "event"; event: ThreadEvent };

/**
 * A thread's top-level comments and its events (resolved, reopened) in one list, by time.
 * Replies stay under their comment, so an event goes before the first top-level comment
 * written after it. Events at the same moment as a comment come after it.
 */
export function timeline(topLevel: Comment[], events: ThreadEvent[]): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  let e = 0;
  for (const comment of topLevel) {
    while (e < events.length && events[e]!.at < comment.createdAt) entries.push({ kind: "event", event: events[e++]! });
    entries.push({ kind: "comment", comment });
  }
  while (e < events.length) entries.push({ kind: "event", event: events[e++]! });
  return entries;
}
