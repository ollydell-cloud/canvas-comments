import { randomUUID } from "node:crypto";
import {
  type FrameLayout,
  LAYOUT_ALIGNS,
  LAYOUT_DIRECTIONS,
  LAYOUT_JUSTIFIES,
  LAYOUT_LENGTHS,
  LIMITS,
  SHAPE_ALIGNS,
  SHAPE_COLOR,
  SHAPE_FONT_WEIGHTS,
  SHAPE_TYPES,
  type Shape,
  type ShapeServerField,
  type ShapeType,
} from "../shared/protocol.js";
import { mergedLayout } from "../shared/autoLayout.js";
import { NAME_FIELDS, offNames, type OwnColoursPatch, patched, shownFill } from "../shared/colours.js";
import { isColourId } from "./colours.js";
import { fromCorner, keptCurves, PATH_SIZE_MIN } from "../shared/path.js";
import { SHAPE_DEFAULTS, pathLook, retypedFields } from "../shared/shapeLook.js";
import { excerpt } from "./history.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import type { ItemRules } from "./sharedItems.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/**
 * Shapes, text boxes and frames: one item kind with a `type` (rect, ellipse, line, text, frame, path), so a new type
 * is one more value rather than a new store and message set. Rules for shape.create and
 * shape.update, like notes.ts and images.ts. See DECISIONS.md (129).
 */

/** A shape as saved: deleted ones are kept for LIMITS.trashTtlMs, for shape.restore (undo). */
export type StoredShape = Shape & { deletedAt: string | null; deletedBy: string | null };

/** What a shape.update changed, for History: its look or text, where it is, its size, or its layer. */
export type ShapeChange = "edited" | "position" | "size" | "order";

/** The fields of a shape.create or shape.update, cleaned; only the ones given. */
export type ShapeFields = Partial<Omit<Shape, ShapeServerField | "ownColours">> & { ownColours?: OwnColoursPatch };

export function cleanShapeType(value: unknown): ShapeType {
  if (!SHAPE_TYPES.includes(value as ShapeType)) throw new UserError("A shape is a rect, ellipse, line, text, frame or path.");
  return value as ShapeType;
}

/** A colour as `#rrggbb` (lower case), or null for none. */
export function cleanShapeColor(value: unknown, what: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !SHAPE_COLOR.test(value.toLowerCase())) throw new UserError(`A shape's ${what} must be a colour like #3b82f6, or none.`);
  return value.toLowerCase();
}

/** The named colour a colour comes from, by its id, or null. It needn't be there: its deletion may be undone. */
function cleanNameId(value: unknown): string | null {
  if (value !== null && !isColourId(value)) throw new UserError("A colour's name is the id of one of the canvas's colours, or none.");
  return value;
}

/** Changes to a frame's own values for named colours, by the colours' ids; null for one, or all, takes it away. */
function cleanOwnColours(value: unknown): OwnColoursPatch {
  if (value === null) return null;
  const entries = typeof value === "object" && !Array.isArray(value) ? Object.entries(value as object) : [];
  if (entries.length === 0 || entries.length > LIMITS.coloursMax) throw new UserError("Give a frame's own colours by the ids of named colours.");
  return Object.fromEntries(
    entries.map(([id, colour]) => {
      if (!isColourId(id)) throw new UserError("A frame's own colours go by the ids of named colours.");
      return [id, cleanShapeColor(colour, "own colour")];
    }),
  );
}

/** A number in [min, max], rounded to `step` (1: whole units). */
function inRange(value: unknown, min: number, max: number, what: string, step = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new UserError(`A shape's ${what} must be from ${min} to ${max}.`);
  return Math.round(Math.round(value / step) * step * 100) / 100; // 0.1 three times isn't 0.3
}

/** A path's points: a flat list of numbers, x0, y0, x1, y1, …, 2 to shapePointsMax points, and their handles, 4 for each point, if it
 * has curves, and where its other outlines start, if it has any: kept from its corner (fromCorner()). */
