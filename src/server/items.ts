import { LIMITS, type ClientMessage, type ItemPlacementChange, type NewItemMessage, type ScaledItem } from "../shared/protocol.js";
import { UserError } from "./threads.js";

/**
 * Several items of any kinds added or changed at once (items.create, items.update, items.delete,
 * items.restore): a selection being pasted, dragged, aligned, layered or deleted. Each is done as its kind's own message,
 * so every kind keeps its rules, pinned comments and history in one place.
 */

/** The item kinds a selection can hold, each with its own messages (`note.update`, `noteId`…). */
export const ITEM_KINDS = ["note", "diagram", "widget", "model", "checklist", "stroke", "video", "image", "assistant", "shape"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 100;

/** The ids of items.delete or items.restore: each once, in the order given, at most LIMITS.batchMax. */
export function cleanItemIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new UserError("Choose at least one item.");
  if (value.length > LIMITS.batchMax) throw new UserError(`At most ${LIMITS.batchMax} items at once.`);
  if (!value.every(isId)) throw new UserError("Item ids must be strings.");
  return [...new Set(value)];
}

/**
 * The changes of items.update: each with an id and `x` with `y`, `z`, or both (their values are
 * checked by each kind's own rules). The last change for an id wins. At most LIMITS.batchMax.
 */
export function cleanPlacementChanges(value: unknown): ItemPlacementChange[] {
  if (!Array.isArray(value) || value.length === 0) throw new UserError("Choose at least one item.");
  if (value.length > LIMITS.batchMax) throw new UserError(`At most ${LIMITS.batchMax} items at once.`);
  const byId = new Map<string, ItemPlacementChange>();
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) throw new UserError("Each item needs an id.");
    const { id, x, y, z } = entry as Record<string, unknown>;
    if (!isId(id)) throw new UserError("Each item needs an id.");
    if ((x === undefined) !== (y === undefined)) throw new UserError("Give an item's x and y together.");
    if (x === undefined && z === undefined) throw new UserError("Give each item an x and y, a z, or both.");
    byId.set(id, { id, ...(x !== undefined && { x: x as number, y: y as number }), ...(z !== undefined && { z: z as number }) });
  }
  return [...byId.values()];
}

const MEASURES = ["w", "h", "strokeWidth", "radius", "fontSize", "layout"] as const;

/** The items of frame.scale: each once, with a place, and any of the measures (their values are checked by each kind's own rules). The frame and what's in it: at most LIMITS.batchMax + 1. */
export function cleanScaledItems(value: unknown): ScaledItem[] {
  if (!Array.isArray(value) || value.length === 0) throw new UserError("Choose at least one item.");
  if (value.length > LIMITS.batchMax + 1) throw new UserError(`A frame with more than ${LIMITS.batchMax} items in it can't be resized with them.`);
  const byId = new Map<string, ScaledItem>();
  for (const entry of value as (Record<string, unknown> | null)[]) {
    if (typeof entry !== "object" || entry === null || !isId(entry.id)) throw new UserError("Each item needs an id.");
    if (entry.x === undefined || entry.y === undefined) throw new UserError("Give each item an x and y.");
    const measures = MEASURES.flatMap((key) => (entry[key] === undefined ? [] : [[key, entry[key]]]));
    byId.set(entry.id, { id: entry.id, x: entry.x, y: entry.y, ...Object.fromEntries(measures) } as ScaledItem);
  }
  return [...byId.values()];
}

/** The new items of items.create: each a create message of a kind that can be added in a batch (its fields are checked by the kind's own rules). */
export function cleanNewItems(value: unknown): NewItemMessage[] {
  if (!Array.isArray(value) || value.length === 0) throw new UserError("Give at least one item to add.");
  if (value.length > LIMITS.batchMax) throw new UserError(`At most ${LIMITS.batchMax} items at once.`);
  for (const [i, entry] of (value as unknown[]).entries()) {
    const type = typeof entry === "object" && entry !== null ? (entry as { type?: unknown }).type : undefined;
    if (!ITEM_KINDS.some((kind) => kind !== "assistant" && type === `${kind}.create`))
      throw new UserError(`Nothing was added: item ${i + 1} isn't one that can be added.`);
  }
  return value as NewItemMessage[];
}

/** Makes each of `items`, or none: one that breaks a rule is named by its place in the list, from 1, as what it's `called`. */
export async function makeEach<T, M>(items: readonly T[], make: (item: T, index: number) => Promise<M>, called = "Item"): Promise<M[]> {
  const made: M[] = [];
  for (const [i, item] of items.entries()) {
    try {
      made.push(await make(item, i));
    } catch (err) {
      if (err instanceof UserError) throw new UserError(`Nothing was added. ${called} ${i + 1} of ${items.length}: ${err.message}`);
      throw err;
    }
  }
  return made;
}

/** The message that changes one item of a kind: `{ type: "note.update", noteId, x, y, z }`. */
export function updateMessage(kind: ItemKind, change: ItemPlacementChange): ClientMessage {
  const { id, ...fields } = change;
  return { type: `${kind}.update`, [`${kind}Id`]: id, ...fields } as unknown as ClientMessage;
}

/** The message that deletes or restores one item of a kind: `{ type: "note.delete", noteId }`. */
export function itemMessage(kind: ItemKind, action: "delete" | "restore", id: string): ClientMessage {
  return { type: `${kind}.${action}`, [`${kind}Id`]: id } as unknown as ClientMessage;
}

/**
 * Runs `each` for every item, carrying on past one that fails (someone deleted it meanwhile, say),
 * and returns how many were done. If none could be, the first failure is thrown, so the person
 * hears why (a locked canvas, items gone).
 */
export async function forEachItem<T>(items: readonly T[], each: (item: T) => Promise<boolean>): Promise<number> {
  let done = 0;
  let failure: unknown = null;
  for (const item of items) {
    try {
      if (await each(item)) done++;
    } catch (err) {
      failure ??= err;
    }
  }
  if (done === 0 && failure) throw failure;
  return done;
}
