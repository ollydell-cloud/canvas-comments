import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { LAYOUT_DEFAULTS } from "../shared/autoLayout.js";
import { type CanvasFile, FILE_FIELDS, type FileKind } from "../shared/canvasFile.js";
import { type Canvas, type ClientMessage, HIGHLIGHTER_COLORS, LIMITS, type NewItemMessage, NOTE_COLORS, type ServerMessage } from "../shared/protocol.js";
import { FileAddresses, type OpenedCanvas, ReadFiles } from "./canvasFiles.js";
import { fileNameForCommand } from "./mcp.js";
import { type Assistant, type Person, sessionOf, TestServer } from "./testkit.js";

/** Canvases as files: downloaded and opened over real connections to the whole server. */

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** Every kind of item, as files of version 1 had them: must open for as long as there are any. */
const FIXTURE = "src/server/fixtures/version-1.canvas.json";

let server: TestServer;
let other: TestServer;
let picture: string;
let model: string;
let tokens: Record<string, string>;
let otherTokens: Record<string, string>;
beforeAll(async () => {
  [server, other] = await Promise.all([TestServer.start(), TestServer.start()]);
  tokens = await server.tokens({ Ada: "edit", Ben: "edit", Cleo: "comment", Dan: "edit" });
  otherTokens = await other.tokens({ Ada: "edit" });
  picture = await upload(server, PNG, "images");
  model = await upload(server, await readFile("public/models/cube.glb"), "models");
}, 60_000);
afterEach(async () => {
  await server.clear();
  await other.clear();
});
afterAll(async () => {
  await server?.stop();
  await other?.stop();
});

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
/** Asks, and expects it to be done. */
async function does(person: Person, msg: ClientMessage): Promise<void> {
  const answer = await person.ask(msg);
  if (answer.type === "error") throw new Error(answer.message);
}
let addresses = 0;
/** Each request is from an address, and so has rate limits, of its own. */
const headersFor = (to: TestServer) => ({ origin: to.url, "x-forwarded-for": `10.9.${++addresses >> 8}.${addresses & 255}` });

async function upload(to: TestServer, data: Uint8Array, where: "images" | "models"): Promise<string> {
  const answer = await fetch(`${to.url}/api/${where}?for=canvas-file`, { method: "POST", body: new Uint8Array(data), headers: headersFor(to) });
  const { file, error } = (await answer.json()) as { file?: string; error?: string };
  if (!file) throw new Error(error);
  return file;
}
async function download(canvasId: string, from = server): Promise<string> {
  const answer = await fetch(`${from.url}/api/canvases/${canvasId}/file`, { headers: headersFor(from) });
  if (!answer.ok) throw new Error(((await answer.json()) as { error: string }).error);
  const text = await answer.text();
  expect(Buffer.byteLength(text)).toBe(Number(answer.headers.get("content-length")));
  return text;
}
/** Sends a file to be opened as the browser does, and gives the server's answer. */
async function sendFile(value: unknown, to = server): Promise<{ openId?: string; error?: string }> {
  const { files = {}, ...document } = value as CanvasFile;
  for (const [name, data] of Object.entries(files)) await upload(to, Buffer.from(data, "base64"), name.endsWith(".glb") ? "models" : "images");
  const answer = await fetch(`${to.url}/api/canvas-files`, { method: "POST", body: JSON.stringify(document), headers: headersFor(to) });
  return (await answer.json()) as { openId?: string; error?: string };
}
async function open(value: unknown, to = server, name = "Bo"): Promise<Canvas> {
  const { openId, error } = await sendFile(value, to);
  if (!openId) throw new Error(error);
  const person = await to.person(name);
  const answer = await person.ask({ type: "canvas.open", openId });
  if (answer.type !== "canvas.upsert") throw new Error(JSON.stringify(answer));
  to.owns(answer.canvas.id, name);
  return answer.canvas;
}
/** A file with its items called by their number, since each canvas's have ids of their own. */
function numbered(text: string): unknown {
  const file = JSON.parse(text) as CanvasFile;
  const numbers = new Map(file.items.map(({ id }, i) => [id, `#${i}`]));
  const called = (value: unknown): unknown => {
    if (typeof value === "string") return numbers.get(value) ?? value;
    if (Array.isArray(value)) return value.map(called);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [numbers.get(key) ?? key, key === "kind" ? v : called(v)]));
  };
  return called(file);
}
async function add(person: Person, items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
  return answer.items.map((i) => i.item.id);
}

