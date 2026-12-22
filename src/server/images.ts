import { randomUUID } from "node:crypto";
import { type CanvasImage, IMAGE_FILE, type ImageFileType, LIMITS } from "../shared/protocol.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import { type ItemRules, pairedSize } from "./sharedItems.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/** A picture as saved: deleted ones are kept for LIMITS.trashTtlMs, for image.restore (undo). */
export type StoredImage = CanvasImage & { deletedAt: string | null; deletedBy: string | null };

/** What an image.update changed, for History. */
export type ImageChange = "position" | "size" | "order";

/**
 * What kind of image file `data` is, from its first bytes (never its name or the type a browser
 * says): PNG, JPEG, GIF or WebP, else null. SVG is refused: it can carry scripts.
 */
export function imageFileType(data: Uint8Array): ImageFileType | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...data.subarray(from, to));
  if (data.length >= 8 && data[0] === 0x89 && ascii(1, 4) === "PNG" && data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a)
    return "png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpeg";
  if (data.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) return "gif";
  if (data.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

/** An uploaded file's name (IMAGE_FILE: its SHA-256 and type), as image.create gives it. */
export function cleanImageFile(value: unknown): string {
  if (typeof value !== "string" || !IMAGE_FILE.test(value)) throw new UserError("That isn't an uploaded picture.");
  return value;
}

/** A picture's name: its file's name, control characters removed, whitespace collapsed, cut to LIMITS.imageNameMax; "Picture" when empty. */
export function cleanImageName(value: unknown): string {
  if (typeof value !== "string") throw new UserError("A picture's name must be text.");
  const name = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim().slice(0, LIMITS.imageNameMax).trim();
  return name || "Picture";
}

/** A width or height: a finite number from LIMITS.imageSizeMin to imageSizeMax, rounded to a whole unit. */
export function cleanImageSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.imageSizeMin || value > LIMITS.imageSizeMax) {
    throw new UserError(`A picture's size must be from ${LIMITS.imageSizeMin} to ${LIMITS.imageSizeMax}.`);
  }
  return Math.round(value);
}

/** The fields of an image.create or image.update, cleaned; only the ones given. */
export interface ImageFields {
  file?: string;
  name?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
}

export function cleanImageFields(msg: { file?: unknown; name?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown; z?: unknown }): ImageFields {
  const fields: ImageFields = {};
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if (msg.file !== undefined) fields.file = cleanImageFile(msg.file);
  if (msg.name !== undefined) fields.name = cleanImageName(msg.name);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a picture with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if ((msg.w === undefined) !== (msg.h === undefined)) throw new UserError("Size a picture with both w and h.");
  if (msg.w !== undefined) {
    fields.w = cleanImageSize(msg.w);
    fields.h = cleanImageSize(msg.h);
  }
  return fields;
}

export function createImage(canvasId: string, author: string, fields: ImageFields, now = new Date()): StoredImage {
  const { x, y, w, h, file } = fields;
  if (x === undefined || y === undefined || w === undefined || h === undefined || file === undefined) {
    throw new UserError("A new picture needs a place, a size and an uploaded file.");
  }
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x,
    y,
    w,
    h,
    file,
    name: fields.name ?? "Picture",
    z: Date.parse(at), // the server puts a new picture on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/** Applies a move, resize or new layer to the picture (its file and name don't change), and says what changed. */
export function updateImage(image: StoredImage, fields: ImageFields, author: string, now = new Date()): ImageChange[] {
  if (fields.file !== undefined || fields.name !== undefined) throw new UserError("A picture's file can't be changed: add another.");
  const changes: ImageChange[] = [];
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== image.x || fields.y !== image.y)) {
    image.x = fields.x;
    image.y = fields.y;
    changes.push("position");
  }
  if (fields.w !== undefined && fields.h !== undefined && (fields.w !== image.w || fields.h !== image.h)) {
    image.w = fields.w;
    image.h = fields.h;
    changes.push("size");
  }
  if (fields.z !== undefined && fields.z !== image.z) {
    image.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    image.updatedBy = author;
    image.updatedAt = now.toISOString();
  }
  return changes;
}

/** A picture as clients see it: without the deleted fields. */
export function publicImage({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...image }: StoredImage): CanvasImage {
  return image;
}

/** What's particular to pictures when one is changed, deleted or brought back (sharedItems.ts). */
export const IMAGE_RULES: ItemRules<StoredImage, ImageChange> = {
  kind: "image",
  name: "picture",
  plural: "pictures",
  max: LIMITS.imagesMax,
  // Its file and name don't change: they're left out, not refused.
  update: (image, { x, y, w, h, z }, author) => updateImage(image, cleanImageFields({ x, y, w, h, z }), author),
  // Given only a width or a height, it keeps its shape.
  fromAssistant: (image, { x, y, w, h, z }) => ({ x, y, z, ...pairedSize(image, w, h, true) }),
  toPublic: publicImage,
  subject: (image) => image.name,
  history: { position: "image.moved", size: "image.resized", order: null },
};
