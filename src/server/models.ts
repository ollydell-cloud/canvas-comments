import { randomUUID } from "node:crypto";
import { type CanvasModel, LIMITS, MODEL_DEFAULT_SIZE } from "../shared/protocol.js";
import { DEFAULT_SHAPE, FINISHES, type Finish, type ModelShape, SHAPE_LIMITS, modelAsset } from "../shared/modelLibrary.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import { UserError } from "./threads.js";

/** A 3D model as saved: deleted ones are kept for LIMITS.trashTtlMs, for model.restore (undo). */
export type StoredModel = CanvasModel & { deletedAt: string | null; deletedBy: string | null };

/** What a model.update changed, for History: its library shape, colour or finish ("look"), reshaping, place, size or layer. */
export type ModelChange = "look" | "shape" | "position" | "size" | "order";

/** The fields of a model.create or model.update, cleaned; only the ones given. */
export interface ModelFields {
  assetId?: string;
  color?: string;
  finish?: Finish;
  shape?: ModelShape;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
}

export function cleanAssetId(value: unknown): string {
  if (typeof value !== "string" || !modelAsset(value)) throw new UserError("There's no such model in the library.");
  return value;
}

/** A colour as "#rrggbb", lower case. */
export function cleanModelColor(value: unknown): string {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new UserError("A model's colour must be like #3366ff.");
  return value.toLowerCase();
}

export function cleanFinish(value: unknown): Finish {
  if (!FINISHES.includes(value as Finish)) throw new UserError(`A model's finish must be one of ${FINISHES.join(", ")}.`);
  return value as Finish;
}

/** A whole shape: every reshaping, each a finite number within SHAPE_LIMITS, rounded to 1/1000 (twist to whole degrees). */
export function cleanShape(value: unknown): ModelShape {
  if (typeof value !== "object" || value === null) throw new UserError("A model's shape must give every reshaping.");
  const given = value as Record<string, unknown>;
  const shape = { ...DEFAULT_SHAPE };
  for (const key of Object.keys(DEFAULT_SHAPE) as (keyof ModelShape)[]) {
    const n = given[key];
    const { min, max } = SHAPE_LIMITS[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new UserError(`A model's ${key} must be from ${min} to ${max}.`);
    shape[key] = key === "twist" ? Math.round(n) : Math.round(n * 1000) / 1000;
  }
  return shape;
}

/** A width or height: a finite number from LIMITS.modelSizeMin to modelSizeMax, rounded to a whole unit. */
export function cleanModelSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.modelSizeMin || value > LIMITS.modelSizeMax) {
    throw new UserError(`A model's size must be from ${LIMITS.modelSizeMin} to ${LIMITS.modelSizeMax}.`);
  }
  return Math.round(value);
}

export function cleanModelFields(msg: {
  assetId?: unknown;
  color?: unknown;
  finish?: unknown;
  shape?: unknown;
  x?: unknown;
  y?: unknown;
  w?: unknown;
  h?: unknown;
  z?: unknown;
}): ModelFields {
  const fields: ModelFields = {};
  if (msg.assetId !== undefined) fields.assetId = cleanAssetId(msg.assetId);
  if (msg.color !== undefined) fields.color = cleanModelColor(msg.color);
  if (msg.finish !== undefined) fields.finish = cleanFinish(msg.finish);
  if (msg.shape !== undefined) fields.shape = cleanShape(msg.shape);
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a model with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if ((msg.w === undefined) !== (msg.h === undefined)) throw new UserError("Size a model with both w and h.");
  if (msg.w !== undefined) {
    fields.w = cleanModelSize(msg.w);
    fields.h = cleanModelSize(msg.h);
  }
  return fields;
}

export function createModel(canvasId: string, author: string, fields: ModelFields, now = new Date()): StoredModel {
  if (fields.x === undefined || fields.y === undefined || fields.assetId === undefined)
    throw new UserError("A new model needs a place and a shape from the library.");
  const asset = modelAsset(fields.assetId)!;
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x: fields.x,
    y: fields.y,
    w: fields.w ?? MODEL_DEFAULT_SIZE,
    h: fields.h ?? MODEL_DEFAULT_SIZE,
    assetId: fields.assetId,
    color: fields.color ?? asset.color,
    finish: fields.finish ?? asset.finish,
    shape: fields.shape ?? { ...DEFAULT_SHAPE },
    z: Date.parse(at), // the server puts a new model on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

const sameShape = (a: ModelShape, b: ModelShape) => (Object.keys(DEFAULT_SHAPE) as (keyof ModelShape)[]).every((k) => a[k] === b[k]);

/** Applies `fields` to the model, and says what changed (nothing if they were already so). */
export function updateModel(model: StoredModel, fields: ModelFields, author: string, now = new Date()): ModelChange[] {
  const changes: ModelChange[] = [];
  if (
    (fields.assetId !== undefined && fields.assetId !== model.assetId) ||
    (fields.color !== undefined && fields.color !== model.color) ||
    (fields.finish !== undefined && fields.finish !== model.finish)
  ) {
    model.assetId = fields.assetId ?? model.assetId;
    model.color = fields.color ?? model.color;
    model.finish = fields.finish ?? model.finish;
    changes.push("look");
  }
  if (fields.shape !== undefined && !sameShape(fields.shape, model.shape)) {
    model.shape = { ...fields.shape };
    changes.push("shape");
  }
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== model.x || fields.y !== model.y)) {
    model.x = fields.x;
    model.y = fields.y;
    changes.push("position");
  }
  if (fields.w !== undefined && fields.h !== undefined && (fields.w !== model.w || fields.h !== model.h)) {
    model.w = fields.w;
    model.h = fields.h;
    changes.push("size");
  }
  if (fields.z !== undefined && fields.z !== model.z) {
    model.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    model.updatedBy = author;
    model.updatedAt = now.toISOString();
  }
  return changes;
}

/** A model saved by an older version: any field it lacks gets its default; true if one did. */
export function upgradeModel(model: StoredModel): boolean {
  let changed = false;
  const shape = (model.shape ?? {}) as Partial<ModelShape>;
  for (const key of Object.keys(DEFAULT_SHAPE) as (keyof ModelShape)[]) {
    if (typeof shape[key] !== "number") {
      shape[key] = DEFAULT_SHAPE[key];
      changed = true;
    }
  }
  model.shape = shape as ModelShape;
  if (!FINISHES.includes(model.finish)) {
    model.finish = modelAsset(model.assetId)?.finish ?? "glossy";
    changed = true;
  }
  return changed;
}

/** A model as clients see it: without the deleted fields. */
export function publicModel({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...model }: StoredModel): CanvasModel {
  return model;
}

/** A model's name in the library, for History ("Torus knot"). */
export const modelSubject = (model: { assetId: string }) => modelAsset(model.assetId)?.name ?? "3D model";
