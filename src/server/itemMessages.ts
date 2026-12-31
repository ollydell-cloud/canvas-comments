import {
  type Canvas,
  type ClientMessage,
  type HistoryEntry,
  type HistoryType,
  type ItemPlacementChange,
  ScaledItem,
  LIMITS,
  type NamedColour,
  type NewItemMessage,
  type ServerMessage,
} from "../shared/protocol.js";
import { cleanBrought, withBrought, withoutUnused } from "./colours.js";
import { cleanFlagChanges, type FlagsChanged, setFlags } from "./flags.js";
import {
  cleanItemIds,
  cleanNewItems,
  cleanPlacementChanges,
  cleanScaledItems,
  forEachItem,
  type ItemKind,
  itemMessage,
  makeEach,
  updateMessage,
} from "./items.js";
import { cleanExtractParts, cleanModelFields, cleanModelIds, extractModel, modelSubject, publicModel, type StoredModel } from "./models.js";
import { restorable } from "./notes.js";
import type { SharedItems, SharedKind } from "./sharedItems.js";
import { cleanShapeFields, type StoredShape } from "./shapes.js";
import type { ModelStore, StrokeStore } from "./store.js";
import { cleanStrokeIds, cleanStrokePoints, cleanStrokeWidth, eraseStrokes, publicStroke, type StoredStroke } from "./strokes.js";
import { UserError } from "./threads.js";

/**
 * What the server does with people's messages about the items on a canvas. One item is changed, deleted or
 * brought back by its kind's SharedItems (sharedItems.ts), as assistants' tools do it. What touches several
 * at once is here: a selection, hiding and locking, the eraser, taking 3D models apart, a frame's layout.
 * What it needs from the rest of the server is given to it (ItemServer), set up in index.ts. The caller has
 * refused changes to locked items (refuseLocked()). See DECISIONS.md (156).
 */

const KINDS = ["note", "checklist", "diagram", "shape", "image", "video", "widget", "model", "stroke"] as const satisfies readonly SharedKind[];
const ACTIONS = ["create", "update", "delete", "restore"] as const;
/** Messages of one kind's own, or about several items. */
const OTHERS = [
  "checklist.tick",
  "items.create",
  "items.update",
  "items.flags",
  "items.delete",
  "items.restore",
  "frame.layout",
  "frame.scale",
  "stroke.erase",
  "strokes.swap",
  "model.extract",
  "models.swap",
] as const;

/** The messages about the items on a canvas. */
export type ItemMessage = Extract<ClientMessage, { type: `${SharedKind}.${(typeof ACTIONS)[number]}` | (typeof OTHERS)[number] }>;

const TYPES: ReadonlySet<string> = new Set([...KINDS.flatMap((kind) => ACTIONS.map((action) => `${kind}.${action}`)), ...OTHERS]);
export const isItemMessage = (msg: ClientMessage): msg is ItemMessage => TYPES.has(msg.type);

const isNew = (msg: ItemMessage): msg is NewItemMessage => msg.type !== "items.create" && msg.type.endsWith(".create");

/** The rest of the server, as these messages need it. `To` is who asked: their connection, and the request to answer. `Made` is a new item. */
export interface ItemServer<To, Made> {
  /** The canvas they're on, to change it: refuses if there's none, or it's locked and not theirs. */
  requireCanvas(to: To): Canvas;
  saveCanvas(canvas: Canvas): Promise<void>;
  /** Sends the canvas to everyone on it, answering nobody. */
  tellCanvas(canvas: Canvas): void;
  /** The canvas's shapes that aren't deleted. */
  shapesOn(canvasId: string): StoredShape[];
  /** One path for each kind of item, for changing, deleting and bringing back one. */
  readonly shared: Readonly<Record<SharedKind, { handle(canvasId: string, msg: { type: string }, author: string, to: To): Promise<void> }>>;
  readonly shapes: Pick<SharedItems<StoredShape, To>, "require" | "update">;
  readonly models: Pick<SharedItems<StoredModel, To>, "require"> & { store: Pick<ModelStore, "find" | "count" | "putAll"> };
  /** The ids of what's in linked copies, which only their components change. */
  linkedItems(canvasId: string): Iterable<string>;
  readonly strokes: Pick<StrokeStore, "find" | "count" | "liveItems" | "putAll">;
  /** Which kind of item an id is on a canvas, deleted ones included; null if it's none of them. */
  kindOf(canvasId: string, id: string): { kind: ItemKind; deleted: boolean } | null;
  /** What the history calls an item, deleted ones included; null if there's no such item. */
  nameOf(canvasId: string, id: string): { subject?: string } | null;
  /** A new item, by its kind's rules, not on the canvas yet. */
  make(canvasId: string, author: string, msg: NewItemMessage): Promise<Made>;
  /** Puts new items on the canvas, tells everyone and records them. `batch`: answered as several, even if it's one. */
  add(canvasId: string, author: string, made: readonly Made[], to: To, batch?: boolean): Promise<void>;
  /** Refuses another model whose file isn't here. */
  requireModelFile(assetId: string | undefined): Promise<void>;
  /** A layer above everything on the canvas. */
  topZ(canvasId: string): number;
  /** Does a message about one item of a selection, answering nobody. `carried`: items that may move though they're locked. */
  one(to: To, msg: ClientMessage, carried?: ReadonlySet<string>): Promise<void>;
  /** The locked items among `changes` that only go where the frame they're in goes. */
  carriedWhileLocked(canvas: Canvas, changes: readonly ItemPlacementChange[]): Set<string>;
  /** Puts items back where they were, those that are in the frame, before its layout changes. */
  putBack(frame: StoredShape, places: readonly ItemPlacementChange[], author: string): Promise<void>;
  /** Gives each of these that's in the frame its new place and measures, `by` times as large, or none if one breaks a rule. */
  scaleInside(frame: StoredShape, items: readonly ScaledItem[], by: number, author: string): Promise<void>;
  /** To everyone on the canvas; the one who asked gets their answer with it. */
  publish(canvasId: string, change: Extract<ServerMessage, { type: "canvas.upsert" | "strokes.change" | "models.change" }>, to: To): void;
  record(canvasId: string, type: HistoryType, by: string, fields: Partial<HistoryEntry>, at?: string): Promise<void>;
  /** Records a line being erased, unless the history's last line already says so. */
  recordErased(stroke: StoredStroke, author: string, at: string): Promise<void>;
}

