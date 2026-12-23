import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, unlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { type ImageFileType, UPLOAD_FILE } from "../shared/protocol.js";
import { database } from "./persistence.js";

/** Content types of the image files the server keeps, by type. */
export const IMAGE_CONTENT_TYPES: Record<ImageFileType, string> = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** What the store keeps: pictures, and 3D models made to order (modelMaker.ts) or uploaded, as binary glTF. */
export type UploadType = ImageFileType | "glb";

/**
 * Uploaded image files, for pictures on canvases (images.ts), and the files of 3D models made to order or uploaded: each kept once, named by its
 * SHA-256 and type (UPLOAD_FILE), however many pictures show it; a copied canvas's pictures show the
 * same files. With files, `<dir>/<name>`; with Postgres, the `uploads` table. prune() deletes files
 * no picture or model uses any more, deleted ones that can still be brought back included.
 */
export class UploadStore {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    if (database()) return;
    await mkdir(this.dir, { recursive: true });
  }

  private file(name: string): string {
    if (!UPLOAD_FILE.test(name)) throw new Error(`Invalid upload name: ${name}`);
    return path.join(this.dir, name);
  }

  /** The name a file of these bytes and type is kept under. */
  static nameOf(data: Buffer, type: UploadType): string {
    return `${createHash("sha256").update(data).digest("hex")}.${type}`;
  }

  /** Keeps a file of the given type (checked by the caller), and returns its name. The same bytes twice are kept once. */
  async save(data: Buffer, type: UploadType): Promise<string> {
    const name = UploadStore.nameOf(data, type);
    const db = database();
    if (db) {
      await db.query("INSERT INTO uploads (name, data) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET created_at = now()", [name, data]);
      return name;
    }
    const file = this.file(name);
    if (await this.has(name)) {
      // Seen again: counts as new for prune(), which leaves recent files alone.
      const now = new Date();
      await utimes(file, now, now);
      return name;
    }
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, data);
    await rename(temp, file);
    return name;
  }

  async has(name: string): Promise<boolean> {
    if (!UPLOAD_FILE.test(name)) return false;
    const db = database();
    if (db) return (await db.query("SELECT 1 FROM uploads WHERE name = $1", [name])).rows.length > 0;
    try {
      return (await stat(this.file(name))).isFile();
    } catch {
      return false;
    }
  }

  /** A file's size in bytes, or null if there's no such file. */
  async sizeOf(name: string): Promise<number | null> {
    if (!UPLOAD_FILE.test(name)) return null;
    const db = database();
    if (db) return (await db.query<{ size: number }>("SELECT octet_length(data) AS size FROM uploads WHERE name = $1", [name])).rows[0]?.size ?? null;
    try {
      return (await stat(this.file(name))).size;
    } catch {
      return null;
    }
  }

  /** A file's bytes; throws if there's no such file. */
  async read(name: string): Promise<Buffer> {
    const file = this.file(name); // refuses a bad name at once
    const db = database();
    if (!db) return readFile(file);
    const { rows } = await db.query<{ data: Buffer }>("SELECT data FROM uploads WHERE name = $1", [name]);
    if (!rows[0]) throw new Error("No such upload");
    return rows[0].data;
  }

  /**
   * Deletes files that no name in `used` is, and that were uploaded (or uploaded again) more than
   * `graceMs` ago: a file is uploaded before the picture that shows it is added. Returns how many went.
   */
  async prune(used: ReadonlySet<string>, graceMs: number, now = Date.now()): Promise<number> {
    const before = new Date(now - graceMs);
    const db = database();
    if (db) {
      const { rows } = await db.query<{ name: string }>("SELECT name FROM uploads WHERE created_at < $1", [before]);
      const unused = rows.map((r) => r.name).filter((n) => !used.has(n));
      if (unused.length) await db.query("DELETE FROM uploads WHERE name = ANY($1)", [unused]);
      return unused.length;
    }
    let removed = 0;
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return 0;
    }
    for (const name of names) {
      if (!UPLOAD_FILE.test(name) || used.has(name)) continue;
      const file = path.join(this.dir, name);
      try {
        if ((await stat(file)).mtimeMs >= before.getTime()) continue;
        await unlink(file);
        removed++;
      } catch {
        // gone already
      }
    }
    return removed;
  }
}