export function cleanShapePoints(value: unknown, handles?: unknown, others?: unknown): { points: number[]; curves: number[] | null; starts: number[] | null } {
  if (!Array.isArray(value) || value.length % 2 !== 0) throw new UserError("A path's points are a list of numbers: x0, y0, x1, y1 and so on.");
  if (value.length < 4) throw new UserError("A path needs at least 2 points.");
  if (value.length / 2 > LIMITS.shapePointsMax)
    throw new UserError(`A path can have at most ${LIMITS.shapePointsMax} points, not ${value.length / 2}: leave out some that are close together.`);
  if (!value.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= LIMITS.noteRange))
    throw new UserError("A path's points must be places on the canvas.");
  let curves: number[] | null = null;
  if (handles !== undefined && handles !== null) {
    if (!Array.isArray(handles) || handles.length !== value.length * 2) throw new UserError("A path's curves are a list of 4 numbers for each of its points.");
    if (!handles.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= LIMITS.shapeSizeMax))
      throw new UserError(`A path's curves reach at most ${LIMITS.shapeSizeMax} from their points.`);
    curves = keptCurves(handles as number[]);
  }
  let starts: number[] | null = null;
  if (others !== undefined && others !== null) {
    if (!Array.isArray(others) || !others.every(Number.isInteger))
      throw new UserError("A path's starts are the places in its points where its other outlines start.");
    // Each outline has two points or more: two can go round an area when they're curved.
    const ends = [0, ...(others as number[]), value.length / 2];
    if (ends.some((end, k) => k > 0 && end - ends[k - 1]! < 2)) throw new UserError("Each of a path's outlines needs at least 2 points, one after the other.");
    if (others.length > 0) starts = [...(others as number[])];
  }
  return { points: fromCorner(value as number[], curves, starts), curves, starts };
}

/** A width or height: a box's from 1 to shapeSizeMax; a line's from -shapeSizeMax to shapeSizeMax (it points either way). */
export function cleanShapeSize(value: unknown, type: ShapeType, what: string): number {
  // To a tenth, as places are, so shapes drawn edge to edge meet.
  const min = type === "line" ? -LIMITS.shapeSizeMax : type === "path" ? PATH_SIZE_MIN : 1;
  return inRange(value, min, LIMITS.shapeSizeMax, what, 0.1);
}

/** A shape's text: control characters removed (new lines kept), at most shapeTextMax characters. */
export function cleanShapeText(value: unknown): string {
  if (typeof value !== "string") throw new UserError("A shape's text must be text.");
  const text = value.replace(CONTROL_CHARS, "").replace(/\r\n?/g, "\n");
  if (text.length > LIMITS.shapeTextMax) throw new UserError(`A shape's text can be at most ${LIMITS.shapeTextMax} characters.`);
  return text;
}

/** A frame's auto-layout, with the defaults for what's left out, or null for none. */
export function cleanLayout(value: unknown): FrameLayout | null {
  if (value === null) return null;
  if (typeof value !== "object") throw new UserError("A frame's layout has a direction, row or column.");
  const { direction, gap, padding, align, length, justify, wrap } = mergedLayout(null, value as Partial<FrameLayout>);
  if (!LAYOUT_DIRECTIONS.includes(direction as never)) throw new UserError("A frame's layout is a row or a column.");
  if (!LAYOUT_ALIGNS.includes(align as never)) throw new UserError("A frame's layout aligns to the start, center or end, or stretches.");
  if (!LAYOUT_LENGTHS.includes(length as never)) throw new UserError("A frame's layout has a length that's fit or fixed.");
  if (!LAYOUT_JUSTIFIES.includes(justify as never)) throw new UserError("A frame's layout justifies to the start, center, end, between or stretch.");
  const given = (value as { wrap?: unknown }).wrap;
  if (given !== undefined && typeof given !== "boolean") throw new UserError("A frame's layout wraps or not: true or false.");
  const space = (v: unknown, what: string) => inRange(v, 0, LIMITS.layoutSpaceMax, `layout's ${what}`, 0.1);
  return { direction: direction!, gap: space(gap, "gap"), padding: space(padding, "padding"), align: align!, length: length!, justify: justify!, wrap: wrap! };
}

/**
 * The fields of a shape.create or shape.update, cleaned; only the ones given. `type` is the
 * shape's type after the change, for sizes (a line's may be negative).
 */
