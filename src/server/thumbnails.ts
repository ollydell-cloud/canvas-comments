import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ThumbnailType } from "../shared/protocol.js";

/** Same rule as canvas ids in store.ts: UUIDs, or the default canvas. */
const VALID_ID = /^(?:[0-9a-f-]{36}|demo)$/;

/**
 * Canvas thumbnails, one image file per canvas: `<dir>/<canvasId>.<type>`. What a canvas's
 * thumbnail is (its type, fingerprint and date) is in the canvas's own file; this holds the bytes.
 */
export class ThumbnailStore {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  private file(canvasId: string, type: ThumbnailType): string {
    if (!VALID_ID.test(canvasId)) throw new Error(`Invalid canvas id: ${canvasId}`);
    return path.join(this.dir, `${canvasId}.${type}`);
  }

  /** Replaces the canvas's thumbnail; `previous` is the type of the one it replaces, whose file goes. */
  async save(canvasId: string, type: ThumbnailType, data: Buffer, previous?: ThumbnailType): Promise<void> {
    const file = this.file(canvasId, type);
    await writeFile(`${file}.tmp`, data);
    await rename(`${file}.tmp`, file);
    if (previous && previous !== type) await this.remove(canvasId, previous);
  }

  read(canvasId: string, type: ThumbnailType): Promise<Buffer> {
    return readFile(this.file(canvasId, type));
  }

  async remove(canvasId: string, type: ThumbnailType): Promise<void> {
    try {
      await unlink(this.file(canvasId, type));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }
}
