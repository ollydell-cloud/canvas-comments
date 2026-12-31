import { FILL_DEFAULTS } from "../shared/fade.js";
import { mergedLayout } from "../shared/autoLayout.js";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  type FrameLayout,
  type Anchor,
  type Canvas,
  type Comment,
  DEFAULT_CANVAS_ID,
  DEFAULT_CANVAS_OPTIONS,
  type Diagram,
  type Video,
  type CanvasImage,
  type Assistant,
  LIMITS,
  type Note,
  type Shape,
  type Thread,
  type Widget,
  type CanvasModel,
  type Checklist,
  type Stroke,
} from "../shared/protocol.js";
import { publicStroke, type StoredStroke } from "./strokes.js";
import { publicChecklist, type StoredChecklist } from "./checklists.js";
import { publicDiagram, type StoredDiagram } from "./diagrams.js";
import { publicWidget, type StoredWidget, upgradeWidget } from "./widgets.js";
import { publicModel, type StoredModel, upgradeModel } from "./models.js";
import { publicVideo, type StoredVideo } from "./videos.js";
import { publicImage, type StoredImage } from "./images.js";
import { publicAssistant, type StoredAssistant, upgradeAssistant } from "./assistants.js";
import { keptFile } from "../shared/modelLibrary.js";
import { currentName } from "./robots.js";
import { publicNote, restorable, type StoredNote } from "./notes.js";
import { publicShape, type StoredShape } from "./shapes.js";
import type { TrashEntry } from "./threads.js";
import { type Backend, backendFor } from "./persistence.js";

/**
 * Where threads saved before every thread needed a position are placed: just left of the
 * placeholder items (src/shared/canvasItems.ts: the leftmost starts at x = -460), stacked downwards, at 100%.
 */
const UNPINNED_START = { x: -520, y: -240, step: 48 };

/** Ids are server-generated UUIDs; the default canvas is the one exception. */
const UUID = /^[0-9a-f-]{36}$/;

/** Fills in fields added after a thread file was written, so older files keep loading. */
/** Renames old robot names ("Robot Ada" → "🤖 Ada") everywhere a thread stores a name. Returns true if any changed. */
export function renameRobots(thread: Thread): boolean {
  let changed = false;
  const fix = (name: string) => {
    const next = currentName(name);
    if (next !== name) changed = true;
    return next;
  };
  for (const c of thread.comments) {
    c.author = fix(c.author);
    c.likes = c.likes.map(fix);
  }
  for (const e of thread.events ?? []) e.by = fix(e.by);
  if (thread.resolvedBy) thread.resolvedBy = fix(thread.resolvedBy);
  return changed;
}

function upgrade(thread: Thread): Thread {
  // Threads saved before there were several canvases belong to the one there was.
  thread.canvasId ??= DEFAULT_CANVAS_ID;
  if (thread.anchor) thread.anchor.zoom ??= null;
  thread.resolved ??= false;
  thread.resolvedBy ??= null;
  thread.resolvedAt ??= null;
  for (const c of thread.comments) c.editedAt ??= null;
  // Threads resolved before events were recorded: their current resolution is the one event known.
  thread.events ??= thread.resolved && thread.resolvedBy && thread.resolvedAt ? [{ type: "resolved", by: thread.resolvedBy, at: thread.resolvedAt }] : [];
  return thread;
}

/**
 * What's been changed inside savingOnce(), to write when it ends: each store's items, by id. `open` until then: something it started
 * that carries on afterwards (a timer, a model being made) saves as usual.
 */
const together = new AsyncLocalStorage<{ open: boolean; stores: Map<object, Map<string, () => Promise<void>>> }>();
const batchNow = () => {
  const batch = together.getStore();
  return batch?.open ? batch.stores : undefined;
};

/**
 * Runs a change to many items (a selection deleted, an assistant's batch undone), writing each file it touches once, at the end,
 * rather than once an item: a canvas's shapes are one file. In memory they change at once; resolves when they're saved.
 */
export async function savingOnce<T>(run: () => Promise<T>): Promise<T> {
  if (batchNow()) return run(); // part of one already
  const batch = { open: true, stores: new Map<object, Map<string, () => Promise<void>>>() };
  try {
    return await together.run(batch, run);
  } finally {
    batch.open = false;
    await Promise.all([...batch.stores.values()].flatMap((saves) => [...saves.values()].map((save) => save())));
  }
}

/**
 * Keeps every item in memory and writes each change through to its `Backend` (one JSON file per
 * item, `<dir>/<id>.json`, unless another is given). Writes for the same item are queued so they
 * land in order.
 */
