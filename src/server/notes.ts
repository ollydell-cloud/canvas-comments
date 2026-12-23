import { randomUUID } from "node:crypto";
import { LIMITS, NOTE_COLORS, type Note, type NoteColor, type Thread } from "../shared/protocol.js";
import { excerpt } from "./history.js";
import type { ItemRules } from "./sharedItems.js";
import { CONTROL_CHARS, UserError } from "./threads.js";
import { Z_MAX } from "../shared/layers.js";

/** A note as saved: deleted ones are kept for LIMITS.trashTtlMs, for note.restore (undo). */
export type StoredNote = Note & { deletedAt: string | null; deletedBy: string | null };

/** What a note.update changed, for History: one entry per kind of change. */
export type NoteChange = "text" | "color" | "position" | "order";

/** A note's text: control characters removed (new lines kept), at most LIMITS.noteTextMax characters. May be empty. */
export function cleanNoteText(value: unknown): string {
  if (typeof value !== "string") throw new UserError("A note's text must be text.");
  const text = value.replace(CONTROL_CHARS, "").replace(/\r\n?/g, "\n");
  if (text.length > LIMITS.noteTextMax) throw new UserError(`Notes can hold at most ${LIMITS.noteTextMax} characters.`);
  return text;
}

export function cleanNoteColor(value: unknown): NoteColor {
  if (!NOTE_COLORS.includes(value as NoteColor)) throw new UserError("Choose one of the note colours.");
  return value as NoteColor;
}

/** A coordinate of a note's corner: a finite number within LIMITS.noteRange of the origin, rounded to 0.1. */
export function cleanNoteCoordinate(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > LIMITS.noteRange) {
    throw new UserError("That's not a place on the canvas.");
  }
  return Math.round(value * 10) / 10;
}

/** A new note; `text` (already cleaned) is empty unless it's a pasted copy, which arrives with its words in one message. */
export function createNote(canvasId: string, author: string, x: number, y: number, color: NoteColor, text = "", now = new Date()): StoredNote {
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x,
    y,
    text,
    color,
    z: Date.parse(at), // the server puts a new note on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/** The fields of a note.update, cleaned; only the ones given. */
export interface NoteFields {
  text?: string;
  color?: NoteColor;
  x?: number;
  y?: number;
  z?: number;
}

/** A stacking order (`z`) for a note or diagram: any finite number up to Z_MAX either way. */
export function cleanZ(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > Z_MAX) throw new UserError("Invalid layer order.");
  return value;
}

export function cleanNoteFields(msg: { text?: unknown; color?: unknown; x?: unknown; y?: unknown; z?: unknown }): NoteFields {
  const fields: NoteFields = {};
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if (msg.text !== undefined) fields.text = cleanNoteText(msg.text);
  if (msg.color !== undefined) fields.color = cleanNoteColor(msg.color);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a note with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  return fields;
}

/** Applies `fields` to the note, and says what changed (nothing if they were already so). */
export function updateNote(note: StoredNote, fields: NoteFields, author: string, now = new Date()): NoteChange[] {
  const changes: NoteChange[] = [];
  if (fields.text !== undefined && fields.text !== note.text) {
    note.text = fields.text;
    changes.push("text");
  }
  if (fields.color !== undefined && fields.color !== note.color) {
    note.color = fields.color;
    changes.push("color");
  }
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== note.x || fields.y !== note.y)) {
    note.x = fields.x;
    note.y = fields.y;
    changes.push("position");
  }
  if (fields.z !== undefined && fields.z !== note.z) {
    note.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    note.updatedBy = author;
    note.updatedAt = now.toISOString();
  }
  return changes;
}

/** A note as clients see it: without the deleted fields. */
export function publicNote({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...note }: StoredNote): Note {
  return note;
}

/** What's particular to notes when one is changed, deleted or brought back (sharedItems.ts). */
export const NOTE_RULES: ItemRules<StoredNote, NoteChange> = {
  kind: "note",
  name: "note",
  plural: "notes",
  max: LIMITS.notesMax,
  update: (note, fields, author) => updateNote(note, cleanNoteFields(fields), author),
  fromAssistant: (_note, { x, y, z, text, color }) => ({ x, y, z, text, color }),
  toPublic: publicNote,
  // Its first words, empty for an empty note. Typing is saved as it goes, so an edit's would be half written: edits name none.
  subject: (note, type) => (type === "note.edited" ? undefined : excerpt(note.text)),
  history: { text: "note.edited", color: "note.recoloured", position: "note.moved", order: null },
  folds: ["note.edited"], // typing saves a note's text about once a second
};

/** Whether a deleted note (or diagram) can still be restored. */
export function restorable(note: { deletedAt: string | null }, now = Date.now()): boolean {
  return note.deletedAt !== null && now - Date.parse(note.deletedAt) <= LIMITS.trashTtlMs;
}

/**
 * Comments pinned to a note (their anchor's objectId is the note's id) stay on it when it moves:
 * the threads whose anchors move by (dx, dy), changed in place.
 */
export function moveNoteThreads(threads: Thread[], noteId: string, dx: number, dy: number): Thread[] {
  const moved = threads.filter((t) => t.anchor.objectId === noteId);
  for (const t of moved) t.anchor = { ...t.anchor, x: Math.round((t.anchor.x + dx) * 10) / 10, y: Math.round((t.anchor.y + dy) * 10) / 10 };
  return moved;
}
