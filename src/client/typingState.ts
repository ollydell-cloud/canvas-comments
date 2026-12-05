import type { Typing } from "../shared/protocol.js";

/** For threads where nobody is typing. Shared so memoised components see the same array; never mutate it. */
export const NOT_TYPING: string[] = [];

/**
 * The typing state to keep, from the server's latest: without my own name (my typing is never
 * shown to me, in any tab), and reusing `prev` and its arrays where nothing changed. The server
 * sends typing to everyone, including whoever is typing, so without this the whole board would
 * re-render when I start and stop typing.
 */
export function othersTyping(prev: Typing, incoming: Typing, me: string): Typing {
  const next: Typing = {};
  for (const [threadId, names] of Object.entries(incoming)) {
    const rest = names.filter((n) => n !== me);
    if (rest.length === 0) continue;
    const old = prev[threadId];
    next[threadId] = old && old.length === rest.length && old.every((n, i) => n === rest[i]) ? old : rest;
  }
  const ids = Object.keys(next);
  const unchanged = ids.length === Object.keys(prev).length && ids.every((id) => prev[id] === next[id]);
  return unchanged ? prev : next;
}
