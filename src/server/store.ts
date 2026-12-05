import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Anchor, Thread } from "../shared/protocol.js";

/**
 * Where threads saved before every thread needed a position are placed: just left of the
 * placeholder items (src/shared/canvasItems.ts: the leftmost starts at x = -460), stacked downwards, at 100%.
 */
const UNPINNED_START = { x: -520, y: -240, step: 48 };

/** Fills in fields added after a thread file was written, so older files keep loading. */
function upgrade(thread: Thread): Thread {
  if (thread.anchor) thread.anchor.zoom ??= null;
  thread.resolved ??= false;
  thread.resolvedBy ??= null;
  thread.resolvedAt ??= null;
  for (const c of thread.comments) c.editedAt ??= null;
  // Threads resolved before events were recorded: their current resolution is the one event known.
  thread.events ??=
    thread.resolved && thread.resolvedBy && thread.resolvedAt ? [{ type: "resolved", by: thread.resolvedBy, at: thread.resolvedAt }] : [];
  return thread;
}

/**
 * Keeps every thread in memory and persists each one to `<dir>/<threadId>.json`.
 * Writes for the same thread are queued so they land in order, and each write
 * goes to a temp file first and is renamed into place, so a crash never leaves
 * a half-written file.
 */
export class ThreadStore {
  private readonly threads = new Map<string, Thread>();
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly dir: string) {}

  async load(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const unpinned: Thread[] = [];
    for (const name of await readdir(this.dir)) {
      if (!name.endsWith(".json")) continue;
      const file = path.join(this.dir, name);
      try {
        const thread = JSON.parse(await readFile(file, "utf8")) as Thread;
        if (typeof thread.id !== "string" || !Array.isArray(thread.comments)) {
          throw new Error("not a thread");
        }
        this.threads.set(thread.id, upgrade(thread));
        if (!thread.anchor) unpinned.push(thread);
      } catch (err) {
        console.warn(`Skipping unreadable thread file ${file}:`, err);
      }
    }

    // Every thread needs a position. Give older ones without one a place, oldest first, and save it.
    unpinned.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const [i, thread] of unpinned.entries()) {
      const anchor: Anchor = { objectId: null, x: UNPINNED_START.x, y: UNPINNED_START.y + i * UNPINNED_START.step, zoom: 1 };
      thread.anchor = anchor;
      console.log(`Thread ${thread.id} had no position; pinned at ${anchor.x}, ${anchor.y}`);
      await this.save(thread);
    }
  }

  get size(): number {
    return this.threads.size;
  }

  list(): Thread[] {
    return [...this.threads.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string): Thread | undefined {
    return this.threads.get(id);
  }

  save(thread: Thread): Promise<void> {
    this.threads.set(thread.id, thread);
    const data = JSON.stringify(thread, null, 2);
    const file = this.fileFor(thread.id);
    return this.enqueue(thread.id, async () => {
      const tmp = `${file}.tmp`;
      await writeFile(tmp, data, "utf8");
      await rename(tmp, file);
    });
  }

  remove(id: string): Promise<void> {
    this.threads.delete(id);
    return this.enqueue(id, async () => {
      try {
        await unlink(this.fileFor(id));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    });
  }

  /** Resolves once every queued write has finished. */
  async flush(): Promise<void> {
    await Promise.all(this.queues.values());
  }

  private fileFor(id: string): string {
    // Ids are server-generated UUIDs; refuse anything else so a name can never leave the folder.
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error(`Invalid thread id: ${id}`);
    return path.join(this.dir, `${id}.json`);
  }

  private enqueue(id: string, task: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const next = previous.then(task).catch((err) => {
      console.error(`Failed to persist thread ${id}:`, err);
    });
    this.queues.set(id, next);
    void next.then(() => {
      if (this.queues.get(id) === next) this.queues.delete(id);
    });
    return next;
  }
}
