import { randomUUID } from "node:crypto";
import { relinked } from "../shared/components.js";
import { PENDING_ASSET } from "../shared/modelLibrary.js";
import {
  type AddedItem,
  type Canvas,
  type ClientMessage,
  DEFAULT_CANVAS_OPTIONS,
  type HistoryEntry,
  type HistoryType,
  isWallpaperFile,
  LIMITS,
  type ServerMessage,
  type Thread,
  type ThumbnailType,
} from "../shared/protocol.js";
import {
  cleanCanvasName,
  cleanOptions,
  cleanRobots,
  cleanTemplate,
  cleanThumbnail,
  cleanThumbnailKey,
  copyCanvas,
  createCanvas,
  renameCanvas,
  requireOwner,
  requireUnlocked,
  setLocked,
  setOptions,
} from "./canvases.js";
import { itemsFor, type OpenedCanvas } from "./canvasFiles.js";
import type {
  AssistantStore,
  ChecklistStore,
  DiagramStore,
  ImageStore,
  ModelStore,
  NoteStore,
  ShapeStore,
  StrokeStore,
  VideoStore,
  WidgetStore,
} from "./store.js";
import { UserError } from "./threads.js";

/**
 * What the server does with people's messages about whole canvases: each is checked by the rules in
 * canvases.ts, saved, sent to everyone on the canvas and recorded in its history. What it needs from
 * the rest of the server is given to it (CanvasServer), set up in index.ts. See DECISIONS.md (156).
 */

const TYPES = ["canvas.create", "canvas.copy", "canvas.open", "canvas.rename", "canvas.options", "canvas.lock", "canvas.delete", "canvas.thumbnail"] as const;

/** The messages about whole canvases. */
export type CanvasMessage = Extract<ClientMessage, { type: (typeof TYPES)[number] }>;

export const isCanvasMessage = (msg: ClientMessage): msg is CanvasMessage => (TYPES as readonly string[]).includes(msg.type);

/** Where each kind of item is kept. A new kind belongs here, in copyItems() and in deleteCanvas(). */
export interface ItemStores {
  notes: NoteStore;
  diagrams: DiagramStore;
  widgets: WidgetStore;
  models: ModelStore;
  checklists: ChecklistStore;
  strokes: StrokeStore;
  videos: VideoStore;
  images: ImageStore;
  assistants: AssistantStore;
  shapes: ShapeStore;
}

/** The rest of the server, as these messages need it. `To` is who asked: their connection, and the request to answer. */
export interface CanvasServer<To> {
  readonly canvases: {
    readonly size: number;
    save(canvas: Canvas): Promise<void>;
    remove(id: string): Promise<void>;
  };
  readonly items: ItemStores;
  readonly threads: { list(canvasId: string): Thread[]; remove(id: string): Promise<void> };
  /** Deleted comments, kept for undo. */
  readonly trash: { removeCanvas(canvasId: string): Promise<void> };
  /** What people have read. */
  readonly reads: { forget(threadIds: readonly string[]): void };
  readonly history: { remove(canvasId: string): Promise<void> };
  readonly thumbnails: {
    save(canvasId: string, type: ThumbnailType, data: Buffer, previous?: ThumbnailType): Promise<void>;
    read(canvasId: string, type: ThumbnailType): Promise<Buffer>;
    remove(canvasId: string, type: ThumbnailType): Promise<void>;
  };
  /** Whether an uploaded file is here. */
  hasUpload(file: string): Promise<boolean>;
  /** A file that was sent to be opened (POST /api/canvas-files), by the id it was given: refuses if it isn't here any more. */
  takeFile(openId: unknown): OpenedCanvas;
  /** Saves a new canvas's items, all together, with its layouts and linked copies as they should be. Nobody is told. */
  fill(canvasId: string, author: string, items: readonly AddedItem[]): Promise<void>;
  /** The canvas with this id: refuses if there's none. */
  requireCanvas(id: unknown): Canvas;
  /** Whether they have this canvas open. */
  isOn(to: To, canvasId: string): boolean;
  /** Gives a canvas without a thumbnail its type's picture, if there is one; the canvas isn't saved. */
  addTemplateThumbnail(canvas: Canvas): Promise<unknown>;
  /** Adds the checklists its type starts with. */
  addStartingChecklists(canvas: Canvas): Promise<void>;
  /** To everyone on the canvas, and to the dashboard; the one who asked, if given, gets their answer with it. */
  publish(canvasId: string, change: Extract<ServerMessage, { type: "canvas.upsert" }>, to?: To): void;
  record(canvasId: string, type: HistoryType, by: string, fields?: Partial<HistoryEntry>, at?: string): Promise<void>;
  /** Stops showing everyone on a canvas as writing, but for `keep`. */
  clearTyping(canvasId: string, keep: string | null): void;
  /** After a canvas is deleted: tells everyone, takes those who had it open off it, and forgets what's only in memory. */
  closed(canvasId: string, by: string): void;
}

