import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type Canvas, type ClientMessage, DEFAULT_CANVAS_ID, LIMITS, type NewItemMessage, type ServerMessage } from "../shared/protocol.js";
import { PENDING_ASSET } from "../shared/modelLibrary.js";
import { type Message, type Person, TestServer } from "./testkit.js";

/**
 * People's messages about whole canvases (canvasMessages.ts), over real connections to the whole
 * server: who's told, what's saved and deleted, what the history says and who's refused. The rules
 * themselves, such as what a name may be, are tested in canvases.test.ts.
 */

let server: TestServer;
beforeAll(async () => {
  server = await TestServer.start();
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const at = { x: 100, y: 200 };
const anchor = { ...at, objectId: null, zoom: 1 };
const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const typesSince = (person: Person, from: number) => person.messages.slice(from).map((m) => m.type);
/** The history's lines a person was sent since a mark(). */
const lines = (person: Person, from: number) => person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [m.entry] : []));

async function changed(answer: Promise<ServerMessage>): Promise<Canvas> {
  const msg = await answer;
  if (msg.type !== "canvas.upsert") throw new Error(JSON.stringify(msg));
  return msg.canvas;
}
/** What someone opening a canvas now is told. */
async function opened(canvasId: string): Promise<Message<"snapshot">> {
  const visitor = await server.person("Visitor", canvasId);
  const snapshot = await visitor.sees("snapshot");
  visitor.leave();
  return snapshot;
}
/** The canvases the dashboard lists now. */
async function listed(): Promise<Message<"canvases">["canvases"]> {
  const visitor = await server.person("Visitor");
  const { canvases } = await visitor.sees("canvases");
  visitor.leave();
  return canvases;
}
/** A canvas's whole history, as the app asks for it. */
async function historyOf(canvasId: string) {
  const visitor = await server.person("Visitor", canvasId);
  const answer = await visitor.ask({ type: "history.get" });
  visitor.leave();
  if (answer.type !== "history") throw new Error(JSON.stringify(answer));
  return answer.entries;
}
async function upload(): Promise<string> {
  const answer = await fetch(`${server.url}/api/images`, { method: "POST", body: PNG, headers: { origin: server.url } });
  return ((await answer.json()) as { file: string }).file;
}
const thumbnail = (canvasId: string, key: string, image = PNG, type = "png"): ClientMessage => ({
  type: "canvas.thumbnail",
  canvasId,
  key,
  image: `data:image/${type};base64,${image.toString("base64")}`,
});
const pictureOf = async (canvasId: string) => {
  const answer = await fetch(`${server.url}/thumbnails/${canvasId}`);
  return answer.ok ? Buffer.from(await answer.arrayBuffer()) : null;
};

/** Olga's canvas, with Olga and Bo on it, and Lea on the dashboard. */
async function together() {
  const canvasId = await server.canvas("Olga");
  const people = { olga: await server.person("Olga", canvasId), bo: await server.person("Bo", canvasId), lea: await server.person("Lea") };
  await Promise.all(Object.values(people).map((p) => p.settled()));
  return { canvasId, ...people };
}

