import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UploadStore } from "./uploads.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "uploads-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const HOUR = 60 * 60 * 1000;

describe("UploadStore", () => {
  it("keeps the same bytes once, named by their hash and type", async () => {
    const store = new UploadStore(path.join(dir, "uploads"));
    await store.init();
    const a = await store.save(Buffer.from([1, 2, 3]), "png");
    const b = await store.save(Buffer.from([1, 2, 3]), "png");
    expect(a).toMatch(/^[0-9a-f]{64}\.png$/);
    expect(b).toBe(a);
    expect(await readdir(path.join(dir, "uploads"))).toEqual([a]);
    expect([...(await store.read(a))]).toEqual([1, 2, 3]);
    expect(await store.has(a)).toBe(true);
    expect(await store.has(`${"f".repeat(64)}.png`)).toBe(false);
  });

  it("refuses names that aren't an upload's", async () => {
    const store = new UploadStore(dir);
    expect(await store.has("../secret.json")).toBe(false);
    await expect(store.read("../secret.json")).rejects.toThrow();
  });

  it("prunes files no picture uses, once they're older than the grace period", async () => {
    const store = new UploadStore(dir);
    await store.init();
    const used = await store.save(Buffer.from("used"), "webp");
    const unused = await store.save(Buffer.from("unused"), "jpeg");
    const fresh = await store.save(Buffer.from("fresh"), "gif");
    const old = new Date(Date.now() - 2 * HOUR);
    await utimes(path.join(dir, used), old, old);
    await utimes(path.join(dir, unused), old, old);
    expect(await store.prune(new Set([used]), HOUR)).toBe(1);
    expect((await readdir(dir)).sort()).toEqual([used, fresh].sort());
  });
});
