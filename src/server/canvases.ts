import { randomUUID } from "node:crypto";
import {
  CANVAS_BACKGROUND_IDS,
  CANVAS_BACKGROUNDS,
  CANVAS_GRID_NAMES,
  CANVAS_GRIDS,
  CANVAS_TEMPLATES,
  CANVAS_WALLPAPER_IDS,
  CANVAS_WALLPAPERS,
  type Canvas,
  type CanvasBackground,
  type CanvasGrid,
  type CanvasOptions,
  DEFAULT_CANVAS_OPTIONS,
  type CanvasSummary,
  type CanvasTemplate,
  type CanvasWallpaper,
  type CanvasWallpaperChoice,
  isWallpaperFile,
  LIMITS,
  type Thread,
  type ThumbnailType,
} from "../shared/protocol.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/** A canvas name: control characters removed, whitespace collapsed, 1 to LIMITS.canvasNameMax characters. */
export function cleanCanvasName(value: unknown): string {
  if (typeof value !== "string") throw new UserError("A canvas needs a name.");
  const name = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (!name) throw new UserError("A canvas needs a name.");
  if (name.length > LIMITS.canvasNameMax) throw new UserError(`Canvas names must be at most ${LIMITS.canvasNameMax} characters.`);
  return name;
}

export function cleanTemplate(value: unknown): CanvasTemplate {
  if (!CANVAS_TEMPLATES.includes(value as CanvasTemplate)) throw new UserError("Choose a blank canvas or the demo items.");
  return value as CanvasTemplate;
}

/** How many robot users: none when not given, else a whole number from 0 to LIMITS.robotsMax. */
export function cleanRobots(value: unknown): number {
  if (value == null) return 0;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > LIMITS.robotsMax) {
    throw new UserError(`Choose between 0 and ${LIMITS.robotsMax} robot users.`);
  }
  return value as number;
}

export function createCanvas(author: string, name: string, template: CanvasTemplate, robots = 0, options: CanvasOptions = DEFAULT_CANVAS_OPTIONS): Canvas {
  return {
    id: randomUUID(),
    name,
    template,
    createdAt: new Date().toISOString(),
    createdBy: author,
    locked: false,
    thumbnail: null,
    robots,
    hiddenItems: [],
    lockedItems: [],
    colours: [],
    ...options,
  };
}

/** "Copy of <name>", cut to fit LIMITS.canvasNameMax. */
export function copyName(name: string): string {
  return `Copy of ${name}`.slice(0, LIMITS.canvasNameMax).trim();
}

/**
 * A new canvas copying `from`: its type, robots, background, picture, grid and snapping, named "Copy of …", owned by `author`, unlocked
 * and with no thumbnail yet. Anyone can copy any canvas, locked or not, since anyone can see it.
 */
export function copyCanvas(from: Canvas, author: string): Canvas {
  const copy = createCanvas(author, copyName(from.name), from.template, from.robots, {
    background: from.background,
    wallpaper: from.wallpaper,
    grid: from.grid,
    snap: from.snap,
  });
  return { ...copy, colours: structuredClone(from.colours) }; // the same ids, as its shapes' names go by them
}

/** Only the owner can lock or delete a canvas. The default canvas has no owner. */
export function requireOwner(canvas: Canvas, author: string): void {
  if (canvas.createdBy === null) throw new UserError("This canvas has no owner, so it can't be locked or deleted.");
  if (canvas.createdBy !== author) throw new UserError(`Only ${canvas.createdBy}, who created this canvas, can do that.`);
}

/** On a locked canvas, only the owner can change anything: comments, threads or the name. */
export function requireUnlocked(canvas: Canvas, author: string): void {
  if (canvas.locked && canvas.createdBy !== author) throw new UserError(`This canvas is locked. Only ${canvas.createdBy} can change it.`);
}

/** Locks or unlocks a canvas; owner only. Returns whether it changed. */
export function setLocked(canvas: Canvas, author: string, locked: unknown): boolean {
  requireOwner(canvas, author);
  if (typeof locked !== "boolean") throw new UserError("Invalid lock.");
  if (canvas.locked === locked) return false;
  canvas.locked = locked;
  return true;
}

/** Anyone can rename an unlocked canvas, as anyone can resolve a thread. Returns whether the name changed. */
export function renameCanvas(canvas: Canvas, author: string, name: string): boolean {
  requireUnlocked(canvas, author);
  if (canvas.name === name) return false;
  canvas.name = name;
  return true;
}

/** The options in a canvas.options message: each one given must be valid; the rest are left out. */
export function cleanOptions(msg: { background?: unknown; wallpaper?: unknown; grid?: unknown; snap?: unknown }): Partial<CanvasOptions> {
  const options: Partial<CanvasOptions> = {};
  if (msg.background !== undefined) {
    if (!CANVAS_BACKGROUND_IDS.includes(msg.background as CanvasBackground)) throw new UserError("Choose one of the background colours.");
    options.background = msg.background as CanvasBackground;
  }
  if (msg.wallpaper !== undefined) {
    // One of the app's pictures, an uploaded file's name (the caller checks the file is there), or none.
    const ok =
      msg.wallpaper === null ||
      CANVAS_WALLPAPER_IDS.includes(msg.wallpaper as CanvasWallpaper) ||
      (typeof msg.wallpaper === "string" && isWallpaperFile(msg.wallpaper));
    if (!ok) throw new UserError("Choose one of the background pictures, a picture of your own, or none.");
    options.wallpaper = msg.wallpaper as CanvasWallpaperChoice | null;
  }
  if (msg.grid !== undefined) {
    if (!CANVAS_GRIDS.includes(msg.grid as CanvasGrid)) throw new UserError("Choose dots, lines or no grid.");
    options.grid = msg.grid as CanvasGrid;
  }
  if (msg.snap !== undefined) {
    if (typeof msg.snap !== "boolean") throw new UserError("Snap to grid is on or off.");
    options.snap = msg.snap;
  }
  return options;
}

