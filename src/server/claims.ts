import type { ItemClaim } from "../shared/protocol.js";

/**
 * Items AI assistants are working on, so two of them don't change the same thing at once: while one
 * holds an item, the others' tools refuse to change it. People are never held back. A claim ends
 * when its assistant lets go, or CLAIM_TTL_MS after its last change on the canvas. Memory only: a
 * restart lets everything go. See DECISIONS.md (142) and docs-site/docs/technical/mcp.md, Claims.
 */

/** A claim ends this long after its assistant last claimed or changed something on the canvas. */
export const CLAIM_TTL_MS = 5 * 60_000;
/** The most items one assistant can hold on a canvas. */
export const CLAIMS_MAX = 50;

/** Who holds an item: one answer by a built-in assistant, or one access token's agent. */
export interface Holder {
  key: string;
  /** The name it's shown with: "Claude (for Ada)", "✨ Ada's assistant". */
  name: string;
}

interface Claim extends Holder {
  until: number;
}

export class Claims {
  /** Canvas id → item id → who holds it. */
  private readonly canvases = new Map<string, Map<string, Claim>>();

  /** `changed` is called when what's held on a canvas, or by whom, changed. */
  constructor(
    private readonly changed: (canvasId: string) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** The first of these items that someone other than `key` holds, or null. */
  heldByOther(canvasId: string, itemIds: readonly string[], key: string): ItemClaim | null {
    for (const itemId of itemIds) {
      const claim = this.live(canvasId, itemId);
      if (claim && claim.key !== key) return { itemId, by: claim.name };
    }
    return null;
  }

  /**
   * Holds these items for `holder`, and keeps what it already holds there for another CLAIM_TTL_MS. All or
   * none: false if someone else holds one, or it would hold more than CLAIMS_MAX.
   */
  take(canvasId: string, itemIds: readonly string[], holder: Holder): boolean {
    if (this.heldByOther(canvasId, itemIds, holder.key)) return false;
    const here = this.canvases.get(canvasId) ?? new Map<string, Claim>();
    const mine = new Set([...here].filter(([id, c]) => c.key === holder.key && this.live(canvasId, id)).map(([id]) => id));
    const before = mine.size;
    for (const id of itemIds) mine.add(id);
    if (mine.size > CLAIMS_MAX) return false;
    const until = this.now() + CLAIM_TTL_MS;
    for (const id of mine) here.set(id, { ...holder, until });
    if (here.size) this.canvases.set(canvasId, here);
    if (mine.size > before) this.changed(canvasId);
    return true;
  }

  /** Lets go of what `key` holds on a canvas: these items, or all of them. Answers the ones let go. */
  release(canvasId: string, key: string, itemIds?: readonly string[]): string[] {
    const here = this.canvases.get(canvasId);
    if (!here) return [];
    const gone = [...here].filter(([id, c]) => c.key === key && (!itemIds || itemIds.includes(id))).map(([id]) => id);
    this.drop(canvasId, here, gone);
    return gone;
  }

  /** What's held on a canvas, and by whom. */
  on(canvasId: string): ItemClaim[] {
    return [...(this.canvases.get(canvasId) ?? [])].filter(([id]) => this.live(canvasId, id)).map(([itemId, c]) => ({ itemId, by: c.name }));
  }

  /** Drops claims that ran out. */
  sweep(): void {
    const now = this.now();
    for (const [canvasId, here] of this.canvases) {
      this.drop(
        canvasId,
        here,
        [...here].filter(([, c]) => now >= c.until).map(([id]) => id),
      );
    }
  }

  /** Forgets a canvas's claims (it was deleted). */
  forget(canvasId: string): void {
    this.canvases.delete(canvasId);
  }

  private live(canvasId: string, itemId: string): Claim | undefined {
    const claim = this.canvases.get(canvasId)?.get(itemId);
    return claim && this.now() < claim.until ? claim : undefined;
  }

  private drop(canvasId: string, here: Map<string, Claim>, itemIds: readonly string[]): void {
    if (itemIds.length === 0) return;
    for (const id of itemIds) here.delete(id);
    if (here.size === 0) this.canvases.delete(canvasId);
    this.changed(canvasId);
  }
}
