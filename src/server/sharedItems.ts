import type { HistoryEntry, HistoryType, ServerMessage } from "../shared/protocol.js";
import { restorable } from "./notes.js";
import { UserError } from "./threads.js";

/**
 * One path for changing, deleting and bringing back an item, whoever does it: a person's message or
 * an assistant's tool. What differs between kinds is its ItemRules, in the kind's own file
 * (IMAGE_RULES in images.ts, VIDEO_RULES in videos.ts); what's the same for every kind is here.
 * Pictures and videos so far; the other kinds still have a copy for each in index.ts. See
 * DECISIONS.md (152).
 */

/** The kinds that work this way. */
export type SharedKind = "image" | "video";

/** What every stored item has. */
export interface StoredItem {
  id: string;
  canvasId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
}

/** The fields of an update as they were sent, not checked yet. */
export type ItemUpdate = Readonly<Record<string, unknown>>;

/** What's particular to a kind of item. `S`: as it's stored; `C`: what an update can change ("position" moves its comments). */
export interface ItemRules<S extends StoredItem, C extends string = string> {
  readonly kind: SharedKind;
  /** What people call one, and several: "picture", "pictures". */
  readonly name: string;
  readonly plural: string;
  /** The most a canvas can hold. */
  readonly max: number;
  /** Whether an assistant that gives only a width or a height keeps its shape; otherwise the other stays as it is. */
  readonly keepsShape: boolean;
  /** Checks the fields that can change, applies them, and says what changed. Other fields are left out or refused. */
  update(item: S, fields: ItemUpdate, author: string): C[];
  /** The item as clients see it. */
  toPublic(item: S): object;
  /** What the history calls it. */
  subject(item: S): string;
  /** The history's line for each change; null for one that isn't recorded. */
  readonly history: Readonly<Record<C, HistoryType | null>>;
}

/** Where the items are kept: a CanvasItemStore (store.ts). */
export interface ItemStore<S> {
  find(canvasId: string, id: string): S | undefined;
  count(canvasId: string): number;
  put(item: S): Promise<void>;
}

/** What the server does with a change. `To` is who asked, if they wait for an answer. */
export interface ItemOutlet<To> {
  /** To everyone on the canvas; the one who asked gets their answer with it. */
  publish(canvasId: string, msg: ServerMessage, to?: To): void;
  /** Only to the one who asked: nothing changed. */
  answer(msg: ServerMessage, to?: To): void;
  /** Moves the comments pinned to an item with it. */
  movePinned(canvasId: string, itemId: string, dx: number, dy: number): Promise<void>;
  record(canvasId: string, type: HistoryType, by: string, fields: Partial<HistoryEntry>, at?: string): Promise<void>;
}

/** The items of one kind on every canvas, to change by its rules. The caller checks who may: locks, claims and rate limits. */
export class SharedItems<S extends StoredItem, To> {
  constructor(
    readonly rules: ItemRules<S>,
    private readonly store: ItemStore<S>,
    private readonly outlet: ItemOutlet<To>,
  ) {}

  /** An item on the canvas that isn't deleted. */
  require(canvasId: string, id: unknown): S {
    const item = this.find(canvasId, id);
    if (!item || item.deletedAt !== null) throw new UserError(`That ${this.rules.name} no longer exists.`);
    return item;
  }

  /** Applies an update by the kind's rules. False if nothing changed: then only the one who asked is told. */
  async update(item: S, fields: ItemUpdate, author: string, to?: To): Promise<boolean> {
    const { x, y } = item;
    const changes = this.rules.update(item, fields, author);
    if (changes.length === 0) {
      this.outlet.answer(this.upsert(item), to);
      return false;
    }
    await this.store.put(item);
    this.outlet.publish(item.canvasId, this.upsert(item), to);
    if (changes.includes("position")) await this.outlet.movePinned(item.canvasId, item.id, item.x - x, item.y - y);
    for (const change of changes) {
      const type = this.rules.history[change];
      if (type) await this.record(item, type, author, item.updatedAt);
    }
    return true;
  }

  /** Deletes an item: it's kept for a while (LIMITS.trashTtlMs), so it can be brought back. */
  async remove(item: S, author: string, to?: To): Promise<void> {
    item.deletedAt = new Date().toISOString();
    item.deletedBy = author;
    await this.store.put(item);
    this.outlet.publish(item.canvasId, { type: `${this.rules.kind}.remove`, [this.idField]: item.id, by: author } as unknown as ServerMessage, to);
    await this.record(item, `${this.rules.kind}.deleted`, author, item.deletedAt);
  }

  /** Brings back a deleted item, if it can be and there's room. One that's already back is only answered with. */
  async restore(canvasId: string, id: unknown, author: string, to?: To): Promise<void> {
    const { name, plural, max } = this.rules;
    const item = this.find(canvasId, id);
    if (item && item.deletedAt === null) return this.outlet.answer(this.upsert(item), to);
    if (!item || !restorable(item)) throw new UserError(`That ${name} was deleted too long ago to bring back.`);
    if (this.store.count(canvasId) >= max) throw new UserError(`A canvas can hold at most ${max} ${plural}.`);
    await this.bringBack(item, author, to);
  }

  /** Brings back a deleted item. The caller has checked that it can be, and that there's room. */
  async bringBack(item: S, author: string, to?: To): Promise<void> {
    item.deletedAt = null;
    item.deletedBy = null;
    await this.store.put(item);
    this.outlet.publish(item.canvasId, this.upsert(item), to);
    await this.record(item, `${this.rules.kind}.restored`, author);
  }

  /** Does a person's message about one item of the kind. */
  async handle(canvasId: string, msg: { type: string }, author: string, to: To): Promise<void> {
    const { type, requestId: _requestId, [this.idField]: id, ...fields } = msg as ItemUpdate;
    if (type === `${this.rules.kind}.update`) await this.update(this.require(canvasId, id), fields, author, to);
    else if (type === `${this.rules.kind}.delete`) await this.remove(this.require(canvasId, id), author, to);
    else await this.restore(canvasId, id, author, to);
  }

  /** The field an item of the kind goes by in messages and the history: `imageId`. */
  private get idField(): `${SharedKind}Id` {
    return `${this.rules.kind}Id`;
  }

  private find(canvasId: string, id: unknown): S | undefined {
    return typeof id === "string" ? this.store.find(canvasId, id) : undefined;
  }

  private upsert(item: S): ServerMessage {
    return { type: `${this.rules.kind}.upsert`, [this.rules.kind]: this.rules.toPublic(item) } as unknown as ServerMessage;
  }

  private record(item: S, type: HistoryType, author: string, at?: string): Promise<void> {
    return this.outlet.record(item.canvasId, type, author, { [this.idField]: item.id, subject: this.rules.subject(item) }, at);
  }
}
