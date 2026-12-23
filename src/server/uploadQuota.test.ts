import { describe, expect, it } from "vitest";
import { keepWithin, UploadQuota, waitWords } from "./uploadQuota.js";
import { UploadStore, type UploadType } from "./uploads.js";

const HOUR = 60 * 60 * 1000;
const MB = 1024 * 1024;

function quota(limitMb = 10) {
  let now = 1_000 * HOUR;
  const q = new UploadQuota(limitMb * MB, 24 * HOUR, () => now);
  return { q, advance: (ms: number) => (now += ms) };
}

describe("UploadQuota", () => {
  it("counts each person's uploads up to the limit", () => {
    const { q } = quota();
    expect(q.take("a", 6 * MB).ok).toBe(true);
    expect(q.take("a", 4 * MB).ok).toBe(true);
    expect(q.usedBy("a")).toBe(10 * MB);
    expect(q.take("a", 1).ok).toBe(false);
    expect(q.take("b", 10 * MB).ok).toBe(true);
  });

  it("refuses without counting, and says when the oldest uploads leave the window", () => {
    const { q, advance } = quota();
    q.take("a", 6 * MB);
    advance(5 * HOUR);
    q.take("a", 4 * MB);
    const refused = q.take("a", 3 * MB);
    expect(refused).toEqual({ ok: false, retryAfterS: 19 * 60 * 60 });
    expect(q.usedBy("a")).toBe(10 * MB);
    advance(19 * HOUR);
    expect(q.take("a", 3 * MB).ok).toBe(true);
    expect(q.usedBy("a")).toBe(7 * MB);
  });

  it("refuses a file bigger than the whole quota for a full window", () => {
    const { q } = quota(1);
    expect(q.take("a", 2 * MB)).toEqual({ ok: false, retryAfterS: 24 * 60 * 60 });
  });

  it("gives back a refund", () => {
    const { q } = quota();
    q.take("a", 8 * MB);
    q.refund("a", 8 * MB);
    expect(q.usedBy("a")).toBe(0);
    expect(q.take("a", 10 * MB).ok).toBe(true);
  });

  it("forgets people once their uploads leave the window", () => {
    const { q, advance } = quota();
    q.take("a", MB);
    expect(q.size).toBe(1);
    advance(25 * HOUR);
    q.sweep();
    expect(q.size).toBe(0);
  });
});

describe("waitWords", () => {
  it("rounds up to minutes or hours", () => {
    expect(waitWords(20)).toBe("a minute");
    expect(waitWords(40 * 60)).toBe("40 minutes");
    expect(waitWords(60 * 60)).toBe("an hour");
    expect(waitWords(19 * 60 * 60 + 1)).toBe("20 hours");
  });
});

describe("keeping a file within the quota", () => {
  /** Files kept in memory; `broken` ones can't be saved. */
  const store = (broken = false) => {
    const names = new Set<string>();
    return {
      has: async (name: string) => names.has(name),
      async save(data: Buffer, type: UploadType) {
        if (broken) throw new Error("The disk is full");
        const name = UploadStore.nameOf(data, type);
        names.add(name);
        return name;
      },
    };
  };
  const [first, second] = [Buffer.alloc(60, 1), Buffer.alloc(60, 2)];

  it("counts new files for each person, and nothing for one that's here", async () => {
    const [quota, uploads] = [new UploadQuota(100), store()];
    expect(await keepWithin(quota, uploads, "Ann", first, "png")).toEqual({ ok: true, file: UploadStore.nameOf(first, "png") });
    expect(await keepWithin(quota, uploads, "Ann", first, "png")).toMatchObject({ ok: true });
    expect(quota.usedBy("Ann")).toBe(60);
    expect(await keepWithin(quota, uploads, "Ann", second, "png")).toMatchObject({ ok: false });
    expect(await uploads.has(UploadStore.nameOf(second, "png"))).toBe(false);
    expect(await keepWithin(quota, uploads, "Ben", second, "png")).toMatchObject({ ok: true });
  });

  it("counts nothing for one that couldn't be saved", async () => {
    const quota = new UploadQuota(100);
    await expect(keepWithin(quota, store(true), "Ann", first, "png")).rejects.toThrow("full");
    expect(quota.usedBy("Ann")).toBe(0);
  });
});
