import { type Reads, READS_MAX, withRead } from "../shared/newForYou.js";
import { LIMITS, type Thread } from "../shared/protocol.js";
import { textFileFor, type TextFile } from "./persistence.js";
import { UserError } from "./threads.js";

/**
 * When each signed-in person last read each thread, by account, in memory and in `<DATA_DIR>/reads.json`. Only that person is
 * told. Someone who only typed a name keeps theirs in the browser. See DECISIONS.md (191).
 */
export class ReadStore {
  private readonly byAccount = new Map<string, Reads>();
  private writing: Promise<void> = Promise.resolve();
  private readonly file: TextFile;

  constructor(file: string) {
    this.file = textFileFor(file);
  }

  async load(): Promise<void> {
    try {
      const text = await this.file.read();
      const data = text === null ? null : (JSON.parse(text) as unknown);
      if (typeof data !== "object" || data === null) return;
      for (const [id, reads] of Object.entries(data as Record<string, Partial<Reads> | null>)) {
        if (typeof reads?.since === "string" && typeof reads.threads === "object" && reads.threads !== null)
          this.byAccount.set(id, { since: reads.since, threads: reads.threads });
      }
    } catch (err) {
      console.warn("Skipping unreadable read marks:", err);
    }
  }

  /** Someone's, which begin now if they have none yet. */
  of(accountId: string, now = new Date().toISOString()): Reads {
    const known = this.byAccount.get(accountId);
    if (known) return known;
    const reads: Reads = { since: now, threads: {} };
    this.byAccount.set(accountId, reads);
    this.save();
    return reads;
  }

  /** Marks threads read. Whether that changed anything. */
  read(accountId: string, threads: Readonly<Record<string, string>>): boolean {
    const before = this.of(accountId);
    const after = withRead(before, threads);
    if (after === before) return false;
    this.byAccount.set(accountId, after);
    this.save();
    return true;
  }

  /** Forgets threads that are gone with their canvas. */
  forget(threadIds: readonly string[]): void {
    const gone = new Set(threadIds);
    let changed = false;
    for (const [id, { since, threads }] of this.byAccount) {
      const left = Object.entries(threads).filter(([thread]) => !gone.has(thread));
      if (left.length === Object.keys(threads).length) continue;
      this.byAccount.set(id, { since, threads: Object.fromEntries(left) });
      changed = true;
    }
    if (changed) this.save();
  }

  private save(): void {
    const data = JSON.stringify(Object.fromEntries(this.byAccount));
    this.writing = this.writing.then(() => this.file.write(data)).catch((err) => console.error("Failed to save read marks:", err));
  }

  flush(): Promise<void> {
    return this.writing;
  }
}

/** What someone who only typed a name has read, as their browser has it: used to count what's new for them, and never kept. */
export function cleanReads(value: unknown): Reads {
  const { since, threads } = (typeof value === "object" && value !== null ? value : {}) as Partial<Reads>;
  const isList = typeof threads === "object" && threads !== null && !Array.isArray(threads);
  if (typeof since !== "string" || !isList) throw new UserError("Invalid list of threads.");
  const entries = Object.entries(threads);
  if (entries.length > READS_MAX || !entries.every(([, at]) => typeof at === "string")) throw new UserError("Invalid list of threads.");
  return { since, threads: Object.fromEntries(entries) };
}

/** Which threads someone says they've read, up to when: only ones there are, and never past their last comment. */
export function cleanRead(value: unknown, thread: (id: string) => Thread | undefined): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new UserError("Invalid list of threads.");
  const entries = Object.entries(value);
  if (entries.length > LIMITS.batchMax) throw new UserError(`Choose at most ${LIMITS.batchMax} threads at once.`);
  return Object.fromEntries(
    entries.flatMap(([id, at]) => {
      // The time of a comment that's there, so a made-up one can't hide what's still to come.
      const seen =
        typeof at === "string"
          ? thread(id)
              ?.comments.filter((c) => c.createdAt <= at)
              .at(-1)
          : undefined;
      return seen ? [[id, seen.createdAt]] : [];
    }),
  );
}