/** Does one message, or throws a UserError that says why not. One that changes nothing is answered with "ok" by the caller. */
export async function handleCanvasMessage<To>(server: CanvasServer<To>, msg: CanvasMessage, author: string, to: To): Promise<void> {
  const { canvases, thumbnails } = server;
  const saved = async (canvas: Canvas) => {
    await canvases.save(canvas);
    server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
  };

  switch (msg.type) {
    case "canvas.create": {
      if (canvases.size >= LIMITS.canvasesMax) throw new UserError("There are too many canvases to add another.");
      const canvas = createCanvas(author, cleanCanvasName(msg.name), cleanTemplate(msg.template), cleanRobots(msg.robots));
      await server.addTemplateThumbnail(canvas);
      await canvases.save(canvas);
      await server.addStartingChecklists(canvas);
      server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
      return server.record(canvas.id, "canvas.created", author, {}, canvas.createdAt);
    }
    case "canvas.copy": {
      if (canvases.size >= LIMITS.canvasesMax) throw new UserError("There are too many canvases to add another.");
      const from = server.requireCanvas(msg.canvasId);
      const canvas = copyCanvas(from, author);
      // The same items, so the same picture: the original's thumbnail, or else its type's.
      const picture = from.thumbnail ? await thumbnails.read(from.id, from.thumbnail.type).catch(() => null) : null;
      if (from.thumbnail && picture) {
        await thumbnails.save(canvas.id, from.thumbnail.type, picture);
        canvas.thumbnail = { ...from.thumbnail };
      } else await server.addTemplateThumbnail(canvas);
      await canvases.save(canvas);
      const ids = await copyItems(server.items, from.id, canvas.id);
      const copied = (list: readonly string[]) => list.flatMap((id) => ids.get(id) ?? []);
      canvas.hiddenItems = copied(from.hiddenItems);
      canvas.lockedItems = copied(from.lockedItems);
      if (canvas.hiddenItems.length || canvas.lockedItems.length) await canvases.save(canvas);
      server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
      return server.record(canvas.id, "canvas.copied", author, { from: from.name }, canvas.createdAt);
    }
    case "canvas.open": {
      requireRoomForCanvas(server);
      const canvas = await openCanvas(server, server.takeFile(msg.openId), author);
      server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
      return server.record(canvas.id, "canvas.opened", author, {}, canvas.createdAt);
    }
    case "canvas.rename": {
      const canvas = server.requireCanvas(msg.canvasId);
      const from = canvas.name;
      if (!renameCanvas(canvas, author, cleanCanvasName(msg.name))) return;
      await saved(canvas);
      return server.record(canvas.id, "canvas.renamed", author, { from, to: canvas.name });
    }
    case "canvas.options": {
      const canvas = server.requireCanvas(msg.canvasId);
      const options = cleanOptions(msg);
      // A picture of its own must have been uploaded first (POST /api/images), as for image.create.
      if (options.wallpaper && isWallpaperFile(options.wallpaper) && !(await server.hasUpload(options.wallpaper)))
        throw new UserError("That picture hasn't been uploaded. Choose it again.");
      const changes = setOptions(canvas, author, options);
      if (changes.length === 0) return;
      await saved(canvas);
      for (const { type, from, to: now } of changes) await server.record(canvas.id, type, author, type === "canvas.snap" ? { to: now } : { from, to: now });
      return;
    }
    case "canvas.lock": {
      const canvas = server.requireCanvas(msg.canvasId);
      if (!setLocked(canvas, author, msg.locked)) return;
      await saved(canvas);
      if (canvas.locked) server.clearTyping(canvas.id, canvas.createdBy); // others can't comment now
      return server.record(canvas.id, canvas.locked ? "canvas.locked" : "canvas.unlocked", author);
    }
    case "canvas.delete": {
      const canvas = server.requireCanvas(msg.canvasId);
      requireOwner(canvas, author);
      await deleteCanvas(server, canvas);
      return server.closed(canvas.id, author);
    }
    case "canvas.thumbnail": {
      // From someone on the canvas, who can change it: a picture of its items, not its comments.
      const canvas = server.requireCanvas(msg.canvasId);
      if (!server.isOn(to, canvas.id)) throw new UserError("Open the canvas first.");
      requireUnlocked(canvas, author);
      const key = cleanThumbnailKey(msg.key);
      if (canvas.thumbnail?.key === key) return; // someone else sent this one first
      const { type, data } = cleanThumbnail(msg.image);
      await thumbnails.save(canvas.id, type, data, canvas.thumbnail?.type);
      canvas.thumbnail = { key, at: new Date().toISOString(), type };
      await canvases.save(canvas);
      server.publish(canvas.id, { type: "canvas.upsert", canvas });
      return;
    }
    default:
      msg satisfies never; // every type in TYPES has its case above
  }
}

/**
 * Copies a canvas's items to another: sticky notes, diagrams, widgets, models, videos, pictures (the
 * same files), shapes and strokes, with new ids. Deleted ones aren't copied, and neither are comments.
 * Checklists keep their ids, so a starting one stays where the kind's comments expect it; they're the
 * copy's starting ones. Gives each item's new id by its old one, to hide and lock the same items.
 */