/** A repeatable random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Random items of every kind near (x, y), and a frame that lays some out. */
function randomItems(random: () => number, x: number, y: number): NewItemMessage[] {
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!;
  const near = () => ({ x: x + random() * 2000, y: y + random() * 1500 });
  const words = () => pick(["", "Plan", "Två rader\nför åäö", '"Quotes" \\ and </script>', "🎈 up", "id"]);
  const kinds: (() => NewItemMessage)[] = [
    () => ({ type: "note.create", ...near(), color: pick(NOTE_COLORS), text: words() }),
    () => ({ type: "checklist.create", ...near(), w: 200 + random() * 300, title: "To do", tasks: [{ text: "One" }, { text: "Two", done: random() < 0.5 }] }),
    () => ({ type: "diagram.create", ...near(), w: 100 + random() * 500, h: 100 + random() * 500, source: "graph TD\n  A-->B" }),
    () => ({ type: "image.create", ...near(), w: 30 + random() * 500, h: 30 + random() * 500, file: picture, name: "Åland.png" }),
    () => ({ type: "video.create", ...near(), w: 320, h: 180, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    () => ({ type: "widget.create", ...near(), feedId: "sim.riders", view: "kpi" }),
    () => ({
      type: "model.create",
      ...near(),
      assetId: pick(["cube", "bar-stool", `uploaded-${model.replace(".glb", "")}`]),
      color: "#12ab34",
      finish: "matte",
      explode: random(),
      orientation: { x: 10, y: -20, z: 30 },
    }),
    () => ({ type: "model.create", ...near(), assetId: "bar-stool", part: "legs", piece: 1, wireframe: true }),
    () => ({
      type: "stroke.create",
      points: Array.from({ length: 12 }, () => random() * 700 - 350),
      color: pick(HIGHLIGHTER_COLORS),
      width: 0.01 + random() * 30,
    }),
    () => ({ type: "shape.create", shapeType: "line", ...near(), w: -random() * 300, h: random() * 200, stroke: "#1122ff" }),
    () => ({
      type: "shape.create",
      shapeType: "ellipse",
      ...near(),
      w: 50,
      h: 70.5,
      rotation: random() * 360,
      fill: "#123456",
      fillOpacity: 0.1 + random() * 0.9,
      strokeWidth: 2.5,
    }),
    () => ({ type: "shape.create", shapeType: "text", ...near(), w: 200, h: 40, text: words(), fontSize: 33, fontWeight: 700, align: "right" }),
    () => ({
      type: "shape.create",
      shapeType: "path",
      ...near(),
      w: 120,
      h: 90,
      points: [0, 0, 120.123, 0, 60, 90.7],
      closed: random() < 0.5,
      ...(random() < 0.5 && { curves: [0, 0, 10.5, -4, -10, 0, 0, 0, 0, 0, 3, 3] }),
    }),
  ];
  return Array.from({ length: 25 }, () => pick(kinds)());
}
const box = (x: number, y: number, more: object = {}): NewItemMessage =>
  ({ type: "shape.create", shapeType: "rect", x, y, w: 100, h: 40, ...more }) as NewItemMessage;
const frame = (x: number, y: number, more: object = {}): NewItemMessage =>
  ({ type: "shape.create", shapeType: "frame", x, y, w: 300, h: 200, ...more }) as NewItemMessage;

/** Components, one with a linked copy of another in it, with copies that have words and a width of their own, one of them of a deleted component. */
async function addComponents(bo: Person, y: number): Promise<{ copies: string[] }> {
  const layout = { ...LAYOUT_DEFAULTS, direction: "column" as const, align: "stretch" as const };
  const [button, , card] = await add(bo, [
    frame(0, y, { w: 160, h: 80 }),
    box(20, y + 20, { text: "Press" }),
    frame(400, y, { layout, h: 400 }),
    box(410, y + 10, { text: "Title" }),
  ]);
  await does(bo, { type: "component.make", shapeId: button! });
  const copiesOf = async (shapeId: string, x: number, at: number) => {
    const answer = await bo.ask({ type: "component.copy", copies: [{ shapeId, x, y: at }] });
    if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
    return answer.items.flatMap((i) => (i.kind === "shape" ? [i.item] : []));
  };
  await copiesOf(button!, 420, y + 30); // in the card
  await bo.settled();
  await does(bo, { type: "component.make", shapeId: card! });
  const [first, ...inFirst] = await copiesOf(card!, 1000, y);
  await copiesOf(card!, 1600, y);
  const title = inFirst.find((s) => s.text === "Title")!;
  await does(bo, { type: "shape.update", shapeId: title.id, text: "Mine" });
  await does(bo, { type: "shape.update", shapeId: first!.id, w: 444, h: first!.h });
  const [gone] = await add(bo, [frame(0, y + 600)]);
  await does(bo, { type: "component.make", shapeId: gone! });
  const [orphan] = await copiesOf(gone!, 400, y + 600);
  await does(bo, { type: "shape.delete", shapeId: gone! });
  await bo.settled();
  return { copies: [first!.id, orphan!.id] };
}

describe("a canvas as a file", () => {
  it("is the same canvas again when it's opened, whatever is on it", { timeout: 60_000 }, async () => {
    for (let seed = 1; seed <= 8; seed++) {
      const random = seeded(seed);
      const canvasId = await server.canvas("Olga", seed % 2 ? "blank" : "demo");
      const bo = await server.person("Bo", canvasId);
      const ids = await add(bo, randomItems(random, seed * 100, -500));
      const { copies } = await addComponents(bo, 3000);
      const mover = await server.person("Mia", canvasId); // with limits of her own
      await does(mover, { type: "items.update", items: ids.slice(0, 8).map((id) => ({ id, x: random() * 900, y: random() * 900 })) });
      await does(mover, { type: "items.update", items: ids.slice(8, 12).map((id, i) => ({ id, z: i - 50 })) });
      await does(mover, {
        type: "items.flags",
        items: [
          { id: ids[0]!, hidden: true },
          { id: ids[1]!, locked: true },
          { id: copies[0]!, locked: true },
        ],
      });
      await does(mover, { type: "canvas.options", canvasId, background: "grey-2", grid: "lines", snap: true, wallpaper: seed % 3 ? picture : "lake" });
      await mover.settled();

      const text = await download(canvasId);
      const file = JSON.parse(text) as CanvasFile;
      expect(file.items.filter((i) => i.hidden)).toHaveLength(1);
      expect(file.items.filter((i) => i.locked)).toHaveLength(2);
      expect(file.items.filter((i) => i.copyOf).length).toBeGreaterThanOrEqual(3);
      expect(file.items.some((i) => JSON.stringify(i.parts ?? {}).includes('"w":444'))).toBe(true);
      expect(await download(canvasId)).toBe(text); // the same every time

      const again = await open(file);
      expect(again).toMatchObject({ createdBy: "Bo", locked: false, robots: 0, name: "Test canvas", grid: "lines", snap: true });
      expect(numbered(await download(again.id))).toEqual(numbered(text));
    }
  });

  it("opens on another server, with its pictures and 3D models, and is there after a restart", { timeout: 60_000 }, async () => {
    const canvasId = await server.canvas("Olga", "demo"); // its starting checklist must not come a second time
    const bo = await server.person("Bo", canvasId);
    await add(bo, [
      { type: "image.create", x: 0, y: 0, w: 100, h: 100, file: picture, name: "Dot" },
      { type: "model.create", x: 200, y: 0, assetId: `uploaded-${model.replace(".glb", "")}`, name: "My cube" },
    ]);
    await addComponents(bo, 1000);
    const text = await download(canvasId);
    expect(Object.keys((JSON.parse(text) as CanvasFile).files).sort()).toEqual([picture, model].sort());
    const made = await open(JSON.parse(text), other, "Eve");
    expect(Buffer.from(await (await fetch(`${other.url}/api/images/${picture}`)).arrayBuffer())).toEqual(PNG);
    const saved = await download(made.id, other);
    expect(numbered(saved)).toEqual(numbered(text));
    await other.restart();
    expect(await download(made.id, other)).toBe(saved);
  });

  it("has linked copies that follow their component there too", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    await addComponents(bo, 0);
    const made = await open(JSON.parse(await download(canvasId)));
    const file = JSON.parse(await download(made.id)) as CanvasFile;
    const press = file.items.find((i) => i.text === "Press")!;
    const eve = await server.person("Eve", made.id);
    await does(eve, { type: "shape.update", shapeId: press.id, text: "Push" });
    await eve.settled();
    const after = JSON.parse(await download(made.id)) as CanvasFile;
    expect(after.items.filter((i) => i.text === "Push")).toHaveLength(4); // its own, in the card, and in the card's two copies
    expect(after.items.filter((i) => i.text === "Press")).toHaveLength(0);
    expect(after.items.filter((i) => i.text === "Mine")).toHaveLength(1);
  });

  it("has the named colours, which work there too, without those that were deleted", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const rect = { type: "shape.create", shapeType: "rect", y: 0, w: 40, h: 40, stroke: "#00ff00" } as const;
    await does(bo, { type: "items.create", items: [{ ...rect, x: 0, fill: "#ff0000" }] });
    const brand = { id: "b", name: "Brand", value: "#ff0000" };
    await does(bo, { type: "colour.put", colour: brand, use: "everywhere" });
    await does(bo, { type: "colour.put", colour: { id: "g", name: "Grass", value: "#00ff00" }, use: "everywhere" });
    await does(bo, { type: "colour.delete", colourId: "g" });
    await bo.settled();
    const file = JSON.parse(await download(canvasId)) as CanvasFile;
    expect(file).toMatchObject({ version: 2, canvas: { colours: [brand] }, items: [{ fill: "#ff0000", fillName: "b" }] });
    expect(file.items[0]).not.toHaveProperty("strokeName");
    const made = await open(file);
    expect(made.colours).toEqual([brand]);
    const eve = await server.person("Eve", made.id);
    await does(eve, { type: "colour.put", colour: { ...brand, value: "#0000ff" } });
    await eve.settled();
    expect(JSON.parse(await download(made.id))).toMatchObject({ items: [{ fill: "#0000ff", fillName: "b", stroke: "#00ff00" }] });
  });

  it("has a frame's own values, without those for colours that were deleted", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    for (const [id, name] of [
      ["b", "Brand"],
      ["g", "Grass"],
    ] as const)
      // prettier-ignore
      await does(bo, { type: "colour.put", colour: { id, name, value: "#ff0000" } });
    const frame = { type: "shape.create", shapeType: "frame", y: 0, w: 300, h: 200 } as const;
    await does(bo, { type: "items.create", items: [{ ...frame, x: 0, ownColours: { b: "#0000ff", g: "#00ff00" } }, { ...frame, x: 400, ownColours: { g: "#00ff00" } }] }); // prettier-ignore
    await does(bo, { type: "colour.delete", colourId: "g" });
    await bo.settled();
    const file = JSON.parse(await download(canvasId)) as CanvasFile;
    expect(file.items.map((i) => i.ownColours)).toEqual([{ b: "#0000ff" }, undefined]);
    expect((await open(file)).colours).toHaveLength(1);
  });

  it("leaves out comments, who made things, and robots, and says it was opened in the history", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bosse", canvasId);
    const [note] = await add(bo, [{ type: "note.create", x: 0, y: 0, color: "pink", text: "Hello" }]);
    await does(bo, { type: "thread.create", body: "A secret remark", anchor: { x: 1, y: 1, objectId: `note:${note}`, zoom: 1 } });
    const text = await download(canvasId);
    expect(text).toContain("Hello");
    for (const word of ["secret", "Olga", "Bosse", "createdBy", canvasId]) expect(text).not.toContain(word);
    const made = await open(JSON.parse(text));
    const eve = await server.person("Eve", made.id);
    expect((await eve.sees("snapshot")).threads).toEqual([]);
    const history = await eve.ask({ type: "history.get" });
    expect(history).toMatchObject({ entries: [{ type: "canvas.opened", by: "Bo" }] });
  });

  it("can be downloaded by anyone, of a locked canvas too, and opened as one that isn't", async () => {
    const canvasId = await server.canvas("Olga");
    const olga = await server.person("Olga", canvasId);
    await does(olga, { type: "canvas.lock", canvasId, locked: true });
    expect((await open(JSON.parse(await download(canvasId)))).locked).toBe(false);
    await expect(download("nowhere")).rejects.toThrow("That canvas no longer exists.");
  });

  it("leaves out items whose picture is gone from the server", async () => {
    const canvasId = await other.canvas("Olga");
    const bo = await other.person("Bo", canvasId);
    const mine = Buffer.concat([PNG, Buffer.from("more")]);
    const file = await upload(other, mine, "images");
    await add(bo, [
      { type: "image.create", x: 0, y: 0, w: 100, h: 100, file, name: "Dot" },
      { type: "note.create", x: 0, y: 0, color: "pink", text: "Stays" },
    ]);
    await does(bo, { type: "canvas.options", canvasId, wallpaper: file });
    await other.restart(async (dir) => {
      const { rm } = await import("node:fs/promises");
      await rm(`${dir}/uploads/${file}`);
    });
    const saved = JSON.parse(await download(canvasId, other)) as CanvasFile;
    expect(saved.items.map((i) => i.kind)).toEqual(["note"]);
    expect(saved).toMatchObject({ files: {}, canvas: { wallpaper: null } });
  });

  it("has every field of every kind, but for those left out on purpose", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const random = seeded(3);
    await add(bo, [...randomItems(random, 0, 0), ...randomItems(random, 0, 0), ...randomItems(random, 0, 0)]);
    const eve = await server.person("Eve", canvasId);
    const snapshot = await eve.sees("snapshot");
    /** Where it is and who made it; what a stroke's points say; and how a 3D model was asked for. */
    const LEFT_OUT = ["id", "canvasId", "z", "createdBy", "createdAt", "updatedBy", "updatedAt"];
    const BY_KIND: Partial<Record<FileKind, string[]>> = { stroke: ["w", "h"], model: ["generation"] };
    for (const [kind, fields] of Object.entries(FILE_FIELDS) as [FileKind, readonly string[]][]) {
      const items = snapshot[`${kind}s`] as object[];
      expect(items.length, kind).toBeGreaterThan(0);
      const missing = items.flatMap((item) => Object.keys(item)).filter((key) => ![...fields, ...LEFT_OUT, ...(BY_KIND[kind] ?? [])].includes(key));
      expect([...new Set(missing)], kind).toEqual([]);
    }
  });

  it("still opens as version 1 was", async () => {
    const text = await readFile(FIXTURE, "utf8");
    const file = JSON.parse(text) as CanvasFile;
    expect(new Set(file.items.map((i) => i.kind)).size).toBe(9);
    const made = await open(file);
    expect(numbered(await download(made.id))).toEqual(numbered(text));
  });
});

