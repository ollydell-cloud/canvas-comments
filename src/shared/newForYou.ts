import { isAssistantName, mentionReplyOwner, peopleMentioned } from "./mentions.js";
import { agentNameFor, type Canvas, type Comment, ROBOT_MARK, type Thread } from "./protocol.js";

/**
 * What's new for one person: which comments of a thread are for them and written since they last read it. Worked out from the
 * threads there are, so nothing is saved but when each was read (Reads): on the server for someone who signed in (server/reads.ts),
 * and in the browser for someone who typed a name (client/useNews.ts). Pure. See DECISIONS.md (191).
 */

/** When someone last read each thread, and when this began for them: what was there before isn't new. ISO 8601. */
export interface Reads {
  since: string;
  /** Thread id → when the last comment they've seen in it was written. */
  threads: Readonly<Record<string, string>>;
}

/** The most threads remembered for one person: past that, those read longest ago count as old news. */
export const READS_MAX = 1000;

/** Whose name a comment is under: a person's own, or the person an assistant answered for ("Claude (for Ada)"). */
const personBehind = (author: string): string => mentionReplyOwner(author) ?? author;

/** The comments in a thread that are new for `me`. `owner`: the canvas's; `names`: the people a mention can mean. */
export function newFor(me: string, thread: Thread, owner: string | null, names: readonly string[], { since, threads }: Reads): Comment[] {
  const read = threads[thread.id] ?? "";
  const seen = read > since ? read : since;
  if (thread.updatedAt <= seen) return [];
  let isMine = false; // whether they, or an assistant for them, had written in it by then
  return thread.comments.filter((c, i) => {
    const wasMine = isMine;
    const answersMe = personBehind(c.author) === me || c.author === agentNameFor(me);
    isMine ||= answersMe;
    if (c.createdAt <= seen || c.deleted || c.author === me || c.author.startsWith(`${ROBOT_MARK} `)) return false;
    return answersMe || wasMine || (i === 0 && owner === me) || peopleMentioned(c.body, names).includes(me);
  });
}

/** Everyone a mention on a canvas can mean: who has commented there, who's there now, and `me`. Sorted. */
export function namesOn(threads: readonly Thread[], online: readonly string[], me: string): string[] {
  const authors = threads.flatMap((t) => t.comments.filter((c) => !c.deleted).map((c) => c.author));
  return [...new Set([me, ...online, ...authors])].filter((name) => !isAssistantName(name) && !name.startsWith(`${ROBOT_MARK} `)).sort();
}

/** How many comments on each canvas are new for `me`, those with any: for the dashboard. */
export function newByCanvas(
  me: string,
  canvases: readonly Pick<Canvas, "id" | "createdBy">[],
  threads: readonly Thread[],
  online: ReadonlyMap<string, readonly string[]>,
  reads: Reads,
): Record<string, number> {
  const onCanvas = new Map<string, Thread[]>();
  for (const t of threads) {
    const here = onCanvas.get(t.canvasId);
    if (here) here.push(t);
    else onCanvas.set(t.canvasId, [t]);
  }
  const found: Record<string, number> = {};
  for (const { id, createdBy } of canvases) {
    const here = onCanvas.get(id) ?? [];
    const changed = here.filter((t) => t.updatedAt > reads.since);
    if (changed.length === 0) continue;
    const names = namesOn(here, online.get(id) ?? [], me);
    const count = changed.reduce((n, t) => n + newFor(me, t, createdBy, names, reads).length, 0);
    if (count > 0) found[id] = count;
  }
  return found;
}

/** When a thread's last comment was written: what reading it now takes in. */
export const readTo = (thread: Thread): string => thread.comments.reduce((last, c) => (c.createdAt > last ? c.createdAt : last), "");

/** The same with these threads read as well, never earlier than before. The same object if nothing changes. */
export function withRead(reads: Reads, read: Readonly<Record<string, string>>): Reads {
  const later = Object.entries(read).filter(([id, at]) => at > (reads.threads[id] ?? "") && at > reads.since);
  if (later.length === 0) return reads;
  const all = Object.entries({ ...reads.threads, ...Object.fromEntries(later) });
  if (all.length <= READS_MAX) return { since: reads.since, threads: Object.fromEntries(all) };
  all.sort(([, a], [, b]) => (a < b ? 1 : a > b ? -1 : 0));
  return { since: all[READS_MAX]![1], threads: Object.fromEntries(all.slice(0, READS_MAX)) };
}
