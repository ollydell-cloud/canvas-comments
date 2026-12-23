import { type Edit, linkOf, trespasses } from "../shared/components.js";
import { type ClientMessage, LIMITS, OWN_FIELDS, type OwnField, type Shape } from "../shared/protocol.js";
import { cleanItemIds } from "./items.js";
import { cleanNoteCoordinate } from "./notes.js";
import { cleanShapeFields, type ShapeFields, type StoredShape } from "./shapes.js";
import { UserError } from "./threads.js";

/**
 * Rules for people's and assistants' changes to components and linked copies (shared/components.ts): what a message
 * must hold, and what a copy refuses. Making the copies follow is followOriginals() in index.ts. See DECISIONS.md (162).
 */

/** Whether a shape is a component that linked copies follow now. */
export const isComponent = (shape: StoredShape | undefined): shape is StoredShape => shape !== undefined && shape.component && shape.deletedAt === null;

/**
 * Refuses changes that only the component can have. A copy whose component has gone doesn't follow, so it takes them:
 * those copies are given back, to be detached for good. `shapes`: all the canvas's, deleted ones too.
 */
export function refuseTrespass(shapes: readonly StoredShape[], edits: readonly Edit[]): StoredShape[] {
  const loose = new Set<StoredShape>();
  for (const { copy, on } of trespasses(shapes, edits)) {
    const follows = copy.deletedAt === null && isComponent(shapes.find((s) => s.id === copy.copyOf));
    if (follows)
      throw new UserError(
        on === "part"
          ? "This is part of a linked copy: only its words and colours can be changed here. Change the component, or detach the copy."
          : "This is a linked copy: its size and layout come from its component. Change the component, or detach the copy.",
      );
    loose.add(copy);
  }
  return [...loose];
}

/** The changes a person's message makes to single items, to check them before anything is done: its fields aren't cleaned yet. */
export function editsOf(msg: ClientMessage): Edit[] {
  const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v) => typeof v === "object" && v !== null) : []);
  switch (msg.type) {
    case "shape.update": {
      const { type: _type, shapeId, requestId: _requestId, ...fields } = msg;
      return [{ id: shapeId, fields }];
    }
    case "frame.layout":
      return [{ id: msg.shapeId, fields: { layout: msg.layout, w: msg.w, h: msg.h } }];
    case "shape.delete":
      return [{ id: msg.shapeId, gone: true }];
    case "items.delete":
      return (Array.isArray(msg.itemIds) ? msg.itemIds : []).map((id) => ({ id, gone: true }));
    case "items.update":
      return list(msg.items).map(({ id, ...fields }) => ({ id: String(id), fields }));
    default:
      return [];
  }
}

/** Where linked copies go: `component.copy`'s copies, cleaned. */
export function cleanCopies(value: unknown): { shapeId: string; x: number; y: number }[] {
  if (!Array.isArray(value) || value.length === 0) throw new UserError("Choose at least one component to copy.");
  if (value.length > LIMITS.componentCopiesMax) throw new UserError(`At most ${LIMITS.componentCopiesMax} linked copies at once.`);
  return (value as unknown[]).map((entry) => {
    const { shapeId, x, y } = (entry ?? {}) as Record<string, unknown>;
    if (typeof shapeId !== "string") throw new UserError("Each linked copy needs a component.");
    return { shapeId, x: cleanNoteCoordinate(x), y: cleanNoteCoordinate(y) };
  });
}

/** The words and colours among some fields, cleaned. */
export const cleanOwn = (fields: Record<string, unknown>, type: Shape["type"]): ShapeFields =>
  cleanShapeFields(Object.fromEntries(OWN_FIELDS.flatMap((key) => (fields[key] === undefined ? [] : [[key, fields[key]]]))), type);

/** `component.own`'s changes, cleaned: words and colours to have, and those to take from the component again. */
export function cleanOwnChanges(
  value: unknown,
  copy: StoredShape,
  find: (id: string) => StoredShape | undefined,
): { shape: StoredShape; own: ShapeFields; follow: OwnField[] }[] {
  const list = Array.isArray(value) ? (value as unknown[]) : [];
  cleanItemIds(list.map((entry) => (entry as { id?: unknown } | null)?.id));
  return list.flatMap((entry) => {
    const { id, own, follow } = entry as { id: string; own?: Record<string, unknown>; follow?: unknown };
    const shape = find(id);
    if (!shape || shape.deletedAt !== null || linkOf([copy], id) === null) return []; // gone since: nothing to change
    if (follow !== undefined && (!Array.isArray(follow) || !follow.every((f) => OWN_FIELDS.includes(f as OwnField))))
      throw new UserError("Only words and colours can be a linked copy's own.");
    return [{ shape, own: cleanOwn(own ?? {}, shape.type), follow: (follow ?? []) as OwnField[] }];
  });
}

/** A new linked copy's item, from what it stands for: `fields` say where, and anything that's its own. */
export function newPart(from: Shape, id: string, fields: Partial<Shape>, author: string, now = new Date()): StoredShape {
  const at = now.toISOString();
  return {
    ...from,
    component: false,
    copyOf: null,
    parts: null,
    ...fields,
    id,
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}