describe("a canvas file with named colours", () => {
  it.each([2, 3, 4, 5, 6, 7, 8])("still opens as version %i was", async (version) => {
    const file = JSON.parse(await readFile(`src/server/fixtures/version-${version}.canvas.json`, "utf8")) as CanvasFile;
    const made = await open(file);
    expect(made.colours).toEqual(file.canvas.colours);
    const { items, ...saved } = JSON.parse(await download(made.id)) as CanvasFile;
    expect(saved.version).toBe(version);
    expect(items).toMatchObject(file.items.map(({ id: _id, ...item }) => item));
  });
});

describe("a file that can't be opened", () => {
  const note = (id: string, more: object = {}) => ({ id, kind: "note", x: 0, y: 0, color: "yellow", text: "Hi", ...more });
  const shape = (id: string, more: object = {}) => ({ id, kind: "shape", type: "frame", x: 0, y: 0, w: 300, h: 200, ...more });
  const rect = (id: string, more: object = {}) => shape(id, { type: "rect", x: 20, y: 20, w: 50, h: 50, ...more });
  const file = (items: unknown, more: object = {}) => ({
    format: "canvas-comments-canvas",
    version: 1,
    name: "Test",
    canvas: { template: "blank" },
    items,
    files: {},
    ...more,
  });
  const colour = (id: string, name: string) => ({ id, name, value: "#ff0000" });
  const withColours = (colours: unknown) => file([], { version: 2, canvas: { template: "blank", colours } });
  const copyOf = (of: string, id: string, parts: object, more: object = {}) => shape(id, { x: 1000, copyOf: of, parts, ...more });
  const part = (id: string, ...own: string[]) => ({ id, own });

  it("opens when nothing is wrong with it, with only what it must have", async () => {
    const made = await open(file([shape("f", { component: true }), rect("r"), copyOf("f", "c", { f: part("c"), r: part("s") }), rect("s", { x: 1020 })]));
    expect((JSON.parse(await download(made.id)) as CanvasFile).items).toHaveLength(4);
    expect(await sendFile(file([]))).toHaveProperty("openId");
  });

  it.each<[string, unknown, string]>([
    ["isn't a canvas file", { nodes: [], edges: [] }, "That isn't a canvas file."],
    ["is a list", [], "That isn't a canvas file."],
    ["is nothing", null, "That isn't a canvas file."],
    ["has no version", file([], { version: undefined }), "doesn't say which version"],
    ["was made by a newer version", file([], { version: 99 }), "newer version of this app"],
    ["has no name", file([], { name: " " }), "A canvas needs a name."],
    ["uses a named colour it doesn't have", file([rect("r", { fillName: "b" })]), "Item 1 in the file (shape): it uses a named colour that isn't in the file."],
    [
      "has a frame with a value for a named colour it doesn't have",
      file([shape("f", { ownColours: { b: "#ff0000" } })]),
      "a named colour that isn't in the file",
    ],
    ["has a value of its own on what isn't a frame", file([rect("r", { ownColours: { b: "#ff0000" } })]), "Only a frame has colours of its own"],
    ["has colours that aren't a list", withColours({}), "colours that aren't a list"],
    ["has a named colour without a colour", withColours([{ id: "b", name: "Brand", value: "red" }]), "like #3b82f6"],
    ["has something unknown in a named colour", withColours([{ id: "b", name: "Brand", value: "#ff0000", by: "Bo" }]), '"by"'],
    ["has two colours with the same name", withColours([colour("b", "Brand"), colour("c", "brand")]), "called Brand already"],
    ["has two colours with the same id", withColours([colour("b", "Brand"), colour("b", "Ink")]), "have the id b"],
    ["has something unknown", file([], { comments: [] }), 'The file has something this app doesn\'t know: "comments".'],
    ["has an unknown setting", file([], { canvas: { template: "blank", owner: "Bo" } }), '"owner"'],
    ["has an unknown background", file([], { canvas: { template: "blank", background: "url(x)" } }), "background colours"],
    ["has a missing background", file([], { canvas: { template: "blank", wallpaper: `${"0".repeat(64)}.png` } }), "background picture is missing"],
    ["has no items", file({}), "no list of items"],
    ["has an unknown kind", file([note("a"), { id: "b", kind: "constructor" }]), "Item 2 in the file isn't of a kind this app knows."],
    ["has an item that isn't one", file([null]), "Item 1"],
    ["has an item without an id", file([note("")]), "Item 1 in the file needs an id"],
    ["has an id twice", file([note("a"), note("a")]), "Item 2 in the file has the same id as another."],
    ["has a field unknown in a kind", file([note("a"), note("b", { size: 3 })]), 'Item 2 in the file (note): It has something this app doesn\'t know: "size".'],
    ["has an author", file([note("a", { createdBy: "Olga" })]), '"createdBy"'],
    ["has an unknown field further in", file([shape("a", { layout: { ...LAYOUT_DEFAULTS, direction: "row", grid: 2 } })]), '"grid"'],
    ["has a place that isn't one", file([note("a", { x: "0" })]), "Item 1 in the file (note): That's not a place on the canvas."],
    [
      "has a stroke that's nowhere",
      file([{ id: "s", kind: "stroke", x: null, y: 0, color: "yellow", width: 4, points: [0, 0, 9, 9] }]),
      "(stroke): That's not a place",
    ],
    ["has a script for a link", file([{ id: "v", kind: "video", x: 0, y: 0, url: "javascript:alert(1)" }]), "Item 1 in the file (video)"],
    ["has a picture that isn't in it", file([{ id: "i", kind: "image", x: 0, y: 0, w: 90, h: 90, file: `${"0".repeat(64)}.png` }]), "upload is missing"],
    ["has a model that isn't in it", file([{ id: "m", kind: "model", x: 0, y: 0, assetId: `uploaded-${"0".repeat(64)}` }]), "file is gone"],
    ["has a mark that isn't one", file([note("a", { hidden: "yes" })]), "Whether it's hidden is true or false."],
    [
      "has too many of a kind",
      file(Array.from({ length: LIMITS.widgetsMax + 1 }, (_, i) => ({ id: `w${i}`, kind: "widget", x: 0, y: 0, feedId: "sim.riders", view: "kpi" }))),
      "a canvas can hold at most 50",
    ],
    ["has a component that isn't a frame", file([rect("r", { component: true })]), "Only a frame"],
    ["has a copy of nothing", file([copyOf("x", "c", { x: part("c") })]), "isn't in the file"],
    ["has a copy of what isn't a component", file([shape("f"), copyOf("f", "c", { f: part("c") })]), "isn't a component"],
    ["has a copy without its frame", file([shape("f", { component: true }), copyOf("f", "c", {})]), "needs its parts"],
    ["has a copy with its frame elsewhere", file([shape("f", { component: true }), copyOf("f", "c", { f: part("f") })]), "something else than it is"],
    [
      "has a part of another kind",
      file([shape("f", { component: true }), rect("r"), note("n"), copyOf("f", "c", { f: part("c"), r: part("n") })]),
      "something else than it is",
    ],
    ["has a part that isn't in it", file([shape("f", { component: true }), rect("r"), copyOf("f", "c", { f: part("c"), r: part("s") })]), "isn't in the file"],
    [
      "has an item in two copies",
      file([
        shape("f", { component: true }),
        rect("r"),
        rect("s", { x: 1020 }),
        copyOf("f", "c", { f: part("c"), r: part("s") }),
        copyOf("f", "d", { f: part("d"), r: part("s") }),
      ]),
      "in two linked copies",
    ],
    ["has a part with a place of its own", file([shape("f", { component: true }), copyOf("f", "c", { f: part("c", "x") })]), "can't have that of its own"],
    ["has a width of its own that isn't said", file([shape("f", { component: true }), copyOf("f", "c", { f: part("c", "w") })]), "says what it is"],
    [
      "is a component and a copy",
      file([shape("f", { component: true }), copyOf("f", "c", { f: part("c") }, { component: true })]),
      "both a component and a linked copy",
    ],
    ["has parts and no component", file([shape("c", { parts: { c: part("c") } })]), "not what it's a linked copy of"],
    [
      "has a component in itself",
      file([shape("f", { component: true }), copyOf("f", "c", { f: part("c") }, { x: 10, y: 10, w: 100, h: 100 })]),
      "a linked copy of itself",
    ],
    [
      "has a component that's too big",
      file([shape("f", { component: true }), ...Array.from({ length: LIMITS.componentItemsMax }, (_, i) => rect(`r${i}`))]),
      "at most 100 items",
    ],
    ["has a size for what isn't in it", file([shape("f", { ownSizes: { x: { w: 5 } } })]), "isn't in the file"],
    ["has a size that isn't one", file([shape("f", { ownSizes: { r: { w: -5 } } }), rect("r")]), "A size is from 0"],
  ])("%s: says what's wrong", async (_, value, message) => {
    const { files: _files, ...document } = (value ?? {}) as Record<string, unknown>;
    const answer = await fetch(`${server.url}/api/canvas-files`, {
      method: "POST",
      body: JSON.stringify(value === null || Array.isArray(value) ? value : document),
      headers: headersFor(server),
    });
    expect(answer.status).toBe(422);
    expect(((await answer.json()) as { error: string }).error).toContain(message);
  });

  it("is refused when it's cut off, too large, or from another site", async () => {
    const send = (body: string, headers: Record<string, string> = headersFor(server)) =>
      fetch(`${server.url}/api/canvas-files`, { method: "POST", body, headers });
    const cut = await send(JSON.stringify(file([note("a")])).slice(0, -20));
    expect([cut.status, await cut.json()]).toEqual([422, { error: "That isn't a canvas file, or it's damaged." }]);
    const large = await send(" ".repeat(LIMITS.canvasDocumentBytesMax + 1)).then(
      (r) => r.status,
      () => 413, // it can hang up before all is sent
    );
    expect(large).toBe(413);
    expect((await send("{}", { ...headersFor(server), origin: "https://elsewhere.test" })).status).toBe(403);
  });

  it("opens once, for as long as it's kept, and only so many a minute", async () => {
    const { openId } = await sendFile(file([note("a")]));
    const bo = await server.person("Bo");
    const made = await bo.ask({ type: "canvas.open", openId: openId! });
    if (made.type !== "canvas.upsert") throw new Error(JSON.stringify(made));
    server.owns(made.canvas.id, "Bo");
    expect(errorOf(await bo.ask({ type: "canvas.open", openId: openId! }))).toBe("That file isn't here any more. Open it again.");
    expect(errorOf(await bo.ask({ type: "canvas.open", openId: 5 as never }))).toBe("That file isn't here any more. Open it again.");
    expect(errorOf(await bo.ask({ type: "canvas.open", openId: "x" }))).toContain("too quickly");
    const headers = headersFor(server);
    const answers = [];
    for (let i = 0; i < 7; i++) answers.push((await fetch(`${server.url}/api/canvases/nowhere-${i}/file`, { headers })).status);
    expect(new Set(answers)).toEqual(new Set([404])); // nothing was made
    const all = [];
    for (let i = 0; i < 7; i++) all.push((await fetch(`${server.url}/api/canvases/${made.canvas.id}/file`, { headers })).status);
    expect(all).toEqual([200, 200, 200, 200, 200, 200, 429]);
  });
});