/** The canvas's named colours after some came or went with items: the items are what the answer and the history are about. */
async function saveColours<To, Made>(server: ItemServer<To, Made>, canvas: Canvas, colours: NamedColour[] | null): Promise<void> {
  if (!colours) return;
  canvas.colours = colours;
  await server.saveCanvas(canvas);
  server.tellCanvas(canvas);
}

/** Does one message, or throws a UserError that says why not. One that changes nothing and sends nothing is answered with "ok" by the caller. */
export async function handleItemMessage<To, Made>(server: ItemServer<To, Made>, msg: ItemMessage, author: string, to: To): Promise<void> {
  if (isNew(msg)) {
    const canvas = server.requireCanvas(to);
    return server.add(canvas.id, author, [await server.make(canvas.id, author, msg)], to);
  }
  switch (msg.type) {
    case "items.create": {
      const canvas = server.requireCanvas(to);
      const colours = cleanBrought(msg.colours);
      const made = await makeEach(cleanNewItems(msg.items), (item) => server.make(canvas.id, author, item));
      await server.add(canvas.id, author, made, to, true);
      return saveColours(server, canvas, withBrought(canvas.colours, colours));
    }
    case "items.update": {
      const canvas = server.requireCanvas(to);
      const changes = cleanPlacementChanges(msg.items);
      const withFrame = server.carriedWhileLocked(canvas, changes);
      const done = await forEachItem(changes, async (change) => {
        const found = server.kindOf(canvas.id, change.id);
        if (!found || found.deleted) return false;
        await server.one(to, updateMessage(found.kind, change), withFrame);
        return true;
      });
      if (done === 0) throw new UserError("Those items no longer exist.");
      return;
    }
    case "items.delete":
    case "items.restore": {
      const canvas = server.requireCanvas(to);
      const ids = cleanItemIds(msg.itemIds);
      const colours = msg.type === "items.restore" ? cleanBrought(msg.colours) : [];
      const action = msg.type === "items.delete" ? "delete" : "restore";
      const done = await forEachItem(ids, async (id) => {
        const found = server.kindOf(canvas.id, id);
        if (!found || found.deleted === (action === "delete")) return false;
        await server.one(to, itemMessage(found.kind, action, id));
        return true;
      });
      if (done === 0 && action === "delete") throw new UserError("Those items no longer exist.");
      if (msg.type === "items.restore") return saveColours(server, canvas, withBrought(canvas.colours, colours));
      const theirs = Array.isArray(msg.colourIds) ? msg.colourIds.slice(0, LIMITS.coloursMax) : [];
      return saveColours(server, canvas, theirs.length > 0 ? withoutUnused(canvas.colours, theirs, server.shapesOn(canvas.id)) : null);
    }
    case "items.flags": {
      const canvas = server.requireCanvas(to);
      const changed = setFlags(canvas, author, cleanFlagChanges(msg.items), (id) => server.nameOf(canvas.id, id) !== null);
      const types = (Object.keys(changed) as (keyof FlagsChanged)[]).filter((type) => changed[type].length > 0);
      if (types.length === 0) return; // already so: answered with ok
      await server.saveCanvas(canvas);
      server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
      for (const type of types) {
        const ids = changed[type];
        const subject = ids.length === 1 ? server.nameOf(canvas.id, ids[0]!)?.subject : undefined;
        await server.record(canvas.id, type, author, { count: ids.length, ...(subject && { subject }) });
      }
      return;
    }
    case "frame.layout": {
      const frame = server.shapes.require(server.requireCanvas(to).id, msg.shapeId);
      if (frame.type !== "frame") throw new UserError("Only a frame has a layout.");
      const fields = cleanShapeFields({ layout: msg.layout, w: msg.w, h: msg.h }, "frame");
      if (fields.layout === undefined) throw new UserError("Say which layout, or none.");
      // Undo: what's in the frame goes back first, only that.
      const none = msg.items === undefined || (Array.isArray(msg.items) && msg.items.length === 0);
      if (!none) await server.putBack(frame, cleanPlacementChanges(msg.items), author);
      // Its size goes with its layout: one line in the history.
      await server.shapes.update(frame, { ...fields }, author, to, ["size"]);
      return;
    }
    case "frame.scale": {
      const frame = server.shapes.require(server.requireCanvas(to).id, msg.shapeId);
      if (frame.type !== "frame") throw new UserError("Only a frame resizes what's in it.");
      const items = cleanScaledItems(msg.items);
      const own = items.find((i) => i.id === frame.id);
      if (!own?.w || !own.h) throw new UserError("Give the frame's own new size too.");
      await server.scaleInside(
        frame,
        items.filter((i) => i !== own),
        own.w / frame.w,
        author,
      );
      // One line in the history, however many items are in it.
      const { id: _id, ...fields } = own;
      await server.shapes.update(frame, fields, author, to, ["edited", "position"]);
      return;
    }
    case "stroke.erase":
      return erase(server, server.requireCanvas(to), msg, author, to);
    case "strokes.swap":
      return swapStrokes(server, server.requireCanvas(to).id, msg, author, to);
    case "model.extract": {
      const model = server.models.require(server.requireCanvas(to).id, msg.modelId);
      return takeApart(server, model, msg.parts, author, to);
    }
    case "models.swap":
      return swapModels(server, server.requireCanvas(to).id, msg, author, to);
    default: {
      if (msg.type === "model.update") await server.requireModelFile(cleanModelFields(msg).assetId); // first: it waits, and the model may change meanwhile
      const kind = msg.type.slice(0, msg.type.indexOf(".")) as SharedKind;
      return server.shared[kind].handle(server.requireCanvas(to).id, msg, author, to);
    }
  }
}