/** One option that changed, for its history entry: its HistoryType, and the old and new values by name. */
export interface OptionChange {
  type: "canvas.background" | "canvas.wallpaper" | "canvas.grid" | "canvas.snap";
  from: string;
  to: string;
}

const backgroundName = (id: CanvasBackground) => CANVAS_BACKGROUNDS.find((b) => b.id === id)?.name ?? id;
const wallpaperName = (id: CanvasWallpaperChoice | null) =>
  id === null ? "None" : isWallpaperFile(id) ? "Own picture" : (CANVAS_WALLPAPERS.find((w) => w.id === id)?.name ?? id);

/** The uploaded files canvases use as background pictures, for UploadStore.prune(). */
export function wallpaperFiles(canvases: readonly Canvas[]): Set<string> {
  const files = new Set<string>();
  for (const c of canvases) if (isWallpaperFile(c.wallpaper)) files.add(c.wallpaper);
  return files;
}

/**
 * Sets a canvas's background colour, picture, grid or snapping. Anyone can, unless it's locked, as for renaming.
 * Returns what changed, in order (empty when nothing did).
 */
export function setOptions(canvas: Canvas, author: string, options: Partial<CanvasOptions>): OptionChange[] {
  requireUnlocked(canvas, author);
  const changes: OptionChange[] = [];
  if (options.background !== undefined && options.background !== canvas.background) {
    changes.push({ type: "canvas.background", from: backgroundName(canvas.background), to: backgroundName(options.background) });
    canvas.background = options.background;
  }
  if (options.wallpaper !== undefined && options.wallpaper !== canvas.wallpaper) {
    changes.push({ type: "canvas.wallpaper", from: wallpaperName(canvas.wallpaper), to: wallpaperName(options.wallpaper) });
    canvas.wallpaper = options.wallpaper;
  }
  if (options.grid !== undefined && options.grid !== canvas.grid) {
    changes.push({ type: "canvas.grid", from: CANVAS_GRID_NAMES[canvas.grid], to: CANVAS_GRID_NAMES[options.grid] });
    canvas.grid = options.grid;
  }
  if (options.snap !== undefined && options.snap !== canvas.snap) {
    changes.push({ type: "canvas.snap", from: canvas.snap ? "on" : "off", to: options.snap ? "on" : "off" });
    canvas.snap = options.snap;
  }
  return changes;
}

/**
 * Every canvas with its thread counts, last activity and who has it open (`online`, canvas id →
 * names), oldest first. Creation order never changes, so a new canvas only adds to the end of
 * the list, and activity doesn't reorder it under people's pointers.
 */
export function canvasSummaries(canvases: Canvas[], threads: Thread[], online: ReadonlyMap<string, string[]> = new Map()): CanvasSummary[] {
  const summaries = new Map<string, CanvasSummary>(
    // Which items are hidden or locked, and its colours, are only for the canvas's own page.
    canvases.map(({ hiddenItems: _hidden, lockedItems: _locked, colours: _colours, ...c }) => [
      c.id,
      { ...c, threads: 0, open: 0, updatedAt: c.createdAt, online: online.get(c.id) ?? [] },
    ]),
  );
  for (const t of threads) {
    const s = summaries.get(t.canvasId);
    if (!s) continue;
    s.threads++;
    if (!t.resolved) s.open++;
    if (t.updatedAt > s.updatedAt) s.updatedAt = t.updatedAt;
  }
  return [...summaries.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name));
}

/** The first bytes of each image type a thumbnail may be, so the data is what it claims. */
const MAGIC: Record<ThumbnailType, (b: Buffer) => boolean> = {
  webp: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
};

/** A thumbnail sent as a data URL: its type and bytes, checked to be that kind of image and small enough. */
export function cleanThumbnail(value: unknown): { type: ThumbnailType; data: Buffer } {
  const match = typeof value === "string" ? /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value) : null;
  if (!match) throw new UserError("A thumbnail must be a WebP, PNG or JPEG image.");
  const type = match[1] as ThumbnailType;
  const data = Buffer.from(match[2]!, "base64");
  if (data.length > LIMITS.thumbnailBytesMax) throw new UserError("The thumbnail is too large.");
  if (!MAGIC[type](data)) throw new UserError("A thumbnail must be a WebP, PNG or JPEG image.");
  return { type, data };
}

/** The fingerprint of the items a thumbnail shows: 1 to LIMITS.thumbnailKeyMax letters, digits, dots and dashes. */
export function cleanThumbnailKey(value: unknown): string {
  if (typeof value !== "string" || !/^[\w.-]+$/.test(value) || value.length > LIMITS.thumbnailKeyMax) throw new UserError("Invalid thumbnail.");
  return value;
}