describe("an assistant with canvas files", () => {
  const run = promisify(execFile);
  interface FileAnswer {
    name: string;
    url: string;
    command: string;
    items: number;
    filesInIt: number;
    bytes: number;
    file: CanvasFile;
  }
  interface Made {
    canvas: { id: string; name: string; url: string };
  }
  const fileOf = async (assistant: Assistant, canvasId: string, contents = false) =>
    (await assistant.call("get_canvas_file", { canvasId, contents })) as FileAnswer;
  const addressFrom = async (assistant: Assistant) => (await assistant.call("create_canvas_from_file", {})) as { sendTo: string; command: string };
  /** What an address answers to a file sent to it. */
  async function sendTo(address: string, body: string, to = server): Promise<{ status: number; body: Made & { error: string } }> {
    const answer = await fetch(address, { method: "POST", body, headers: { "x-forwarded-for": headersFor(to)["x-forwarded-for"] } });
    return { status: answer.status, body: (await answer.json()) as Made & { error: string } };
  }
  /** Takes canvases away again that signed-in people own. */
  async function remove(owner: string, id: string, from = server) {
    await does(await from.signedIn(owner), { type: "canvas.delete", canvasId: id });
  }
  const small = (items: object[]) => ({ format: "canvas-comments-canvas", version: 1, name: "From a file", canvas: { template: "blank" }, items, files: {} });
  const NOTE = { id: "a", kind: "note", x: 0, y: 0, color: "yellow", text: "Hi" };

  it("saves one with the command it's given, and makes a canvas from it on another server, with its pictures", { timeout: 60_000 }, async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    await does(bo, { type: "image.create", x: 0, y: 0, w: 100, h: 100, file: picture, name: "Dot" });
    await does(bo, { type: "model.create", x: 200, y: 0, assetId: `uploaded-${model.replace(".glb", "")}` });
    await addComponents(bo, 1000);
    // A canvas can have any name, and anyone can give it one: it mustn't get into the command.
    const olga = await server.person("Olga", canvasId);
    await does(olga, { type: "canvas.rename", canvasId, name: '-o "$(touch oops)`touch oops`"; touch oops #' });

    const reader = await server.assistant();
    const { command, name, bytes, items, filesInIt } = await fileOf(reader, canvasId);
    const dir = await mkdtemp(path.join(tmpdir(), "canvas-file-"));
    try {
      await run("sh", ["-c", command], { cwd: dir });
      expect(await readdir(dir)).toEqual([name]);
      const text = await readFile(path.join(dir, name), "utf8");
      expect(text).toBe(await download(canvasId));
      const file = JSON.parse(text) as CanvasFile;
      expect([items, filesInIt]).toEqual([file.items.length, 2]);
      expect(Math.abs(bytes - Buffer.byteLength(text))).toBeLessThan(500);

      const ada = await other.assistant(otherTokens.Ada);
      const watcher = await other.person("Wim");
      const { command: send } = await addressFrom(ada);
      const { stdout } = await run("sh", ["-c", send.replace("FILE", name)], { cwd: dir });
      const { canvas } = JSON.parse(stdout) as Made;
      expect(canvas.url).toBe(`${other.url}/c/${canvas.id}`);
      expect(numbered(await download(canvas.id, other))).toEqual(numbered(text));
      await watcher.settled();
      expect(JSON.stringify(watcher.messages.filter((m) => m.type === "canvases").at(-1))).toContain(canvas.id); // on the dashboard at once
      const eve = await other.person("Eve", canvas.id);
      expect((await eve.sees("snapshot")).canvas).toMatchObject({ createdBy: "Ada", locked: false });
      expect(await eve.ask({ type: "history.get" })).toMatchObject({ entries: [{ type: "canvas.opened", by: "Ada" }] });
      await remove("Ada", canvas.id, other);
      await ada.leave();
    } finally {
      await rm(dir, { recursive: true });
    }
    await reader.leave();
  });

  it("gets one in the answer, with links for its pictures, and can give that back", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    await does(bo, { type: "image.create", x: 0, y: 0, w: 100, h: 100, file: picture, name: "Dot" });
    const ada = await server.assistant(tokens.Ada);
    const { file } = await fileOf(ada, canvasId, true);
    expect(file.files).toEqual({ [picture]: `${server.url}/api/images/${picture}` });
    expect((await fetch(file.files[picture]!)).status).toBe(200);
    const { canvas } = (await ada.call("create_canvas_from_file", { file })) as Made;
    expect(numbered(await download(canvas.id))).toEqual(numbered(await download(canvasId)));

    // One whose layout has to move something as it opens: that isn't the assistant's to undo either.
    const row = { id: "f", kind: "shape", type: "frame", x: 0, y: 0, w: 300, h: 200, layout: { ...LAYOUT_DEFAULTS, direction: "row" } };
    const moved = (await ada.call("create_canvas_from_file", { file: small([row, { ...NOTE, x: 50, y: 50 }]) })) as Made;
    expect((JSON.parse(await download(moved.canvas.id)) as CanvasFile).items.find((i) => i.kind === "note")).toMatchObject({ x: 24, y: 24 });
    await expect(ada.call("undo_last_change", { canvasId: moved.canvas.id })).rejects.toThrow("nothing");
    await remove("Ada", moved.canvas.id);

    const missing = { ...file, files: {}, items: file.items.map((i) => ({ ...i, file: `${"0".repeat(64)}.png` })) };
    await expect(ada.call("create_canvas_from_file", { file: missing })).rejects.toThrow("Item 1 in the file (image)");
    await expect(ada.call("create_canvas_from_file", { file: { nodes: [] } })).rejects.toThrow("That isn't a canvas file.");
    await expect(ada.call("get_canvas_file", { canvasId: "nowhere" })).rejects.toThrow("No canvas with id");
    await remove("Ada", canvas.id);
    await ada.leave();
  });

  it("is told to download one that's too long to read", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    await add(
      bo,
      Array.from({ length: 60 }, () => ({ type: "shape.create", shapeType: "text", x: 0, y: 0, w: 200, h: 50, text: "word ".repeat(900) }) as NewItemMessage),
    );
    const reader = await server.assistant();
    await expect(fileOf(reader, canvasId, true)).rejects.toThrow(`Download it from ${server.url}/api/canvases/${canvasId}/file`);
    expect((await fileOf(reader, canvasId)).items).toBe(60);
    await reader.leave();
  });

  it("can only make one with a token that can edit", async () => {
    for (const token of [undefined, tokens.Cleo]) {
      const assistant = await server.assistant(token);
      const tools = await assistant.tools();
      expect(tools).toContain("get_canvas_file");
      expect(tools).not.toContain("create_canvas_from_file");
      await assistant.leave();
    }
    expect((await sendTo(`${server.url}/api/canvas-files/${"x".repeat(32)}`, JSON.stringify(small([NOTE])))).status).toBe(404);
  });

  it("can put a refused file right and send it again, and use an address once", async () => {
    const ben = await server.assistant(tokens.Ben);
    const { sendTo: address } = await addressFrom(ben);
    const summaries = async () => ((await (await fetch(`${server.url}/api/canvases`)).json()) as unknown[]).length;
    const before = await summaries();
    const bad = await sendTo(address, JSON.stringify(small([NOTE, { ...NOTE, id: "b", x: "left" }])));
    expect(bad).toEqual({ status: 422, body: { error: "Item 2 in the file (note): That's not a place on the canvas." } });
    expect(await sendTo(address, "{")).toMatchObject({ status: 422, body: { error: expect.stringContaining("damaged") as string } });
    const changed = {
      ...small([NOTE, { id: "i", kind: "image", x: 0, y: 0, w: 90, h: 90, file: `${"1".repeat(64)}.png` }]),
      files: { [`${"1".repeat(64)}.png`]: PNG.toString("base64") },
    };
    expect((await sendTo(address, JSON.stringify(changed))).body.error).toContain("isn't what its name says");
    const web = { ...changed, files: { [`${"1".repeat(64)}.png`]: Buffer.from("<script>").toString("base64") } };
    expect((await sendTo(address, JSON.stringify(web))).body.error).toContain("isn't a picture this app can show");
    expect((await sendTo(address, JSON.stringify({ ...small([NOTE]), files: { "../x.png": "AAAA" } }))).body.error).toContain("isn't a picture or 3D model");
    expect(await summaries()).toBe(before);

    // Two at once: only one of them makes a canvas.
    const both = await Promise.all([sendTo(address, JSON.stringify(small([NOTE]))), sendTo(address, JSON.stringify(small([NOTE])))]);
    expect(both.map((b) => b.status).sort()).toEqual([200, 404]);
    expect((await sendTo(address, JSON.stringify(small([NOTE])))).status).toBe(404);
    await remove("Ben", both.find((b) => b.status === 200)!.body.canvas.id);
    await ben.leave();
  });

  it("can't send one that's too large, or with a token that has been revoked", async () => {
    const dan = await server.assistant(tokens.Dan);
    const { sendTo: address } = await addressFrom(dan);
    const large = await sendTo(address, " ".repeat(LIMITS.canvasFileWholeBytesMax + 1)).then(
      (r) => r.status,
      () => 413, // it can hang up before all is sent
    );
    expect(large).toBe(413);
    const headers = { cookie: sessionOf("Dan"), ...headersFor(server) };
    const again = await fetch(`${server.url}/api/tokens`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ name: "Another", scope: "edit" }),
    });
    expect(again.ok).toBe(true); // which the address wasn't made with
    const { tokens: mine } = (await (await fetch(`${server.url}/api/tokens`, { headers })).json()) as { tokens: { id: string; name: string }[] };
    expect((await fetch(`${server.url}/api/tokens/${mine.find((t) => t.name === "Test")!.id}`, { method: "DELETE", headers })).ok).toBe(true);
    expect((await sendTo(address, JSON.stringify(small([NOTE])))).status).toBe(401);
    await dan.leave();
  });

  it("gets names that are safe in a command", () => {
    expect(fileNameForCommand("Plan: Q1/Q2 “åäö” 🎈")).toBe("Plan Q1 Q2 åäö.canvas.json");
    expect(fileNameForCommand("--output=/etc/x")).toBe("output etc x.canvas.json");
    expect(fileNameForCommand("../..")).toBe("Canvas.canvas.json");
  });
});

