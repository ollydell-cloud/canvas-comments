import { type Point, type RemoteCursor, agentNameFor } from "../shared/protocol.js";

/**
 * AI assistants on a canvas: when an assistant changes something through the MCP endpoint, its
 * pointer goes to what it changed, with a short label saying what it's doing ("adding a note"),
 * and it's listed with the people on the canvas until it has been quiet for AGENT_IDLE_MS. Memory
 * only, like cursors and typing: the MCP endpoint stays stateless, and this is the canvas's own
 * view of who's working on it. See DECISIONS.md (125) and docs-site/docs/technical/mcp.md, Presence.
 */

/** An assistant leaves a canvas after this long without a change. */
export const AGENT_IDLE_MS = 60_000;
/** Its label ("adding a note") shows this long after its last change. */
export const AGENT_STATUS_MS = 10_000;

/** The name an assistant acting for `owner` is shown with: "✨ Ada's assistant" (agentNameFor() in protocol.ts). */
export const agentName = agentNameFor;

/** A pointer change to send: where it is (null: gone), and its label, if it shows one. */
export type AgentMove = { id: string; author: string; at: Point | null; status?: string };

interface Agent {
  id: string;
  author: string;
  at: Point;
  lastAt: number;
  status: string | null;
  statusUntil: number;
}

export class AgentPresence {
  /** Canvas id → the assistant's name ("✨ Ada's assistant", "Claude (for Ada)") → it. */
  private readonly canvases = new Map<string, Map<string, Agent>>();
  private next = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * `owner`'s assistant did `status` at `at`: its pointer moves there with the label. `arrived` is
   * true when it wasn't on the canvas before, so who's online changed. `name`: what it's shown as,
   * "✨ Ada's assistant" unless it's known to be a model answering for Ada, "Claude (for Ada)"
   * (`mentionReplyName()`); each name is its own pointer.
   */
  act(canvasId: string, owner: string, at: Point, status: string, name = agentName(owner)): { move: AgentMove; arrived: boolean } {
    let here = this.canvases.get(canvasId);
    if (!here) this.canvases.set(canvasId, (here = new Map()));
    const now = this.now();
    let agent = here.get(name);
    const arrived = !agent;
    if (!agent) {
      agent = { id: `a${++this.next}`, author: name, at, lastAt: now, status, statusUntil: now + AGENT_STATUS_MS };
      here.set(name, agent);
    } else {
      Object.assign(agent, { at, lastAt: now, status, statusUntil: now + AGENT_STATUS_MS });
    }
    return { move: { id: agent.id, author: agent.author, at, status }, arrived };
  }

  /** The names of the assistants on a canvas, as shown with the people there. */
  names(canvasId: string): string[] {
    return [...(this.canvases.get(canvasId)?.values() ?? [])].map((a) => a.author);
  }

  /** Canvases with an assistant on them. */
  canvasIds(): string[] {
    return [...this.canvases.keys()];
  }

  /** The assistants' pointers on a canvas, for someone who has just opened it. */
  cursorsOn(canvasId: string): RemoteCursor[] {
    const now = this.now();
    return [...(this.canvases.get(canvasId)?.values() ?? [])].map((a) => ({
      id: a.id,
      author: a.author,
      ...a.at,
      ...(a.status && now < a.statusUntil ? { status: a.status } : {}),
    }));
  }

  /**
   * What changed since the last sweep, per canvas: labels that ran out (the pointer stays, without
   * one) and assistants that went quiet (their pointer leaves; `left`, so who's online changed).
   */
  sweep(): { canvasId: string; moves: AgentMove[]; left: boolean }[] {
    const now = this.now();
    const changes = [];
    for (const [canvasId, here] of this.canvases) {
      const moves: AgentMove[] = [];
      let left = false;
      for (const [name, a] of here) {
        if (now - a.lastAt >= AGENT_IDLE_MS) {
          here.delete(name);
          moves.push({ id: a.id, author: a.author, at: null });
          left = true;
        } else if (a.status && now >= a.statusUntil) {
          a.status = null;
          moves.push({ id: a.id, author: a.author, at: a.at });
        }
      }
      if (here.size === 0) this.canvases.delete(canvasId);
      if (moves.length > 0) changes.push({ canvasId, moves, left });
    }
    return changes;
  }

  /** Forgets a canvas's assistants (it was deleted). */
  forget(canvasId: string): void {
    this.canvases.delete(canvasId);
  }
}

/** How an MCP change is described next to the assistant's pointer: "adding a note", "deleting 3 items". */
export function agentStatus(verb: "adding" | "editing" | "deleting" | "restoring" | "moving" | "arranging", kinds: readonly string[]): string {
  const named = kinds.map((k) => KIND_LABELS[k] ?? k);
  if (named.length === 1) return `${verb} ${/^[aeiou]/.test(named[0]!) ? "an" : "a"} ${named[0]}`;
  const one = named.every((k) => k === named[0]) ? named[0] : "item";
  return `${verb} ${named.length} ${one === "item" || one === undefined ? "items" : `${one}s`}`;
}

