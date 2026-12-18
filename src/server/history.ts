import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { type Canvas, type HistoryEntry, type HistoryType, LIMITS, type PersonEntry, type Thread } from "../shared/protocol.js";
import { currentName } from "./robots.js";
import type { Pool } from "pg";
import { database } from "./persistence.js";

/** Same rule as canvas ids in store.ts: UUIDs, or the default canvas. */
const VALID_ID = /^(?:[0-9a-f-]{36}|demo)$/;
/** When a log passes this many entries, it's cut back to the latest LIMITS.historyMax. */
const COMPACT_AT = LIMITS.historyMax * 4;

/** The first words of a comment, on one line, for a history entry. */
export function excerpt(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > LIMITS.historyExcerptMax ? `${line.slice(0, LIMITS.historyExcerptMax - 1).trimEnd()}…` : line;
}

/** The thread's first words, to recognise it in the history. */
export function subjectOf(thread: Thread): string {
  const first = thread.comments[0];
  return !first || first.deleted ? "a thread" : excerpt(first.body);
}

export function newEntry(type: HistoryType, by: string | null, fields: Partial<HistoryEntry> = {}, at = new Date().toISOString()): HistoryEntry {
  return { id: randomUUID(), type, at, by, ...fields, recorded: true };
}

const isEntry = (value: unknown): value is HistoryEntry =>
  typeof value === "object" && value !== null && typeof (value as HistoryEntry).type === "string" && typeof (value as HistoryEntry).at === "string";

/**
 * Each canvas's history: an append-only log of its changes, one JSON line per entry, in
 * `<dir>/<canvasId>.jsonl`. Read into memory the first time it's asked for. Writes for a canvas
 * are queued, so they land in order; a long log is cut back to its latest entries.
 */
