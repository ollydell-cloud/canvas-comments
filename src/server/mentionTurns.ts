import type { AiProvider } from "../shared/ai.js";
import type { Typing } from "../shared/protocol.js";
import { mentionReplyName } from "../shared/mentions.js";

/**
 * Whose turn it is in each thread where assistants were mentioned: one works at a time, the others
 * wait in the order they were asked, and each reads the replies before its own. An assistant can
 * hand over to another by mentioning it in its reply, at most HANDOVERS_MAX times in a row, so two
 * can't keep each other going. Memory only: a restart drops the turns. See DECISIONS.md (140) and
 * docs-site/docs/technical/ai-assistant.md, Mentions in comments.
 */

/** At most this many threads have a person's assistants working or waiting at once. */
export const THREADS_PER_PERSON = 2;
/** At most this many turns wait in one thread, whoever asked. */
export const WAITING_MAX = 6;
/** At most this many handovers in a row from one mention by a person. */
export const HANDOVERS_MAX = 3;

/** One assistant's go in a thread. */
export interface Turn {
  canvasId: string;
  threadId: string;
  /** The person it acts for, with their account's key. */
  author: string;
  /** Null for someone not signed in, who can ask only Ollama, and only where nobody can sign in. */
  accountId: string | null;
  provider: AiProvider;
  /** The comment that mentioned it: the person's, or another assistant's reply. */
  commentId: string;
  /** The person's own comment that started it, which it replies to: the same one, unless it was handed over. */
  askedId: string;
  /** How many handovers led here: 0 when a person mentioned it. */
  handovers: number;
}

interface Running {
  turn: Turn;
  stop: AbortController;
}

export class MentionTurns {
  private readonly running = new Map<string, Running>();
  private readonly queues = new Map<string, Turn[]>();

  /**
   * `run` takes one turn; the next in its thread starts when it's done. `changed` is called when who's
   * waiting on a canvas changed.
   */
  constructor(
    private readonly run: (turn: Turn, stopped: AbortSignal) => Promise<void>,
    private readonly changed: (canvasId: string) => void,
  ) {}

  /** Why `author` can't have `count` more turns in a thread, or null if they can. */
  refusal(threadId: string, author: string, count = 1): "threads" | "waiting" | null {
    const theirs = new Set([...this.all()].filter((t) => t.author === author).map((t) => t.threadId));
    if (!theirs.has(threadId) && theirs.size >= THREADS_PER_PERSON) return "threads";
    const waits = (this.queues.get(threadId)?.length ?? 0) + count - (this.running.has(threadId) ? 0 : 1);
    return waits > WAITING_MAX ? "waiting" : null;
  }

  /** Adds turns at the end of their thread's queue, and starts the first if nobody's working there. */
  add(turns: readonly Turn[]): void {
    for (const turn of turns) {
      const queue = this.queues.get(turn.threadId);
      if (queue) queue.push(turn);
      else this.queues.set(turn.threadId, [turn]);
    }
    for (const threadId of new Set(turns.map((t) => t.threadId))) {
      if (this.running.has(threadId)) this.changed(turns[0]!.canvasId);
      else this.next(threadId);
    }
  }

  /**
   * Gives `provider` a turn after `from`'s, whose reply (`commentId`) mentioned it. Not after too many
   * handovers in a row, to itself, or when it's already waiting there for the same person: that turn
   * reads the reply anyway.
   */
  handOver(from: Turn, provider: AiProvider, commentId: string): boolean {
    if (from.handovers >= HANDOVERS_MAX || provider === from.provider) return false;
    const queue = this.queues.get(from.threadId) ?? [];
    if (queue.length >= WAITING_MAX || queue.some((t) => t.author === from.author && t.provider === provider)) return false;
    this.add([{ ...from, provider, commentId, handovers: from.handovers + 1 }]);
    return true;
  }

  /**
   * Stops `author`'s assistants in a thread: the one working, and any waiting. Returns whose is
   * working instead when it's someone else's and none of `author`'s were waiting, else null.
   */
  stop(threadId: string, author: string): string | null {
    const queue = this.queues.get(threadId) ?? [];
    const rest = queue.filter((t) => t.author !== author);
    if (rest.length < queue.length) {
      if (rest.length) this.queues.set(threadId, rest);
      else this.queues.delete(threadId);
      this.changed(queue[0]!.canvasId);
    }
    const now = this.running.get(threadId);
    if (now?.turn.author === author) now.stop.abort();
    else if (now && rest.length === queue.length) return now.turn.author;
    return null;
  }

  /** The assistants waiting on a canvas, by thread, next first: "ChatGPT (for Ada)". */
  waiting(canvasId: string): Typing {
    const state: Typing = {};
    for (const [threadId, queue] of this.queues) {
      if (queue[0]?.canvasId === canvasId) state[threadId] = queue.map((t) => mentionReplyName(t.provider, t.author));
    }
    return state;
  }

  private *all(): Iterable<Turn> {
    for (const { turn } of this.running.values()) yield turn;
    for (const queue of this.queues.values()) yield* queue;
  }

  private next(threadId: string): void {
    const queue = this.queues.get(threadId);
    const turn = queue?.shift();
    if (queue?.length === 0) this.queues.delete(threadId);
    if (!turn) return;
    const stop = new AbortController();
    this.running.set(threadId, { turn, stop });
    this.changed(turn.canvasId);
    void this.run(turn, stop.signal)
      .catch((err: unknown) => console.error("An assistant's turn failed:", err instanceof Error ? err.name : "unknown"))
      .finally(() => {
        this.running.delete(threadId);
        this.next(threadId);
      });
  }
}
