import type { HistoryEntry, HistoryType, ServerMessage } from "../shared/protocol.js";
import type { ItemChanges } from "./mcp.js";
import { restorable } from "./notes.js";
import { UserError } from "./threads.js";

/**
 * One path for changing, deleting and bringing back an item, whoever does it: a person's message or
 * an assistant's tool. What differs between kinds is its ItemRules, in the kind's own file
 * (IMAGE_RULES in images.ts, VIDEO_RULES in videos.ts, DIAGRAM_RULES in diagrams.ts, NOTE_RULES in notes.ts, CHECKLIST_RULES in checklists.ts, WIDGET_RULES in widgets.ts, STROKE_RULES in strokes.ts, SHAPE_RULES in shapes.ts, MODEL_RULES in models.ts); what's the same for every kind is here.
 * See DECISIONS.md (152).
 */

/** The kinds of item: every one works this way. */
export type SharedKind = "image" | "video" | "diagram" | "note" | "checklist" | "widget" | "stroke" | "shape" | "model";

/** What every stored item has. */
export interface StoredItem {
  id: string;
  canvasId: string;
  x: number;
  y: number;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
}

/** The fields of an update as they were sent, not checked yet. */
export type ItemUpdate = Readonly<Record<string, unknown>>;

/** An assistant's change to an item: its tools' fields, `z` from arranging and undoing, and a model's part and piece, which only undoing brings back. */
export type AssistantChanges = ItemChanges & { z?: number; part?: string | null; piece?: number | null };

/** How long after a line in the history the same person's edits to the same item are still part of it. */
export const EDIT_WINDOW_MS = 2 * 60_000;

/** What an update changed: its name, or that with what to say of it in the history (`to`: the task that was ticked). */
export type ItemChange<C extends string> = C | { change: C; to: string };

/** What's particular to a kind of item. `S`: as it's stored; `C`: what an update can change. */
export interface ItemRules<S extends StoredItem, C extends string = string> {
  readonly kind: SharedKind;
  /** What people call one, and several: "picture", "pictures". */
  readonly name: string;
  readonly plural: string;
  /** The most a canvas can hold. */
  readonly max: number;
  /** Checks the fields that can change, applies them, and says what changed. Other fields are left out or refused. */
  update(item: S, fields: ItemUpdate, author: string): ItemChange<C>[];
  /** A person's message about an item, by its action, as an update's fields: for a kind with more than "update", or that keeps some fields from it. */
  readonly fromPerson?: Readonly<Record<string, (fields: ItemUpdate) => ItemUpdate>>;
  /** An assistant's change, in its tools' fields, as an update's (`mermaid` is a diagram's `source`). Only fields the kind has get here (refuseFields()). */
  fromAssistant(item: S, changes: AssistantChanges): ItemUpdate;
  /** The item as clients see it. */
  toPublic(item: S): object;
  /** What the history calls it, in a line of this type if one is given; undefined to leave it out. */
  subject(item: S, type?: HistoryType): string | undefined;
  /** The history's line for each change; null for one that isn't recorded. */
  readonly history: Readonly<Record<C, HistoryType | null>>;
  /** The history's lines that several edits share: one person's to one item, each within EDIT_WINDOW_MS of the line. For what's saved as it's typed. */
  readonly folds?: readonly HistoryType[];
  /** How far the comments pinned to an item go with a change, from what it was `before`. As far as its x and y if it isn't given. */
  commentsMove?(before: S, item: S): { dx: number; dy: number };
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
  /** The canvas's latest line in the history. */
  lastRecorded(canvasId: string): Promise<HistoryEntry | undefined>;
}

/** The items of one kind on every canvas, to change by its rules. The caller checks who may: locks, claims and rate limits. */
export class SharedItems<S extends StoredItem, To> {
  constructor(
    readonly rules: ItemRules<S>,
    private readonly store: ItemStore<S>,
    private readonly outlet: ItemOutlet<To>,
    /**
     * For a kind whose changes matter to something else on the server (a widget's feeds): called with
     * the canvas before each change, and what it returns once the change is saved and sent.
     */
    private readonly around: (canvasId: string) => () => void = () => () => {},
    /** `changed` is called with an item as it was and as it is now, at once when it's changed: before it's saved, so before any other change. */
    private readonly watching: { changed(before: S, item: S): void } = { changed() {} },
  ) {}

  /** An item on the canvas that isn't deleted. */
  require(canvasId: string, id: unknown): S {
    const item = this.find(canvasId, id);
    if (!item || item.deletedAt !== null) throw new UserError(`That ${this.rules.name} no longer exists.`);
    return item;
  }