export function cleanShapeFields(msg: Record<string, unknown>, type: ShapeType): ShapeFields {
  const fields: ShapeFields = {};
  if (msg.shapeType !== undefined) fields.type = cleanShapeType(msg.shapeType);
  const kind = fields.type ?? type;
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a shape with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if (msg.w !== undefined) fields.w = cleanShapeSize(msg.w, kind, "width");
  if (msg.h !== undefined) fields.h = cleanShapeSize(msg.h, kind, "height");
  if (msg.rotation !== undefined) fields.rotation = ((inRange(msg.rotation, -360, 360, "rotation") % 360) + 360) % 360;
  if (kind === "frame" && fields.rotation) throw new UserError("A frame can't be turned.");
  if (msg.layout !== undefined) {
    fields.layout = cleanLayout(msg.layout);
    if (fields.layout && kind !== "frame") throw new UserError("Only a frame has a layout.");
  }
  if (msg.points !== undefined && msg.points !== null) {
    if (kind !== "path") throw new UserError("Only a path has points.");
    // Curves belong to their points: new points without any are joined by straight sides.
    Object.assign(fields, cleanShapePoints(msg.points, msg.curves, msg.starts));
  } else if ((msg.curves ?? msg.starts ?? null) !== null) throw new UserError("Give a path's curves and starts with its points.");
  if (msg.closed !== undefined) {
    if (typeof msg.closed !== "boolean") throw new UserError("A path is closed or not: true or false.");
    if (msg.closed && kind !== "path") throw new UserError("Only a path is closed.");
    fields.closed = msg.closed;
  }
  if (msg.scales !== undefined) {
    if (typeof msg.scales !== "boolean") throw new UserError("A frame resizes what's in it or not: true or false.");
    if (msg.scales && kind !== "frame") throw new UserError("Only a frame resizes what's in it.");
    fields.scales = msg.scales;
  }
  if (msg.clips !== undefined) {
    if (typeof msg.clips !== "boolean") throw new UserError("A frame cuts off what sticks out or not: true or false.");
    if (msg.clips && kind !== "frame") throw new UserError("Only a frame cuts off what sticks out of it.");
    fields.clips = msg.clips;
  }
  if (msg.fill !== undefined) fields.fill = cleanShapeColor(msg.fill, "fill");
  if (msg.fillOpacity !== undefined) {
    // Rounded first: 0.05 may come as a hair less.
    fields.fillOpacity = Math.round(inRange(msg.fillOpacity, kind === "frame" ? 0 : LIMITS.shapeOpacityMin, 1, "fill's opacity", 0.01) * 100) / 100;
  }
  if (msg.fade !== undefined) fields.fade = cleanShapeColor(msg.fade, "fade");
  if (msg.fadeOpacity !== undefined) fields.fadeOpacity = inRange(msg.fadeOpacity, 0, 1, "fade's opacity", 0.01);
  if (msg.fadeAngle !== undefined) fields.fadeAngle = ((inRange(msg.fadeAngle, -360, 360, "fade's angle", 0.1) % 360) + 360) % 360;
  for (const key of ["fadeFrom", "fadeTo"] as const)
    if (msg[key] !== undefined) fields[key] = inRange(msg[key], -LIMITS.fadeReachMax, LIMITS.fadeReachMax, "fade's start and end", 0.1);
  if (msg.stroke !== undefined) fields.stroke = cleanShapeColor(msg.stroke, "stroke");
  if (msg.strokeWidth !== undefined) {
    // To a tenth: a drawing's lines, made smaller or larger, are any width.
    fields.strokeWidth = inRange(msg.strokeWidth, 0, LIMITS.shapeStrokeMax, "stroke width", 0.1);
  }
  if (msg.radius !== undefined) fields.radius = inRange(msg.radius, 0, LIMITS.shapeRadiusMax, "corner radius", 0.1);
  if (msg.text !== undefined) fields.text = cleanShapeText(msg.text);
  if (msg.fontSize !== undefined) fields.fontSize = inRange(msg.fontSize, LIMITS.shapeFontMin, LIMITS.shapeFontMax, "font size", 0.1);
  if (msg.fontWeight !== undefined) {
    if (!SHAPE_FONT_WEIGHTS.includes(msg.fontWeight as never)) throw new UserError("A shape's font weight is 400, 600 or 700.");
    fields.fontWeight = msg.fontWeight as Shape["fontWeight"];
  }
  if (msg.align !== undefined) {
    if (!SHAPE_ALIGNS.includes(msg.align as never)) throw new UserError("A shape's text is aligned left, center or right.");
    fields.align = msg.align as Shape["align"];
  }
  if (msg.textColor !== undefined) fields.textColor = cleanShapeColor(msg.textColor, "text colour");
  for (const key of NAME_FIELDS) if (msg[key] !== undefined) fields[key] = cleanNameId(msg[key]);
  if (msg.ownColours !== undefined) {
    fields.ownColours = cleanOwnColours(msg.ownColours);
    if (fields.ownColours && kind !== "frame") throw new UserError("Only a frame has colours of its own.");
  }
  return fields;
}

