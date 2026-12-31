import { type Edit, type Kind, linkOf, ownFieldsOf, trespasses, widthRefusal, withNames } from "../shared/components.js";
import { offNames } from "../shared/colours.js";
import { type AddedItem, type ClientMessage, LIMITS, type OwnField, type Shape } from "../shared/protocol.js";
import { cleanChecklistFields } from "./checklists.js";
import { cleanDiagramFields } from "./diagrams.js";
import { cleanItemIds } from "./items.js";
import { cleanNoteCoordinate, cleanNoteFields } from "./notes.js";
import { cleanShapeFields, type StoredShape } from "./shapes.js";
import { cleanStrokeFields } from "./strokes.js";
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
export function refuseTrespass(shapes: readonly StoredShape[], edits: readonly Edit[], find: (id: string) => AddedItem | undefined): StoredShape[] {
  const loose = new Set<StoredShape>();
  for (const { copy, on } of trespasses(shapes, edits, find)) {
    const component = shapes.find((s) => s.id === copy.copyOf);
    if (copy.deletedAt !== null || !isComponent(component)) {
      loose.add(copy);
      continue;
    }
    if (on === "width") {
      const refusal = widthRefusal(component);
      if (refusal) throw new UserError(refusal);
      continue;
    }
    throw new UserError(
      on === "part"
        ? "This is part of a linked copy: only its words and colours can be changed here. Change the component, or detach the copy."
        : "This is a linked copy: its size and layout come from its component. Change the component, or detach the copy.",
    );
  }
  return [...loose];
}

const ONE = /^(note|checklist|diagram|shape|image|video|widget|model|stroke)\.(update|delete)$/;

/** The changes a person's message makes to single items, to check them before anything is done: its fields aren't cleaned yet. */
export function editsOf(msg: ClientMessage): Edit[] {
  const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
  const [, kind, action] = ONE.exec(msg.type) ?? [];
  if (kind) {
    const { type: _type, requestId: _requestId, [`${kind}Id`]: id, ...fields } = msg as unknown as Record<string, unknown>;
    return [{ id: String(id), ...(action === "delete" ? { gone: true } : { fields }) }];
  }
  switch (msg.type) {
    case "frame.layout":
      return [{ id: msg.shapeId, fields: { layout: msg.layout, w: msg.w, h: msg.h } }];
    case "items.delete":
      return ids(msg.itemIds).map((id) => ({ id, gone: true }));
    case "items.update":
    case "frame.scale":
      return (Array.isArray(msg.items) ? msg.items : []).flatMap((change) => {
        if (!change) return [];
        const { id, ...fields } = change;
        return [{ id: String(id), fields }];
      });
    case "model.extract":
      return [{ id: msg.modelId, gone: true }];
    case "strokes.swap":
    case "models.swap":
      return ids(msg.remove).map((id) => ({ id, gone: true }));
    default:
      return [];
  }
}

/** The ids of the items a person's message brings back. */
export function restoredBy(msg: ClientMessage): string[] {
  if (msg.type === "items.restore") return Array.isArray(msg.itemIds) ? msg.itemIds.filter((id) => typeof id === "string") : [];
  if (msg.type === "strokes.swap" || msg.type === "models.swap") return Array.isArray(msg.restore) ? msg.restore : [];
  const [, kind] = /^(note|checklist|diagram|shape|image|video|widget|model|stroke)\.restore$/.exec(msg.type) ?? [];
  const id = kind && (msg as unknown as Record<string, unknown>)[`${kind}Id`];
  return typeof id === "string" ? [id] : [];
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

/** Each kind's rules for the words and colours a copy's item can have of its own. */
const CLEAN: Record<Kind, (fields: Record<string, unknown>, item: AddedItem["item"]) => object> = {
  shape: (fields, item) => cleanShapeFields(fields, (item as Shape).type),
  note: (fields) => cleanNoteFields(fields),
  checklist: (fields) => cleanChecklistFields(fields),
  diagram: (fields) => cleanDiagramFields(fields),
  stroke: (fields) => cleanStrokeFields(fields),
  image: () => ({}),
  video: () => ({}),
  widget: () => ({}),
  model: () => ({}),
};

/** Refuses fields an item can't have of its own. */
function refuseOthers({ kind }: AddedItem, isFrame: boolean, fields: readonly string[]): void {
  const allowed: readonly string[] = withNames(ownFieldsOf(kind, isFrame));
  if (fields.some((key) => !allowed.includes(key))) throw new UserError("Only words and colours can be a linked copy's own.");
}

/** Words and colours for an item of a new linked copy, checked. */
export function cleanOwn(item: AddedItem, isFrame: boolean, fields: Record<string, unknown>): object {
  const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  refuseOthers(item, isFrame, Object.keys(given));
  return offNames(item.item as Partial<Shape>, CLEAN[item.kind](given, item.item));
}

/** `component.own`'s changes, checked but for the values, which the items' own rules clean. Items gone since are left out. */
export function cleanOwnChanges(
  value: unknown,
  copy: StoredShape,
  find: (id: string) => { item: AddedItem; deleted: boolean } | undefined,
): { item: AddedItem; own: Record<string, unknown>; follow: OwnField[] }[] {
  const list = Array.isArray(value) ? (value as unknown[]) : [];
  cleanItemIds(list.map((entry) => (entry as { id?: unknown } | null)?.id));
  return list.flatMap((entry) => {
    const { id, own = {}, follow = [] } = entry as { id: string; own?: Record<string, unknown>; follow?: unknown };
    const found = find(id);
    if (!found || found.deleted || linkOf([copy], id) === null) return [];
    if (typeof own !== "object" || own === null || !Array.isArray(follow)) throw new UserError("Only words and colours can be a linked copy's own.");
    refuseOthers(found.item, id === copy.id, [...Object.keys(own), ...(follow as string[])]);
    return [{ item: found.item, own, follow: follow as OwnField[] }];
  });
}

/** A new linked copy's item, from what it stands for: `fields` say where, and anything that's its own. */
export function newPart(from: AddedItem, id: string, fields: object, author: string, now = new Date()): AddedItem {
  const at = now.toISOString();
  const who = { id, createdBy: author, createdAt: at, updatedBy: author, updatedAt: at, deletedAt: null, deletedBy: null };
  const alone = from.kind === "shape" ? { component: false, copyOf: null, parts: null } : from.kind === "model" ? { job: null } : {};
  return structuredClone({ kind: from.kind, item: { ...from.item, ...alone, ...fields, ...who } }) as AddedItem;
}
