import { randomUUID } from "node:crypto";
import { CANVAS_TEMPLATES, type Canvas, type CanvasSummary, type CanvasTemplate, LIMITS, type Thread, type ThumbnailType } from "../shared/protocol.js";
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

export function createCanvas(author: string, name: string, template: CanvasTemplate, robots = 0): Canvas {
  return { id: randomUUID(), name, template, createdAt: new Date().toISOString(), createdBy: author, locked: false, thumbnail: null, robots };
}

/** "Copy of <name>", cut to fit LIMITS.canvasNameMax. */
export function copyName(name: string): string {
  return `Copy of ${name}`.slice(0, LIMITS.canvasNameMax).trim();
}

/**
 * A new canvas copying `from`: its type and robots, named "Copy of …", owned by `author`, unlocked
 * and with no thumbnail yet. Anyone can copy any canvas, locked or not, since anyone can see it.
 */
export function copyCanvas(from: Canvas, author: string): Canvas {
  return createCanvas(author, copyName(from.name), from.template, from.robots);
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

/**
 * Every canvas with its thread counts, last activity and who has it open (`online`, canvas id →
 * names), oldest first. Creation order never changes, so a new canvas only adds to the end of
 * the list, and activity doesn't reorder it under people's pointers.
 */
export function canvasSummaries(canvases: Canvas[], threads: Thread[], online: ReadonlyMap<string, string[]> = new Map()): CanvasSummary[] {
  const summaries = new Map<string, CanvasSummary>(
    canvases.map((c) => [c.id, { ...c, threads: 0, open: 0, updatedAt: c.createdAt, online: online.get(c.id) ?? [] }]),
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
