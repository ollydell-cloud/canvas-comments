import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { database } from "./persistence.js";
import type { CanvasTemplate, CanvasThumbnail, ThumbnailType } from "../shared/protocol.js";

/** Same rule as canvas ids in store.ts: UUIDs, or the default canvas. */
const VALID_ID = /^(?:[0-9a-f-]{36}|demo)$/;

/**
 * Canvas thumbnails, one image file per canvas: `<dir>/<canvasId>.<type>`. What a canvas's
 * thumbnail is (its type, fingerprint and date) is in the canvas's own file; this holds the bytes.
 */
export class ThumbnailStore {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    if (database()) return;
    await mkdir(this.dir, { recursive: true });
  }

  private file(canvasId: string, type: ThumbnailType): string {
    if (!VALID_ID.test(canvasId)) throw new Error(`Invalid canvas id: ${canvasId}`);
    return path.join(this.dir, `${canvasId}.${type}`);
  }

  /** Replaces the canvas's thumbnail; `previous` is the type of the one it replaces, whose file goes. */
  async save(canvasId: string, type: ThumbnailType, data: Buffer, previous?: ThumbnailType): Promise<void> {
    const db = database();
    if (db) {
      if (!VALID_ID.test(canvasId)) throw new Error(`Invalid canvas id: ${canvasId}`);
      await db.query("INSERT INTO thumbnails (canvas_id, type, data) VALUES ($1, $2, $3) ON CONFLICT (canvas_id, type) DO UPDATE SET data = EXCLUDED.data", [
        canvasId,
        type,
        data,
      ]);
      if (previous && previous !== type) await this.remove(canvasId, previous);
      return;
    }
    const file = this.file(canvasId, type);
    // A temporary file of its own: two browsers can send the same canvas's thumbnail at once.
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, data);
    await rename(temp, file);
    if (previous && previous !== type) await this.remove(canvasId, previous);
  }

  read(canvasId: string, type: ThumbnailType): Promise<Buffer> {
    const file = this.file(canvasId, type); // refuses a bad id at once
    const db = database();
    if (!db) return readFile(file);
    return db.query<{ data: Buffer }>("SELECT data FROM thumbnails WHERE canvas_id = $1 AND type = $2", [canvasId, type]).then(({ rows }) => {
      if (!rows[0]) throw new Error("No thumbnail");
      return rows[0].data;
    });
  }

  async remove(canvasId: string, type: ThumbnailType): Promise<void> {
    const db = database();
    if (db) {
      await db.query("DELETE FROM thumbnails WHERE canvas_id = $1 AND type = $2", [canvasId, type]);
      return;
    }
    try {
      await unlink(this.file(canvasId, type));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }
}

export interface TemplatePreview {
  thumbnail: Omit<CanvasThumbnail, "at">;
  data: Buffer;
}

/**
 * Pictures of each canvas type's items, made by `npm run template-previews` into
 * `public/templates/` (in the build, `dist/client/templates/`): `<template>.webp`, and
 * `keys.json` with each picture's items fingerprint. A canvas without a thumbnail gets its
 * type's, since its items are its type's. With the fingerprint, browsers on the canvas see it's
 * current and don't capture it again. Missing files mean no preview, never an error.
 */
export class TemplatePreviews {
  private keys: Promise<Record<string, string>> | null = null;

  constructor(private readonly dir: string) {}

  async get(template: CanvasTemplate): Promise<TemplatePreview | null> {
    if (template === "blank") return null;
    this.keys ??= readFile(path.join(this.dir, "keys.json"), "utf8").then(
      (text) => JSON.parse(text) as Record<string, string>,
      () => ({}),
    );
    const key = (await this.keys)[template];
    if (typeof key !== "string") return null;
    try {
      const data = await readFile(path.join(this.dir, `${template}.webp`));
      const webp = data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP";
      return webp ? { thumbnail: { key, type: "webp" }, data } : null;
    } catch {
      return null;
    }
  }
}
