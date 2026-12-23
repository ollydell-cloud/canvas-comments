import { UploadStore, type UploadType } from "./uploads.js";

/**
 * How many bytes of new picture files each person may upload in a rolling window (a day by
 * default), on top of the rate limit's pace (rateLimit.ts, "uploads"). A person is a signed-in
 * account, or else a visitor's address (personFor() in index.ts). Kept in hourly totals, in
 * memory only: no addresses are written to disk, and a restart starts everyone afresh.
 */
export class UploadQuota {
  /** Per person: bytes by the start of the hour they were uploaded in, oldest first. */
  private readonly used = new Map<string, { hour: number; bytes: number }[]>();

  constructor(
    readonly limitBytes: number,
    readonly windowMs = 24 * 60 * 60 * 1000,
    private readonly now: () => number = Date.now,
    private readonly slotMs = 60 * 60 * 1000,
  ) {}

  /** The person's hourly totals still in the window, dropping older ones: an hour's total leaves 24 hours after the hour began, so never later than a day after its uploads. */
  private recent(person: string): { hour: number; bytes: number }[] {
    const since = this.now() - this.windowMs;
    const slots = (this.used.get(person) ?? []).filter((s) => s.hour > since);
    if (slots.length) this.used.set(person, slots);
    else this.used.delete(person);
    return slots;
  }

  /** Bytes the person has uploaded in the window. */
  usedBy(person: string): number {
    return this.recent(person).reduce((sum, s) => sum + s.bytes, 0);
  }

  /**
   * Counts `bytes` against the person if they fit in what's left. If not, nothing is counted, and
   * `retryAfterS` is how long until enough of the window has passed for them to fit.
   */
  take(person: string, bytes: number): { ok: true } | { ok: false; retryAfterS: number } {
    const slots = this.recent(person);
    let total = slots.reduce((sum, s) => sum + s.bytes, 0);
    if (total + bytes > this.limitBytes) {
      if (bytes > this.limitBytes) return { ok: false, retryAfterS: Math.ceil(this.windowMs / 1000) };
      // The oldest hours leave the window first: wait until enough have gone.
      for (const s of slots) {
        total -= s.bytes;
        if (total + bytes <= this.limitBytes) {
          return { ok: false, retryAfterS: Math.max(1, Math.ceil((s.hour + this.windowMs - this.now()) / 1000)) };
        }
      }
    }
    const hour = Math.floor(this.now() / this.slotMs) * this.slotMs;
    const last = slots.at(-1);
    if (last?.hour === hour) last.bytes += bytes;
    else this.used.set(person, [...slots, { hour, bytes }]);
    return { ok: true };
  }

  /** Gives bytes back, for an upload that couldn't be saved after all. */
  refund(person: string, bytes: number): void {
    const slots = this.recent(person);
    for (let i = slots.length - 1; i >= 0 && bytes > 0; i--) {
      const back = Math.min(slots[i]!.bytes, bytes);
      slots[i]!.bytes -= back;
      bytes -= back;
    }
  }

  /** Forgets people with nothing left in the window, so the map doesn't grow for ever. */
  sweep(): void {
    for (const person of this.used.keys()) this.recent(person);
  }

  get size(): number {
    return this.used.size;
  }
}

/** How long to wait, in words: "40 minutes", "3 hours". */
export function waitWords(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return minutes === 1 ? "a minute" : `${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "an hour" : `${hours} hours`;
}

/** Keeps a new file, counted against its person's quota unless the server has it already; or how long until there's room for it. */
export async function keepWithin(
  quota: UploadQuota,
  uploads: Pick<UploadStore, "has" | "save">,
  person: string,
  data: Buffer,
  type: UploadType,
): Promise<{ ok: true; file: string } | { ok: false; retryAfterS: number }> {
  const counted = (await uploads.has(UploadStore.nameOf(data, type))) ? 0 : data.length;
  const room = counted > 0 ? quota.take(person, counted) : { ok: true as const };
  if (!room.ok) return room;
  try {
    return { ok: true, file: await uploads.save(data, type) };
  } catch (err) {
    quota.refund(person, counted);
    throw err;
  }
}
