import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThumbnailStore } from "./thumbnails.js";

const ID = "00000000-0000-4000-8000-00000000000a";
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "canvas-comments-thumbnails-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("ThumbnailStore", () => {
  it("saves, reads and replaces a canvas's thumbnail, removing the file of another type", async () => {
    const thumbnails = new ThumbnailStore(path.join(dir, "thumbnails"));
    await thumbnails.init();
    await thumbnails.save(ID, "png", Buffer.from("one"));
    expect((await thumbnails.read(ID, "png")).toString()).toBe("one");
    await thumbnails.save(ID, "webp", Buffer.from("two"), "png");
    expect((await thumbnails.read(ID, "webp")).toString()).toBe("two");
    expect(await readdir(path.join(dir, "thumbnails"))).toEqual([`${ID}.webp`]);
  });

  it("removes a thumbnail, and doesn't mind one that isn't there", async () => {
    const thumbnails = new ThumbnailStore(dir);
    await thumbnails.save("demo", "jpeg", Buffer.from("x"));
    await thumbnails.remove("demo", "jpeg");
    await thumbnails.remove("demo", "jpeg");
    expect(await readdir(dir)).toEqual([]);
  });

  it("refuses ids that could name a file outside the folder", () => {
    const thumbnails = new ThumbnailStore(dir);
    expect(() => thumbnails.read("../evil", "png")).toThrow("Invalid canvas id");
  });
});
