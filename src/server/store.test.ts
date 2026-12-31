import { FILL_DEFAULTS } from "../shared/fade.js";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Canvas } from "../shared/protocol.js";
import { DEFAULT_CANVAS_OPTIONS, LIMITS } from "../shared/protocol.js";
import { CanvasStore, ChecklistStore, DiagramStore, ModelStore, NoteStore, ThreadStore, TrashStore, VideoStore, WidgetStore, ShapeStore } from "./store.js";
import { createChecklist, seedChecklists } from "./checklists.js";
import { STARTING_CHECKLISTS } from "../shared/checklist.js";
import { createModel } from "./models.js";
import { DEFAULT_SHAPE } from "../shared/modelLibrary.js";
import { createWidget } from "./widgets.js";
import { createDiagram } from "./diagrams.js";
import { createVideo } from "./videos.js";
import { createNote } from "./notes.js";
import { createThread, deleteCommentKeeping } from "./threads.js";

const ID_A = "00000000-0000-4000-8000-00000000000a";
const ID_B = "00000000-0000-4000-8000-00000000000b";
const DEMO: Canvas = {
  id: "demo",
  name: "Demo canvas",
  template: "demo",
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: null,
  locked: false,
  thumbnail: null,
  robots: 0,
  hiddenItems: [],
  lockedItems: [],
  colours: [],
  ...DEFAULT_CANVAS_OPTIONS,
};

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
    const thread = createThread("Ann", "Hello", { objectId: null, x: 1, y: 2, zoom: 1 }, DEMO);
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
      canvasId: "demo",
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
    const older = createThread("Ann", "One", { objectId: null, x: 0, y: 0, zoom: 1 }, DEMO);
    const newer = createThread("Ann", "Two", { objectId: null, x: 0, y: 0, zoom: 1 }, DEMO);
    older.createdAt = "2026-01-01T00:00:00.000Z";
    newer.createdAt = "2026-01-02T00:00:00.000Z";
    await store.save(older);
    await store.save(newer);
    expect(store.list().map((t) => t.id)).toEqual([newer.id, older.id]);
  });

  it("removes a thread and its file", async () => {
    const store = new ThreadStore(dir);
    await store.load();
    const thread = createThread("Ann", "Bye", { objectId: null, x: 0, y: 0, zoom: 1 }, DEMO);
    await store.save(thread);
    await store.remove(thread.id);
    expect(store.get(thread.id)).toBeUndefined();
    expect(await readdir(dir)).toEqual([]);
  });

  it("refuses ids that could name a file outside the folder", () => {
    const store = new ThreadStore(dir);
    const thread = createThread("Ann", "x", { objectId: null, x: 0, y: 0, zoom: 1 }, DEMO);
    thread.id = "../escape";
    expect(() => store.save(thread)).toThrow("Invalid thread id");
  });
});

