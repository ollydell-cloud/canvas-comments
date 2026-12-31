import { type Canvas, type ClientMessage, type ItemFlagChange, LIMITS } from "../shared/protocol.js";
import { requireUnlocked } from "./canvases.js";
import { ITEM_KINDS } from "./items.js";
import { UserError } from "./threads.js";

/**
 * Hidden and locked items (items.flags, the layers panel): two lists of ids on the canvas, the same for every kind of
 * item, rather than fields on each. The server refuses changes to locked items from people and assistants alike.
 * See DECISIONS.md (149).
 */

/** The changes of items.flags: each with an id and `hidden`, `locked` or both. The last for an id wins. At most LIMITS.batchMax. */
export function cleanFlagChanges(value: unknown): ItemFlagChange[] {
  if (!Array.isArray(value) || value.length === 0) throw new UserError("Choose at least one item.");
  if (value.length > LIMITS.batchMax) throw new UserError(`At most ${LIMITS.batchMax} items at once.`);
  const byId = new Map<string, ItemFlagChange>();
  for (const entry of value as unknown[]) {
    const { id, hidden, locked } = (entry ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || id.length === 0 || id.length > 100) throw new UserError("Each item needs an id.");
    for (const flag of [hidden, locked]) if (flag !== undefined && typeof flag !== "boolean") throw new UserError("Hidden and locked are on or off.");
    if (hidden === undefined && locked === undefined) throw new UserError("Say whether to hide or lock each item.");
    byId.set(id, { id, ...(hidden !== undefined && { hidden: hidden as boolean }), ...(locked !== undefined && { locked: locked as boolean }) });
  }
  return [...byId.values()];
}

/** What changed, for the history: the items hidden, shown, locked and unlocked. */
export type FlagsChanged = Record<"items.hidden" | "items.shown" | "items.locked" | "items.unlocked", string[]>;

/**
 * Hides, shows, locks or unlocks items. Anyone can, unless the canvas is locked, as for its options. `exists` says whether
 * an id is an item of the canvas, deleted ones included: they keep their flags, so bringing one back brings it back as it was.
 * Ids that are gone for good are dropped from the lists.
 */
export function setFlags(canvas: Canvas, author: string, changes: readonly ItemFlagChange[], exists: (id: string) => boolean): FlagsChanged {
  requireUnlocked(canvas, author);
  const changed: FlagsChanged = { "items.hidden": [], "items.shown": [], "items.locked": [], "items.unlocked": [] };
  const hidden = new Set(canvas.hiddenItems);
  const locked = new Set(canvas.lockedItems);
  const set = (ids: Set<string>, id: string, on: boolean | undefined, turnedOn: string[], turnedOff: string[]) => {
    if (on === undefined || on === ids.has(id)) return;
    if (on) ids.add(id);
    else ids.delete(id);
    (on ? turnedOn : turnedOff).push(id);
  };
  for (const { id, hidden: hide, locked: lock } of changes) {
    if (!exists(id)) continue;
    set(hidden, id, hide, changed["items.hidden"], changed["items.shown"]);
    set(locked, id, lock, changed["items.locked"], changed["items.unlocked"]);
  }
  if (Object.values(changed).some((ids) => ids.length > 0)) {
    canvas.hiddenItems = [...hidden].filter(exists);
    canvas.lockedItems = [...locked].filter(exists);
  }
  return changed;
}

/** Fields of an item's update that a locked item takes too: only its place in the layer order. */
const ALLOWED = new Set(["type", "requestId", "z"]);

/** The items a message would change, move or delete, which must not be locked. Adding, bringing back and layering items is allowed. */
export function itemsChangedBy(msg: ClientMessage): string[] {
  if (msg.type === "strokes.swap" || msg.type === "models.swap") return Array.isArray(msg.remove) ? msg.remove : [];
  if (msg.type === "component.own") return [msg.shapeId, ...(Array.isArray(msg.parts) ? msg.parts.map((part) => part?.id) : [])];
  if (msg.type === "frame.scale") return [msg.shapeId, ...(Array.isArray(msg.items) ? msg.items.map((item) => item?.id) : [])];
  if (msg.type === "component.copy") return []; // adds, and changes nothing
  if (msg.type === "frame.layout" || (msg.type.startsWith("component.") && "shapeId" in msg)) {
    const { shapeId } = msg as { shapeId: unknown };
    return typeof shapeId === "string" ? [shapeId] : [];
  }
  const [kind, action] = msg.type.split(".") as [string, string];
  if (kind === "assistant" || !(ITEM_KINDS as readonly string[]).includes(kind) || action === "create" || action === "restore") return [];
  const fields = msg as unknown as Record<string, unknown>;
  const id = fields[`${kind}Id`];
  if (typeof id !== "string") return [];
  if (action === "update" && Object.keys(fields).every((key) => ALLOWED.has(key) || key === `${kind}Id` || fields[key] === undefined)) return [];
  return [id];
}

/** Refuses a change to any of these items that's locked. */
export function refuseLocked(canvas: Pick<Canvas, "lockedItems">, itemIds: readonly string[]): void {
  if (canvas.lockedItems.length === 0) return;
  const held = itemIds.filter((id) => canvas.lockedItems.includes(id));
  if (held.length === 0) return;
  throw new UserError(
    itemIds.length === 1 ? "That item is locked. Unlock it in Layers to change it." : "Some of those items are locked. Unlock them in Layers to change them.",
  );
}
