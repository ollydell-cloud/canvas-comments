import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";

/**
 * Where a store keeps its items. The stores (`JsonStore` in store.ts) hold everything in memory and
 * call this to read at startup and to write each change through. `FileBackend` is the original,
 * one JSON file per item; a Postgres backend implements the same three calls.
 */
export interface Backend<T extends { id: string }> {
  /** Every saved item. Ones that can't be read are skipped with a warning. */
  readAll(accept: (value: unknown) => value is T): Promise<T[]>;
  /** Saves one item, replacing any earlier version. Throws on an id that isn't valid. */
  write(item: T): Promise<void>;
  /** Removes an item; one that isn't there is not an error. */
  delete(id: string): Promise<void>;
}

/** One JSON file per item in `<dir>/<id>.json`, written to a temp file and renamed into place so a crash never leaves half a file. */
export class FileBackend<T extends { id: string }> implements Backend<T> {
  constructor(
    private readonly dir: string,
    /** For messages: "thread", "canvas" or "deleted comment". */
    private readonly kind: string,
    /** Ids that may name a file; anything else is refused, so a name can never leave the folder. */
    private readonly validId: (id: string) => boolean,
  ) {}

  async readAll(accept: (value: unknown) => value is T): Promise<T[]> {
    await mkdir(this.dir, { recursive: true });
    const loaded: T[] = [];
    for (const name of await readdir(this.dir)) {
      if (!name.endsWith(".json")) continue;
      const file = path.join(this.dir, name);
      try {
        const value: unknown = JSON.parse(await readFile(file, "utf8"));
        if (!accept(value)) throw new Error(`not a ${this.kind}`);
        loaded.push(value);
      } catch (err) {
        console.warn(`Skipping unreadable ${this.kind} file ${file}:`, err);
      }
    }
    return loaded;
  }

  async write(item: T): Promise<void> {
    const file = this.fileFor(item.id);
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(item, null, 2), "utf8");
    await rename(tmp, file);
  }

  async delete(id: string): Promise<void> {
    try {
      await unlink(this.fileFor(id));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }

  private fileFor(id: string): string {
    if (!this.validId(id)) throw new Error(`Invalid ${this.kind} id: ${id}`);
    return path.join(this.dir, `${id}.json`);
  }
}

// ---------- Postgres ----------

let pool: Pool | null = null;

/** Switches every store made afterwards to Postgres (DATABASE_URL); call once at start-up, after migrate(). */
export function setDatabase(p: Pool | null): void {
  pool = p;
}

/** The pool in use, or null while the stores use files. */
export function database(): Pool | null {
  return pool;
}

/** A store's items, one row each in `documents`, in the collection named like the folder it used (`<dir>`'s name). */
export class PgBackend<T extends { id: string }> implements Backend<T> {
  constructor(
    private readonly db: Pool,
    private readonly collection: string,
    private readonly kind: string,
  ) {}

  async readAll(accept: (value: unknown) => value is T): Promise<T[]> {
    const { rows } = await this.db.query<{ id: string; data: unknown }>("SELECT id, data FROM documents WHERE collection = $1", [this.collection]);
    const loaded: T[] = [];
    for (const row of rows) {
      if (accept(row.data)) loaded.push(row.data);
      else console.warn(`Skipping unreadable ${this.kind} ${row.id}`);
    }
    return loaded;
  }