  /**
   * Applies an update by the kind's rules. False if nothing changed: then only the one who asked is told.
   * `unsaid`: changes that follow from another in the same update, so they have no line of their own in the history.
   */
  async update(item: S, fields: ItemUpdate, author: string, to?: To, unsaid: readonly string[] = []): Promise<boolean> {
    const before = { ...item };
    const after = this.around(item.canvasId);
    const changes = this.rules.update(item, fields, author);
    if (changes.length === 0) {
      this.outlet.answer(this.upsert(item), to);
      return false;
    }
    this.watching.changed(before, item);
    await this.store.put(item);
    this.outlet.publish(item.canvasId, this.upsert(item), to);
    after();
    const { dx, dy } = this.rules.commentsMove?.(before, item) ?? { dx: item.x - before.x, dy: item.y - before.y };
    if (dx !== 0 || dy !== 0) await this.outlet.movePinned(item.canvasId, item.id, dx, dy);
    for (const c of changes) {
      const { change, to: said } = typeof c === "string" ? { change: c, to: undefined } : c;
      const type = unsaid.includes(change) ? null : this.rules.history[change];
      if (type && !(await this.folded(item, type, author))) await this.record(item, type, author, item.updatedAt, said);
    }
    return true;
  }

  /** Throws what update() would, and changes nothing. */
  check(item: S, fields: ItemUpdate, author: string): void {
    this.rules.update({ ...item }, fields, author);
  }

  /** Applies an assistant's change, given in its tools' fields. */
  change(item: S, changes: AssistantChanges, author: string): Promise<boolean> {
    return this.update(item, this.rules.fromAssistant(item, changes), author);
  }

  /** Deletes an item: it's kept for a while (LIMITS.trashTtlMs), so it can be brought back. */
  async remove(item: S, author: string, to?: To): Promise<void> {
    const after = this.around(item.canvasId);
    item.deletedAt = new Date().toISOString();
    item.deletedBy = author;
    await this.store.put(item);
    this.outlet.publish(item.canvasId, { type: `${this.rules.kind}.remove`, [this.idField]: item.id, by: author } as unknown as ServerMessage, to);
    after();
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
    const after = this.around(item.canvasId);
    item.deletedAt = null;
    item.deletedBy = null;
    await this.store.put(item);
    this.outlet.publish(item.canvasId, this.upsert(item), to);
    after();
    await this.record(item, `${this.rules.kind}.restored`, author);
  }

  /** Does a person's message about one item of the kind. */
  async handle(canvasId: string, msg: { type: string }, author: string, to: To): Promise<void> {
    const { type, requestId: _requestId, [this.idField]: id, ...fields } = msg as ItemUpdate;
    const action = String(type).slice(this.rules.kind.length + 1);
    if (action === "restore") return this.restore(canvasId, id, author, to);
    const item = this.require(canvasId, id);
    if (action === "delete") return this.remove(item, author, to);
    await this.update(item, this.rules.fromPerson?.[action]?.(fields) ?? fields, author, to);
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

  /** Whether a change belongs to the history's last line: the same edit, by the same person, a moment ago. */
  private async folded(item: S, type: HistoryType, author: string): Promise<boolean> {
    if (!this.rules.folds?.includes(type)) return false;
    const last = await this.outlet.lastRecorded(item.canvasId);
    return last?.type === type && last[this.idField] === item.id && last.by === author && Date.parse(item.updatedAt) - Date.parse(last.at) < EDIT_WINDOW_MS;
  }

  private record(item: S, type: HistoryType, author: string, at?: string, to?: string): Promise<void> {
    return this.outlet.record(
      item.canvasId,
      type,
      author,
      { [this.idField]: item.id, subject: this.rules.subject(item, type), ...(to !== undefined && { to }) },
      at,
    );
  }
}

/**
 * A new width and height for an item sized with both together (pictures, videos, widgets, 3D models,
 * assistants), from the w and/or h an assistant gave: a picture given one keeps its shape, another
 * keeps the size not given. Empty if neither was given.
 */
export function pairedSize(item: { w: number; h: number }, w: number | undefined, h: number | undefined, keepShape: boolean): { w?: number; h?: number } {
  if (w === undefined && h === undefined) return {};
  if (w !== undefined && h !== undefined) return { w, h };
  if (!keepShape) return { w: w ?? item.w, h: h ?? item.h };
  return w !== undefined ? { w, h: (w * item.h) / item.w } : { w: (h! * item.w) / item.h, h };
}