async function copyItems(items: ItemStores, from: string, canvasId: string): Promise<Map<string, string>> {
  const { notes, diagrams, widgets, models, checklists, strokes, videos, images, assistants, shapes } = items;
  const ids = new Map(checklists.live(from).map((c) => [c.id, c.id]));
  /** What makes an item the copy's own, its new id remembered. */
  const own = (id: string) => {
    const copy = randomUUID();
    ids.set(id, copy);
    return { id: copy, canvasId, deletedAt: null, deletedBy: null };
  };
  await checklists.seed(
    canvasId,
    checklists.live(from).map((c) => ({ ...c, tasks: c.tasks.map((t) => ({ ...t })), canvasId, deletedAt: null, deletedBy: null })),
  );
  for (const stroke of strokes.live(from)) await strokes.put({ ...stroke, ...own(stroke.id) });
  for (const note of notes.live(from)) await notes.put({ ...note, ...own(note.id) });
  for (const diagram of diagrams.live(from)) await diagrams.put({ ...diagram, ...own(diagram.id) });
  for (const video of videos.live(from)) await videos.put({ ...video, ...own(video.id) });
  for (const image of images.live(from)) await images.put({ ...image, ...own(image.id) });
  for (const assistant of assistants.live(from)) {
    await assistants.put({ ...assistant, messages: [...assistant.messages], pending: null, ...own(assistant.id) });
  }
  for (const widget of widgets.live(from)) await widgets.put({ ...widget, ...own(widget.id) });
  for (const model of models.live(from)) {
    if (model.assetId === PENDING_ASSET) continue; // still being made, for the original
    const { shape, orientation, materials } = model;
    await models.put({ ...model, job: null, shape: { ...shape }, orientation: { ...orientation }, materials: { ...materials }, ...own(model.id) });
  }
  // Last: what a layout stretches, or a linked copy has, can be of any kind, and all have their new ids by now.
  const copiedShapes = shapes.live(from).map((shape) => ({ ...shape, ...own(shape.id) }));
  for (const shape of copiedShapes) {
    const sizes = Object.entries(shape.ownSizes ?? {}).flatMap(([id, size]) => (ids.has(id) ? [[ids.get(id)!, size] as const] : []));
    await shapes.put({ ...relinked(shape, ids), ownSizes: sizes.length > 0 ? Object.fromEntries(sizes) : null });
  }
  return ids;
}

function requireRoomForCanvas<To>({ canvases }: CanvasServer<To>): void {
  if (canvases.size >= LIMITS.canvasesMax) throw new UserError("There are too many canvases to add another.");
}

/** Makes the canvas of a file that has been read, as `author`'s: all of it, or none. Telling people and the history is left. */
export async function openCanvas<To>(server: CanvasServer<To>, opened: OpenedCanvas, author: string): Promise<Canvas> {
  requireRoomForCanvas(server);
  const canvas = createCanvas(author, opened.name, opened.template, 0, { ...DEFAULT_CANVAS_OPTIONS, ...opened.options });
  canvas.hiddenItems = opened.hidden;
  canvas.lockedItems = opened.locked;
  canvas.colours = opened.colours;
  await server.addTemplateThumbnail(canvas);
  await server.canvases.save(canvas);
  try {
    await server.items.checklists.seed(canvas.id, []); // the file has its type's starting ones, or they were deleted
    await server.fill(canvas.id, author, itemsFor(opened, canvas.id, author, new Date(canvas.createdAt)));
  } catch (err) {
    await deleteCanvas(server, canvas);
    throw err;
  }
  return canvas;
}

/** Deletes everything saved of a canvas, and last the canvas itself, so one that's half deleted can be deleted again. Uploaded files go with the next prune, unless another canvas shows them. */
async function deleteCanvas(
  server: Pick<CanvasServer<never>, "canvases" | "items" | "threads" | "trash" | "reads" | "history" | "thumbnails">,
  canvas: Canvas,
): Promise<void> {
  const { threads, items } = server;
  const threadIds = threads.list(canvas.id).map((t) => t.id);
  await Promise.all(threadIds.map((id) => threads.remove(id)));
  server.reads.forget(threadIds);
  if (canvas.thumbnail) await server.thumbnails.remove(canvas.id, canvas.thumbnail.type);
  await server.history.remove(canvas.id);
  await server.trash.removeCanvas(canvas.id);
  await items.notes.remove(canvas.id);
  await items.diagrams.remove(canvas.id);
  await items.widgets.remove(canvas.id);
  await items.models.remove(canvas.id);
  await items.checklists.remove(canvas.id);
  await items.strokes.remove(canvas.id);
  await items.videos.remove(canvas.id);
  await items.images.remove(canvas.id);
  await items.assistants.remove(canvas.id);
  await items.shapes.remove(canvas.id);
  await server.canvases.remove(canvas.id);
}
