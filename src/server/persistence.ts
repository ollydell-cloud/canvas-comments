import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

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