describe("old robot names", () => {
  const old = (id: string, author: string, extra: object = {}) => ({
    id,
    parentId: null,
    author,
    body: "Hi",
    createdAt: "2026-01-01T00:00:00.000Z",
    editedAt: null,
    likes: [],
    deleted: false,
    ...extra,
  });

  it('renames "Robot Ada" to "🤖 Ada" in threads, and saves the file', async () => {
    await writeJson(`${ID_A}.json`, {
      id: ID_A,
      canvasId: "demo",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      anchor: { objectId: null, x: 0, y: 0, zoom: 1 },
      resolved: true,
      resolvedBy: "Robot Bo",
      resolvedAt: "2026-01-01T00:00:00.000Z",
      comments: [old("c1", "Ann", { likes: ["Robot Bo", "Ann"] }), old("c2", "Robot Ada")],
      events: [{ type: "resolved", by: "Robot Bo", at: "2026-01-01T00:00:00.000Z" }],
    });
    const store = new ThreadStore(dir);
    await store.load();
    const expected = {
      resolvedBy: "🤖 Bo",
      comments: [{ author: "Ann", likes: ["🤖 Bo", "Ann"] }, { author: "🤖 Ada" }],
      events: [{ by: "🤖 Bo" }],
    };
    expect(store.get(ID_A)).toMatchObject(expected);
    expect(await readJson(ID_A)).toMatchObject(expected);
  });

  it("leaves other names alone, including ones that only look like robots", async () => {
    await writeJson(`${ID_A}.json`, {
      id: ID_A,
      canvasId: "demo",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      anchor: { objectId: null, x: 0, y: 0, zoom: 1 },
      comments: [old("c1", "Robot"), old("c2", "Robot Zorro"), old("c3", "robot ada")],
    });
    const store = new ThreadStore(dir);
    await store.load();
    expect(store.get(ID_A)!.comments.map((c) => c.author)).toEqual(["Robot", "Robot Zorro", "robot ada"]);
  });

  it("renames them in deleted comments kept for undo", async () => {
    await writeJson(`${ID_B}.json`, {
      id: ID_B,
      canvasId: "demo",
      threadId: ID_A,
      by: "Ann",
      at: new Date().toISOString(),
      comment: old(ID_B, "Ann", { likes: ["Robot Cleo"] }),
      removed: [old(ID_B, "Ann", { likes: ["Robot Cleo"] })],
      thread: null,
      order: [ID_B],
    });
    const trash = new TrashStore(dir);
    await trash.load();
    expect(trash.get(ID_B)!.comment.likes).toEqual(["🤖 Cleo"]);
    expect((await readJson(ID_B)).removed[0].likes).toEqual(["🤖 Cleo"]);
  });
});

describe("CanvasStore", () => {
  it("creates the default canvas on first load, starting when the oldest thread did", async () => {
    const store = new CanvasStore(dir);
    await store.load("2025-06-01T00:00:00.000Z");
    expect(store.list()).toEqual([
      {
        id: "demo",
        name: "Demo canvas",
        template: "demo",
        createdAt: "2025-06-01T00:00:00.000Z",
        createdBy: null,
        locked: false,
        thumbnail: null,
        robots: 0,
        hiddenItems: [],
        lockedItems: [],
        colours: [],
        background: "default",
        wallpaper: null,
        grid: "dots",
        snap: false,
      },
    ]);
    expect(await readJson("demo")).toMatchObject({ id: "demo", name: "Demo canvas" });
  });

  it("keeps a renamed default canvas, and loads other canvases", async () => {
    await writeJson("demo.json", { ...DEMO, name: "Launch review" });
    await writeJson(`${ID_A}.json`, { id: ID_A, name: "Sketches", template: "blank", createdAt: DEMO.createdAt, createdBy: "Ann" }); // from before locks
    const store = new CanvasStore(dir);
    await store.load();
    expect(store.get("demo")?.name).toBe("Launch review");
    expect(store.get(ID_A)).toMatchObject({ name: "Sketches", template: "blank", createdBy: "Ann", locked: false, thumbnail: null, robots: 0 });
    expect(store.get(ID_A)).toMatchObject({ background: "default", wallpaper: null, grid: "dots", snap: false }); // from before canvas options and pictures
    expect(store.size).toBe(2);
  });

  it("skips files that aren't canvases", async () => {
    await writeJson(`${ID_A}.json`, { id: ID_A, comments: [] });
    const store = new CanvasStore(dir);
    await store.load();
    expect(store.list().map((c) => c.id)).toEqual(["demo"]);
  });

  it("allows the default canvas's id, and refuses other ids that aren't UUIDs", async () => {
    const store = new CanvasStore(dir);
    expect(() => store.save({ ...DEMO, id: "../evil" })).toThrow("Invalid canvas id");
    expect(() => store.save({ ...DEMO, id: "other" })).toThrow("Invalid canvas id");
    await store.save(DEMO);
    expect(store.get("demo")).toEqual(DEMO);
  });
});

describe("ThreadStore with canvases", () => {
  it("lists one canvas's threads", async () => {
    const store = new ThreadStore(dir);
    await store.load();
    const here = createThread("Ann", "Here", { objectId: null, x: 0, y: 0, zoom: 1 }, DEMO);
    const there = createThread("Ann", "There", { objectId: null, x: 0, y: 0, zoom: 1 }, { ...DEMO, id: ID_B, template: "blank" });
    await store.save(here);
    await store.save(there);
    expect(store.list("demo").map((t) => t.id)).toEqual([here.id]);
    expect(store.list(ID_B).map((t) => t.id)).toEqual([there.id]);
    expect(store.list()).toHaveLength(2);
  });
});

