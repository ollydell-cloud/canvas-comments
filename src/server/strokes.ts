import { randomUUID } from "node:crypto";
import { HIGHLIGHTER_COLORS, type HighlighterColor, LIMITS, type Stroke } from "../shared/protocol.js";
import { eraseStroke } from "../shared/stroke.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import type { ItemRules } from "./sharedItems.js";
import { UserError } from "./threads.js";

/** A highlighter stroke as saved: deleted ones are kept for LIMITS.trashTtlMs, for stroke.restore (undo). */
export type StoredStroke = Stroke & { deletedAt: string | null; deletedBy: string | null };

/** What a stroke.update changed, for History. A new layer order isn't recorded. */
export type StrokeChange = "color" | "position" | "order";

/** Rounds to 0.01 of a world unit: fine enough for a line drawn zoomed in all the way. */
const hundredths = (n: number) => Math.round(n * 100) / 100;

export function cleanStrokeColor(value: unknown): HighlighterColor {
  if (!HIGHLIGHTER_COLORS.includes(value as HighlighterColor)) throw new UserError("Choose one of the highlighter colours.");
  return value as HighlighterColor;
}

/** A stroke's thickness in world units: from LIMITS.strokeWidthMin to strokeWidthMax, rounded to 0.01. */
export function cleanStrokeWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.strokeWidthMin || value > LIMITS.strokeWidthMax) {
    throw new UserError(`A stroke's thickness must be from ${LIMITS.strokeWidthMin} to ${LIMITS.strokeWidthMax}.`);
  }
  return hundredths(value);
}

/** A new stroke's points, in world coordinates: pairs of numbers on the canvas, 1 to LIMITS.strokePointsMax of them, rounded to 0.01. */
export function cleanStrokePoints(value: unknown): number[] {
  if (!Array.isArray(value) || value.length < 2 || value.length % 2 !== 0) throw new UserError("A stroke needs points: x and y for each.");
  if (value.length / 2 > LIMITS.strokePointsMax) throw new UserError(`A stroke can have at most ${LIMITS.strokePointsMax} points.`);
  return value.map((n) => {
    if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > LIMITS.noteRange) throw new UserError("That's not a place on the canvas.");
    return hundredths(n);
  });
}

/**
 * A new stroke through `points` (cleaned, world coordinates), `width` thick: its box fits the line
 * and its thickness, and its points are kept relative to the box's top left.
 */
export function createStroke(canvasId: string, author: string, points: number[], color: HighlighterColor, width: number, now = new Date()): StoredStroke {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  const x = hundredths(minX - width / 2);
  const y = hundredths(minY - width / 2);
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x,
    y,
    w: hundredths(maxX - minX + width),
    h: hundredths(maxY - minY + width),
    points: points.map((n, i) => hundredths(n - (i % 2 === 0 ? x : y))),
    color,
    width,
    z: Date.parse(at), // the server puts a new stroke on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/** The fields of a stroke.update, cleaned; only the ones given. */
export interface StrokeFields {
  color?: HighlighterColor;
  x?: number;
  y?: number;
  z?: number;
}

export function cleanStrokeFields(msg: { color?: unknown; x?: unknown; y?: unknown; z?: unknown }): StrokeFields {
  const fields: StrokeFields = {};
  if (msg.color !== undefined) fields.color = cleanStrokeColor(msg.color);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a stroke with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  return fields;
}

/** Applies `fields` to the stroke, and says what changed (nothing if they were already so). */
export function updateStroke(stroke: StoredStroke, fields: StrokeFields, author: string, now = new Date()): StrokeChange[] {
  const changes: StrokeChange[] = [];
  if (fields.color !== undefined && fields.color !== stroke.color) {
    stroke.color = fields.color;
    changes.push("color");
  }
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== stroke.x || fields.y !== stroke.y)) {
    stroke.x = fields.x;
    stroke.y = fields.y;
    changes.push("position");
  }
  if (fields.z !== undefined && fields.z !== stroke.z) {
    stroke.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    stroke.updatedBy = author;
    stroke.updatedAt = now.toISOString();
  }
  return changes;
}

/** A stroke as clients see it: without the deleted fields. */
export function publicStroke({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...stroke }: StoredStroke): Stroke {
  return stroke;
}

/** Absolute points of a stored stroke: its relative points moved to its box. */
export const absolutePoints = (stroke: Stroke) => stroke.points.map((n, i) => n + (i % 2 === 0 ? stroke.x : stroke.y));

/**
 * Rubs the eraser along `path` (cleaned, world coordinates) over `live` strokes: each one it
 * touches is marked deleted by `author`, and what's left of it becomes new strokes with its colour,
 * thickness, layer, maker and time made (so they stack as it did). Returns both; nothing if it touched none.
 */
export function eraseStrokes(
  live: readonly StoredStroke[],
  path: number[],
  radius: number,
  author: string,
  now = new Date(),
): { removed: StoredStroke[]; added: StoredStroke[] } {
  const removed: StoredStroke[] = [];
  const added: StoredStroke[] = [];
  const at = now.toISOString();
  for (const stroke of live) {
    if (stroke.deletedAt !== null) continue;
    const pieces = eraseStroke(absolutePoints(stroke), stroke.width, path, radius);
    if (pieces === null) continue;
    stroke.deletedAt = at;
    stroke.deletedBy = author;
    removed.push(stroke);
    for (const piece of pieces) {
      const left = createStroke(stroke.canvasId, stroke.createdBy, piece, stroke.color, stroke.width, now);
      added.push({ ...left, z: stroke.z, createdAt: stroke.createdAt, updatedBy: author, updatedAt: at });
    }
  }
  return { removed, added };
}

/** A strokes.swap's ids: a list of up to LIMITS.batchMax strings, without repeats. */
export function cleanStrokeIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > LIMITS.batchMax || !value.every((id) => typeof id === "string" && id.length <= 64)) {
    throw new UserError("Invalid list of strokes.");
  }
  return [...new Set(value as string[])];
}

/** What's particular to highlighter strokes when one is changed, deleted or brought back (sharedItems.ts). Erasing, which changes several at once, is in itemMessages.ts. */
export const STROKE_RULES: ItemRules<StoredStroke, StrokeChange> = {
  kind: "stroke",
  name: "highlighter stroke",
  plural: "highlighter strokes",
  max: LIMITS.strokesMax,
  update: (stroke, fields, author) => updateStroke(stroke, cleanStrokeFields(fields), author),
  fromAssistant: (_stroke, { x, y, z }) => ({ x, y, z }),
  toPublic: publicStroke,
  // A line has no words, so its own lines in the history leave them out.
  subject: (_stroke, type) => (type ? undefined : "Highlight"),
  history: { color: "stroke.recoloured", position: "stroke.moved", order: null },
  folds: ["stroke.recoloured", "stroke.moved"],
  commentsMove: () => ({ dx: 0, dy: 0 }), // they stay
};
