import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";
import { ITEM_KINDS, ItemsBackend } from "./persistence.js";

/**
 * Backups of the whole data folder: `GET /api/export` sends every file as one gzipped JSON bundle,
 * and `scripts/restore-backup.mjs` writes a bundle back into a data folder. Text files (JSON, JSON
 * lines) are kept as text, anything else (thumbnails, uploaded pictures) as base64. The `cache` folder holds files
 * the server downloads again by itself (the IP location database), so it isn't backed up; nor is
 * the `secrets` folder (people's API keys, encrypted): after a restore they add them again.
 */
export interface BackupFile {
  path: string; // relative, with "/" separators
  encoding: "utf8" | "base64";
  data: string;
}

export interface Backup {
  format: "canvas-comments-backup";
  version: 1;
  exportedAt: string;
  files: BackupFile[];
}

/** The shortest export token accepted: anything shorter is treated as not set. */
export const MIN_TOKEN_LENGTH = 32;

/** Whether an Authorization header carries the export token, compared in constant time. */
export function exportAuthorized(header: string | undefined, token: string | undefined): boolean {
  if (!token || token.length < MIN_TOKEN_LENGTH || !header?.startsWith("Bearer ")) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(header.slice("Bearer ".length)), digest(token));
}

const TEXT = new Set([".json", ".jsonl"]);
/** A folder under the data folder for files that can be downloaded again: left out of backups. */
export const CACHE_DIR = "cache";
/** A folder under the data folder for secrets (people's API keys, apiKeys.ts): never backed up, even encrypted. */
export const SECRETS_DIR = "secrets";

/** Every file under `root`, except half-written temporary ones and the cache and secrets folders. */
export async function exportData(root: string, now = new Date()): Promise<Backup> {
  const files: BackupFile[] = [];
  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (dir !== root || (entry.name !== CACHE_DIR && entry.name !== SECRETS_DIR)) await walk(full);
      } else if (entry.isFile() && !entry.name.endsWith(".tmp")) {
        const text = TEXT.has(path.extname(entry.name));
        const bytes = await readFile(full);
        files.push({
          path: path.relative(root, full).split(path.sep).join("/"),
          encoding: text ? "utf8" : "base64",
          data: bytes.toString(text ? "utf8" : "base64"),
        });
      }
    }
  }
  await walk(root);
  return { format: "canvas-comments-backup", version: 1, exportedAt: now.toISOString(), files };
}

/** Where a backup's file goes under `root`; refuses paths that would leave it. */
export function restorePath(root: string, file: string): string {
  const target = path.resolve(root, file);
  if (path.isAbsolute(file) || file.split(/[\\/]/).includes("..") || !target.startsWith(path.resolve(root) + path.sep)) {
    throw new Error(`Refusing to restore outside the data folder: ${file}`);
  }
  return target;
}

/** Writes a backup's files into `root` (each through a temporary file). Returns how many. */
export async function restoreData(backup: Backup, root: string): Promise<number> {
  if (backup?.format !== "canvas-comments-backup" || backup.version !== 1 || !Array.isArray(backup.files)) {
    throw new Error("Not a Canvas Comments backup");
  }
  for (const file of backup.files) {
    const target = restorePath(root, file.path);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(`${target}.tmp`, Buffer.from(file.data, file.encoding));
    await rename(`${target}.tmp`, target);
  }
  return backup.files.length;
}

/**
 * The same bundle from Postgres: each document as `<collection>/<id>.json` (whole-file stores as
 * `<name>.json`), each canvas's history as `history/<canvasId>.jsonl`, thumbnails as
 * `thumbnails/<canvasId>.<type>` and uploaded image files as `uploads/<name>`. The `secrets` table is left out, as the secrets folder is.
 */
export async function exportDatabase(pool: Pick<Pool, "query" | "connect">, now = new Date()): Promise<Backup> {
  const files: BackupFile[] = [];
  const json = (data: unknown) => JSON.stringify(data, null, 2);
  const docs = await pool.query<{ collection: string; id: string; data: unknown }>("SELECT collection, id, data FROM documents ORDER BY collection, id");
  for (const d of docs.rows) {
    files.push({ path: d.collection === "state" ? `${d.id}.json` : `${d.collection}/${d.id}.json`, encoding: "utf8", data: json(d.data) });
  }
  for (const kind of ITEM_KINDS) {
    const entries = await new ItemsBackend<{ id: string }>(pool, kind).readAll((_v): _v is { id: string } => true);
    for (const e of entries) files.push({ path: `${kind}/${e.id}.json`, encoding: "utf8", data: json(e) });
  }
  const history = await pool.query<{ canvas_id: string; data: unknown }>("SELECT canvas_id, data FROM history ORDER BY canvas_id, seq");
  const logs = new Map<string, string>();
  for (const h of history.rows) logs.set(h.canvas_id, `${logs.get(h.canvas_id) ?? ""}${JSON.stringify(h.data)}\n`);
  for (const [canvasId, text] of logs) files.push({ path: `history/${canvasId}.jsonl`, encoding: "utf8", data: text });
  const pictures = await pool.query<{ canvas_id: string; type: string; data: Buffer }>("SELECT canvas_id, type, data FROM thumbnails ORDER BY canvas_id, type");
  for (const t of pictures.rows) files.push({ path: `thumbnails/${t.canvas_id}.${t.type}`, encoding: "base64", data: t.data.toString("base64") });
  const uploads = await pool.query<{ name: string; data: Buffer }>("SELECT name, data FROM uploads ORDER BY name");
  for (const u of uploads.rows) files.push({ path: `uploads/${u.name}`, encoding: "base64", data: u.data.toString("base64") });
  return { format: "canvas-comments-backup", version: 1, exportedAt: now.toISOString(), files };
}