/** The server, for messages that add nothing new. */
type Changer<To> = Omit<ItemServer<To, unknown>, "make" | "add">;
type Message<T extends ItemMessage["type"]> = Extract<ItemMessage, { type: T }>;

/** Rubs along a path: the lines it crosses are replaced by what's left of them. */
async function erase<To>(server: Changer<To>, canvas: Canvas, msg: Message<"stroke.erase">, author: string, to: To): Promise<void> {
  const { strokes } = server;
  const path = cleanStrokePoints(msg.path);
  const radius = cleanStrokeWidth(msg.radius);
  const now = new Date();
  const live = strokes.liveItems(canvas.id);
  // Worked out on copies, so a refusal (too many strokes) changes nothing. Locked strokes stay whole, and so do hidden ones, which nobody sees, and those in linked copies.
  const kept = new Set([...canvas.lockedItems, ...canvas.hiddenItems, ...server.linkedItems(canvas.id)]);
  const { removed, added } = eraseStrokes(
    live.filter((s) => !kept.has(s.id)).map((s) => ({ ...s })),
    path,
    radius,
    author,
    now,
  );
  if (removed.length === 0) return; // touched nothing: answered with ok
  if (live.length - removed.length + added.length > LIMITS.strokesMax) {
    throw new UserError(`A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes: erasing there would cut too many in two.`);
  }
  const gone = new Set(removed.map((s) => s.id));
  const cut = live.filter((s) => gone.has(s.id));
  for (const stroke of cut) {
    stroke.deletedAt = now.toISOString();
    stroke.deletedBy = author;
  }
  await strokes.putAll(canvas.id, added);
  server.publish(canvas.id, { type: "strokes.change", strokes: added.map(publicStroke), removed: [...gone], by: author }, to);
  await server.recordErased(cut[0]!, author, now.toISOString());
}