class JsonStore<T extends { id: string }> {
  protected readonly items = new Map<string, T>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly backend: Backend<T>;

  constructor(
    dir: string,
    /** For messages: "thread", "canvas" or "deleted comment". */
    private readonly kind: string,
    /** Ids that may name a file; anything else is refused, so a name can never leave the folder. */
    private readonly validId: (id: string) => boolean,
    backend?: Backend<T>,
  ) {
    this.backend = backend ?? backendFor<T>(dir, kind, validId);
  }

  /** Reads every saved item that `accept` takes; others are skipped with a warning. */
  protected readAll(accept: (value: unknown) => value is T): Promise<T[]> {
    return this.backend.readAll(accept);
  }

  get size(): number {
    return this.items.size;
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  save(item: T): Promise<void> {
    this.requireValid(item.id);
    this.items.set(item.id, item);
    const batch = batchNow();
    if (batch) {
      const saves = batch.get(this) ?? new Map<string, () => Promise<void>>();
      batch.set(
        this,
        saves.set(item.id, () => this.write(this.items.get(item.id) ?? item)),
      );
      return Promise.resolve();
    }
    return this.write(item);
  }

  private write(item: T): Promise<void> {
    // Items are changed in place, so write what they are now, not what they are when the write runs.
    const snapshot = structuredClone(item);
    return this.enqueue(item.id, () => this.backend.write(snapshot));
  }

  remove(id: string): Promise<void> {
    this.requireValid(id);
    this.items.delete(id);
    batchNow()?.get(this)?.delete(id);
    return this.enqueue(id, () => this.backend.delete(id));
  }

  /** Resolves once every queued write has finished. */
  async flush(): Promise<void> {
    await Promise.all(this.queues.values());
  }

  /** Refuses, at once, an id that isn't valid, whichever backend saves it. */
  private requireValid(id: string): void {
    if (!this.validId(id)) throw new Error(`Invalid ${this.kind} id: ${id}`);
  }

  private enqueue(id: string, task: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const next = previous.then(task).catch((err) => {
      console.error(`Failed to persist ${this.kind} ${id}:`, err);
    });
    this.queues.set(id, next);
    void next.then(() => {
      if (this.queues.get(id) === next) this.queues.delete(id);
    });
    return next;
  }
}

const isThread = (value: unknown): value is Thread =>
  typeof value === "object" && value !== null && typeof (value as Thread).id === "string" && Array.isArray((value as Thread).comments);

/** Threads, one file each in `<dir>/<threadId>.json`. */
export class ThreadStore extends JsonStore<Thread> {
  constructor(dir: string) {
    super(dir, "thread", (id) => UUID.test(id));
  }

  async load(): Promise<void> {
    const unpinned: Thread[] = [];
    for (const thread of await this.readAll(isThread)) {
      this.items.set(thread.id, upgrade(thread));
      if (!thread.anchor) unpinned.push(thread);
      else if (renameRobots(thread)) await this.save(thread);
    }

    // Every thread needs a position. Give older ones without one a place, oldest first, and save it.
    unpinned.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const [i, thread] of unpinned.entries()) {
      const anchor: Anchor = { objectId: null, x: UNPINNED_START.x, y: UNPINNED_START.y + i * UNPINNED_START.step, zoom: 1 };
      thread.anchor = anchor;
      console.log(`Thread ${thread.id} had no position; pinned at ${anchor.x}, ${anchor.y}`);
      renameRobots(thread);
      await this.save(thread);
    }
  }

