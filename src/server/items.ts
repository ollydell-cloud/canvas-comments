import { LIMITS, type ClientMessage, type ItemPlacementChange } from "../shared/protocol.js";
import { UserError } from "./threads.js";

/**
 * Several items of any kinds changed at once (items.update, items.delete, items.restore): a
 * selection being dragged, aligned, layered or deleted. Each is done as its kind's own message,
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