/** What the pointer's label calls an item kind, where it isn't the kind's own name. */
const KIND_LABELS: Record<string, string> = { image: "picture", model: "3D model", stroke: "highlight" };

/** How long an assistant's last change can be undone. */
export const UNDO_TTL_MS = 30 * 60_000;

/** One of a person's assistants, for telling their changes apart. */
export interface Changer {
  /** "Claude (for Ada)" for a built-in assistant, whichever answer it's in; an access token's key for an agent through MCP. */
  id: string;
  /** The name it's shown with: several agents with tokens share "✨ Ada's assistant". */
  name: string;
}

/**
 * Each assistant's last change on each canvas (one MCP tool call: its items before and after), for
 * undoing it: from the app by the assistant's owner, or by the assistant itself (undo_last_change).
 * A new change replaces that assistant's last one, not another's; undoing takes it, so it's undone
 * once. Memory only: a restart forgets them, like the app's own undo.
 */
export class LastBatches<S> {
  private batches: (Changer & { canvasId: string; owner: string; at: number; steps: S[] })[] = []; // oldest first

  constructor(private readonly now: () => number = Date.now) {}

  set(canvasId: string, owner: string, by: Changer, steps: S[]): void {
    const now = this.now();
    this.batches = this.batches.filter((b) => now - b.at < UNDO_TTL_MS && !(b.canvasId === canvasId && b.owner === owner && b.id === by.id));
    this.batches.push({ ...by, canvasId, owner, at: now, steps });
  }

  /**
   * The last change by one of `owner`'s assistants: the one with this `id`, or the latest by those with this `name`, or
   * by any of them. Removed, so it's undone only once; null if there's none, or it's too old.
   */
  take(canvasId: string, owner: string, which: Partial<Changer> = {}): S[] | null {
    const now = this.now();
    const batch = this.batches
      .filter(
        (b) =>
          b.canvasId === canvasId &&
          b.owner === owner &&
          now - b.at < UNDO_TTL_MS &&
          (which.id === undefined || b.id === which.id) &&
          (which.name === undefined || b.name === which.name),
      )
      .at(-1);
    if (!batch) return null;
    this.batches = this.batches.filter((b) => b !== batch);
    return batch.steps;
  }

  /** Forgets a change that was undone some other way: with the whole answer it was part of. */
  drop(steps: S[]): void {
    this.batches = this.batches.filter((b) => b.steps !== steps);
  }

  /** Forgets a canvas's changes (it was deleted). */
  forget(canvasId: string): void {
    this.batches = this.batches.filter((b) => b.canvasId !== canvasId);
  }
}

interface Answer<S> {
  canvasId: string;
  owner: string;
  at: number;
  /** Each of its changes (one tool call), oldest first. */
  changes: S[][];
}

/**
 * Everything each assistant's reply in a comment thread changed on its canvas, for UNDO_TTL_MS, so the person
 * it answered can undo the whole answer from the reply. The same changes as in LastBatches, which holds
 * each assistant's latest: undoing one there takes it from here too, and the other way round. Memory only.
 */
export class AnswerChanges<S> {
  /** By the reply's comment id. */
  private readonly answers = new Map<string, Answer<S>>();

  /** `changed` is called when which replies on a canvas can be undone changed. */
  constructor(
    private readonly changed: (canvasId: string) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** Keeps what a reply changed; nothing if it changed nothing. */
  keep(commentId: string, canvasId: string, owner: string, changes: S[][]): void {
    if (changes.length === 0) return;
    this.answers.set(commentId, { canvasId, owner, at: this.now(), changes });
    this.changed(canvasId);
  }

  /** What one of `owner`'s assistants' replies changed, without removing it; null if there's nothing (left) to undo. */
  get(canvasId: string, owner: string, commentId: string): S[][] | null {
    const answer = this.answers.get(commentId);
    return answer && answer.canvasId === canvasId && answer.owner === owner && this.fresh(answer) ? answer.changes : null;
  }

  /** The replies on a canvas that can be undone, by comment id. */
  on(canvasId: string): string[] {
    return [...this.answers].filter(([, a]) => a.canvasId === canvasId && this.fresh(a)).map(([id]) => id);
  }

  /** Forgets a change that was undone; a reply with none left can't be undone any more. */
  drop(steps: S[]): void {
    for (const [id, answer] of this.answers) {
      if (!answer.changes.includes(steps)) continue;
      answer.changes = answer.changes.filter((c) => c !== steps);
      if (answer.changes.length === 0) this.remove(id, answer);
    }
  }

  /** Drops those that are too old. */
  sweep(): void {
    for (const [id, answer] of this.answers) if (!this.fresh(answer)) this.remove(id, answer);
  }

  /** Forgets a canvas's replies (it was deleted). */
  forget(canvasId: string): void {
    for (const [id, answer] of this.answers) if (answer.canvasId === canvasId) this.answers.delete(id);
  }

  private fresh(answer: Answer<S>): boolean {
    return this.now() - answer.at < UNDO_TTL_MS;
  }

  private remove(id: string, answer: Answer<S>): void {
    this.answers.delete(id);
    this.changed(answer.canvasId);
  }
}