  async write(item: T): Promise<void> {
    await this.db.query(
      `INSERT INTO documents (collection, id, data) VALUES ($1, $2, $3)
       ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [this.collection, item.id, JSON.stringify(item)],
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.query("DELETE FROM documents WHERE collection = $1 AND id = $2", [this.collection, id]);
  }
}

/** Every kind of per-canvas item, which the `items` table holds: the key of `{ id: <canvasId>, <key>: [...] }`. */
export const ITEM_KINDS = ["notes", "diagrams", "widgets", "models", "checklists", "strokes", "videos", "images", "assistants", "shapes"] as const;

/**
 * A canvas's items of one kind (notes, ..., assistants): one row each in `items` (kind = the key,
 * the item in `data`), so `{ id: canvasId, <key>: [...], ...rest }` is read back whole. Other fields of the entry
 * (checklists' `seeded`) are in `canvas_meta`.
 */
export class ItemsBackend<T extends { id: string }> implements Backend<T> {
  constructor(
    private readonly db: Pick<Pool, "query" | "connect">,
    private readonly key: string,
  ) {}

  async readAll(accept: (value: unknown) => value is T): Promise<T[]> {
    const entries = new Map<string, Record<string, unknown>>();
    const meta = await this.db.query<{ canvas_id: string; value: Record<string, unknown> }>("SELECT canvas_id, value FROM canvas_meta WHERE key = $1", [
      this.key,
    ]);
    for (const m of meta.rows) entries.set(m.canvas_id, { ...m.value, id: m.canvas_id, [this.key]: [] });
    const items = await this.db.query<{ canvas_id: string; data: unknown }>("SELECT canvas_id, data FROM items WHERE kind = $1 ORDER BY canvas_id, position", [
      this.key,
    ]);
    for (const row of items.rows) {
      const entry = entries.get(row.canvas_id) ?? { id: row.canvas_id, [this.key]: [] };
      (entry[this.key] as unknown[]).push(row.data);
      entries.set(row.canvas_id, entry);
    }
    return [...entries.values()].filter(accept);
  }

  async write(entry: T): Promise<void> {
    const { id, [this.key]: list = [], ...rest } = entry as unknown as Record<string, unknown>;
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM items WHERE canvas_id = $1 AND kind = $2", [id, this.key]);
      await client.query(
        `INSERT INTO items (id, canvas_id, kind, position, z, created_at, deleted_at, data)
         SELECT x->>'id', $1, $2, ord - 1, COALESCE((x->>'z')::float8, 0), COALESCE((x->>'createdAt')::timestamptz, now()), (x->>'deletedAt')::timestamptz, x
         FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS t(x, ord)`,
        [id, this.key, JSON.stringify(list)],
      );
      if (Object.keys(rest).length) {
        await client.query(
          "INSERT INTO canvas_meta (canvas_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (canvas_id, key) DO UPDATE SET value = EXCLUDED.value",
          [id, this.key, JSON.stringify(rest)],
        );
      } else await client.query("DELETE FROM canvas_meta WHERE canvas_id = $1 AND key = $2", [id, this.key]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async delete(id: string): Promise<void> {
    await this.db.query("DELETE FROM items WHERE canvas_id = $1 AND kind = $2", [id, this.key]);
    await this.db.query("DELETE FROM canvas_meta WHERE canvas_id = $1 AND key = $2", [id, this.key]);
  }
}

/** The backend for a store whose files would be in `dir`: Postgres once setDatabase() was called, else files. */
export function backendFor<T extends { id: string }>(dir: string, kind: string, validId: (id: string) => boolean): Backend<T> {
  if (!pool) return new FileBackend<T>(dir, kind, validId);
  const name = path.basename(dir);
  return (ITEM_KINDS as readonly string[]).includes(name) ? new ItemsBackend<T>(pool, name) : new PgBackend<T>(pool, name, kind);
}

/** One whole-file store (accounts, avatars, tokens, API keys): its text, or null if there is none yet. */
export interface TextFile {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/**
 * The text file `file`, or with Postgres its row: `documents` ('state', the file's name) and, for
 * `secret` ones (the secrets folder), the `secrets` table.
 */
export function textFileFor(file: string, options: { secret?: boolean; mode?: number } = {}): TextFile {
  const db = pool;
  const name = path.basename(file).replace(/\.json$/, "");
  if (db) {
    const table = options.secret ? "secrets" : "documents";
    return {
      async read() {
        const { rows } = options.secret
          ? await db.query<{ data: unknown }>("SELECT data FROM secrets WHERE name = $1", [name])
          : await db.query<{ data: unknown }>("SELECT data FROM documents WHERE collection = 'state' AND id = $1", [name]);
        return rows[0] ? JSON.stringify(rows[0].data) : null;
      },
      async write(text) {
        if (table === "secrets") {
          await db.query("INSERT INTO secrets (name, data) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [
            name,
            text,
          ]);
        } else {
          await db.query(
            "INSERT INTO documents (collection, id, data) VALUES ('state', $1, $2) ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
            [name, text],
          );
        }
      },
    };
  }
  return {
    async read() {
      await mkdir(path.dirname(file), { recursive: true });
      try {
        return await readFile(file, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    async write(text) {
      await writeFile(`${file}.tmp`, text, { encoding: "utf8", mode: options.mode });
      await rename(`${file}.tmp`, file);
    },
  };
}