  /** All threads, or one canvas's, newest first. */
  list(canvasId?: string): Thread[] {
    const all = [...this.items.values()];
    return (canvasId ? all.filter((t) => t.canvasId === canvasId) : all).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

const isCanvas = (value: unknown): value is Canvas =>
  typeof value === "object" && value !== null && typeof (value as Canvas).id === "string" && typeof (value as Canvas).name === "string";

/** Canvases, one file each in `<dir>/<canvasId>.json`. */
export class CanvasStore extends JsonStore<Canvas> {
  constructor(dir: string) {
    super(dir, "canvas", (id) => UUID.test(id) || id === DEFAULT_CANVAS_ID);
  }

  /**
   * Loads the canvases, and creates the default one if it's missing (the first start after
   * canvases were added): it holds every thread saved before then. `since` is when it began,
   * the oldest thread's creation if there is one.
   */
  async load(since = new Date().toISOString()): Promise<void> {
    for (const canvas of await this.readAll(isCanvas)) {
      canvas.template ??= "demo";
      canvas.createdBy ??= null;
      canvas.locked ??= false;
      canvas.thumbnail ??= null;
      canvas.robots ??= 0;
      canvas.background ??= DEFAULT_CANVAS_OPTIONS.background;
      canvas.wallpaper ??= DEFAULT_CANVAS_OPTIONS.wallpaper;
      canvas.grid ??= DEFAULT_CANVAS_OPTIONS.grid;
      canvas.snap ??= DEFAULT_CANVAS_OPTIONS.snap;
      canvas.hiddenItems ??= [];
      canvas.lockedItems ??= [];
      canvas.colours ??= [];
      this.items.set(canvas.id, canvas);
    }
    if (!this.items.has(DEFAULT_CANVAS_ID)) {
      await this.save({
        id: DEFAULT_CANVAS_ID,
        name: "Demo canvas",
        template: "demo",
        createdAt: since,
        createdBy: null,
        locked: false,
        thumbnail: null,
        robots: 0,
        hiddenItems: [],
        lockedItems: [],
        colours: [],
        ...DEFAULT_CANVAS_OPTIONS,
      });
    }
  }

  list(): Canvas[] {
    return [...this.items.values()];
  }
}

const isTrashEntry = (value: unknown): value is TrashEntry =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as TrashEntry).id === "string" &&
  typeof (value as TrashEntry).at === "string" &&
  typeof (value as TrashEntry).by === "string" &&
  typeof (value as TrashEntry).comment === "object" &&
  Array.isArray((value as TrashEntry).removed) &&
  Array.isArray((value as TrashEntry).order);

/**
 * Deleted comments, kept for LIMITS.trashTtlMs so they can be restored (undo), one file each in
 * `<dir>/<commentId>.json`. Older ones are dropped when loading and by prune().
 */
export class TrashStore extends JsonStore<TrashEntry> {
  constructor(dir: string) {
    super(dir, "deleted comment", (id) => UUID.test(id));
  }

  async load(now = Date.now()): Promise<void> {
    for (const entry of await this.readAll(isTrashEntry)) {
      if (expired(entry, now)) {
        await this.remove(entry.id);
        continue;
      }
      this.items.set(entry.id, entry);
      // Old robot names, as in threads. A list of comments is renamed as a thread of them.
      const asThread = (comments: Comment[]) => renameRobots({ comments } as Thread);
      const changed = [asThread([entry.comment]), asThread(entry.removed), entry.thread ? renameRobots(entry.thread) : false];
      if (changed.some(Boolean)) await this.save(entry);
    }
  }

  /** Drops entries older than LIMITS.trashTtlMs: they can't be restored any more. */
  async prune(now = Date.now()): Promise<void> {
    await Promise.all([...this.items.values()].filter((e) => expired(e, now)).map((e) => this.remove(e.id)));
  }

  /** Drops a deleted canvas's entries. */
  async removeCanvas(canvasId: string): Promise<void> {
    await Promise.all([...this.items.values()].filter((e) => e.canvasId === canvasId).map((e) => this.remove(e.id)));
  }
}

const expired = (entry: TrashEntry, now: number) => !(now - Date.parse(entry.at) <= LIMITS.trashTtlMs);

/** One canvas's items of one kind (sticky notes, diagrams, widgets or 3D models), deleted ones included (for a day). */
type CanvasItems<K extends string, S> = { id: string } & { [key in K]: S[] };

interface DeletableItem {
  id: string;
  canvasId: string;
  createdAt: string;
  z: number;
  deletedAt: string | null;
}

/**
 * Items that belong to a canvas and change together (sticky notes, diagrams, widgets, 3D models, checklists, highlighter strokes, videos, pictures, AI assistants), one file per canvas
 * in `<dir>/<canvasId>.json`, holding `{ id, <key>: [...] }`. Deleted items are kept for
 * LIMITS.trashTtlMs so undo can bring them back; older ones are dropped when loading and by prune().
 */
class CanvasItemStore<K extends string, S extends DeletableItem, P> extends JsonStore<CanvasItems<K, S>> {
  constructor(
    dir: string,
    private readonly key: K,
    private readonly toPublic: (item: S) => P,
    /** Brings an item saved by an older version up to date when loading; true if it changed, so the file is saved. */
    private readonly upgradeItem: (item: S) => boolean = () => false,
  ) {
    super(dir, key, (id) => UUID.test(id) || id === DEFAULT_CANVAS_ID);
  }

  private list(canvasId: string): S[] {
    return this.items.get(canvasId)?.[this.key] ?? [];
  }

  /** A canvas's entry with these items; other fields of `from` (a subclass's own, such as ChecklistStore's `seeded`) are kept. */
  protected entry(id: string, list: S[], from?: object): CanvasItems<K, S> {
    return { ...from, id, [this.key]: list } as CanvasItems<K, S>;
  }