describe("TrashStore", () => {
  const kept = () => {
    const thread = createThread("Ann", "Hello", { objectId: null, x: 0, y: 0, zoom: 1 }, DEMO);
    return deleteCommentKeeping(thread, "Ann", thread.comments[0]!.id).trash!;
  };

  it("saves deleted comments and loads them again", async () => {
    const entry = kept();
    const store = new TrashStore(dir);
    await store.load();
    await store.save(entry);
    const again = new TrashStore(dir);
    await again.load();
    expect(again.get(entry.id)).toEqual(entry);
  });

  it("drops entries older than LIMITS.trashTtlMs, when loading and pruning", async () => {
    const old = { ...kept(), at: new Date(Date.now() - LIMITS.trashTtlMs - 1000).toISOString() };
    const fresh = kept();
    await writeJson(`${old.id}.json`, old);
    const store = new TrashStore(dir);
    await store.load();
    expect(store.get(old.id)).toBeUndefined();
    await store.save(fresh);
    await store.prune(Date.parse(fresh.at) + LIMITS.trashTtlMs + 1);
    await store.flush();
    expect(store.size).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it("drops a deleted canvas's entries", async () => {
    const store = new TrashStore(dir);
    await store.load();
    const a = kept();
    const b = { ...kept(), canvasId: ID_A };
    await Promise.all([store.save(a), store.save(b)]);
    await store.removeCanvas(ID_A);
    expect(store.get(a.id)).toBeDefined();
    expect(store.get(b.id)).toBeUndefined();
  });
});

describe("NoteStore", () => {
  it("keeps a canvas's notes in one file, and loads them back without deleted ones", async () => {
    const store = new NoteStore(dir);
    await store.load();
    const a = createNote("demo", "Ann", 0, 0, "yellow");
    const b = createNote("demo", "Bob", 50, 50, "blue");
    await store.put(a);
    await store.put(b);
    b.deletedAt = new Date().toISOString();
    b.deletedBy = "Bob";
    await store.put(b);
    expect(await readdir(dir)).toEqual(["demo.json"]);

    const reloaded = new NoteStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo").map((n) => n.id)).toEqual([a.id]);
    expect(reloaded.count("demo")).toBe(1);
    expect(reloaded.find("demo", b.id)?.deletedBy).toBe("Bob"); // kept for undo
  });

  it("drops deleted notes that can no longer be restored", async () => {
    const old = { ...createNote("demo", "Ann", 0, 0, "yellow"), deletedAt: new Date(Date.now() - LIMITS.trashTtlMs - 1000).toISOString(), deletedBy: "Ann" };
    await writeJson("demo.json", { id: "demo", notes: [old] });
    const store = new NoteStore(dir);
    await store.load();
    expect(store.find("demo", old.id)).toBeUndefined();
    expect((await readJson("demo")).notes).toEqual([]);
  });
});

describe("layer order", () => {
  it("defaults to when an item was added, for items saved before layers", async () => {
    const note = { ...createNote("demo", "Ann", 0, 0, "yellow"), createdAt: "2026-12-01T10:00:00.000Z" } as Partial<ReturnType<typeof createNote>>;
    delete note.z;
    await writeFile(path.join(dir, "demo.json"), JSON.stringify({ id: "demo", notes: [note] }));
    const store = new NoteStore(dir);
    await store.load();
    expect(store.live("demo")[0]?.z).toBe(Date.parse("2026-12-01T10:00:00.000Z"));
  });
});

describe("ChecklistStore", () => {
  it("adds a canvas's starting checklists once, and remembers it after a deleted one is pruned", async () => {
    const store = new ChecklistStore(dir);
    await store.load();
    expect(store.seeded("demo")).toBe(false);
    await store.seed("demo", seedChecklists("demo", STARTING_CHECKLISTS.demo, "Ann"));
    expect(store.seeded("demo")).toBe(true);
    const added = createChecklist("demo", "Bob", { x: 0, y: 0 }, "Mine", []);
    await store.put(added);
    const seeded = store.find("demo", "checklist")!;
    seeded.deletedAt = new Date(Date.now() - LIMITS.trashTtlMs - 1000).toISOString();
    seeded.deletedBy = "Bob";
    await store.put(seeded);

    const reloaded = new ChecklistStore(dir);
    await reloaded.load();
    expect(reloaded.seeded("demo")).toBe(true);
    expect(reloaded.live("demo").map((c) => c.id)).toEqual([added.id]);
    await reloaded.prune();
    expect(reloaded.seeded("demo")).toBe(true);
    expect(await readJson("demo")).toMatchObject({ id: "demo", seeded: true });
  });
});

describe("DiagramStore", () => {
  it("keeps a canvas's diagrams in one file, and loads them back without deleted ones", async () => {
    const store = new DiagramStore(dir);
    await store.load();
    const a = createDiagram("demo", "Ann", { x: 0, y: 0, source: "flowchart TD\n  A --> B" });
    const b = createDiagram("demo", "Bob", { x: 50, y: 50, source: 'pie\n  "x" : 1' });
    await store.put(a);
    await store.put(b);
    b.deletedAt = new Date().toISOString();
    b.deletedBy = "Bob";
    await store.put(b);
    expect(await readdir(dir)).toEqual(["demo.json"]);
    expect(Object.keys(await readJson("demo"))).toEqual(["id", "diagrams"]);

    const reloaded = new DiagramStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo").map((d) => d.id)).toEqual([a.id]);
    expect(reloaded.live("demo")[0]).not.toHaveProperty("deletedAt");
    expect(reloaded.count("demo")).toBe(1);
    expect(reloaded.find("demo", b.id)?.deletedBy).toBe("Bob");
  });

  it("drops deleted diagrams that can no longer be restored", async () => {
    const old = {
      ...createDiagram("demo", "Ann", { x: 0, y: 0, source: "graph LR" }),
      deletedAt: new Date(Date.now() - LIMITS.trashTtlMs - 1000).toISOString(),
      deletedBy: "Ann",
    };
    await writeJson("demo.json", { id: "demo", diagrams: [old] });
    const store = new DiagramStore(dir);
    await store.load();
    expect(store.find("demo", old.id)).toBeUndefined();
    expect((await readJson("demo")).diagrams).toEqual([]);
  });
});

describe("VideoStore", () => {
  it("keeps a canvas's videos in one file, and loads them back without deleted ones", async () => {
    const store = new VideoStore(dir);
    await store.load();
    const a = createVideo("demo", "Ann", { x: 0, y: 0, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    const b = createVideo("demo", "Bob", { x: 50, y: 50, url: "https://vimeo.com/76979871" });
    await store.put(a);
    await store.put(b);
    b.deletedAt = new Date().toISOString();
    b.deletedBy = "Bob";
    await store.put(b);
    expect(Object.keys(await readJson("demo"))).toEqual(["id", "videos"]);

    const reloaded = new VideoStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo").map((v) => v.id)).toEqual([a.id]);
    expect(reloaded.live("demo")[0]).not.toHaveProperty("deletedAt");
    expect(reloaded.find("demo", b.id)?.deletedBy).toBe("Bob");
  });
});

describe("WidgetStore", () => {
  it("moves saved widgets from a renamed feed to its new id when loading, and saves the file", async () => {
    const store = new WidgetStore(dir);
    await store.load();
    const old = createWidget("demo", "Ann", { x: 0, y: 0, feedId: "sim.vehicles", view: "map" });
    old.feedId = "opensky.london"; // saved before aircraft moved to adsb.lol
    await store.put(old);
    const london = createWidget("demo", "Ann", { x: 0, y: 0, feedId: "sim.vehicles", view: "map" });
    london.feedId = "aircraft.london"; // saved before any airport could be chosen
    await store.put(london);
    const reloaded = new WidgetStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo").map((w) => w.feedId)).toEqual(["aircraft.LHR", "aircraft.LHR"]);
    const saved = JSON.stringify(await readJson("demo"));
    expect(saved).not.toContain("opensky");
    expect(saved).not.toContain("aircraft.london");
  });

  it("keeps a canvas's widgets in one file, and loads them back without deleted ones", async () => {
    const store = new WidgetStore(dir);
    await store.load();
    const a = createWidget("demo", "Ann", { x: 0, y: 0, feedId: "sim.vehicles", view: "map" });
    const b = createWidget("demo", "Bob", { x: 50, y: 50, feedId: "sim.prices", view: "chart" });
    await store.put(a);
    await store.put(b);
    b.deletedAt = new Date().toISOString();
    b.deletedBy = "Bob";
    await store.put(b);
    expect(await readdir(dir)).toEqual(["demo.json"]);
    expect(Object.keys(await readJson("demo"))).toEqual(["id", "widgets"]);

    const reloaded = new WidgetStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo").map((w) => w.id)).toEqual([a.id]);
    expect(reloaded.live("demo")[0]).not.toHaveProperty("deletedAt");
    expect(reloaded.find("demo", b.id)?.deletedBy).toBe("Bob");
  });
});

describe("ModelStore", () => {
  it("keeps a canvas's models in one file, and loads them back without deleted ones", async () => {
    const store = new ModelStore(dir);
    await store.load();
    const a = createModel("demo", "Ann", { x: 0, y: 0, assetId: "cube" });
    const b = createModel("demo", "Bob", { x: 50, y: 50, assetId: "gear" });
    await store.put(a);
    await store.put(b);
    b.deletedAt = new Date(Date.now() - LIMITS.trashTtlMs - 1000).toISOString();
    b.deletedBy = "Bob";
    await store.put(b);
    const reloaded = new ModelStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo").map((m) => m.assetId)).toEqual(["cube"]);
    expect(reloaded.live("demo")[0]).not.toHaveProperty("deletedAt");
  });

  it("gives models saved without a shape the default one when loading, and saves the file", async () => {
    const store = new ModelStore(dir);
    await store.load();
    const old = createModel("demo", "Ann", { x: 0, y: 0, assetId: "cube" });
    delete (old as Partial<typeof old>).shape;
    await store.put(old);
    const reloaded = new ModelStore(dir);
    await reloaded.load();
    expect(reloaded.live("demo")[0]!.shape).toEqual(DEFAULT_SHAPE);
    expect(JSON.stringify(await readJson("demo"))).toContain("stretchX");
  });
});

describe("ShapeStore", () => {
  it("gives shapes saved before frames had layouts none", async () => {
    const old = {
      id: ID_B,
      canvasId: ID_A,
      type: "frame",
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      text: "Hero",
      z: 1,
      createdAt: "2026-12-20T10:00:00.000Z",
      deletedAt: null,
      deletedBy: null,
    };
    await writeFile(path.join(dir, `${ID_A}.json`), JSON.stringify({ id: ID_A, shapes: [old] }));
    const store = new ShapeStore(dir);
    await store.load();
    expect(store.live(ID_A)[0]).toMatchObject({
      text: "Hero",
      layout: null,
      ownSizes: null,
      points: null,
      closed: false,
      component: false,
      copyOf: null,
      parts: null,
      starts: null,
      scales: false,
      clips: false,
      ...FILL_DEFAULTS,
    });
  });
  it("gives layouts saved before they stretched and wrapped the way they were", async () => {
    const layout = { direction: "row", gap: 8, padding: 24, align: "center" };
    const old = { id: ID_B, canvasId: ID_A, type: "frame", x: 0, y: 0, w: 400, h: 300, text: "", z: 1, deletedAt: null, deletedBy: null, layout };
    await writeFile(path.join(dir, `${ID_A}.json`), JSON.stringify({ id: ID_A, shapes: [{ ...old, points: null, curves: null, closed: false }] }));
    const store = new ShapeStore(dir);
    await store.load();
    expect(store.live(ID_A)[0]!.layout).toEqual({ ...layout, length: "fit", justify: "start", wrap: false });
  });
});
