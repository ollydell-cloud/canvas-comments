import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TemplatePreviews, ThumbnailStore } from "./thumbnails.js";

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

describe("TemplatePreviews", () => {
  const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]);

  it("gives a type's picture with its fingerprint", async () => {
    await writeFile(path.join(dir, "keys.json"), JSON.stringify({ shapes: "v1-abc" }));
    await writeFile(path.join(dir, "shapes.webp"), WEBP);
    const preview = await new TemplatePreviews(dir).get("shapes");
    expect(preview?.thumbnail).toEqual({ key: "v1-abc", type: "webp" });
    expect(preview?.data.equals(WEBP)).toBe(true);
  });

  it("gives nothing for blank canvases, or when the picture or its key is missing or not a WebP", async () => {
    await writeFile(path.join(dir, "keys.json"), JSON.stringify({ blank: "v1-a", demo: "v1-b", planets: "v1-c" }));
    await writeFile(path.join(dir, "blank.webp"), WEBP);
    await writeFile(path.join(dir, "planets.webp"), Buffer.from("not an image"));
    await writeFile(path.join(dir, "ceramics.webp"), WEBP); // no key
    const previews = new TemplatePreviews(dir);
    for (const template of ["blank", "demo", "planets", "ceramics"] as const) {
      expect(await previews.get(template)).toBeNull();
    }
  });

  it("gives nothing when the previews weren't built", async () => {
    expect(await new TemplatePreviews(path.join(dir, "missing")).get("demo")).toBeNull();
  });
});
