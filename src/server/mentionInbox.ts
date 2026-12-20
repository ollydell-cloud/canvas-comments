import { randomUUID } from "node:crypto";

/**
 * Mentions of a person's own agents in comments ("@Cursor", a token's handle, tokens.ts), waiting
 * for an agent using that token to pick them up through the MCP endpoint (get_mentions) and say
 * it's done (mark_mention). Memory only, like typing and agents' presence: a restart drops the ones
 * waiting. The MCP endpoint stays stateless: get_mentions waits for one with a long poll.
 * See DECISIONS.md (132) and docs-site/docs/technical/mcp.md, Mentions.
 */

/** How long a mention waits to be picked up. */
export const MENTION_TTL_MS = 24 * 60 * 60_000;
/** How long an agent is shown typing in a thread after picking up a mention there, unless it says it's done sooner. */
export const PICKED_TTL_MS = 5 * 60_000;
/** The most mentions waiting for one token; older ones are dropped. */
export const MAX_WAITING = 50;
/** The longest get_mentions waits for a new one. */
export const MAX_WAIT_MS = 25_000;

export interface QueuedMention {
  id: string;
  tokenId: string;
  /** The token's owner, who wrote the mention. */
  owner: string;
  canvasId: string;
  threadId: string;
  commentId: string;
  at: number;
  /** When an agent picked it up (get_mentions), or null while it waits. */
  pickedAt: number | null;
}

export class MentionInbox {
  private items: QueuedMention[] = [];
  private readonly waiters = new Set<{ tokenId: string; wake: () => void }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** A new mention for a token; wakes an agent waiting for one. */
  add(m: Pick<QueuedMention, "tokenId" | "owner" | "canvasId" | "threadId" | "commentId">): QueuedMention {
    const item: QueuedMention = { ...m, id: randomUUID(), at: this.now(), pickedAt: null };
    this.items.push(item);
    const mine = this.items.filter((i) => i.tokenId === m.tokenId);
    if (mine.length > MAX_WAITING) {
      const drop = new Set(mine.slice(0, mine.length - MAX_WAITING));
      this.items = this.items.filter((i) => !drop.has(i));
    }
    for (const w of this.waiters) if (w.tokenId === m.tokenId) w.wake();
    return item;
  }

  /** The token's mentions not yet picked up (on one canvas, if given), oldest first, now marked picked up. */
  take(tokenId: string, canvasId?: string): QueuedMention[] {
    const now = this.now();
    const found = this.items.filter((i) => i.tokenId === tokenId && i.pickedAt === null && (!canvasId || i.canvasId === canvasId));
    for (const i of found) i.pickedAt = now;
    return found;
  }

  /** As take(), waiting up to `ms` (at most MAX_WAIT_MS) for one if there are none yet. Stops waiting early when `signal` aborts. */
  async wait(tokenId: string, canvasId: string | undefined, ms: number, signal?: AbortSignal): Promise<QueuedMention[]> {
    const now = this.take(tokenId, canvasId);
    if (now.length || ms <= 0 || signal?.aborted) return now;
    await new Promise<void>((resolve) => {
      const waiter = { tokenId, wake: () => done() };
      const timer = setTimeout(() => done(), Math.min(ms, MAX_WAIT_MS));
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      this.waiters.add(waiter);
      signal?.addEventListener("abort", done);
    });
    return this.take(tokenId, canvasId);
  }

  /** Clears one of the token's mentions (its agent is done with it, or declined it). Null if the token has no such mention. */
  mark(tokenId: string, id: string): QueuedMention | null {
    const item = this.items.find((i) => i.id === id && i.tokenId === tokenId);
    if (!item) return null;
    this.items = this.items.filter((i) => i !== item);
    return item;
  }

  /** Clears the picked-up mentions of `owner`'s agents in a thread: one of them replied there. */
  answered(owner: string, threadId: string): QueuedMention[] {
    const done = this.items.filter((i) => i.owner === owner && i.threadId === threadId && i.pickedAt !== null);
    this.items = this.items.filter((i) => !done.includes(i));
    return done;
  }

  /** Drops mentions waiting longer than MENTION_TTL_MS, and picked-up ones older than PICKED_TTL_MS; answers the picked-up ones dropped. */
  sweep(): QueuedMention[] {
    const now = this.now();
    const gone = this.items.filter((i) => (i.pickedAt === null ? now - i.at >= MENTION_TTL_MS : now - i.pickedAt >= PICKED_TTL_MS));
    if (gone.length) this.items = this.items.filter((i) => !gone.includes(i));
    return gone.filter((i) => i.pickedAt !== null);
  }

  /** Forgets a canvas's mentions (it was deleted). */
  forget(canvasId: string): void {
    this.items = this.items.filter((i) => i.canvasId !== canvasId);
  }
}
