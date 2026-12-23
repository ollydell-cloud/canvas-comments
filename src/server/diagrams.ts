import { randomUUID } from "node:crypto";
import { DIAGRAM_DEFAULT_SIZE, type Diagram, LIMITS } from "../shared/protocol.js";
import { diagramTitle } from "../shared/diagramTitle.js";
import { excerpt } from "./history.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import type { ItemRules } from "./sharedItems.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/** A diagram as saved: deleted ones are kept for LIMITS.trashTtlMs, for diagram.restore (undo). */
export type StoredDiagram = Diagram & { deletedAt: string | null; deletedBy: string | null };

/** What a diagram.update changed, for History. A new size alone isn't recorded: it follows the drawing. */
export type DiagramChange = "source" | "position" | "size" | "order";

/**
 * A diagram's Mermaid source: control characters removed (new lines and tabs kept), Windows line
 * ends made plain, a byte order mark dropped, at most LIMITS.diagramSourceMax characters. Checking
 * that it's valid Mermaid is the browser's job: it draws it, and shows what's wrong.
 */
export function cleanDiagramSource(value: unknown): string {
  if (typeof value !== "string") throw new UserError("A diagram's source must be text.");
  const source = value.replace(/^﻿/, "").replace(CONTROL_CHARS, "").replace(/\r\n?/g, "\n");
  if (source.length > LIMITS.diagramSourceMax) throw new UserError(`Diagrams can hold at most ${LIMITS.diagramSourceMax.toLocaleString("en")} characters.`);
  return source;
}

/** A width or height: a finite number from LIMITS.diagramSizeMin to diagramSizeMax, rounded to a whole unit. */
export function cleanDiagramSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.diagramSizeMin || value > LIMITS.diagramSizeMax) {
    throw new UserError(`A diagram's size must be from ${LIMITS.diagramSizeMin} to ${LIMITS.diagramSizeMax}.`);
  }
  return Math.round(value);
}

/** The fields of a diagram.create or diagram.update, cleaned; only the ones given. */
export interface DiagramFields {
  source?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
}

export function cleanDiagramFields(msg: { source?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown; z?: unknown }): DiagramFields {
  const fields: DiagramFields = {};
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if (msg.source !== undefined) fields.source = cleanDiagramSource(msg.source);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a diagram with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if ((msg.w === undefined) !== (msg.h === undefined)) throw new UserError("Size a diagram with both w and h.");
  if (msg.w !== undefined) {
    fields.w = cleanDiagramSize(msg.w);
    fields.h = cleanDiagramSize(msg.h);
  }
  return fields;
}

export function createDiagram(canvasId: string, author: string, fields: DiagramFields, now = new Date()): StoredDiagram {
  if (fields.x === undefined || fields.y === undefined || fields.source === undefined) throw new UserError("A new diagram needs a place and a source.");
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x: fields.x,
    y: fields.y,
    w: fields.w ?? DIAGRAM_DEFAULT_SIZE.w,
    h: fields.h ?? DIAGRAM_DEFAULT_SIZE.h,
    source: fields.source,
    z: Date.parse(at), // the server puts a new diagram on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/** Applies `fields` to the diagram, and says what changed (nothing if they were already so). */
export function updateDiagram(diagram: StoredDiagram, fields: DiagramFields, author: string, now = new Date()): DiagramChange[] {
  const changes: DiagramChange[] = [];
  if (fields.source !== undefined && fields.source !== diagram.source) {
    diagram.source = fields.source;
    changes.push("source");
  }
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== diagram.x || fields.y !== diagram.y)) {
    diagram.x = fields.x;
    diagram.y = fields.y;
    changes.push("position");
  }
  if (fields.w !== undefined && fields.h !== undefined && (fields.w !== diagram.w || fields.h !== diagram.h)) {
    diagram.w = fields.w;
    diagram.h = fields.h;
    changes.push("size");
  }
  if (fields.z !== undefined && fields.z !== diagram.z) {
    diagram.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    diagram.updatedBy = author;
    diagram.updatedAt = now.toISOString();
  }
  return changes;
}

/** A diagram as clients see it: without the deleted fields. */
export function publicDiagram({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...diagram }: StoredDiagram): Diagram {
  return diagram;
}

/** What's particular to diagrams when one is changed, deleted or brought back (sharedItems.ts). */
export const DIAGRAM_RULES: ItemRules<StoredDiagram, DiagramChange> = {
  kind: "diagram",
  name: "diagram",
  plural: "diagrams",
  max: LIMITS.diagramsMax,
  update: (diagram, fields, author) => updateDiagram(diagram, cleanDiagramFields(fields), author),
  fromAssistant: (_diagram, { x, y, w, h, z, mermaid }) => ({ source: mermaid, x, y, w, h, z }),
  toPublic: publicDiagram,
  subject: (diagram) => excerpt(diagramTitle(diagram.source)),
  history: { source: "diagram.edited", position: "diagram.moved", size: null, order: null },
  folds: ["diagram.edited"], // the editor saves the source about once a second
};