  async load(now = Date.now()): Promise<void> {
    const key = this.key;
    const accept = (value: unknown): value is CanvasItems<K, S> =>
      typeof value === "object" &&
      value !== null &&
      typeof (value as { id?: unknown }).id === "string" &&
      Array.isArray((value as Record<string, unknown>)[key]);
    for (const entry of await this.readAll(accept)) {
      const all = entry[key];
      // Saved before layers: stacked in the order they were added.
      for (const item of all) if (typeof item.z !== "number") item.z = Date.parse(item.createdAt) || 0;
      let upgraded = false;
      for (const item of all) upgraded = this.upgradeItem(item) || upgraded;
      const kept = all.filter((n) => n.deletedAt === null || restorable(n, now));
      this.items.set(entry.id, this.entry(entry.id, kept, entry));
      if (kept.length !== all.length || upgraded) await this.save(this.items.get(entry.id)!);
    }
  }

  /** A canvas's items as clients see them: not deleted, oldest first (later ones are drawn on top). */
  live(canvasId: string): P[] {
    return this.list(canvasId)
      .filter((n) => n.deletedAt === null)
      .map(this.toPublic);
  }

  /** How many items a canvas has, not counting deleted ones. */
  count(canvasId: string): number {
    return this.list(canvasId).filter((n) => n.deletedAt === null).length;
  }

  /** An item on the canvas, deleted or not. */
  find(canvasId: string, itemId: string): S | undefined {
    return this.list(canvasId).find((n) => n.id === itemId);
  }

  /** Saves a canvas's items after one was added or changed in place. */
  async put(item: S): Promise<void> {
    const entry = this.items.get(item.canvasId) ?? this.entry(item.canvasId, []);
    if (!entry[this.key].includes(item)) entry[this.key].push(item);
    await this.save(entry);
  }

  /** A canvas's items as saved, not deleted: to change several and save them once with putAll(). */
  liveItems(canvasId: string): S[] {
    return this.list(canvasId).filter((n) => n.deletedAt === null);
  }

  /** Everything saved on a canvas, deleted items too. */
  all(canvasId: string): readonly S[] {
    return this.list(canvasId);
  }

  /** Saves a canvas's items after several were added or changed in place: one write. */
  async putAll(canvasId: string, items: readonly S[]): Promise<void> {
    const entry = this.items.get(canvasId) ?? this.entry(canvasId, []);
    for (const item of items) if (!entry[this.key].includes(item)) entry[this.key].push(item);
    await this.save(entry);
  }

  /** Drops deleted items that can't be restored any more. */
  async prune(now = Date.now()): Promise<void> {
    for (const entry of this.items.values()) {
      const all = entry[this.key];
      const kept = all.filter((n) => n.deletedAt === null || restorable(n, now));
      if (kept.length !== all.length) await this.save(this.entry(entry.id, kept, entry));
    }
  }
}

/** Sticky notes: `<dir>/<canvasId>.json` holds `{ id, notes: [...] }`. */
export class NoteStore extends CanvasItemStore<"notes", StoredNote, Note> {
  constructor(dir: string) {
    super(dir, "notes", publicNote);
  }
}

/** Mermaid diagrams: `<dir>/<canvasId>.json` holds `{ id, diagrams: [...] }`. */
export class DiagramStore extends CanvasItemStore<"diagrams", StoredDiagram, Diagram> {
  constructor(dir: string) {
    super(dir, "diagrams", publicDiagram);
  }
}

/** Live data widgets: `<dir>/<canvasId>.json` holds `{ id, widgets: [...] }`. Only the widgets: their feeds' data isn't saved. */
export class WidgetStore extends CanvasItemStore<"widgets", StoredWidget, Widget> {
  constructor(dir: string) {
    super(dir, "widgets", publicWidget, upgradeWidget);
  }
}

/** 3D models from the model library: `<dir>/<canvasId>.json` holds `{ id, models: [...] }`. */
export class ModelStore extends CanvasItemStore<"models", StoredModel, CanvasModel> {
  constructor(dir: string) {
    super(dir, "models", publicModel, upgradeModel);
  }

  /** The file of every model made to order or uploaded, deleted models that can still be brought back included: the files UploadStore.prune() keeps. */
  files(): Set<string> {
    const used = new Set<string>();
    for (const entry of this.items.values()) {
      for (const model of entry.models) {
        const file = keptFile(model.assetId);
        if (file) used.add(file);
      }
    }
    return used;
  }

