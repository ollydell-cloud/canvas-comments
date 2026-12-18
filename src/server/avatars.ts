import { textFileFor, type TextFile } from "./persistence.js";
import { AVATAR_COLOR_PATTERN, type Avatars } from "../shared/protocol.js";

/**
 * Avatar colour per username, kept in memory and saved to `<dir>/avatars.json`.
 * There are no accounts, so a name's colour is whatever was chosen last with it.
 */
export class AvatarStore {
  private avatars: Avatars = {};
  private writing: Promise<void> = Promise.resolve();

  private readonly file: TextFile;

  constructor(file: string) {
    this.file = textFileFor(file);
  }

  async load(): Promise<void> {
    try {
      const text = await this.file.read();
      const data = text === null ? null : (JSON.parse(text) as unknown);
      if (data && typeof data === "object") {
        for (const [name, color] of Object.entries(data)) {
          if (typeof color === "string" && AVATAR_COLOR_PATTERN.test(color)) this.avatars[name] = color.toLowerCase();
        }
      }
    } catch (err) {
      console.warn("Skipping unreadable avatars:", err);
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
    this.writing = this.writing.then(() => this.file.write(data)).catch((err) => console.error("Failed to save avatars:", err));
    return true;
  }

  flush(): Promise<void> {
    return this.writing;
  }
}
