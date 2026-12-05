import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { AVATAR_COLOR_PATTERN, type Avatars } from "../shared/protocol.js";

/**
 * Avatar colour per username, kept in memory and saved to `<dir>/avatars.json`.
 * There are no accounts, so a name's colour is whatever was chosen last with it.
 */
export class AvatarStore {
  private avatars: Avatars = {};
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      const data = JSON.parse(await readFile(this.file, "utf8")) as unknown;
      if (data && typeof data === "object") {
        for (const [name, color] of Object.entries(data)) {
          if (typeof color === "string" && AVATAR_COLOR_PATTERN.test(color)) this.avatars[name] = color.toLowerCase();
        }
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Skipping unreadable ${this.file}:`, err);
    }
  }

  all(): Avatars {
    return { ...this.avatars };
  }

  /** Sets a name's colour. Returns true if it changed (and is being saved). */
  set(name: string, color: string): boolean {
    const value = color.toLowerCase();
    if (this.avatars[name] === value) return false;
    this.avatars[name] = value;
    const data = JSON.stringify(this.avatars, null, 2);
    // Same approach as ThreadStore: queued, written to a temp file, then renamed.
    this.writing = this.writing
      .then(async () => {
        await writeFile(`${this.file}.tmp`, data, "utf8");
        await rename(`${this.file}.tmp`, this.file);
      })
      .catch((err) => console.error("Failed to save avatars:", err));
    return true;
  }

  flush(): Promise<void> {
    return this.writing;
  }
}
