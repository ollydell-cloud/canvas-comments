import { randomUUID } from "node:crypto";
import { type CanvasModel, LIMITS, MODEL_DEFAULT_SIZE } from "../shared/protocol.js";
import {
  DEFAULT_ORIENTATION,
  DEFAULT_SHAPE,
  PENDING_ASSET,
  EXPLODE_LIMITS,
  FINISHES,
  type Finish,
  type ModelOrientation,
  type ModelShape,
  ORIENTATION_LIMITS,
  SHAPE_LIMITS,
  materialsFor,
  modelAsset,
  modelMaterial,
  modelName,
  modelPart,
  sameMaterials,
} from "../shared/modelLibrary.js";
import type { ModelLook } from "./mcp.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import { type ItemRules, pairedSize } from "./sharedItems.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/** A 3D model as saved: deleted ones are kept for LIMITS.trashTtlMs, for model.restore (undo). */
export type StoredModel = CanvasModel & {
  deletedAt: string | null;
  deletedBy: string | null;
  /** The service's task while a model made to order is being made, to pick it up again after a restart (modelJobs.ts); never sent to clients. */
  job: { taskId: string; accountId: string; startedAt: string } | null;
};

/** What a model.update changed, for History: its library shape, colour, finish, materials or wireframe ("look"), reshaping or explosion ("shape"), orientation, place, size or layer. */
export type ModelChange = "look" | "shape" | "orientation" | "position" | "size" | "order";

/** The fields of a model.create or model.update, cleaned; only the ones given. */
export interface ModelFields {
  assetId?: string;
  color?: string;
  finish?: Finish;
  /** Part id to material id: checked against the model's parts when it's applied (materialsFor()). */
  materials?: Record<string, string>;
  wireframe?: boolean;
  explode?: number;
  shape?: ModelShape;
  orientation?: ModelOrientation;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
  /** Only this part of the library model (a pasted extracted part, or undoing its replacement), or null for the whole; checked against the model's parts when it's applied (checkPart()). */
  part?: string | null;
  /** Only this piece of that part, or null for the whole part; checked against the part's pieces when it's applied. */
  piece?: number | null;
  /** The name of one made to order or uploaded: given when it's created, or with the `assetId` that takes another's place. */
  name?: string | null;
}

/** The name of a model made to order or uploaded: control characters removed, whitespace collapsed, cut to LIMITS.modelNameMax; null when empty. */
export function cleanModelName(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new UserError("A model's name must be text.");
  return value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, LIMITS.modelNameMax).trim() || null;
}

/** A piece's number: a whole number from 0; checked against the part's pieces with the model. */
export function cleanPiece(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= LIMITS.batchMax)
    throw new UserError("A model's piece must be a piece's number.");
  return value;
}

