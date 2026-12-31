import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";
import { SECRETS_DIR } from "./backup.js";
import { ITEM_KINDS, ItemsBackend } from "./persistence.js";
import { UPLOAD_FILE } from "../shared/protocol.js";

/** What importData() copied, by kind. */
export interface ImportResult {
  documents: number;
  state: number;
  history: number;
  thumbnails: number;
  uploads: number;
  secrets: number;
  skipped: string[];
}

const COLLECTION_DIRS = ["threads", "canvases", "trash", ...ITEM_KINDS];
const STATE_FILES = ["avatars", "accounts", "tokens", "reads"];

async function names(dir: string, ext: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((n) => n.endsWith(ext)).sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function readJson(file: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/**
 * Copies a data folder into Postgres: every store's JSON files, the whole-file
 * stores (accounts, avatars, tokens, what people have read), history logs, thumbnails, uploaded image files, and `secrets/` (people's encrypted API
 * keys, copied as they are: keep the same KEYS_SECRET). `cache/` is skipped, it downloads again.
 * Safe to run again: rows are replaced by id (a canvas's items of one kind are replaced together). Nothing is deleted from the folder.
 */
export async function importData(pool: Pick<Pool, "connect" | "query">, root: string): Promise<ImportResult> {
  const result: ImportResult = { documents: 0, state: 0, history: 0, thumbnails: 0, uploads: 0, secrets: 0, skipped: [] };
  const client = pool;
  const upsert = (collection: string, id: string, data: unknown) =>
    client.query(
      "INSERT INTO documents (collection, id, data) VALUES ($1, $2, $3) ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
      [collection, id, JSON.stringify(data)],
    );
  try {
    for (const collection of COLLECTION_DIRS) {
      for (const name of await names(path.join(root, collection), ".json")) {
        const file = path.join(root, collection, name);
        try {
          const value = (await readJson(file)) as { id?: unknown };
          if (typeof value?.id !== "string") throw new Error("no id");
          if ((ITEM_KINDS as readonly string[]).includes(collection)) await new ItemsBackend<{ id: string }>(pool, collection).write(value as { id: string });
          else await upsert(collection, value.id, value);
          result.documents++;
        } catch (err) {
          result.skipped.push(`${collection}/${name}: ${(err as Error).message}`);
        }
      }
    }
    for (const name of STATE_FILES) {
      const value = await readJson(path.join(root, `${name}.json`));
      if (value === undefined) continue;
      await upsert("state", name, value);
      result.state++;
    }
    for (const name of await names(path.join(root, "history"), ".jsonl")) {
      const canvasId = name.slice(0, -".jsonl".length);
      const lines = (await readFile(path.join(root, "history", name), "utf8")).split("\n").filter(Boolean);
      await client.query("DELETE FROM history WHERE canvas_id = $1", [canvasId]);
      for (const line of lines) {
        try {
          const e = JSON.parse(line) as { id?: string; at?: string };
          if (typeof e.id !== "string" || typeof e.at !== "string") throw new Error("not an entry");
          await client.query("INSERT INTO history (id, canvas_id, at, data) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING", [e.id, canvasId, e.at, line]);
          result.history++;
        } catch {
          result.skipped.push(`history/${name}: unreadable line`);
        }
      }
    }
    for (const name of await names(path.join(root, "thumbnails"), "")) {
      const m = /^([\w-]+)\.(webp|png|jpeg|jpg)$/.exec(name);
      if (!m) continue;
      await client.query(
        "INSERT INTO thumbnails (canvas_id, type, data) VALUES ($1, $2, $3) ON CONFLICT (canvas_id, type) DO UPDATE SET data = EXCLUDED.data",
        [m[1], m[2], await readFile(path.join(root, "thumbnails", name))],
      );
      result.thumbnails++;
    }
    for (const name of await names(path.join(root, "uploads"), "")) {
      if (!UPLOAD_FILE.test(name)) continue;
      await client.query("INSERT INTO uploads (name, data) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING", [
        name,
        await readFile(path.join(root, "uploads", name)),
      ]);
      result.uploads++;
    }
    for (const name of await names(path.join(root, SECRETS_DIR), ".json")) {
      const value = await readJson(path.join(root, SECRETS_DIR, name));
      if (value === undefined) continue;
      await client.query("INSERT INTO secrets (name, data) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [
        name.slice(0, -".json".length),
        JSON.stringify(value),
      ]);
      result.secrets++;
    }
  } finally {
    // nothing to release: every query goes through the pool
  }
  return result;
}