/** One item of every kind. */
const everyKind = (file: string): NewItemMessage[] => [
  { type: "note.create", ...at, color: "pink", text: "Buy milk" },
  { type: "checklist.create", ...at, title: "Trip", tasks: [{ text: "Pack" }] },
  { type: "diagram.create", ...at, source: "flowchart LR\n  A --> B" },
  { type: "shape.create", shapeType: "ellipse", ...at, w: 200, h: 120, text: "Box" },
  { type: "image.create", ...at, w: 300, h: 200, file, name: "Beach.png" },
  { type: "video.create", ...at, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  { type: "widget.create", ...at, feedId: "sim.riders", view: "kpi" },
  { type: "model.create", ...at, assetId: "bar-stool", explode: 0.5 },
  { type: "stroke.create", points: [100, 200, 200, 250, 300, 200], color: "green", width: 12 },
];
const KINDS = ["notes", "checklists", "diagrams", "shapes", "images", "videos", "widgets", "models", "strokes"] as const;

describe("a new canvas", () => {
  it("is its maker's, on everyone's dashboard, with its kind's starting checklists and a line in its history", async () => {
    const [bo, lea] = [await server.person("Bo"), await server.person("Lea")];
    const from = lea.mark();
    const canvas = await changed(bo.ask({ type: "canvas.create", name: "  Summer   trip ", template: "workshop", robots: 2 }));
    server.owns(canvas.id, "Bo");
    expect(canvas).toMatchObject({ name: "Summer trip", template: "workshop", robots: 2, createdBy: "Bo", locked: false });
    const { canvases } = await lea.sees("canvases", (m) => m.canvases.some((c) => c.id === canvas.id), from);
    expect(canvases.find((c) => c.id === canvas.id)).toMatchObject({ name: "Summer trip", threads: 0, open: 0 });
    const { checklists } = await opened(canvas.id);
    expect(checklists.length).toBeGreaterThan(0);
    expect(checklists.map((c) => c.canvasId)).toEqual(checklists.map(() => canvas.id));
    expect(await historyOf(canvas.id)).toMatchObject([{ type: "canvas.created", by: "Bo", at: canvas.createdAt, recorded: true }]);
    for (const wrong of [{ name: " " }, { template: "castle" }, { robots: 1000 }]) {
      const msg = { type: "canvas.create", name: "Another", template: "blank", ...wrong } as ClientMessage;
      expect((await (await server.person("Bo")).ask(msg)).type).toBe("error");
    }
    expect((await listed()).some((c) => c.name === "Another")).toBe(false);
  });

  it("is refused, and so is a copy, when there are as many as there can be", async () => {
    const canvasId = await server.canvas("Olga");
    for (let n = (await listed()).length; n < LIMITS.canvasesMax; n++) await server.canvas("Olga");
    const bo = await server.person("Bo");
    for (const msg of [{ type: "canvas.create", name: "One more", template: "blank" } as const, { type: "canvas.copy", canvasId } as const])
      expect(errorOf(await bo.ask(msg))).toBe("There are too many canvases to add another.");
    expect(await listed()).toHaveLength(LIMITS.canvasesMax);
  }, 60_000);
});

describe("a copy", () => {
  it("has every item as it is, but no comments or deleted ones, and is the copier's own", async () => {
    const { canvasId, olga, bo, lea } = await together();
    const made = await olga.ask({ type: "items.create", items: everyKind(await upload()) });
    if (made.type !== "items.added") throw new Error(JSON.stringify(made));
    const idOf = (kind: string) => made.items.find((i) => i.kind === kind)!.item.id;
    await olga.ask({ type: "items.flags", items: [{ id: idOf("shape"), hidden: true }] });
    await olga.ask({ type: "items.flags", items: [{ id: idOf("checklist"), locked: true }] });
    await olga.ask({ type: "items.flags", items: [{ id: idOf("model"), locked: true }] });
    const gone = await olga.ask({ type: "note.create", ...at, color: "blue", text: "Gone" });
    if (gone.type !== "note.upsert") throw new Error(JSON.stringify(gone));
    await olga.ask({ type: "note.delete", noteId: gone.note.id });
    await olga.ask({ type: "thread.create", body: "Here", anchor });
    await olga.ask({ type: "canvas.options", canvasId, background: "mint", grid: "lines", snap: true } as ClientMessage);
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    await olga.ask(thumbnail(canvasId, "as-drawn"));
    await olga.settled();
    const original = await opened(canvasId);

    const from = lea.mark();
    const canvas = await changed(bo.ask({ type: "canvas.copy", canvasId })); // anyone can, though it's locked
    server.owns(canvas.id, "Bo");
    const { background, grid, snap } = original.canvas;
    expect([background, grid, snap]).toEqual(["mint", "lines", true]);
    expect(canvas).toMatchObject({ name: "Copy of Test canvas", template: "blank", createdBy: "Bo", locked: false, background, grid, snap });
    expect(canvas.thumbnail).toEqual(original.canvas.thumbnail);
    expect(await pictureOf(canvas.id)).toEqual(PNG);
    await lea.sees("canvases", (m) => m.canvases.some((c) => c.id === canvas.id), from);
    expect(await historyOf(canvas.id)).toMatchObject([{ type: "canvas.copied", by: "Bo", from: "Test canvas", at: canvas.createdAt }]);

    const copy = await opened(canvas.id);
    expect(copy.threads).toEqual([]);
    for (const kind of KINDS) {
      const [was, is] = [original[kind], copy[kind]];
      expect(is, kind).toHaveLength(1);
      expect(is[0], kind).toEqual({ ...was[0], id: is[0]!.id, canvasId: canvas.id });
      // Checklists keep their ids, so a starting one stays where the kind's comments expect it.
      if (kind === "checklists") expect(is[0]!.id).toBe(was[0]!.id);
      else expect(is[0]!.id).not.toBe(was[0]!.id);
    }
    expect(copy.canvas.hiddenItems).toEqual([copy.shapes[0]!.id]);
    expect(copy.canvas.lockedItems).toEqual([copy.checklists[0]!.id, copy.models[0]!.id]);

    // Each is its own from then on, also after a restart, when the copy has been read back.
    const own = await server.person("Bo", canvas.id);
    await own.ask({ type: "items.flags", items: copy.canvas.lockedItems.map((id) => ({ id, locked: false })) });
    await own.ask({ type: "checklist.tick", checklistId: copy.checklists[0]!.id, taskId: copy.checklists[0]!.tasks[0]!.id, done: true });
    const items = KINDS.map((kind) => ({ kind: kind.slice(0, -1), id: copy[kind][0]!.id, x: 0, y: 0 }));
    const moved = await own.ask({ type: "items.update", items } as unknown as ClientMessage);
    expect(moved.type, JSON.stringify(moved)).not.toBe("error");
    await own.settled();
    const later = await opened(canvas.id);
    expect(KINDS.map((kind) => later[kind][0]!.x)).toEqual(KINDS.map(() => 0));
    expect(later.checklists[0]!.tasks[0]!.done).toBeTruthy();
    expect(await opened(canvasId)).toEqual(original);
    await server.restart();
    expect(await opened(canvasId)).toEqual(original);
    expect(await opened(canvas.id)).toEqual(later);
  }, 60_000);

  it("knows what size its stretched items were", async () => {
    const { canvasId, olga } = await together();
    const shape = async (msg: object) => {
      const answer = await olga.ask({ type: "shape.create", ...msg } as ClientMessage);
      if (answer.type !== "shape.upsert") throw new Error(JSON.stringify(answer));
      return answer.shape;
    };
    const frame = await shape({ shapeType: "frame", x: 0, y: 0, w: 600, h: 400 });
    const box = await shape({ shapeType: "rect", x: 50, y: 50, w: 100, h: 80 });
    await olga.ask({ type: "frame.layout", shapeId: frame.id, layout: { direction: "row", gap: 10, padding: 20, align: "stretch" } } as ClientMessage);
    await olga.settled();
    const sizes = (shapes: Message<"snapshot">["shapes"]) => {
      const [f, b] = [shapes.find((s) => s.type === "frame")!, shapes.find((s) => s.type === "rect")!];
      return { frame: f, box: b, own: f.ownSizes };
    };
    const original = sizes((await opened(canvasId)).shapes);
    expect(original.box.h).toBeGreaterThan(80);
    expect(Object.keys(original.own!)).toEqual([box.id]);

    const canvas = await changed((await server.person("Bo")).ask({ type: "canvas.copy", canvasId }));
    server.owns(canvas.id, "Bo");
    const copy = sizes((await opened(canvas.id)).shapes);
    expect(copy.own).toEqual({ [copy.box.id]: original.own![box.id] });
    const bo = await server.person("Bo", canvas.id);
    await bo.ask({ type: "frame.layout", shapeId: copy.frame.id, layout: null } as ClientMessage);
    await bo.settled();
    expect(sizes((await opened(canvas.id)).shapes).box.h).toBe(80);
  });

  it("leaves out a 3D model that's still being made, and keeps what's hidden and locked after a restart", async () => {
    const { canvasId, olga } = await together();
    await olga.ask({ type: "model.create", ...at, assetId: "cube" });
    await olga.ask({ type: "model.create", ...at, assetId: "gear" });
    await olga.settled();
    await server.restart(async (dir) => {
      const file = path.join(dir, "models", `${canvasId}.json`);
      const saved = JSON.parse(await readFile(file, "utf8")) as { models: { assetId: string }[] };
      saved.models[0]!.assetId = PENDING_ASSET;
      await writeFile(file, JSON.stringify(saved));
    });
    const { models } = await opened(canvasId);
    expect(models.map((m) => m.assetId)).toEqual([PENDING_ASSET, "gear"]);
    await (await server.person("Olga", canvasId)).ask({ type: "items.flags", items: models.map(({ id }) => ({ id, locked: true, hidden: true })) });
    const canvas = await changed((await server.person("Bo")).ask({ type: "canvas.copy", canvasId }));
    server.owns(canvas.id, "Bo");
    await server.restart();
    const copy = await opened(canvas.id);
    expect(copy.models.map((m) => m.assetId)).toEqual(["gear"]);
    expect([copy.canvas.lockedItems, copy.canvas.hiddenItems]).toEqual([[copy.models[0]!.id], [copy.models[0]!.id]]);
  }, 60_000);
});

describe("a canvas", () => {
  it("is renamed by anyone, unless it's locked, and only a change is told and recorded", async () => {
    const { canvasId, olga, bo, lea } = await together();
    const [b, l] = [bo.mark(), lea.mark()];
    const rename = (person: Person, name: string) => person.ask({ type: "canvas.rename", canvasId, name });
    expect((await rename(olga, "Test canvas")).type).toBe("ok");
    const renamed = await changed(rename(olga, " Plans "));
    expect(renamed.name).toBe("Plans");
    const told = await bo.sees("canvas.upsert", undefined, b);
    expect(told).toEqual({ type: "canvas.upsert", canvas: renamed });
    await lea.sees("canvases", (m) => m.canvases.some((c) => c.name === "Plans"), l);
    expect((await rename(olga, " ")).type).toBe("error");
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    expect(errorOf(await rename(bo, "Mine"))).toMatch(/^This canvas is locked/);
    expect((await changed(rename(olga, "Ours"))).name).toBe("Ours");
    await bo.settled();
    expect(lines(bo, b)).toMatchObject([
      { type: "canvas.renamed", by: "Olga", from: "Test canvas", to: "Plans" },
      { type: "canvas.locked", by: "Olga" },
      { type: "canvas.renamed", by: "Olga", from: "Plans", to: "Ours" },
    ]);
  });

  it("gets a look and snapping from anyone, with a line for each thing changed", async () => {
    const { canvasId, olga, bo } = await together();
    const from = bo.mark();
    const set = (person: Person, options: object) => person.ask({ type: "canvas.options", canvasId, ...options } as ClientMessage);
    const all = await changed(set(olga, { background: "mint", wallpaper: "dawn", grid: "lines", snap: true }));
    expect(all).toMatchObject({ background: "mint", wallpaper: "dawn", grid: "lines", snap: true });
    expect((await bo.sees("canvas.upsert", undefined, from)).canvas).toEqual(all);
    expect((await set(olga, { grid: "lines" })).type).toBe("ok");
    expect((await set(olga, { grid: "stripes" })).type).toBe("error");
    // A picture of its own has to be uploaded first.
    expect(errorOf(await set(olga, { wallpaper: `${"0".repeat(64)}.png` }))).toBe("That picture hasn't been uploaded. Choose it again.");
    const file = await upload();
    expect((await changed(set(olga, { wallpaper: file }))).wallpaper).toBe(file);
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    expect(errorOf(await set(bo, { snap: false }))).toMatch(/^This canvas is locked/);
    await bo.settled();
    const said = lines(bo, from).map(({ type, from: was, to }) => [type, was, to]);
    expect(said).toEqual([
      ["canvas.background", "Default", "Mint"],
      ["canvas.wallpaper", "None", expect.any(String)],
      ["canvas.grid", "Dots", "Lines"],
      ["canvas.snap", undefined, "on"],
      ["canvas.wallpaper", expect.any(String), "Own picture"],
      ["canvas.locked", undefined, undefined],
    ]);
  });

  it("is locked and unlocked by its owner only, and the others stop writing", async () => {
    const { canvasId, olga, bo } = await together();
    const thread = await olga.ask({ type: "thread.create", body: "Here", anchor });
    if (thread.type !== "thread.upsert") throw new Error(JSON.stringify(thread));
    const { id } = thread.thread;
    for (const person of [olga, bo]) person.send({ type: "typing", threadId: id });
    await olga.sees("typing", (m) => m.typing[id]?.length === 2);
    await bo.settled();
    const from = bo.mark();
    const lock = (person: Person, locked: boolean) => person.ask({ type: "canvas.lock", canvasId, locked });
    expect(errorOf(await lock(bo, true))).toBe("Only Olga, who created this canvas, can do that.");
    expect((await lock(olga, false)).type).toBe("ok");
    expect((await changed(lock(olga, true))).locked).toBe(true);
    expect((await bo.sees("typing", undefined, from)).typing).toEqual({ [id]: ["Olga"] });
    expect(errorOf(await lock(bo, false))).toMatch(/^Only Olga/);
    expect((await changed(lock(olga, false))).locked).toBe(false);
    await bo.settled();
    expect(typesSince(bo, from).filter((t) => t === "canvas.upsert")).toHaveLength(2);
    expect(lines(bo, from).map((l) => [l.type, l.by])).toEqual([
      ["canvas.locked", "Olga"],
      ["canvas.unlocked", "Olga"],
    ]);
  });

  it("gets its picture from someone on it who can change it", async () => {
    const { canvasId, olga, bo, lea } = await together();
    const from = bo.mark();
    expect(errorOf(await lea.ask(thumbnail(canvasId, "one")))).toBe("Open the canvas first.");
    expect((await bo.ask({ ...thumbnail(canvasId, "one"), image: "data:image/png;base64,AAAA" } as ClientMessage)).type).toBe("error");
    expect((await bo.ask({ ...thumbnail(canvasId, "../one") } as ClientMessage)).type).toBe("error");
    expect((await olga.ask(thumbnail(canvasId, "one"))).type).toBe("ok"); // it tells everyone the same
    const told = await bo.sees("canvas.upsert", undefined, from);
    expect(told).not.toHaveProperty("requestId");
    expect(told.canvas.thumbnail).toMatchObject({ key: "one", type: "png" });
    expect(await pictureOf(canvasId)).toEqual(PNG);
    await bo.ask(thumbnail(canvasId, "one", JPEG, "jpeg")); // someone sent it first
    expect(await pictureOf(canvasId)).toEqual(PNG);
    await bo.ask(thumbnail(canvasId, "two", JPEG, "jpeg"));
    expect(await pictureOf(canvasId)).toEqual(JPEG);
    expect((await server.filesWith(canvasId)).filter((f) => f.startsWith("thumbnails"))).toEqual([path.join("thumbnails", `${canvasId}.jpeg`)]);
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    expect(errorOf(await bo.ask(thumbnail(canvasId, "three")))).toMatch(/^This canvas is locked/);
    await bo.settled();
    expect(lines(bo, from).map((l) => l.type)).toEqual(["canvas.locked"]);
  });

  it("that doesn't exist can't be changed, and one without an owner can't be locked or deleted", async () => {
    const olga = await server.person("Olga");
    const about = (canvasId: string): ClientMessage[] => [
      { type: "canvas.lock", canvasId, locked: true },
      { type: "canvas.delete", canvasId },
    ];
    const all = [
      { type: "canvas.copy", canvasId: "nothing" },
      { type: "canvas.rename", canvasId: "nothing", name: "New" },
      { type: "canvas.options", canvasId: "nothing", snap: true },
      thumbnail("nothing", "one"),
      ...about("nothing"),
    ] as ClientMessage[];
    for (const msg of all) expect(errorOf(await olga.ask(msg)), msg.type).toBe("That canvas doesn't exist.");
    for (const msg of about(DEFAULT_CANVAS_ID)) expect(errorOf(await olga.ask(msg)), msg.type).toMatch(/^This canvas has no owner/);
    expect((await opened(DEFAULT_CANVAS_ID)).canvas.locked).toBe(false);
  });
});

describe("deleting a canvas", () => {
  it("is its owner's to do, and takes everything saved of it and nothing else", async () => {
    const { canvasId, olga, bo, lea } = await together();
    const other = await server.canvas("Olga");
    const elsewhere = await server.person("Kim", other);
    const file = await upload();
    for (const person of [olga, elsewhere]) {
      expect((await person.ask({ type: "items.create", items: everyKind(file) })).type).toBe("items.added");
      const thread = await person.ask({ type: "thread.create", body: "Here", anchor });
      const lost = await person.ask({ type: "thread.create", body: "Gone", anchor });
      if (thread.type !== "thread.upsert" || lost.type !== "thread.upsert") throw new Error("No threads");
      await person.ask({ type: "comment.delete", threadId: lost.thread.id, commentId: lost.thread.comments[0]!.id });
      await person.ask({ type: "assistant.create", ...at });
      await person.ask(thumbnail(person === olga ? canvasId : other, "one"));
      await person.settled();
    }
    const kept = await opened(other);
    const saved = (await server.filesWith(canvasId)).map((f) => f.split(path.sep)[0]);
    expect(new Set(saved)).toEqual(new Set([...KINDS, "assistants", "canvases", "history", "threads", "thumbnails", "trash"]));
    expect((await server.filesWith(other)).length).toBe(saved.length);

    const from = [bo, elsewhere, lea].map((p) => p.mark()) as [number, number, number];
    expect(errorOf(await bo.ask({ type: "canvas.delete", canvasId }))).toBe("Only Olga, who created this canvas, can do that.");
    expect((await opened(canvasId)).threads).toHaveLength(1);
    expect((await olga.ask({ type: "canvas.delete", canvasId })).type).toBe("ok");
    expect(await bo.sees("canvas.remove", undefined, from[0])).toEqual({ type: "canvas.remove", canvasId, by: "Olga" });
    await lea.sees("canvases", (m) => !m.canvases.some((c) => c.id === canvasId), from[2]);
    // Whoever had it open is on no canvas, until they open another.
    expect(errorOf(await bo.ask({ type: "note.create", ...at, color: "pink" }))).toBe("Open a canvas first.");
    expect(errorOf(await olga.ask({ type: "canvas.rename", canvasId, name: "Back" }))).toBe("That canvas doesn't exist.");
    await elsewhere.settled();
    expect(typesSince(elsewhere, from[1])).not.toContain("canvas.remove");
    expect((await elsewhere.ask({ type: "note.create", ...at, color: "pink" })).type).toBe("note.upsert");

    let left: string[] | null = null;
    let others = 0;
    await server.restart(async () => {
      left = await server.filesWith(canvasId);
      others = (await server.filesWith(other)).length;
    });
    expect(left).toEqual([]);
    expect(others).toBe(saved.length);
    expect((await listed()).map((c) => c.id)).not.toContain(canvasId);
    expect(await pictureOf(canvasId)).toBeNull();
    const now = await opened(other);
    expect(now.notes).toHaveLength(2);
    expect({ ...now, notes: now.notes.slice(0, 1) }).toEqual(kept);
    expect(await pictureOf(other)).toEqual(PNG);
  }, 60_000);

  it("shows nobody writing or pointing there any more, and frees them to open another", async () => {
    const { canvasId, olga, bo } = await together();
    const other = await server.canvas("Olga");
    const eve = await server.person("Eve", other);
    bo.send({ type: "cursor", at } as unknown as ClientMessage);
    await olga.sees("cursor", (m) => m.author === "Bo");
    const from = eve.mark();
    await olga.ask({ type: "canvas.delete", canvasId });
    bo.send({ type: "hello", author: "Bo", canvasId: other });
    await bo.sees("snapshot", (m) => m.canvas.id === other);
    await eve.sees("presence", (m) => m.authors.includes("Bo"), from);
    const { cursors } = await (await server.person("Fay", other)).sees("cursors");
    expect(cursors).toEqual([]);
    expect((await bo.ask({ type: "note.create", ...at, color: "pink" })).type).toBe("note.upsert");
  });
});
