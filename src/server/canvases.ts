import { randomUUID } from "node:crypto";
import { CANVAS_TEMPLATES, type Canvas, type CanvasSummary, type CanvasTemplate, LIMITS, type Thread } from "../shared/protocol.js";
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

export function createCanvas(author: string, name: string, template: CanvasTemplate): Canvas {
  return { id: randomUUID(), name, template, createdAt: new Date().toISOString(), createdBy: author, locked: false };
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