const ONLY_CLOSED = "A shape with holes or several outlines has to stay closed.";

/** A new shape of `type` at (x, y), w by h, with the type's defaults for anything not given. */
export function createShape(canvasId: string, author: string, type: ShapeType, fields: ShapeFields, now = new Date()): StoredShape {
  const { x, y, w, h } = fields;
  if (x === undefined || y === undefined || w === undefined || h === undefined) throw new UserError("A new shape needs a place and a size.");
  if (type === "path" && !fields.points) throw new UserError("A path needs its points.");
  if (fields.starts && !fields.closed) throw new UserError(ONLY_CLOSED);
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    ...(type === "path" ? pathLook(fields.closed ?? false) : SHAPE_DEFAULTS[type]),
    fillName: null,
    fadeName: null,
    strokeName: null,
    textColorName: null,
    layout: null,
    scales: false,
    clips: false,
    ownSizes: null,
    component: false,
    copyOf: null,
    parts: null,
    points: null,
    curves: null,
    starts: null,
    closed: false,
    ...fields,
    ownColours: patched(null, fields.ownColours ?? null),
    type,
    x,
    y,
    w,
    h,
    z: Date.parse(at), // the server puts a new shape on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  } as StoredShape;
}

const LOOK = [
  "type",
  "rotation",
  "fill",
  "fillOpacity",
  "fade",
  "fadeOpacity",
  "fadeAngle",
  "fadeFrom",
  "fadeTo",
  "stroke",
  "strokeWidth",
  "radius",
  "text",
  "fontSize",
  "fontWeight",
  "align",
  "textColor",
  "closed",
  "scales",
  "clips",
  ...NAME_FIELDS,
] as const;

/** Applies a shape.update's fields, and says what changed. A box's size must stay positive if its type changes. */
export function updateShape(shape: StoredShape, given: ShapeFields, author: string, now = new Date()): ShapeChange[] {
  const fields = offNames(shape, given);
  if (fields.type !== undefined && fields.type !== shape.type && (fields.type === "frame" || shape.type === "frame")) {
    throw new UserError(shape.type === "frame" ? "A frame can't become another shape." : "A shape can't become a frame: add a frame round it instead.");
  }
  if (fields.type !== undefined && fields.type !== shape.type && (fields.type === "path" || shape.type === "path")) {
    throw new UserError(shape.type === "path" ? "A path can't become another shape." : "A shape can't become a path: add a new one.");
  }
  if ((fields.points ? fields.starts : shape.starts) && !(fields.closed ?? shape.closed)) throw new UserError(ONLY_CLOSED);
  const changes: ShapeChange[] = [];
  let edited = false;
  for (const key of LOOK) {
    if (fields[key] !== undefined && fields[key] !== shape[key]) {
      (shape as unknown as Record<string, unknown>)[key] = fields[key];
      edited = true;
    }
  }
  if (fields.layout !== undefined && JSON.stringify(fields.layout) !== JSON.stringify(shape.layout)) {
    shape.layout = fields.layout;
    edited = true;
  }
  const ownColours = fields.ownColours === undefined ? shape.ownColours : patched(shape.ownColours, fields.ownColours);
  if (JSON.stringify(ownColours) !== JSON.stringify(shape.ownColours)) {
    // Those of names that have been deleted are kept, for bringing them back, so there may be more than there are names.
    if (Object.keys(ownColours ?? {}).length > 2 * LIMITS.coloursMax) throw new UserError("That's too many colours for one frame.");
    shape.ownColours = ownColours;
    edited = true;
  }
  // Redrawn: its box follows its points, which is one change, not a move and a new size too.
  const redrawn =
    fields.points !== undefined && JSON.stringify([fields.points, fields.curves, fields.starts]) !== JSON.stringify([shape.points, shape.curves, shape.starts]);
  if (redrawn) {
    shape.points = fields.points!;
    shape.curves = fields.curves!;
    shape.starts = fields.starts!;
    edited = true;
  }
  if (edited) changes.push("edited");
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== shape.x || fields.y !== shape.y)) {
    shape.x = fields.x;
    shape.y = fields.y;
    if (!redrawn) changes.push("position");
  }
  const w = fields.w ?? shape.w;
  const h = fields.h ?? shape.h;
  if (w !== shape.w || h !== shape.h) {
    shape.w = w;
    shape.h = h;
    if (!redrawn) changes.push("size");
  }
  if (shape.type !== "line" && shape.type !== "path" && (shape.w < 1 || shape.h < 1)) {
    // A line turned into a box: its size made positive, keeping where it covers.
    if (shape.w < 0) shape.x += shape.w;
    if (shape.h < 0) shape.y += shape.h;
    shape.w = Math.max(1, Math.abs(shape.w));
    shape.h = Math.max(1, Math.abs(shape.h));
  }
  if (fields.z !== undefined && fields.z !== shape.z) {
    shape.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    shape.updatedBy = author;
    shape.updatedAt = now.toISOString();
  }
  return changes;
}

