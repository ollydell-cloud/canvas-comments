import { AGENT_MARK, type Point, type RemoteCursor } from "../shared/protocol.js";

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

/** The name an assistant acting for `owner` is shown with: "✨ Ada's assistant". */
export const agentName = (owner: string) => `${AGENT_MARK} ${owner}'s assistant`;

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
  /** Canvas id → owner's name → their assistant. */
  private readonly canvases = new Map<string, Map<string, Agent>>();
  private next = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * `owner`'s assistant did `status` at `at`: its pointer moves there with the label. `arrived` is
   * true when it wasn't on the canvas before, so who's online changed.
   */
  act(canvasId: string, owner: string, at: Point, status: string): { move: AgentMove; arrived: boolean } {
    let here = this.canvases.get(canvasId);
    if (!here) this.canvases.set(canvasId, (here = new Map()));
    const now = this.now();
    let agent = here.get(owner);
    const arrived = !agent;
    if (!agent) {
      agent = { id: `a${++this.next}`, author: agentName(owner), at, lastAt: now, status, statusUntil: now + AGENT_STATUS_MS };
      here.set(owner, agent);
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
      for (const [owner, a] of here) {
        if (now - a.lastAt >= AGENT_IDLE_MS) {
          here.delete(owner);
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
export function agentStatus(verb: "adding" | "editing" | "deleting" | "restoring", kinds: readonly string[]): string {
  if (kinds.length === 1) return `${verb} ${kinds[0] === "item" ? "an item" : `a ${kinds[0]}`}`;
  const one = kinds.every((k) => k === kinds[0]) ? kinds[0] : "item";
  return `${verb} ${kinds.length} ${one === "checklist" ? "checklists" : one === "diagram" ? "diagrams" : one === "note" ? "notes" : "items"}`;
}
