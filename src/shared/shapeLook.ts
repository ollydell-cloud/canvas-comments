import { FILL_DEFAULTS, type FillPart } from "./fade.js";
import type { Shape, ShapeFieldsInput, ShapeType } from "./protocol.js";

/**
 * How each type of shape looks to begin with, and what else changes when one is replaced by another
 * type (a line by a rectangle), so the result can always be seen. Shared by the server (shapes.ts,
 * and the item tools in index.ts) and the client (the type buttons in the toolbar).
 */

/** What each type looks like when nothing else is said: the defaults for shape.create. */
export const SHAPE_DEFAULTS: Record<
  ShapeType,
  Omit<ShapeFieldsInput, "type" | "x" | "y" | "w" | "h" | "z" | "layout" | "points" | "curves" | "starts" | "closed"> & Pick<Shape, FillPart>
> = {
  rect: {
    fill: "#dbeafe",
    ...FILL_DEFAULTS,
    stroke: "#3b82f6",
    strokeWidth: 2,
    radius: 8,
    text: "",
    fontSize: 20,
    fontWeight: 400,
    align: "center",
    textColor: "#1d1d1f",
    rotation: 0,
  },
  ellipse: {
    fill: "#dcfce7",
    ...FILL_DEFAULTS,
    stroke: "#22c55e",
    strokeWidth: 2,
    radius: 0,
    text: "",
    fontSize: 20,
    fontWeight: 400,
    align: "center",
    textColor: "#1d1d1f",
    rotation: 0,
  },
  line: {
    fill: null,
    ...FILL_DEFAULTS,
    stroke: null,
    strokeWidth: 3,
    radius: 0,
    text: "",
    fontSize: 20,
    fontWeight: 400,
    align: "center",
    textColor: null,
    rotation: 0,
  },
  text: {
    fill: null,
    ...FILL_DEFAULTS,
    stroke: null,
    strokeWidth: 0,
    radius: 0,
    text: "Text",
    fontSize: 24,
    fontWeight: 400,
    align: "left",
    textColor: null,
    rotation: 0,
  },
  /** An open one; a closed one looks like a rectangle (pathLook()). */
  path: {
    fill: null,
    ...FILL_DEFAULTS,
    stroke: null,
    strokeWidth: 3,
    radius: 0,
    text: "",
    fontSize: 20,
    fontWeight: 400,
    align: "center",
    textColor: null,
    rotation: 0,
  },
  frame: {
    fill: null,
    ...FILL_DEFAULTS,
    stroke: null,
    strokeWidth: 0,
    radius: 8,
    text: "",
    fontSize: 16,
    fontWeight: 600,
    align: "left",
    textColor: null,
    rotation: 0,
  },
};

/** What a new path looks like when nothing else is said: a line, or closed, a filled shape. */
export const pathLook = (closed: boolean) => {
  const { fill, stroke, strokeWidth } = SHAPE_DEFAULTS.rect;
  return closed ? { ...SHAPE_DEFAULTS.path, fill, stroke, strokeWidth } : SHAPE_DEFAULTS.path;
};

/**
 * What changes when a path is closed or opened: a shape that was a line gets a fill, and a line that was a shape keeps an
 * outline to be seen by.
 */
export function closedFields(shape: Pick<Shape, "fill" | "stroke" | "strokeWidth">, closed: boolean): Partial<Pick<Shape, "closed" | "fill" | "strokeWidth">> {
  if (closed) return { closed, ...(shape.fill === null && { fill: SHAPE_DEFAULTS.rect.fill }) };
  return { closed, ...(shape.strokeWidth === 0 && { strokeWidth: SHAPE_DEFAULTS.path.strokeWidth }) };
}

/** A new frame's size, in world units. */
export const FRAME_DEFAULT_SIZE = { w: 800, h: 600 };

/** The smallest side of a box that replaces a line, in world units: a level line has no height of its own. */
export const RETYPED_MIN_SIZE = 40;

/** What replacing a shape's type can change besides the type. */
export type RetypedFields = Partial<Pick<Shape, "x" | "y" | "w" | "h" | "fill" | "stroke" | "strokeWidth" | "text" | "textColor" | "rotation">>;

/**
 * What else changes when `shape` becomes a `type`: only what it needs to be seen, the rest of its
 * look is kept. A line replaced by a box covers the same place, at least RETYPED_MIN_SIZE each way;
 * a box with neither fill nor outline takes the type's own; a line gets a thickness,
 * and a turned box's turn goes into its ends, which are dragged on their own; an empty text
 * box with nothing drawn gets a word. Empty when the type stays.
 */
export function retypedFields(shape: Shape, type: ShapeType): RetypedFields {
  if (type === shape.type) return {};
  const out: RetypedFields = {};
  const outlined = shape.stroke !== null && shape.strokeWidth > 0;
  if (shape.type === "line") {
    const w = Math.max(RETYPED_MIN_SIZE, Math.abs(shape.w));
    const h = Math.max(RETYPED_MIN_SIZE, Math.abs(shape.h));
    out.x = shape.x + shape.w / 2 - w / 2;
    out.y = shape.y + shape.h / 2 - h / 2;
    out.w = w;
    out.h = h;
  }
  if (type === "line") {
    if (shape.strokeWidth === 0) out.strokeWidth = SHAPE_DEFAULTS.line.strokeWidth;
    if (shape.rotation !== 0) {
      const angle = (shape.rotation * Math.PI) / 180;
      const w = Math.round(shape.w * Math.cos(angle) - shape.h * Math.sin(angle));
      const h = Math.round(shape.w * Math.sin(angle) + shape.h * Math.cos(angle));
      out.x = shape.x + shape.w / 2 - w / 2;
      out.y = shape.y + shape.h / 2 - h / 2;
      out.w = w;
      out.h = h;
      out.rotation = 0;
    }
    return out;
  }
  if (type === "text") {
    if (!shape.text.trim() && shape.fill === null && !outlined) out.text = SHAPE_DEFAULTS.text.text;
    return out;
  }
  if (shape.fill === null && !outlined) {
    const look = SHAPE_DEFAULTS[type];
    out.fill = look.fill;
    out.stroke = look.stroke;
    out.strokeWidth = look.strokeWidth;
    // The theme's text colour is light on a dark canvas, and this fill is always pale.
    if (shape.textColor === null) out.textColor = look.textColor;
  }
  return out;
}