  /** Models still being made (modelJobs.ts), to go on with them after a restart. */
  unfinished(): StoredModel[] {
    return [...this.items.values()].flatMap((entry) => entry.models.filter((m) => m.job !== null));
  }
}

/**
 * Checklists: `<dir>/<canvasId>.json` holds `{ id, checklists: [...], seeded? }`. `seeded` says the
 * canvas's starting checklists (STARTING_CHECKLISTS) were added, so they're added only once, and one
 * that was deleted doesn't come back.
 */
export class ChecklistStore extends CanvasItemStore<"checklists", StoredChecklist, Checklist> {
  constructor(dir: string) {
    super(dir, "checklists", publicChecklist);
  }

  /** Whether the canvas's starting checklists were added. */
  seeded(canvasId: string): boolean {
    return (this.items.get(canvasId) as { seeded?: boolean } | undefined)?.seeded === true;
  }

  /** Adds a canvas's starting checklists (none for some kinds), and remembers it was done. */
  async seed(canvasId: string, checklists: StoredChecklist[]): Promise<void> {
    const entry = this.items.get(canvasId);
    await this.save(this.entry(canvasId, [...(entry?.checklists ?? []), ...checklists], { ...entry, seeded: true }));
  }
}

/** Highlighter strokes: `<dir>/<canvasId>.json` holds `{ id, strokes: [...] }`. */
export class StrokeStore extends CanvasItemStore<"strokes", StoredStroke, Stroke> {
  constructor(dir: string) {
    super(dir, "strokes", publicStroke);
  }
}

/** Videos (links, not the videos themselves): `<dir>/<canvasId>.json` holds `{ id, videos: [...] }`. */
export class VideoStore extends CanvasItemStore<"videos", StoredVideo, Video> {
  constructor(dir: string) {
    super(dir, "videos", publicVideo);
  }
}

/** Pictures (which uploaded file each shows, not the files: UploadStore): `<dir>/<canvasId>.json` holds `{ id, images: [...] }`. */
export class ImageStore extends CanvasItemStore<"images", StoredImage, CanvasImage> {
  constructor(dir: string) {
    super(dir, "images", publicImage);
  }

  /** Every uploaded file a picture shows, deleted pictures that can still be brought back included: the files UploadStore.prune() keeps. */
  files(): Set<string> {
    const used = new Set<string>();
    for (const entry of this.items.values()) for (const image of entry.images) used.add(image.file);
    return used;
  }
}

/** AI assistants and their conversations: `<dir>/<canvasId>.json` holds `{ id, assistants: [...] }`. A question pending when the server stopped is ended on loading. */
export class AssistantStore extends CanvasItemStore<"assistants", StoredAssistant, Assistant> {
  constructor(dir: string) {
    super(dir, "assistants", publicAssistant, upgradeAssistant);
  }
}

/** Shapes and text boxes: `<dir>/<canvasId>.json` holds `{ id, shapes: [...] }`. */
export class ShapeStore extends CanvasItemStore<"shapes", StoredShape, Shape> {
  constructor(dir: string) {
    super(dir, "shapes", publicShape, (shape) => {
      const old =
        shape.layout === undefined ||
        shape.points === undefined ||
        shape.curves === undefined ||
        shape.starts === undefined ||
        shape.scales === undefined ||
        shape.clips === undefined ||
        shape.ownSizes === undefined ||
        shape.component === undefined ||
        shape.fillName === undefined ||
        shape.ownColours === undefined ||
        shape.fillOpacity === undefined ||
        shape.fade === undefined ||
        (shape.layout !== null && shape.layout.wrap === undefined);
      shape.layout ??= null; // saved before frames had layouts
      shape.points ??= null; // and before freeform shapes
      shape.closed ??= false;
      shape.curves ??= null; // and before they had curves
      shape.starts ??= null; // or holes
      shape.scales ??= false; // before frames resized what's in them
      shape.clips ??= false; // or cut off what sticks out
      shape.ownSizes ??= null; // before layouts stretched, wrapped or had a fixed length
      shape.component ??= false; // before components
      shape.copyOf ??= null;
      shape.parts ??= null;
      shape.fillName ??= null; // before named colours
      shape.strokeName ??= null;
      shape.textColorName ??= null;
      shape.ownColours ??= null; // before frames had values of their own
      shape.fillOpacity ??= 1; // before see-through fills
      if (shape.fade === undefined) Object.assign(shape, { ...FILL_DEFAULTS, fillOpacity: shape.fillOpacity }); // and before they faded
      if (shape.layout) shape.layout = mergedLayout(null, shape.layout) as FrameLayout;
      return old;
    });
  }
}