/** Undoes or redoes an erase: some lines come back and others go, together. */
async function swapStrokes<To>(server: Changer<To>, canvasId: string, msg: Message<"strokes.swap">, author: string, to: To): Promise<void> {
  const { strokes } = server;
  const restore = cleanStrokeIds(msg.restore);
  const remove = cleanStrokeIds(msg.remove);
  const { back, away, tooOld } = toSwap<StoredStroke>(strokes, canvasId, restore, remove);
  if (tooOld && back.length === 0) throw new UserError("Those highlighter strokes were erased too long ago to bring back.");
  if (back.length === 0 && away.length === 0) return; // already so: answered with ok
  if (strokes.count(canvasId) + back.length - away.length > LIMITS.strokesMax) {
    throw new UserError(`A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes.`);
  }
  const at = swap(back, away, author);
  await strokes.putAll(canvasId, []);
  server.publish(canvasId, { type: "strokes.change", strokes: back.map(publicStroke), removed: away.map((s) => s.id), by: author }, to);
  // Undoing an erase brings strokes back; redoing it erases again.
  if (back.length > 0) await server.record(canvasId, "stroke.restored", author, { strokeId: back[0]!.id }, at);
  else await server.recordErased(away[0]!, author, at);
}

/** Replaces a model by a model of each of its parts, or a part by its pieces. */
async function takeApart<To>(server: Changer<To>, model: StoredModel, places: unknown, author: string, to: To): Promise<void> {
  const { store } = server.models;
  const parts = extractModel(model, cleanExtractParts(places), author);
  if (store.count(model.canvasId) - 1 + parts.length > LIMITS.modelsMax)
    throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models: there's no room for this one's parts.`);
  const top = server.topZ(model.canvasId);
  parts.forEach((p, i) => (p.z = top + i));
  model.deletedAt = parts[0]!.createdAt;
  model.deletedBy = author;
  await store.putAll(model.canvasId, [model, ...parts]);
  server.publish(model.canvasId, { type: "models.change", models: parts.map(publicModel), removed: [model.id], by: author }, to);
  await server.record(model.canvasId, "model.extracted", author, { modelId: model.id, subject: modelSubject(model) }, model.deletedAt);
}

/** Undoes or redoes taking a model apart: some models come back and others go, together. */
async function swapModels<To>(server: Changer<To>, canvasId: string, msg: Message<"models.swap">, author: string, to: To): Promise<void> {
  const { store } = server.models;
  const restore = cleanModelIds(msg.restore);
  const remove = cleanModelIds(msg.remove);
  const { back, away, tooOld } = toSwap<StoredModel>(store, canvasId, restore, remove);
  if (tooOld && back.length === 0) throw new UserError("Those models were deleted too long ago to bring back.");
  if (back.length === 0 && away.length === 0) return; // already so: answered with ok
  if (store.count(canvasId) + back.length - away.length > LIMITS.modelsMax) {
    throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
  }
  const at = swap(back, away, author);
  await store.putAll(canvasId, []);
  server.publish(canvasId, { type: "models.change", models: back.map(publicModel), removed: away.map((m) => m.id), by: author }, to);
  // Undoing an extraction brings the whole model back; redoing it takes the model apart again.
  // The model taken apart is the one nearest whole: a whole model, else a whole part, among what changed.
  const depth = (m: StoredModel) => (m.part === null ? 0 : m.piece === null ? 1 : 2);
  const changed = [...back, ...away].sort((a, b) => depth(a) - depth(b));
  const whole = changed.length > 1 && depth(changed[0]!) < depth(changed[1]!) ? changed[0] : undefined;
  const said = whole ?? back[0] ?? away[0]!;
  const type = back.includes(said) ? "model.restored" : whole ? "model.extracted" : "model.deleted";
  await server.record(canvasId, type, author, { modelId: said.id, subject: modelSubject(said) }, at);
}

interface Deletable {
  deletedAt: string | null;
  deletedBy: string | null;
}

/** The deleted items that can come back and the live ones that go, those already so left out. `tooOld`: one to bring back is gone for good. */
function toSwap<S extends Deletable>(
  store: { find(canvasId: string, id: string): S | undefined },
  canvasId: string,
  restore: readonly string[],
  remove: readonly string[],
): { back: S[]; away: S[]; tooOld: boolean } {
  const wanted = restore.map((id) => store.find(canvasId, id));
  return {
    back: wanted.filter((s): s is S => !!s && s.deletedAt !== null && restorable(s)),
    away: remove.map((id) => store.find(canvasId, id)).filter((s): s is S => !!s && s.deletedAt === null),
    tooOld: wanted.some((s) => !s || (s.deletedAt !== null && !restorable(s))),
  };
}

/** Brings some items back and deletes others, in memory, and says when. */
function swap(back: readonly Deletable[], away: readonly Deletable[], author: string): string {
  const at = new Date().toISOString();
  for (const s of back) {
    s.deletedAt = null;
    s.deletedBy = null;
  }
  for (const s of away) {
    s.deletedAt = at;
    s.deletedBy = author;
  }
  return at;
}