describe("addresses to send a file to", () => {
  const ada = { accountId: "a", tokenId: "t" };
  const opens = async () => ({ opened: true, answer: "made" });

  it("stop working after 10 minutes, and a person's oldest when they have too many", async () => {
    let now = 0;
    const addresses = new FileAddresses(() => now);
    const first = addresses.add(ada).id;
    now = 10 * 60_000 - 1;
    expect(await addresses.use(first, async () => ({ opened: false, answer: "refused" }))).toBe("refused");
    now++;
    expect(await addresses.use(first, opens)).toBeNull();
    const someoneElse = addresses.add({ accountId: "b", tokenId: "u" }).id;
    const ids = Array.from({ length: 6 }, () => addresses.add(ada).id);
    expect(await addresses.use(ids[0]!, opens)).toBeNull();
    expect(await addresses.use(ids[1]!, opens)).toBe("made");
    expect(await addresses.use(someoneElse, opens)).toBe("made");
  });
});

describe("files waiting to be opened", () => {
  const opened = (name: string, wallpaper: string | null = null): OpenedCanvas => ({
    name,
    template: "blank",
    options: { wallpaper },
    items: [],
    colours: [],
    hidden: [],
    locked: [],
  });

  it("are forgotten after 5 minutes, and the oldest when there are too many or they're too large", () => {
    let now = 0;
    const files = new ReadFiles(() => now);
    const first = files.add(opened("First", picture), 10);
    now = 5 * 60_000 - 1;
    expect(files.uploads()).toEqual([picture]);
    const second = files.add(opened("Second"), 10);
    now++;
    expect(() => files.take(first)).toThrow("isn't here any more");
    expect(files.take(second).name).toBe("Second");
    const ids = Array.from({ length: 21 }, (_, i) => files.add(opened(`${i}`), 10));
    expect(() => files.take(ids[0])).toThrow();
    expect(files.take(ids[1]).name).toBe("1");
    const large = files.add(opened("Large"), 3 * LIMITS.canvasDocumentBytesMax);
    expect(() => files.take(ids[20])).toThrow();
    expect(files.take(large).name).toBe("Large");
  });
});
