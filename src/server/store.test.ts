import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThreadStore } from "./store.js";
import { createThread } from "./threads.js";

const ID_A = "00000000-0000-4000-8000-00000000000a";
const ID_B = "00000000-0000-4000-8000-00000000000b";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "canvas-comments-store-"));
  // Loading reports skipped and repositioned files; keep test output quiet.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const writeJson = (name: string, value: unknown) => writeFile(path.join(dir, name), JSON.stringify(value));
const readJson = async (id: string) => JSON.parse(await readFile(path.join(dir, `${id}.json`), "utf8"));

describe("ThreadStore", () => {
  it("saves a thread to a file, and loads it back", async () => {
    const store = new ThreadStore(dir);
    await store.load();
    const thread = createThread("Ann", "Hello", { objectId: null, x: 1, y: 2, zoom: 1 });
    await store.save(thread);

    const reloaded = new ThreadStore(dir);
    await reloaded.load();
    expect(reloaded.get(thread.id)).toEqual(thread);
    expect(await readdir(dir)).toEqual([`${thread.id}.json`]); // no temp file left behind
  });

  it("fills in fields that older files don't have", async () => {
    await writeJson(`${ID_A}.json`, {
      id: ID_A,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      anchor: { objectId: null, x: 5, y: 6 },
      comments: [{ id: "c1", parentId: null, author: "Ann", body: "Hi", createdAt: "2026-01-01T00:00:00.000Z", likes: [], deleted: false }],
    });
    const store = new ThreadStore(dir);
    await store.load();
    expect(store.get(ID_A)).toMatchObject({
      anchor: { objectId: null, x: 5, y: 6, zoom: null },
      resolved: false,
      resolvedBy: null,
      resolvedAt: null,
      comments: [{ editedAt: null }],
      events: [],
    });
  });

  it("gives threads resolved before events were recorded their resolution as an event", async () => {
    await writeJson(`${ID_A}.json`, {
      id: ID_A,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      anchor: { objectId: null, x: 0, y: 0, zoom: 1 },
      resolved: true,
      resolvedBy: "Bob",
      resolvedAt: "2026-01-02T00:00:00.000Z",
      comments: [],
    });
    const store = new ThreadStore(dir);
    await store.load();
    expect(store.get(ID_A)!.events).toEqual([{ type: "resolved", by: "Bob", at: "2026-01-02T00:00:00.000Z" }]);
  });

  it("gives threads without a position one, oldest first, and saves it", async () => {
    const legacy = (id: string, createdAt: string) => ({ id, createdAt, updatedAt: createdAt, comments: [] });
    await writeJson(`${ID_B}.json`, legacy(ID_B, "2026-01-02T00:00:00.000Z"));
    await writeJson(`${ID_A}.json`, legacy(ID_A, "2026-01-01T00:00:00.000Z"));
    const store = new ThreadStore(dir);
    await store.load();
    await store.flush();

    const a = store.get(ID_A)!.anchor;
    const b = store.get(ID_B)!.anchor;
    expect(a).toMatchObject({ objectId: null, zoom: 1 });
    expect(b.x).toBe(a.x);
    expect(b.y).toBeGreaterThan(a.y); // the newer one is stacked below
    expect((await readJson(ID_A)).anchor).toEqual(a);
  });

  it("skips files that aren't threads", async () => {
    await writeFile(path.join(dir, "broken.json"), "{ not json");
    await writeJson("other.json", { hello: "world" });
    await writeFile(path.join(dir, "notes.txt"), "ignored");
    const store = new ThreadStore(dir);
    await store.load();
    expect(store.size).toBe(0);
  });

  it("lists threads newest first", async () => {
    const store = new ThreadStore(dir);
    await store.load();
    const older = createThread("Ann", "One", { objectId: null, x: 0, y: 0, zoom: 1 });
    const newer = createThread("Ann", "Two", { objectId: null, x: 0, y: 0, zoom: 1 });
    older.createdAt = "2026-01-01T00:00:00.000Z";
    newer.createdAt = "2026-01-02T00:00:00.000Z";
    await store.save(older);
    await store.save(newer);
    expect(store.list().map((t) => t.id)).toEqual([newer.id, older.id]);
  });

  it("removes a thread and its file", async () => {
    const store = new ThreadStore(dir);
    await store.load();
    const thread = createThread("Ann", "Bye", { objectId: null, x: 0, y: 0, zoom: 1 });
    await store.save(thread);
    await store.remove(thread.id);
    expect(store.get(thread.id)).toBeUndefined();
    expect(await readdir(dir)).toEqual([]);
  });

  it("refuses ids that could name a file outside the folder", () => {
    const store = new ThreadStore(dir);
    const thread = createThread("Ann", "x", { objectId: null, x: 0, y: 0, zoom: 1 });
    thread.id = "../escape";
    expect(() => store.save(thread)).toThrow("Invalid thread id");
  });
});