export class HistoryStore {
  private readonly logs = new Map<string, Promise<HistoryEntry[]>>();
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    if (database()) return;
    await mkdir(this.dir, { recursive: true });
  }

  private file(canvasId: string): string {
    if (!VALID_ID.test(canvasId)) throw new Error(`Invalid canvas id: ${canvasId}`);
    return path.join(this.dir, `${canvasId}.jsonl`);
  }

  /** The log's text, one JSON entry per line: the file, or the canvas's rows in Postgres. */
  private load(canvasId: string): Promise<string> {
    const file = this.file(canvasId); // refuses a bad id at once
    const db = database();
    if (!db) return readFile(file, "utf8");
    return db
      .query<{ data: unknown }>("SELECT data FROM history WHERE canvas_id = $1 ORDER BY seq", [canvasId])
      .then((r) => r.rows.map((x) => JSON.stringify(x.data)).join("\n"));
  }

  /** Replaces the whole log. */
  private async rewrite(canvasId: string, entries: HistoryEntry[]): Promise<void> {
    const db = database();
    if (db) {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await client.query("DELETE FROM history WHERE canvas_id = $1", [canvasId]);
        for (const e of entries) await this.insert(client, canvasId, e);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
      return;
    }
    const file = this.file(canvasId);
    await writeFile(`${file}.tmp`, entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
    await rename(`${file}.tmp`, file);
  }

  private insert(db: Pick<Pool, "query">, canvasId: string, e: HistoryEntry) {
    return db.query("INSERT INTO history (id, canvas_id, at, data) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data", [
      e.id,
      canvasId,
      e.at,
      JSON.stringify(e),
    ]);
  }

  /** The canvas's recorded entries, oldest first. Unreadable lines are skipped. */
  read(canvasId: string): Promise<HistoryEntry[]> {
    let log = this.logs.get(canvasId);
    if (!log) {
      log = this.load(canvasId).then(
        (text) =>
          text
            .split("\n")
            .filter(Boolean)
            .flatMap((line) => {
              try {
                const entry: unknown = JSON.parse(line);
                return isEntry(entry) ? [entry] : [];
              } catch {
                return [];
              }
            }),
        (err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") return [];
          throw err;
        },
      );
      log = log.then((entries) => this.renameRobots(canvasId, entries));
      this.logs.set(canvasId, log);
    }
    return log;
  }

  /** Renames old robot names ("Robot Ada" → "🤖 Ada") in a log just read, and saves it if any changed. */
  private renameRobots(canvasId: string, entries: HistoryEntry[]): HistoryEntry[] {
    let changed = false;
    for (const entry of entries) {
      if (entry.by === null) continue;
      const by = currentName(entry.by);
      if (by !== entry.by) {
        entry.by = by;
        changed = true;
      }
    }
    if (changed) {
      const copy = structuredClone(entries);
      void this.enqueue(canvasId, () => this.rewrite(canvasId, copy));
    }
    return entries;
  }

  /** Adds an entry to the canvas's log. */
  async add(canvasId: string, entry: HistoryEntry): Promise<void> {
    const entries = await this.read(canvasId);
    entries.push(entry);
    const file = this.file(canvasId);
    const compact = entries.length > COMPACT_AT;
    if (compact) entries.splice(0, entries.length - LIMITS.historyMax);
    const kept = compact ? structuredClone(entries) : [];
    await this.enqueue(canvasId, async () => {
      if (compact) return this.rewrite(canvasId, kept);
      const db = database();
      if (db) await this.insert(db, canvasId, entry);
      else await appendFile(file, `${JSON.stringify(entry)}\n`);
    });
  }

  /** Deletes the canvas's history (the canvas was deleted). */
  async remove(canvasId: string): Promise<void> {
    this.logs.delete(canvasId);
    await this.enqueue(canvasId, async () => {
      const db = database();
      if (db) {
        await db.query("DELETE FROM history WHERE canvas_id = $1", [canvasId]);
        return;
      }
      try {
        await unlink(this.file(canvasId));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    });
  }

  /** Waits for queued writes (at shutdown). */
  async flush(): Promise<void> {
    await Promise.all(this.queues.values());
  }

  private enqueue(canvasId: string, task: () => Promise<void>): Promise<void> {
    const next = (this.queues.get(canvasId) ?? Promise.resolve()).then(task).catch((err) => {
      console.error(`Failed to save the history of canvas ${canvasId}:`, err);
    });
    this.queues.set(canvasId, next);
    void next.then(() => {
      if (this.queues.get(canvasId) === next) this.queues.delete(canvasId);
    });
    return next;
  }
}

/**
 * What the canvas and its threads still show of their past, as history entries: the canvas's
 * creation, each thread's start, replies, edits (the time only), and resolves, reopens and moves.
 * Only entries before `before` (when recording began), so they don't repeat recorded ones.
 * Renames, locks, likes and deleted comments and threads leave no trace, so they aren't here.
 */
export function rebuiltHistory(canvas: Canvas, threads: Thread[], before: string | null): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  const add = (type: HistoryType, at: string, by: string | null, fields: Partial<HistoryEntry> = {}) => {
    if (before === null || at < before)
      entries.push({ id: `rebuilt:${type}:${fields.threadId ?? canvas.id}:${at}:${entries.length}`, type, at, by, ...fields, recorded: false });
  };
  add("canvas.created", canvas.createdAt, canvas.createdBy);
  for (const thread of threads) {
    const subject = subjectOf(thread);
    const threadId = thread.id;
    const first = thread.comments[0];
    if (first) add("thread.created", thread.createdAt, first.author, { threadId, subject });
    for (const comment of thread.comments) {
      if (comment !== first && !comment.deleted) add("comment.added", comment.createdAt, comment.author, { threadId, subject, to: excerpt(comment.body) });
      if (comment.editedAt && !comment.deleted) add("comment.edited", comment.editedAt, comment.author, { threadId, subject, to: excerpt(comment.body) });
    }
    for (const event of thread.events) {
      const type = event.type === "resolved" ? "thread.resolved" : event.type === "reopened" ? "thread.reopened" : "thread.moved";
      add(type, event.at, event.by, { threadId, subject });
    }
  }
  return entries;
}

/** Recorded and rebuilt entries together, latest first, all of them. */
function fullHistory(canvas: Canvas, threads: Thread[], recorded: HistoryEntry[]): { entries: HistoryEntry[]; since: string | null } {
  const since = recorded[0]?.at ?? null;
  const entries = [...rebuiltHistory(canvas, threads, since), ...recorded];
  entries.sort((a, b) => b.at.localeCompare(a.at));
  return { entries, since };
}

/** Recorded and rebuilt entries together, latest first, at most LIMITS.historyMax. */
export function historyOf(canvas: Canvas, threads: Thread[], recorded: HistoryEntry[]): { entries: HistoryEntry[]; since: string | null } {
  const { entries, since } = fullHistory(canvas, threads, recorded);
  return { entries: entries.slice(0, LIMITS.historyMax), since };
}

/** What one person did on the given canvases, with each entry's canvas, latest first, at most LIMITS.historyMax. */
export function personHistory(name: string, sources: { canvas: Canvas; threads: Thread[]; recorded: HistoryEntry[] }[]): PersonEntry[] {
  const entries: PersonEntry[] = [];
  for (const { canvas, threads, recorded } of sources) {
    for (const entry of fullHistory(canvas, threads, recorded).entries) {
      if (entry.by === name) entries.push({ ...entry, canvasId: canvas.id, canvasName: canvas.name });
    }
  }
  entries.sort((a, b) => b.at.localeCompare(a.at));
  return entries.slice(0, LIMITS.historyMax);
}