export function cleanAssetId(value: unknown): string {
  if (value === PENDING_ASSET) throw new UserError("That model isn't ready yet.");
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

/** Part ids to material ids: each material must be in MODEL_MATERIALS. Which parts there are is checked with the model (checkParts()). */
export function cleanMaterials(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new UserError("A model's materials must name a material for each part.");
  const out: Record<string, string> = {};
  for (const [part, id] of Object.entries(value)) {
    if (typeof id !== "string" || !modelMaterial(id)) throw new UserError("There's no such material.");
    out[part] = id;
  }
  return out;
}

/** Refuses materials for parts the library model doesn't have. */
function checkParts(assetId: string, materials: Record<string, string>): void {
  const parts = new Set((modelAsset(assetId)?.parts ?? []).map((p) => p.id));
  for (const part of Object.keys(materials)) if (!parts.has(part)) throw new UserError(`This model has no part called "${part}".`);
}

/** Refuses a part the library model doesn't have, or a piece that part doesn't. */
function checkPart(assetId: string, part: string | null | undefined, piece: number | null | undefined): void {
  if (part && !modelPart(assetId, part)) throw new UserError(`This model has no part called "${part}".`);
  if (typeof piece === "number" && (!part || piece >= modelPart(assetId, part)!.pieces)) throw new UserError("That part has no such piece.");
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

/** How far a model's pieces are pulled apart: a finite number within EXPLODE_LIMITS, rounded to 1/100. */
export function cleanExplode(value: unknown): number {
  const { min, max } = EXPLODE_LIMITS;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new UserError(`A model's explode must be from ${min} to ${max}.`);
  return Math.round(value * 100) / 100 + 0; // + 0: never -0
}

/** A whole orientation: x, y and z, each a finite number of degrees within ORIENTATION_LIMITS, rounded to whole degrees. */
export function cleanOrientation(value: unknown): ModelOrientation {
  if (typeof value !== "object" || value === null) throw new UserError("A model's orientation must give x, y and z.");
  const given = value as Record<string, unknown>;
  const { min, max } = ORIENTATION_LIMITS;
  const turn = (key: "x" | "y" | "z") => {
    const n = given[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new UserError(`A model's ${key} turn must be from ${min} to ${max} degrees.`);
    return Math.round(n) + 0; // + 0: never -0
  };
  return { x: turn("x"), y: turn("y"), z: turn("z") };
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
  materials?: unknown;
  wireframe?: unknown;
  explode?: unknown;
  shape?: unknown;
  orientation?: unknown;
  x?: unknown;
  y?: unknown;
  w?: unknown;
  h?: unknown;
  z?: unknown;
  part?: unknown;
  piece?: unknown;
  name?: unknown;
}): ModelFields {
  const fields: ModelFields = {};
  if (msg.name !== undefined) fields.name = cleanModelName(msg.name);
  if (msg.assetId !== undefined) fields.assetId = cleanAssetId(msg.assetId);
  if (msg.color !== undefined) fields.color = cleanModelColor(msg.color);
  if (msg.finish !== undefined) fields.finish = cleanFinish(msg.finish);
  if (msg.materials !== undefined) fields.materials = cleanMaterials(msg.materials);
  if (msg.wireframe !== undefined) {
    if (typeof msg.wireframe !== "boolean") throw new UserError("A model's wireframe must be true or false.");
    fields.wireframe = msg.wireframe;
  }
  if (msg.explode !== undefined) fields.explode = cleanExplode(msg.explode);
  if (msg.shape !== undefined) fields.shape = cleanShape(msg.shape);
  if (msg.orientation !== undefined) fields.orientation = cleanOrientation(msg.orientation);
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if (msg.part !== undefined) {
    if (msg.part !== null && (typeof msg.part !== "string" || msg.part.length > 64)) throw new UserError("A model's part must be a part's id.");
    fields.part = msg.part;
  }
  if (msg.piece !== undefined) fields.piece = msg.piece === null ? null : cleanPiece(msg.piece);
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
  if (fields.materials) checkParts(fields.assetId, fields.materials);
  checkPart(fields.assetId, fields.part, fields.piece);
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x: fields.x,
    y: fields.y,
    w: fields.w ?? MODEL_DEFAULT_SIZE,
    h: fields.h ?? MODEL_DEFAULT_SIZE,
    assetId: fields.assetId,
    name: fields.name ?? null,
    generation: null,
    job: null,
    part: fields.part ?? null,
    piece: fields.part ? (fields.piece ?? null) : null,
    color: fields.color ?? asset.color,
    finish: fields.finish ?? asset.finish,
    materials: materialsFor(fields.assetId, fields.materials),
    wireframe: fields.wireframe ?? false,
    explode: fields.explode ?? 0,
    shape: fields.shape ?? { ...DEFAULT_SHAPE },
    orientation: fields.orientation ?? { ...DEFAULT_ORIENTATION },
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
  const assetId = fields.assetId ?? model.assetId;
  // Its service's file will take its place (modelJobs.ts), and nothing could undo it: there's no file to go back to.
  if (model.assetId === PENDING_ASSET && assetId !== PENDING_ASSET)
    throw new UserError("This 3D model isn't made yet, so it can't be changed for another: delete it and add another instead.");
  if (fields.materials) checkParts(assetId, fields.materials);
  // Parts not named keep their material, unless it's another library model: then they take its own.
  const materials = materialsFor(assetId, { ...(assetId === model.assetId ? model.materials : {}), ...fields.materials });
  // Another library model is a whole one, unless a part is named (undoing a part's replacement).
  const part = fields.part !== undefined ? fields.part : assetId === model.assetId ? model.part : null;
  const piece = fields.piece !== undefined ? fields.piece : part === model.part && assetId === model.assetId ? model.piece : null;
  checkPart(assetId, part, piece);
  if (
    assetId !== model.assetId ||
    part !== model.part ||
    piece !== model.piece ||
    (fields.color !== undefined && fields.color !== model.color) ||
    (fields.finish !== undefined && fields.finish !== model.finish) ||
    !sameMaterials(materials, model.materials) ||
    (fields.wireframe !== undefined && fields.wireframe !== model.wireframe)
  ) {
    model.assetId = assetId;
    if (fields.name !== undefined) model.name = fields.name;
    model.part = part;
    model.piece = piece;
    model.color = fields.color ?? model.color;
    model.finish = fields.finish ?? model.finish;
    model.materials = materials;
    model.wireframe = fields.wireframe ?? model.wireframe;
    changes.push("look");
  }
  if (fields.shape !== undefined && !sameShape(fields.shape, model.shape)) {
    model.shape = { ...fields.shape };
    changes.push("shape");
  }
  if (fields.explode !== undefined && fields.explode !== model.explode) {
    model.explode = fields.explode;
    if (!changes.includes("shape")) changes.push("shape");
  }
  const o = fields.orientation;
  if (o !== undefined && (o.x !== model.orientation.x || o.y !== model.orientation.y || o.z !== model.orientation.z)) {
    model.orientation = { ...o };
    changes.push("orientation");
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
  // Saved before models could be made to order.
  for (const key of ["name", "generation", "job"] as const) {
    if (model[key] === undefined) {
      model[key] = null;
      changed = true;
    }
  }
  const shape = (model.shape ?? {}) as Partial<ModelShape>;
  for (const key of Object.keys(DEFAULT_SHAPE) as (keyof ModelShape)[]) {
    if (typeof shape[key] !== "number") {
      shape[key] = DEFAULT_SHAPE[key];
      changed = true;
    }
  }
  model.shape = shape as ModelShape;
  const o = (model.orientation ?? {}) as Partial<ModelOrientation>;
  for (const key of ["x", "y", "z"] as const) {
    if (typeof o[key] !== "number") {
      o[key] = DEFAULT_ORIENTATION[key];
      changed = true;
    }
  }
  model.orientation = o as ModelOrientation;
  // Every part of the library model, and only those, with a material.
  const materials = materialsFor(model.assetId, model.materials ?? {});
  if (!model.materials || !sameMaterials(materials, model.materials)) {
    model.materials = materials;
    changed = true;
  }
  if (typeof model.wireframe !== "boolean") {
    model.wireframe = false;
    changed = true;
  }
  if (typeof model.explode !== "number") {
    model.explode = 0;
    changed = true;
  }
  // Saved before parts could be taken out (null), or a part the library model no longer has.
  if (model.part === undefined || (model.part !== null && !modelPart(model.assetId, model.part))) {
    model.part = null;
    changed = true;
  }
  // Saved before pieces could be taken out (null), or a piece the part no longer has.
  if (model.piece === undefined || (model.piece !== null && (model.part === null || model.piece >= modelPart(model.assetId, model.part)!.pieces))) {
    model.piece = null;
    changed = true;
  }
  if (!FINISHES.includes(model.finish)) {
    model.finish = modelAsset(model.assetId)?.finish ?? "glossy";
    changed = true;
  }
  return changed;
}

/** A model as clients see it: without the deleted fields. */
export function publicModel({ deletedAt: _deletedAt, deletedBy: _deletedBy, job: _job, ...model }: StoredModel): CanvasModel {
  return model;
}

/** A model's name in the library, for History ("Torus knot", "Bar stool seat", "Bar stool legs, piece 2"). */
export const modelSubject = (model: { assetId: string; part: string | null; piece: number | null; name?: string | null }) => modelName(model);

/** The parts of a look, a shape or an orientation, that were given. */
const onlyGiven = <T extends object>(value: T): Partial<T> => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;

/** An assistant's look with its shape and orientation whole, as cleanModelFields() wants them: what isn't given comes from `base`. */
export function wholeLook(look: ModelLook | undefined, base: { shape: ModelShape; orientation: ModelOrientation }) {
  if (!look) return {};
  const { shape, orientation, ...rest } = look;
  return {
    ...rest,
    ...(shape && { shape: { ...base.shape, ...onlyGiven(shape) } }),
    ...(orientation && { orientation: { ...base.orientation, ...onlyGiven(orientation) } }),
  };
}

/**
 * What's particular to 3D models when one is changed, deleted or brought back (sharedItems.ts). That
 * another's file is there is checked first, in index.ts (requireModelFile()), as it takes a moment.
 */
export const MODEL_RULES: ItemRules<StoredModel, ModelChange> = {
  kind: "model",
  name: "model",
  plural: "3D models",
  max: LIMITS.modelsMax,
  update: (model, fields, author) => updateModel(model, cleanModelFields(fields), author),
  // Given only a width or a height, the other stays as it is.
  fromAssistant: (model, { x, y, w, h, z, model: assetId, part, piece, look }) => ({
    assetId,
    part,
    piece,
    x,
    y,
    z,
    ...pairedSize(model, w, h, false),
    ...wholeLook(look, model),
  }),
  toPublic: publicModel,
  subject: modelSubject,
  history: {
    look: "model.edited",
    shape: "model.reshaped",
    orientation: "model.turned",
    position: "model.moved",
    size: "model.resized",
    order: null,
  },
  folds: ["model.edited", "model.reshaped", "model.turned"], // colours, shapes and turns are tried out
};

/** Where one part, or one piece of a part, goes when a model is taken apart (model.extract): its frame, cleaned. */
export interface ExtractedPart {
  part: string;
  /** The piece, when a part model is taken apart into its pieces. */
  piece?: number;
  x: number;
  y: number;
  size: number;
}

/** A model.extract's parts: a list of { part, x, y, size }, each cleaned; which parts are checked with the model (extractModel()). */
export function cleanExtractParts(value: unknown): ExtractedPart[] {
  if (!Array.isArray(value) || value.length > LIMITS.batchMax) throw new UserError("Say where each part goes.");
  return value.map((p: unknown) => {
    if (typeof p !== "object" || p === null) throw new UserError("Say where each part goes.");
    const { part, piece, x, y, size } = p as Record<string, unknown>;
    if (typeof part !== "string" || part.length > 64) throw new UserError("A part must be a part's id.");
    const frame = { part, x: cleanNoteCoordinate(x), y: cleanNoteCoordinate(y), size: cleanModelSize(size) };
    return piece === undefined ? frame : { ...frame, piece: cleanPiece(piece) };
  });
}

/**
 * A model taken apart, into a new model for each of what it's made of, in the frame given for it,
 * with the model's colour, finish, materials, wireframe, explosion, shape and orientation, stacked
 * in the order given: a whole model with parts (furniture) into its parts, every part given once
 * each; a part model whose part has several pieces into its pieces, every piece (0 to the part's
 * `pieces` − 1) given once each, with the model's part. The model itself isn't changed: deleting it
 * is the caller's.
 */
export function extractModel(model: StoredModel, parts: readonly ExtractedPart[], author: string, now = new Date()): StoredModel[] {
  if (model.part === null) {
    const own = modelAsset(model.assetId)?.parts ?? [];
    if (own.length < 2) throw new UserError("This model has no parts to take out.");
    const given = new Set(parts.map((p) => p.part));
    if (given.size !== parts.length || parts.length !== own.length || own.some((p) => !given.has(p.id)) || parts.some((p) => p.piece !== undefined))
      throw new UserError("Say where every part of the model goes, once each.");
  } else {
    const count = model.piece === null ? (modelPart(model.assetId, model.part)?.pieces ?? 1) : 1;
    if (count < 2) throw new UserError("This part is in one piece: there's nothing to take out.");
    const given = new Set(parts.map((p) => p.piece));
    if (given.size !== parts.length || parts.length !== count || parts.some((p) => p.part !== model.part || p.piece === undefined || p.piece >= count))
      throw new UserError("Say where every piece of the part goes, once each.");
  }
  return parts.map((p, i) => {
    const extracted = createModel(
      model.canvasId,
      author,
      {
        assetId: model.assetId,
        part: p.part,
        piece: p.piece ?? null,
        color: model.color,
        finish: model.finish,
        materials: { ...model.materials },
        wireframe: model.wireframe,
        explode: model.explode,
        shape: { ...model.shape },
        orientation: { ...model.orientation },
        x: p.x,
        y: p.y,
        w: p.size,
        h: p.size,
      },
      now,
    );
    extracted.z = model.z + i; // the caller puts them on top (topZ in index.ts)
    return extracted;
  });
}

/** A models.swap's ids: a list of up to LIMITS.batchMax strings, without repeats. */
export function cleanModelIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > LIMITS.batchMax || !value.every((id) => typeof id === "string" && id.length <= 64)) {
    throw new UserError("Invalid list of models.");
  }
  return [...new Set(value as string[])];
}
