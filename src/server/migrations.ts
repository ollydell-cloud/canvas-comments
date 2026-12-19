import type { Pool } from "pg";

/**
 * Schema migrations for the Postgres storage backend, applied in order at startup by `migrate()`.
 * Never edit a migration that has shipped: add a new one. Each runs in its own transaction.
 */
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: "initial schema",
    sql: `
      CREATE TABLE canvases (
        id          text PRIMARY KEY,
        name        text NOT NULL,
        template    text NOT NULL DEFAULT 'demo',
        created_at  timestamptz NOT NULL,
        created_by  text,
        locked      boolean NOT NULL DEFAULT false,
        robots      integer NOT NULL DEFAULT 0,
        background  text NOT NULL,
        grid        text NOT NULL,
        snap        boolean NOT NULL,
        thumbnail   jsonb
      );

      CREATE TABLE threads (
        id           text PRIMARY KEY,
        canvas_id    text NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
        created_at   timestamptz NOT NULL,
        updated_at   timestamptz NOT NULL,
        anchor_object_id text,
        anchor_x     double precision NOT NULL,
        anchor_y     double precision NOT NULL,
        anchor_zoom  double precision,
        resolved     boolean NOT NULL DEFAULT false,
        resolved_by  text,
        resolved_at  timestamptz
      );
      CREATE INDEX threads_canvas_idx ON threads (canvas_id, created_at DESC);

      CREATE TABLE comments (
        id          text PRIMARY KEY,
        thread_id   text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        position    integer NOT NULL,
        parent_id   text,
        author      text NOT NULL,
        body        text NOT NULL,
        created_at  timestamptz NOT NULL,
        edited_at   timestamptz,
        likes       text[] NOT NULL DEFAULT '{}',
        deleted     boolean NOT NULL DEFAULT false
      );
      CREATE INDEX comments_thread_idx ON comments (thread_id, position);

      CREATE TABLE thread_events (
        thread_id   text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        position    integer NOT NULL,
        type        text NOT NULL,
        by          text NOT NULL,
        at          timestamptz NOT NULL,
        PRIMARY KEY (thread_id, position)
      );

      -- Notes, diagrams, widgets, 3D models, checklists, strokes and videos: one table, the
      -- kind-specific fields in data.
      CREATE TABLE items (
        id          text PRIMARY KEY,
        canvas_id   text NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
        kind        text NOT NULL,
        z           double precision NOT NULL,
        created_at  timestamptz NOT NULL,
        deleted_at  timestamptz,
        data        jsonb NOT NULL
      );
      CREATE INDEX items_canvas_idx ON items (canvas_id, kind);

      -- Per-canvas flags, such as the checklists' "starting checklists were added".
      CREATE TABLE canvas_meta (
        canvas_id   text NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
        key         text NOT NULL,
        value       jsonb NOT NULL,
        PRIMARY KEY (canvas_id, key)
      );

      -- Deleted comments, kept for LIMITS.trashTtlMs so undo can restore them.
      CREATE TABLE trash (
        id          text PRIMARY KEY,
        canvas_id   text,
        at          timestamptz NOT NULL,
        data        jsonb NOT NULL
      );

      CREATE TABLE history (
        id          text PRIMARY KEY,
        canvas_id   text NOT NULL,
        at          timestamptz NOT NULL,
        data        jsonb NOT NULL
      );
      CREATE INDEX history_canvas_idx ON history (canvas_id, at);
    `,
  },
  {
    id: 2,
    name: "document storage for the stores, thumbnails, history order and secrets",
    sql: `
      -- One row per saved item of the JSON stores (threads, canvases, trash, notes, diagrams, ...),
      -- by collection (the old folder's name). Whole-file stores (accounts, avatars, tokens) are
      -- one row each in the 'state' collection.
      CREATE TABLE documents (
        collection  text NOT NULL,
        id          text NOT NULL,
        data        jsonb NOT NULL,
        updated_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (collection, id)
      );

      -- Canvas thumbnails (the old thumbnails folder).
      CREATE TABLE thumbnails (
        canvas_id   text NOT NULL,
        type        text NOT NULL,
        data        bytea NOT NULL,
        PRIMARY KEY (canvas_id, type)
      );

      -- Entries of a canvas's history keep the order they were added in.
      ALTER TABLE history ADD COLUMN seq bigserial;

      -- Canvases live in documents, so the items tables don't point at the canvases table; items
      -- are unique per canvas and kind, and keep the order they were added in.
      ALTER TABLE items DROP CONSTRAINT items_canvas_id_fkey;
      ALTER TABLE items DROP CONSTRAINT items_pkey;
      ALTER TABLE items ADD PRIMARY KEY (canvas_id, kind, id);
      ALTER TABLE items ADD COLUMN position integer NOT NULL DEFAULT 0;
      ALTER TABLE canvas_meta DROP CONSTRAINT canvas_meta_canvas_id_fkey;

      -- The old secrets folder: encrypted API keys. Never part of GET /api/export.
      CREATE TABLE secrets (
        name        text PRIMARY KEY,
        data        jsonb NOT NULL,
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 3,
    name: "uploaded image files",
    sql: `
      -- Image files people uploaded for pictures on canvases (the old uploads folder), each once,
      -- named by its SHA-256 and type. created_at is when it was last uploaded: unused files are
      -- deleted only some time after it (UploadStore.prune()).
      CREATE TABLE uploads (
        name        text PRIMARY KEY,
        data        bytea NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
];

/** Applies the migrations not yet recorded in `schema_migrations`. Returns the ids it applied. */
export async function migrate(pool: Pick<Pool, "connect">, migrations = MIGRATIONS): Promise<number[]> {
  const client = await pool.connect();
  const applied: number[] = [];
  try {
    // One runner at a time, should two instances ever overlap during a deploy.
    await client.query("SELECT pg_advisory_lock(7263541)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (id integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const done = new Set((await client.query<{ id: number }>("SELECT id FROM schema_migrations")).rows.map((r) => r.id));
    for (const m of [...migrations].sort((a, b) => a.id - b.id)) {
      if (done.has(m.id)) continue;
      try {
        await client.query("BEGIN");
        await client.query(m.sql);
        await client.query("INSERT INTO schema_migrations (id, name) VALUES ($1, $2)", [m.id, m.name]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${m.id} (${m.name}) failed: ${(err as Error).message}`, { cause: err });
      }
      applied.push(m.id);
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(7263541)").catch(() => undefined);
    client.release();
  }
  return applied;
}