/** What History calls a shape: its text's first words, or its type. */
export function shapeSubject(shape: Pick<Shape, "type" | "text" | "closed">): string {
  const text = shape.text.replace(/\s+/g, " ").trim();
  if (text) return text;
  if (shape.type === "path") return shape.closed ? "Freeform shape" : "Freeform line";
  return { rect: "Rectangle", ellipse: "Ellipse", line: "Line", text: "Text", frame: "Frame" }[shape.type];
}

/** The box a shape covers, with positive width and height (a line's may point either way). */
export function shapeBox(shape: Pick<Shape, "x" | "y" | "w" | "h">): { x: number; y: number; w: number; h: number } {
  return { x: Math.min(shape.x, shape.x + shape.w), y: Math.min(shape.y, shape.y + shape.h), w: Math.abs(shape.w), h: Math.abs(shape.h) };
}

/** A shape as clients see it: without the deleted fields. */
export function publicShape({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...shape }: StoredShape): Shape {
  return shape;
}

/** What's particular to shapes, text boxes and frames when one is changed, deleted or brought back (sharedItems.ts). */
export const SHAPE_RULES: ItemRules<StoredShape, ShapeChange> = {
  kind: "shape",
  name: "shape",
  plural: "shapes",
  max: LIMITS.shapesMax,
  update: (shape, fields, author) => updateShape(shape, cleanShapeFields(fields, shape.type), author),
  fromAssistant: (shape, { x, y, w, h, z, text, style, ownColours, points, curves, starts, closed, layout }) => {
    // Replaced by another type, it takes what it needs to be seen (a line's box, a fill), under what's given.
    const needed = retypedFields(shape, cleanShapeType(style?.shapeType ?? shape.type));
    const given = {
      ...(style && shownFill(shape, style)),
      ownColours,
      x,
      y,
      w,
      h,
      z,
      text,
      points,
      curves,
      starts,
      closed,
      layout: layout && mergedLayout(shape.layout, layout),
    };
    return { ...needed, ...Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) };
  },
  toPublic: publicShape,
  subject: (shape) => excerpt(shapeSubject(shape)),
  history: { edited: "shape.edited", position: "shape.moved", size: "shape.resized", order: null },
  folds: ["shape.edited"], // text is saved as it's typed, and colours are tried out
  commentsMove: (before, shape) => {
    // On a freeform shape that's redrawn they stay, as the points that didn't move do.
    if (shape.points !== before.points) return { dx: 0, dy: 0 };
    // As another type it keeps its middle, not its x and y: a line's are where it was drawn from, a box's its top left corner.
    const part = shape.type === before.type ? 0 : 0.5;
    return { dx: shape.x + shape.w * part - (before.x + before.w * part), dy: shape.y + shape.h * part - (before.y + before.h * part) };
  },
};
