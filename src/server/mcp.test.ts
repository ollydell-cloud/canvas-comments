import http from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_ORIENTATION, DEFAULT_SHAPE, MODEL_ASSETS, PENDING_ASSET, generatedAssetId } from "../shared/modelLibrary.js";
import type { CanvasImage, Shape, CanvasModel, CanvasSummary, Checklist, Comment, Diagram, Note, Stroke, Thread } from "../shared/protocol.js";
import {
  FIND_SPACE_GAP,
  MAX_BATCH,
  MAX_THREADS,
  type ChangedItem,
  handleMcp,
  itemView,
  listCanvases,
  listFeeds,
  listModels,
  newItem,
  readCanvas,
  searchComments,
  spaceOn,
  type McpContext,
  type McpData,
  type McpWrites,
  refuseLook,
  threadView,
  writeTools,
} from "./mcp.js";
import { createModel, publicModel, wholeLook } from "./models.js";
import { createShape, publicShape } from "./shapes.js";
import { UserError } from "./threads.js";

const ORIGIN = "https://example.test";

function canvas(id: string, name: string, updatedAt: string): CanvasSummary {
  return {
    id,
    name,
    template: "blank",
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: null,
    locked: false,
    thumbnail: null,
    robots: 0,
    background: "default",
    grid: "none",
    snap: false,
    threads: 0,
    open: 0,
    updatedAt,
    online: ["Ada"],
  } as CanvasSummary;
}

function comment(id: string, author: string, body: string, createdAt: string, extra: Partial<Comment> = {}): Comment {
  return { id, parentId: null, author, body, createdAt, editedAt: null, likes: [], deleted: false, ...extra };
}

function thread(id: string, canvasId: string, comments: Comment[], resolved = false, updatedAt = "2026-02-01T00:00:00.000Z"): Thread {
  return {
    id,
    canvasId,
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt,
    anchor: { objectId: null, x: 10.4, y: 20.6, zoom: 1 },
    resolved,
    resolvedBy: resolved ? "Ada" : null,
    resolvedAt: resolved ? updatedAt : null,
    comments,
    events: [],
  };
}

const someFrame = publicShape(createShape("a", "Ada", "frame", { x: 10, y: 20, w: 300, h: 200, text: "Card" }));
const note: Note = {
  id: "n1",
  canvasId: "a",
  x: 1,
  y: 2,
  text: "Remember the launch",
  color: "yellow",
  z: 1,
  createdBy: "Ada",
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedBy: "Ada",
  updatedAt: "2026-02-01T00:00:00.000Z",
};

function data(threads: Thread[]): McpData {
  return {
    canvases: () => [canvas("a", "Alpha", "2026-03-01T00:00:00.000Z"), canvas("b", "Beta", "2026-04-01T00:00:00.000Z")],
    threads: (canvasId) => threads.filter((t) => !canvasId || t.canvasId === canvasId),
    notes: (id) => (id === "a" ? [note] : []),
    checklists: () => [],
    diagrams: () => [],
    videos: () => [],
    images: () => [],
    widgets: () => [],
    models: () => [],
    shapes: () => [],
    strokes: () => [],
    canvasFile: async () => null,
    keyedFeeds: () => [],
    claims: () => [],
    colours: () => [],
    flags: () => ({ hidden: [], locked: [] }),
  };
}

const image: CanvasImage = {
  id: "i1",
  canvasId: "a",
  x: 600,
  y: 0,
  w: 400,
  h: 300,
  file: "abc.png",
  name: "Moodboard",
  z: 0,
  createdBy: "Ada",
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedBy: "Ada",
  updatedAt: "2026-02-01T00:00:00.000Z",
};

const stroke: Stroke = {
  id: "s9",
  canvasId: "a",
  x: -100,
  y: 500,
  w: 50,
  h: 20,
  points: [0, 0, 50, 20],
  color: "yellow",
  width: 8,
  z: 5,
  createdBy: "Ada",
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedBy: "Ada",
  updatedAt: "2026-02-01T00:00:00.000Z",
};

const THREADS = [
  thread("t1", "a", [
    comment("c1", "Ada", "The logo is too small", "2026-02-01T10:00:00.000Z"),
    comment("c2", "Grace", "Agreed, make it bigger", "2026-02-01T11:00:00.000Z", { parentId: "c1", likes: ["Ada"] }),
    comment("c3", "Grace", "", "2026-02-01T12:00:00.000Z", { deleted: true }),
  ]),
  thread("t2", "a", [comment("c4", "Linus", "Logo colour is off", "2026-02-02T10:00:00.000Z")], true),
  thread("t3", "b", [comment("c5", "Ada", "Ship it", "2026-02-03T10:00:00.000Z")]),
];

describe("listCanvases", () => {
  it("lists canvases most recently active first, with links and counts but not who's online", () => {
    const list = listCanvases(data(THREADS), ORIGIN);
    expect(list.map((c) => c.id)).toEqual(["b", "a"]);
    expect(list[0]).toMatchObject({ name: "Beta", url: "https://example.test/c/b", peopleOnline: 1 });
    expect(JSON.stringify(list)).not.toContain("Ada");
  });
});

describe("readCanvas", () => {
  it("returns open threads with their comments, leaving out deleted comments, and the canvas's notes", () => {
    const result = readCanvas(data(THREADS), ORIGIN, "a", false)!;
    expect(result.threads.map((t) => t.id)).toEqual(["t1"]);
    expect(result.threadsLeftOut).toEqual({ resolved: 1, overLimit: 0 });
    expect(result.threads[0]!.pin).toEqual({ x: 10, y: 21, on: null });
    expect(result.threads[0]!.comments).toEqual([
      expect.objectContaining({ id: "c1", replyTo: null, text: "The logo is too small", likes: 0 }),
      expect.objectContaining({ id: "c2", replyTo: "c1", author: "Grace", likes: 1 }),
    ]);
    expect(result.notes).toEqual([{ id: "n1", x: 1, y: 2, w: 200, h: 200, color: "yellow", text: "Remember the launch", updatedBy: "Ada" }]);
    expect(result.bounds).toEqual({ x: 1, y: 2, w: 200, h: 200 }); // the note, with the pins (at 10, 21) inside it
    expect(result.region).toBeNull();
    expect(result.otherItems).toEqual([]);
  });

  it("gives every item's size, and the box around everything, pins included", () => {
    const d: McpData = {
      ...data(THREADS),
      checklists: (id) => (id === "a" ? [checklist] : []),
      diagrams: (id) => (id === "a" ? [diagram] : []),
    };
    const result = readCanvas(d, ORIGIN, "a", false)!;
    expect(result.checklists[0]).toMatchObject({ id: "k1", x: 300, y: 0, w: 280 });
    expect(result.checklists[0]!.h).toBeGreaterThan(0);
    expect(result.diagrams[0]).toMatchObject({ x: 0, y: 400, w: 400, h: 300 });
    expect(result).not.toHaveProperty("assistants"); // a panel of the app's, not something on the canvas
    expect(result.otherItems).toEqual([]);
    expect(result.bounds).toEqual({ x: 0, y: 0, w: 580, h: 700 });
  });

  it("lists highlighter strokes and pictures with their boxes, and counts them as taking space", () => {
    const d: McpData = { ...data([]), images: (id) => (id === "a" ? [image] : []), strokes: (id) => (id === "a" ? [stroke] : []) };
    const result = readCanvas(d, ORIGIN, "a", false)!;
    expect(result.strokes).toEqual([{ id: "s9", x: -100, y: 500, w: 50, h: 20, color: "yellow" }]);
    expect(result.images).toEqual([{ id: "i1", x: 600, y: 0, w: 400, h: 300, name: "Moodboard", url: "https://example.test/api/images/abc.png" }]);
    expect(result.bounds).toEqual({ x: -100, y: 0, w: 1100, h: 520 });
  });

  it("reads only what's in a region, when given one", () => {
    const d: McpData = { ...data(THREADS), diagrams: (id) => (id === "a" ? [diagram] : []) };
    const top = readCanvas(d, ORIGIN, "a", true, { x: 0, y: 0, w: 300, h: 300 })!;
    expect(top.region).toEqual({ x: 0, y: 0, w: 300, h: 300 });
    expect(top.notes.map((n) => n.id)).toEqual(["n1"]);
    expect(top.diagrams).toEqual([]);
    expect(top.threads.map((t) => t.id).sort()).toEqual(["t1", "t2"]);
    const below = readCanvas(d, ORIGIN, "a", true, { x: 0, y: 500, w: 100, h: 100 })!;
    expect(below.notes).toEqual([]);
    expect(below.diagrams.map((x) => x.id)).toEqual(["d1"]);
    expect(below.threads).toEqual([]);
    expect(below.bounds).toEqual(top.bounds); // always the whole canvas's
  });

  it("counts a canvas type's fixed items as taking space", () => {
    const d: McpData = { ...data([]), canvases: () => [{ ...canvas("a", "Alpha", "2026-03-01T00:00:00.000Z"), template: "demo" } as CanvasSummary] };
    const result = readCanvas(d, ORIGIN, "a", false)!;
    expect(result.otherItems.length).toBeGreaterThan(0);
    expect(result.otherItems.every((i) => i.kind === "template")).toBe(true);
  });

  it("includes resolved threads when asked", () => {
    expect(
      readCanvas(data(THREADS), ORIGIN, "a", true)!
        .threads.map((t) => t.id)
        .sort(),
    ).toEqual(["t1", "t2"]);
  });

  it("is null for a canvas that doesn't exist", () => {
    expect(readCanvas(data(THREADS), ORIGIN, "nope", false)).toBeNull();
  });

  it("returns at most MAX_THREADS threads, most recently updated first, and says how many were left out", () => {
    const many = Array.from({ length: MAX_THREADS + 5 }, (_, i) => thread(`m${i}`, "a", [], false, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()));
    const result = readCanvas(data(many), ORIGIN, "a", false)!;
    expect(result.threads).toHaveLength(MAX_THREADS);
    expect(result.threads[0]!.id).toBe(`m${MAX_THREADS + 4}`);
    expect(result.threadsLeftOut.overLimit).toBe(5);
  });
});

describe("frames for assistants", () => {
  const frame = (id: string, over: object = {}) => ({ id, type: "frame", text: "Hero", x: -48, y: -48, w: 600, h: 400, ...over }) as unknown as Shape;
  const d: McpData = { ...data([]), shapes: (id) => (id === "a" ? [frame("f"), frame("g", { text: "", x: 2000 })] : []) };

  it("lists each frame with what's in it", () => {
    expect(readCanvas(d, "", "a", false)!.frames).toEqual([
      { id: "f", name: "Hero", items: ["n1"] },
      { id: "g", name: "Frame", items: [] },
    ]);
    expect(readCanvas(data([]), "", "a", false)!.frames).toEqual([]);
  });

  it("finds space inside a frame, and beside an item in one, before going outside", () => {
    const inFrame = (s: { x: number; y: number; w: number; h: number }) => s.x >= -48 && s.y >= -48 && s.x + s.w <= 552 && s.y + s.h <= 352;
    const asked = spaceOn(d, "a", 100, 100, undefined, undefined, "f")!;
    expect(asked).toMatchObject({ frame: "f" });
    expect(inFrame(asked)).toBe(true);
    expect(inFrame(spaceOn(d, "a", 100, 100, "n1")!)).toBe(true);
    const wide = spaceOn(d, "a", 700, 100, "n1")!;
    expect(wide.x >= 552 || wide.y >= 352 || wide.x + 700 <= -48 || wide.y + 100 <= -48).toBe(true); // clear of the frame
    expect(() => spaceOn(d, "a", 700, 100, undefined, undefined, "f")).toThrow("no room");
    expect(() => spaceOn(d, "a", 10, 10, undefined, undefined, "n1")).toThrow("no frame");
  });
});

describe("spaceOn", () => {
  const overlapsNote = (s: { x: number; y: number; w: number; h: number }) =>
    s.x < note.x + 200 + FIND_SPACE_GAP && note.x - FIND_SPACE_GAP < s.x + s.w && s.y < note.y + 200 + FIND_SPACE_GAP && note.y - FIND_SPACE_GAP < s.y + s.h;

  it("puts an item to the right of the item named, clear of it", () => {
    const spot = spaceOn(data(THREADS), "a", 200, 200, "n1")!;
    expect(spot).toEqual({ x: 240, y: 0, w: 200, h: 200 });
    expect(overlapsNote(spot)).toBe(false);
  });

  it("moves off the canvas's items when asked for a point on one, and goes to the middle of them by default", () => {
    expect(overlapsNote(spaceOn(data(THREADS), "a", 200, 200, { x: 0, y: 0 })!)).toBe(false);
    expect(overlapsNote(spaceOn(data(THREADS), "a", 100, 100, undefined)!)).toBe(false);
    expect(spaceOn(data(THREADS), "b", 100, 100, undefined)).toEqual({ x: 0, y: 0, w: 100, h: 100 }); // nothing there
  });

  it("is null for an unknown canvas and refuses an unknown item", () => {
    expect(spaceOn(data(THREADS), "nope", 100, 100, undefined)).toBeNull();
    expect(() => spaceOn(data(THREADS), "a", 100, 100, "zz")).toThrow(UserError);
  });
});

describe("searchComments", () => {
  it("finds comments by text or author, case ignored, newest first", () => {
    expect(searchComments(data(THREADS), ORIGIN, "LOGO", undefined, 20).map((m) => m.commentId)).toEqual(["c4", "c1"]);
    expect(searchComments(data(THREADS), ORIGIN, "grace", undefined, 20).map((m) => m.commentId)).toEqual(["c2"]);
  });

  it("can keep to one canvas and a limit, and finds nothing for a blank query", () => {
    expect(searchComments(data(THREADS), ORIGIN, "a", "b", 20).map((m) => m.commentId)).toEqual(["c5"]);
    expect(searchComments(data(THREADS), ORIGIN, "o", undefined, 1)).toHaveLength(1);
    expect(searchComments(data(THREADS), ORIGIN, "   ", undefined, 20)).toEqual([]);
  });

  it("says which canvas and thread each match is on", () => {
    expect(searchComments(data(THREADS), ORIGIN, "ship", undefined, 20)[0]).toMatchObject({
      canvasId: "b",
      canvasName: "Beta",
      url: "https://example.test/c/b",
      threadId: "t3",
      threadResolved: false,
    });
  });
});

const checklist: Checklist = {
  id: "k1",
  canvasId: "a",
  x: 300,
  y: 0,
  w: 280,
  title: "Launch",
  tasks: [{ id: "t1", text: "Ship it", done: false }],
  z: 2,
  createdBy: "Ada",
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedBy: "Ada",
  updatedAt: "2026-02-01T00:00:00.000Z",
} as Checklist;

const diagram: Diagram = {
  id: "d1",
  canvasId: "a",
  x: 0,
  y: 400,
  w: 400.4,
  h: 300,
  source: "flowchart LR\n  A --> B",
  z: 3,
  createdBy: "Ada",
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedBy: "Ada",
  updatedAt: "2026-02-01T00:00:00.000Z",
} as Diagram;

describe("newItem", () => {
  it("keeps only the fields of the item's kind", () => {
    expect(newItem({ kind: "note", x: 1, y: 2, text: "Hi", color: "blue" })).toEqual({ kind: "note", x: 1, y: 2, text: "Hi", color: "blue" });
    expect(newItem({ kind: "checklist", x: 1, y: 2, title: "To do", tasks: [{ text: "One" }, { text: "Two", done: true }] })).toEqual({
      kind: "checklist",
      x: 1,
      y: 2,
      w: undefined,
      title: "To do",
      tasks: [
        { text: "One", done: undefined },
        { text: "Two", done: true },
      ],
    });
    expect(newItem({ kind: "diagram", x: 1, y: 2, mermaid: "graph TD" })).toMatchObject({ kind: "diagram", mermaid: "graph TD" });
    expect(newItem({ kind: "shape", x: 1, y: 2, w: -50, h: 0, style: { shapeType: "line", stroke: "#3b82f6" } })).toEqual({
      kind: "shape",
      x: 1,
      y: 2,
      w: -50,
      h: 0,
      text: undefined,
      style: { shapeType: "line", stroke: "#3b82f6" },
    });
  });

  it("gives a shape with a fill of its own no outline, unless it's given one", () => {
    const style = (given: NonNullable<Parameters<typeof newItem>[0]["style"]>) => {
      const item = newItem({ kind: "shape", x: 0, y: 0, style: given });
      return item.kind === "shape" ? item.style : null;
    };
    expect(style({ fill: "#d97706", radius: 4 })).toEqual({ fill: "#d97706", radius: 4, stroke: null });
    expect(style({ shapeType: "ellipse", fill: "#d97706" })).toEqual({ shapeType: "ellipse", fill: "#d97706", stroke: null });
    for (const kept of [{ fill: "#d97706", stroke: "#000000" }, { fill: "#d97706", strokeWidth: 4 }, { fill: null }, { radius: 4 }])
      expect(style(kept)).toEqual(kept);
  });

  it("refuses fields of another kind, a diagram without its source, and ids on a new checklist's tasks", () => {
    expect(() => newItem({ kind: "note", x: 0, y: 0, mermaid: "graph TD" })).toThrow("A note has no mermaid.");
    expect(() => newItem({ kind: "note", x: 0, y: 0, style: { fill: null } })).toThrow("A note has no style.");
    expect(() => newItem({ kind: "shape", x: 0, y: 0, color: "blue" })).toThrow("A shape has no color.");
    expect(() => newItem({ kind: "checklist", x: 0, y: 0, color: "blue", h: 3 })).toThrow("A checklist has no h or color.");
    expect(() => newItem({ kind: "diagram", x: 0, y: 0 })).toThrow(UserError);
    expect(() => newItem({ kind: "checklist", x: 0, y: 0, tasks: [{ id: "t1", text: "One" }] })).toThrow(UserError);
  });
});

describe("videos and live data", () => {
  it("need a link or a feed, and take only their own fields", () => {
    expect(newItem({ kind: "video", x: 1, y: 2, url: "https://vimeo.com/76979871", w: 600 })).toMatchObject({
      kind: "video",
      url: "https://vimeo.com/76979871",
      w: 600,
    });
    expect(newItem({ kind: "widget", x: 1, y: 2, feed: "sim.prices", view: "kpi", key: "NORD" })).toMatchObject({
      kind: "widget",
      feed: "sim.prices",
      view: "kpi",
      key: "NORD",
    });
    expect(() => newItem({ kind: "video", x: 1, y: 2 })).toThrow("A video needs its link");
    expect(() => newItem({ kind: "widget", x: 1, y: 2 })).toThrow(/list_feeds/);
    expect(() => newItem({ kind: "video", x: 1, y: 2, url: "https://vimeo.com/76979871", feed: "sim.prices" })).toThrow("A video has no feed.");
    expect(() => newItem({ kind: "note", x: 1, y: 2, url: "https://vimeo.com/76979871" })).toThrow("A note has no url.");
  });

  it("lists the feeds this server has, with how each can be shown and what in it", () => {
    const { feeds } = listFeeds([]);
    expect(feeds).toContainEqual(expect.objectContaining({ id: "sim.prices", views: ["chart", "kpi", "table"], keys: ["NORD", "KITE", "OPAL", "VEGA"] }));
    expect(feeds.find((f) => f.id === "sim.vehicles")).not.toHaveProperty("keys");
    expect(feeds.some((f) => f.id === "oxyfi.trains")).toBe(false); // it needs a key, which isn't here
    expect(listFeeds(["oxyfi.trains"]).feeds.some((f) => f.id === "oxyfi.trains")).toBe(true);
  });

  it("finds feeds by words, and aircraft by the place", () => {
    const ids = (query: string) => listFeeds([], query).feeds.map((f) => f.id);
    expect(ids("trains in Finland")).toEqual(["digitraffic.trains"]);
    expect(ids("bitcoin")).toEqual(["coinbase.crypto"]);
    expect(ids("flights near Stockholm")).toContain("aircraft.ARN");
    expect(ids("aircraft near São Paulo").every((id) => id.startsWith("aircraft."))).toBe(true);
    expect(ids("heathrow")).toEqual(["aircraft.LHR"]); // once, though it's listed too
    expect(ids("Japan").length).toBeLessThanOrEqual(10);
    expect(listFeeds([], "weather on mars")).toMatchObject({ feeds: [], note: expect.stringContaining("Nothing matches") });
    expect(ids("live data")).toEqual(ids(""));
  });
});

describe("3D models", () => {
  const cube = {
    id: "m1",
    x: 1.4,
    y: 2,
    w: 280,
    h: 280,
    assetId: "cube",
    part: null,
    piece: null,
    color: "#f59f00",
    finish: "matte",
    materials: {},
    wireframe: false,
    explode: 0,
    shape: DEFAULT_SHAPE,
    orientation: DEFAULT_ORIENTATION,
  } as unknown as CanvasModel;

  it("lists the library, all of it or what matches, with parts for what's made of them", () => {
    expect(listModels().models).toHaveLength(MODEL_ASSETS.length);
    expect(listModels("kitchen counter").models).toEqual([
      expect.objectContaining({ id: "bar-stool", parts: expect.arrayContaining([{ id: "footrest", name: "Footrest", material: "brass" }]) }),
    ]);
    expect(listModels("", "Polyhedra").models.every((m) => m.category === "Polyhedra")).toBe(true);
    expect(listModels().materials).toContainEqual({ id: "oak", name: "Oak", group: "Wood" });
  });

  it("needs a library model to add one, and takes only its own fields", () => {
    expect(newItem({ kind: "model", x: 1, y: 2, model: "gear", look: { finish: "metal" } })).toMatchObject({ kind: "model", model: "gear" });
    expect(() => newItem({ kind: "model", x: 1, y: 2 })).toThrow(/list_models/);
    expect(() => newItem({ kind: "model", x: 1, y: 2, model: "gear", style: { fill: null } })).toThrow("A model has no style.");
    expect(() => newItem({ kind: "shape", x: 1, y: 2, model: "gear" })).toThrow("A shape has no model.");
  });

  it("fills in the parts of a shape and orientation not given, and leaves out what isn't changed", () => {
    expect(wholeLook({ color: "#ff0000", shape: { twist: 90 }, orientation: { y: 10 } }, cube)).toEqual({
      color: "#ff0000",
      shape: { ...DEFAULT_SHAPE, twist: 90 },
      orientation: { ...DEFAULT_ORIENTATION, y: 10 },
    });
    expect(wholeLook({ wireframe: true }, cube)).toEqual({ wireframe: true });
    expect(wholeLook(undefined, cube)).toEqual({});
  });

  it("refuses a colour for furniture, which has materials instead", () => {
    expect(() => refuseLook("bar-stool", { color: "#ff0000" })).toThrow(/seat, legs, footrest/);
    expect(() => refuseLook("bar-stool", { materials: { seat: "oak" }, explode: 1 })).not.toThrow();
    expect(() => refuseLook("cube", { color: "#ff0000" })).not.toThrow();
    // One made to order keeps its own colours and textures.
    const made = generatedAssetId(`${"a".repeat(64)}.glb`);
    expect(() => refuseLook(made, { color: "#ff0000" })).toThrow(/create_3d_model/);
    expect(() => refuseLook(made.replace("generated", "uploaded"), { color: "#ff0000" })).toThrow(/uploaded/);
    expect(() => refuseLook(made.replace("generated", "uploaded-plain"), { color: "#ff0000", finish: "metal" })).not.toThrow();
    expect(() => refuseLook(PENDING_ASSET, { finish: "metal" })).toThrow(/create_3d_model/);
    expect(() => refuseLook(made, { wireframe: true, orientation: { x: 0, y: 0, z: 0 } })).not.toThrow();
  });

  it("shows a model with its library model and look", () => {
    expect(itemView({ kind: "model", item: cube })).toEqual({
      kind: "model",
      id: "m1",
      x: 1,
      y: 2,
      w: 280,
      h: 280,
      model: "cube",
      name: "Cube",
      look: { color: "#f59f00", finish: "matte", wireframe: false, explode: 0, shape: DEFAULT_SHAPE, orientation: DEFAULT_ORIENTATION },
    });
    const chair = { ...cube, assetId: "coffee-table", materials: { top: "oak", base: "brass" } } as CanvasModel;
    const { look } = itemView({ kind: "model", item: chair }) as { look: object };
    expect(look).toMatchObject({ materials: { top: "oak", base: "brass" } });
    expect(look).not.toHaveProperty("color");
  });
});

describe("itemView", () => {
  it("shows the items the tools only move with their place, size and what they are", () => {
    expect(itemView({ kind: "image", item: image })).toEqual({ kind: "image", id: "i1", x: 600, y: 0, w: 400, h: 300, name: "Moodboard" });
    expect(itemView({ kind: "stroke", item: stroke })).toEqual({ kind: "stroke", id: "s9", x: -100, y: 500, w: 50, h: 20, color: "yellow" });
  });

  it("shows each kind with its kind and rounded positions", () => {
    expect(itemView({ kind: "note", item: note })).toEqual({ kind: "note", id: "n1", x: 1, y: 2, color: "yellow", text: "Remember the launch" });
    expect(itemView({ kind: "checklist", item: checklist })).toEqual({
      kind: "checklist",
      id: "k1",
      x: 300,
      y: 0,
      w: 280,
      title: "Launch",
      tasks: [{ id: "t1", text: "Ship it", done: false }],
    });
    const shape = {
      id: "s1",
      canvasId: "a",
      type: "rect",
      x: 10.4,
      y: 20,
      w: 200,
      h: 120,
      rotation: 0,
      fill: "#dbeafe",
      fillOpacity: 1,
      fade: null,
      fadeName: null,
      fadeOpacity: 1,
      fadeAngle: 180,
      fadeFrom: 0,
      fadeTo: 100,
      stroke: null,
      strokeWidth: 2,
      radius: 8,
      text: "Plan",
      fontSize: 20,
      fontWeight: 400,
      align: "center",
      textColor: null,
      fillName: null,
      strokeName: null,
      textColorName: null,
      ownColours: null,
      layout: null,
      ownSizes: null,
      component: false,
      copyOf: null,
      parts: null,
      points: null,
      curves: null,
      starts: null,
      scales: false,
      clips: false,
      closed: false,
      z: 4,
      createdBy: "Ada",
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedBy: "Ada",
      updatedAt: "2026-02-01T00:00:00.000Z",
    } as const;
    expect(itemView({ kind: "shape", item: shape })).toMatchObject({
      kind: "shape",
      id: "s1",
      type: "rect",
      x: 10,
      y: 20,
      w: 200,
      h: 120,
      text: "Plan",
      style: { fill: "#dbeafe", stroke: null, radius: 8, align: "center" },
    });
    expect(itemView({ kind: "diagram", item: diagram })).toEqual({
      kind: "diagram",
      id: "d1",
      x: 0,
      y: 400,
      w: 400,
      h: 300,
      mermaid: "flowchart LR\n  A --> B",
    });
  });
});

/** Records what the write tools asked for, and answers as the server would. */
function fakeWrites() {
  const calls: unknown[][] = [];
  const writes: McpWrites = {
    async startThread(author, canvasId, text, at) {
      calls.push(["startThread", author, canvasId, text, at]);
      if (canvasId === "locked") throw new UserError("This canvas is locked. Only Grace can change it.");
      return thread("new", canvasId, [comment("c9", author, text, "2026-05-01T00:00:00.000Z")]);
    },
    async reply(author, threadId, text, replyTo) {
      calls.push(["reply", author, threadId, text, replyTo]);
      return thread(threadId, "a", [comment("c9", author, text, "2026-05-01T00:00:00.000Z", { parentId: replyTo })]);
    },
    async resolve(author, threadId, resolved) {
      calls.push(["resolve", author, threadId, resolved]);
      return thread(threadId, "a", [], resolved);
    },
    async addNote(author, canvasId, text, x, y, color) {
      calls.push(["addNote", author, canvasId, text, x, y, color]);
      return { ...note, canvasId, text, x, y, color, createdBy: author };
    },
    async addItem(author, canvasId, item) {
      calls.push(["addItem", author, canvasId, item]);
      if (item.kind === "diagram") return { kind: "diagram", item: { ...diagram, canvasId, x: item.x, y: item.y, source: item.mermaid } };
      if (item.kind === "checklist") return { kind: "checklist", item: { ...checklist, canvasId, x: item.x, y: item.y, title: item.title ?? "Checklist" } };
      return {
        kind: "note",
        item: { ...note, canvasId, x: item.x, y: item.y, text: item.kind === "model" ? item.model : ("text" in item && item.text) || "" },
      };
    },
    async addItems(author, canvasId, entries) {
      calls.push(["addItems", author, canvasId, entries]);
      const items = entries.map(({ item }, i): ChangedItem => ({ kind: "note", item: { ...note, id: `new${i}`, x: item.x, y: item.y } }));
      return { items, joins: new Map() };
    },
    async makeComponent(author, canvasId, itemId) {
      calls.push(["makeComponent", author, canvasId, itemId]);
      return { frame: { ...someFrame, canvasId, id: itemId, type: "frame", text: "Card" }, inside: 3, others: 1 };
    },
    async addCopies(author, canvasId, copies) {
      calls.push(["addCopies", author, canvasId, copies]);
      const added = copies.map((_, i) => ({
        frame: { ...someFrame, canvasId, id: `copy${i}`, type: "frame" as const },
        items: [{ id: `t${i}`, of: "title" }],
      }));
      return { copies: added, joins: new Map() };
    },
    async copyFrame(author, canvasId, frameId, copies) {
      calls.push(["copyFrame", author, canvasId, frameId, copies]);
      return copies.map(({ name }, i) => ({ frame: { ...someFrame, canvasId, id: `version${i}`, type: "frame" as const, text: name }, items: [] }));
    },
    async setColours(author, canvasId, edits, frames) {
      calls.push(["setColours", author, canvasId, edits, frames]);
      return { colours: [], named: 0, left: 0 };
    },
    async createModel(author, canvasId, wanted) {
      calls.push(["createModel", author, canvasId, wanted]);
      const model = createModel(canvasId, author, { x: wanted.x, y: wanted.y, assetId: PENDING_ASSET, name: wanted.name });
      model.generation = { prompt: wanted.prompt, status: "working", progress: 0, error: null };
      return { kind: "model", item: publicModel(model) };
    },
    async updateItem(author, canvasId, itemId, changes) {
      calls.push(["updateItem", author, canvasId, itemId, changes]);
      if (itemId === "gone") throw new UserError("There's no note, checklist or diagram with that id on this canvas.");
      return { kind: "note", item: { ...note, id: itemId, ...changes } as Note };
    },
    async deleteItems(author, canvasId, itemIds) {
      calls.push(["deleteItems", author, canvasId, itemIds]);
      return itemIds.map((id) => ({ id, kind: "note" as const }));
    },
    async restoreItems(author, canvasId, itemIds) {
      calls.push(["restoreItems", author, canvasId, itemIds]);
      return itemIds.map((id): ChangedItem => ({ kind: "note", item: { ...note, id } }));
    },
    async moveItems(author, canvasId, moves) {
      calls.push(["moveItems", author, canvasId, moves]);
      return moves.map((m): ChangedItem => ({ kind: "note", item: { ...note, id: m.itemId, x: m.x, y: m.y } }));
    },
    async arrangeItems(author, canvasId, itemIds, to) {
      calls.push(["arrangeItems", author, canvasId, itemIds, to]);
      return itemIds.map((id): ChangedItem => ({ kind: "note", item: { ...note, id } }));
    },
    async undoLast(author, canvasId) {
      calls.push(["undoLast", author, canvasId]);
      if (canvasId === "b") throw new UserError("There's nothing of the assistant's to undo here.");
      return { undone: 2, skipped: 1 };
    },
    async mentions(author, tokenId, canvasId, waitMs) {
      calls.push(["mentions", author, tokenId, canvasId, waitMs]);
      return [
        {
          mentionId: "m1",
          canvasId: "a",
          thread: threadView(thread("t1", "a", [comment("c1", author, "@Cursor make it blue", "2026-05-01T00:00:00.000Z")])),
          pinnedTo: null,
          request: { commentId: "c1", author, text: "@Cursor make it blue" },
        },
      ];
    },
    async markMention(author, tokenId, mentionId) {
      calls.push(["markMention", author, tokenId, mentionId]);
      return mentionId === "m1";
    },
    async openCanvasFile() {
      throw new UserError("Not here: see canvasFiles.test.ts.");
    },
    canvasFileAddress: () => ({ id: "address", seconds: 600 }),
    async claimItems(author, canvasId, itemIds) {
      calls.push(["claimItems", author, canvasId, itemIds]);
      if (itemIds.includes("taken")) throw new UserError("Nothing was changed: ChatGPT (for Bo) is working on the item taken.");
      return { claimed: itemIds, seconds: 300 };
    },
    async releaseItems(author, canvasId, itemIds) {
      calls.push(["releaseItems", author, canvasId, itemIds]);
      return itemIds ?? ["n1"];
    },
  };
  return { calls, writes };
}

const TOKEN = "ccp_valid";
/** A token that can only comment and add notes. */
const COMMENT_TOKEN = "ccp_comment";
/** A token whose owner mentions it by its handle: it gets get_mentions and mark_mention. */
const MENTION_TOKEN = "ccp_mention";

describe("handleMcp over HTTP", () => {
  let server: http.Server;
  let url: URL;
  const fake = fakeWrites();
  const ctx: McpContext = {
    data: data(THREADS),
    writes: fake.writes,
    author: (token) =>
      token === TOKEN
        ? { name: "Ada", scope: "edit" }
        : token === COMMENT_TOKEN
          ? { name: "Ada", scope: "comment" }
          : token === MENTION_TOKEN
            ? { name: "Ada", scope: "comment", tokenId: "tok1" }
            : null,
    origin: ORIGIN,
    version: "1.2.3",
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => void handleMcp(req, res, ctx));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  async function connect(token?: string) {
    const client = new Client({ name: "test", version: "0" });
    const headers: Record<string, string> = token === undefined ? {} : { authorization: `Bearer ${token}` };
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
    return client;
  }
  const result = (r: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((r.content as { text: string }[])[0]!.text);

  it("without a token, lists only the read-only tools and answers calls through the SDK's client", async () => {
    const client = await connect();
    expect(client.getServerVersion()).toMatchObject({ name: "canvas-comments", version: "1.2.3" });

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "find_space",
      "get_canvas",
      "get_canvas_file",
      "get_frame_html",
      "list_canvases",
      "list_feeds",
      "list_models",
      "search_comments",
    ]);
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);

    expect(result(await client.callTool({ name: "list_canvases", arguments: {} })).map((c: { id: string }) => c.id)).toEqual(["b", "a"]);
    expect((await client.callTool({ name: "get_canvas", arguments: { canvasId: "nope" } })).isError).toBe(true);
    expect(result(await client.callTool({ name: "find_space", arguments: { canvasId: "a", w: 200, h: 200, near: "n1" } }))).toEqual({
      x: 240,
      y: 0,
      w: 200,
      h: 200,
    });
    expect((await client.callTool({ name: "find_space", arguments: { canvasId: "a", w: 200, h: 200, nearX: 5 } })).isError).toBe(true);
    expect((await client.callTool({ name: "find_space", arguments: { canvasId: "a", w: 200, h: 200, near: "zz" } })).isError).toBe(true);
    const region = result(await client.callTool({ name: "get_canvas", arguments: { canvasId: "a", region: { x: 5000, y: 5000, w: 10, h: 10 } } }));
    expect(region.notes).toEqual([]);
    await client.close();
  });

  it("with a token's id, adds get_mentions and mark_mention, for that token", async () => {
    const client = await connect(MENTION_TOKEN);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("get_mentions");
    expect(names).toContain("mark_mention");
    const got = result(await client.callTool({ name: "get_mentions", arguments: { wait: 2.5, canvasId: "a" } }));
    expect(got.mentions[0]).toMatchObject({ mentionId: "m1", request: { text: "@Cursor make it blue" } });
    expect(fake.calls.at(-1)).toEqual(["mentions", "Ada", "tok1", "a", 2500]);
    expect(result(await client.callTool({ name: "mark_mention", arguments: { mentionId: "m1" } }))).toEqual({ mentionId: "m1", status: "done" });
    expect((await client.callTool({ name: "mark_mention", arguments: { mentionId: "gone" } })).isError).toBe(true);
    expect((await client.callTool({ name: "get_mentions", arguments: { wait: 60 } })).isError).toBe(true);
    await client.close();
    const plain = await connect(TOKEN);
    expect((await plain.listTools()).tools.map((t) => t.name)).not.toContain("get_mentions");
    await plain.close();
    fake.calls.length = 0; // the next test reads the calls from scratch
  });

  it("with a valid token, adds the write tools, which act as the token's owner", async () => {
    const client = await connect(TOKEN);
    expect(client.getInstructions()).toContain("connected as Ada");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "add_comment",
      "add_item",
      "add_items",
      "add_linked_copies",
      "add_note",
      "align_items",
      "arrange_items",
      "claim_items",
      "copy_frame",
      "create_3d_model",
      "delete_items",
      "find_space",
      "get_canvas",
      "get_canvas_file",
      "get_frame_html",
      "list_canvases",
      "list_feeds",
      "list_models",
      "make_component",
      "move_items",
      "release_items",
      "reply",
      "resolve_thread",
      "restore_items",
      "search_comments",
      "set_colours",
      "undo_last_change",
      "update_item",
    ]);
    for (const name of ["add_comment", "add_note", "reply", "add_item", "update_item", "delete_items", "restore_items"]) {
      expect(tools.find((t) => t.name === name)!.annotations?.readOnlyHint).toBe(false);
    }
    expect(tools.find((t) => t.name === "delete_items")!.annotations?.destructiveHint).toBe(true);

    const added = result(await client.callTool({ name: "add_comment", arguments: { canvasId: "a", text: "Looks good", x: 5, y: 6 } }));
    expect(added).toMatchObject({ url: "https://example.test/c/a", thread: { id: "new", comments: [{ author: "Ada", text: "Looks good" }] } });
    await client.callTool({ name: "add_comment", arguments: { canvasId: "a", text: "On the note", pinTo: "n1" } });
    await client.callTool({ name: "reply", arguments: { threadId: "t1", text: "Done", replyTo: "c1" } });
    await client.callTool({ name: "resolve_thread", arguments: { threadId: "t1" } });
    await client.callTool({ name: "resolve_thread", arguments: { threadId: "t1", resolved: false } });
    const noted = result(await client.callTool({ name: "add_note", arguments: { canvasId: "a", text: "Idea", x: 1, y: 2 } }));
    expect(noted.note).toMatchObject({ text: "Idea", color: "yellow" });

    expect(fake.calls).toEqual([
      ["startThread", "Ada", "a", "Looks good", { x: 5, y: 6, pinTo: undefined }],
      ["startThread", "Ada", "a", "On the note", { x: undefined, y: undefined, pinTo: "n1" }],
      ["reply", "Ada", "t1", "Done", "c1"],
      ["resolve", "Ada", "t1", true],
      ["resolve", "Ada", "t1", false],
      ["addNote", "Ada", "a", "Idea", 1, 2, "yellow"],
    ]);
    await client.close();
  });

  it("shows a broken rule as a tool error, and checks arguments before calling the server", async () => {
    const client = await connect(TOKEN);
    const locked = await client.callTool({ name: "add_comment", arguments: { canvasId: "locked", text: "Hi", x: 0, y: 0 } });
    expect(locked.isError).toBe(true);
    expect(result(locked).error).toContain("locked");
    const before = fake.calls.length;
    expect((await client.callTool({ name: "add_note", arguments: { canvasId: "a", text: "", x: 0, y: 0 } })).isError).toBe(true);
    expect((await client.callTool({ name: "add_note", arguments: { canvasId: "a", text: "x", x: 0, y: 0, color: "black" } })).isError).toBe(true);
    expect(fake.calls.length).toBe(before);
    await client.close();
  });

  it("adds, changes, deletes and restores items through the item tools", async () => {
    const client = await connect(TOKEN);
    const before = fake.calls.length;
    const added = result(await client.callTool({ name: "add_item", arguments: { canvasId: "a", kind: "diagram", x: 10, y: 20, mermaid: "graph TD" } }));
    expect(added).toMatchObject({ url: "https://example.test/c/a", item: { kind: "diagram", x: 10, y: 20, mermaid: "graph TD" } });
    await client.callTool({ name: "add_item", arguments: { canvasId: "a", kind: "checklist", x: 0, y: 0, title: "To do", tasks: [{ text: "One" }] } });
    const updated = result(await client.callTool({ name: "update_item", arguments: { canvasId: "a", itemId: "n1", text: "New", x: 5, y: 6 } }));
    expect(updated.item).toMatchObject({ kind: "note", id: "n1", text: "New", x: 5, y: 6 });
    const deleted = result(await client.callTool({ name: "delete_items", arguments: { canvasId: "a", itemIds: ["n1", "k1"] } }));
    expect(deleted.deleted).toEqual([
      { id: "n1", kind: "note" },
      { id: "k1", kind: "note" },
    ]);
    const restored = result(await client.callTool({ name: "restore_items", arguments: { canvasId: "a", itemIds: ["n1"] } }));
    expect(restored.items).toEqual([expect.objectContaining({ kind: "note", id: "n1" })]);

    expect(fake.calls.slice(before)).toEqual([
      ["addItem", "Ada", "a", { kind: "diagram", x: 10, y: 20, w: undefined, h: undefined, mermaid: "graph TD" }],
      ["addItem", "Ada", "a", { kind: "checklist", x: 0, y: 0, w: undefined, title: "To do", tasks: [{ text: "One", done: undefined }] }],
      ["updateItem", "Ada", "a", "n1", { text: "New", x: 5, y: 6 }],
      ["deleteItems", "Ada", "a", ["n1", "k1"]],
      ["restoreItems", "Ada", "a", ["n1"]],
    ]);
    await client.close();
  });

  it("has a new 3D model made, and shows it as being made", async () => {
    const client = await connect(TOKEN);
    const before = fake.calls.length;
    const wanted = { prompt: "A ceramic teapot shaped like an elephant", name: "Elephant teapot", x: 10, y: 20 };
    const made = result(await client.callTool({ name: "create_3d_model", arguments: { canvasId: "a", ...wanted } }));
    expect(made.item).toMatchObject({ kind: "model", name: "Elephant teapot", madeFrom: wanted.prompt, status: "working", progress: 0, w: 280 });
    expect(made.item.look).not.toHaveProperty("color");
    expect(fake.calls.slice(before)).toEqual([["createModel", "Ada", "a", wanted]]);
    await client.close();
  });

  it("moves and arranges items in one call each, and undoes the last change", async () => {
    const client = await connect(TOKEN);
    const before = fake.calls.length;
    const moved = result(
      await client.callTool({
        name: "move_items",
        arguments: {
          canvasId: "a",
          moves: [
            { itemId: "n1", x: 10, y: 20 },
            { itemId: "d1", x: 30, y: 40, w: 300, h: 200 },
          ],
        },
      }),
    );
    expect(moved.items.map((i: { id: string; x: number }) => [i.id, i.x])).toEqual([
      ["n1", 10],
      ["d1", 30],
    ]);
    await client.callTool({ name: "arrange_items", arguments: { canvasId: "a", itemIds: ["n1", "k1"], to: "back" } });
    expect(result(await client.callTool({ name: "undo_last_change", arguments: { canvasId: "a" } }))).toEqual({
      url: "https://example.test/c/a",
      undone: 2,
      skipped: 1,
    });
    const nothing = await client.callTool({ name: "undo_last_change", arguments: { canvasId: "b" } });
    expect(nothing.isError).toBe(true);
    expect(result(nothing).error).toContain("nothing");
    expect(fake.calls.slice(before)).toEqual([
      [
        "moveItems",
        "Ada",
        "a",
        [
          { itemId: "n1", x: 10, y: 20 },
          { itemId: "d1", x: 30, y: 40, w: 300, h: 200 },
        ],
      ],
      ["arrangeItems", "Ada", "a", ["n1", "k1"], "back"],
      ["undoLast", "Ada", "a"],
      ["undoLast", "Ada", "b"],
    ]);
    expect((await client.callTool({ name: "arrange_items", arguments: { canvasId: "a", itemIds: ["n1"], to: "middle" } })).isError).toBe(true);
    expect((await client.callTool({ name: "move_items", arguments: { canvasId: "a", moves: [] } })).isError).toBe(true);
    await client.close();
  });

  it("claims items and lets go of them, and shows who else has one", async () => {
    const client = await connect(TOKEN);
    const before = fake.calls.length;
    const claim = (itemIds: string[]) => client.callTool({ name: "claim_items", arguments: { canvasId: "a", itemIds } });
    expect(result(await claim(["n1", "k1"]))).toEqual({ url: "https://example.test/c/a", claimed: ["n1", "k1"], seconds: 300 });
    const taken = await claim(["taken"]);
    expect(taken.isError).toBe(true);
    expect(result(taken).error).toContain("ChatGPT (for Bo) is working on");
    expect(result(await client.callTool({ name: "release_items", arguments: { canvasId: "a" } }))).toEqual({
      url: "https://example.test/c/a",
      released: ["n1"],
    });
    expect(fake.calls.slice(before)).toEqual([
      ["claimItems", "Ada", "a", ["n1", "k1"]],
      ["claimItems", "Ada", "a", ["taken"]],
      ["releaseItems", "Ada", "a", undefined],
    ]);
    await client.close();
  });

  it("makes components and adds linked copies, each at a place or in a frame", async () => {
    const client = await connect(TOKEN);
    const made = result(await client.callTool({ name: "make_component", arguments: { canvasId: "a", itemId: "card" } }));
    expect(made).toMatchObject({ component: { id: "card", name: "Card", w: 300 }, itemsInside: 3, otherItemsNotCopied: 1 });
    fake.calls.length = 0;
    const copies = [
      { component: "card", x: 1, y: 2, changes: [{ item: "title", text: "One", fill: null }] },
      { component: "card", frame: "page", index: 0 },
    ];
    const answer = result(await client.callTool({ name: "add_linked_copies", arguments: { canvasId: "a", copies } }));
    expect(answer).toMatchObject({ copies: [{ id: "copy0", items: [{ id: "t0", of: "title" }] }, { id: "copy1" }] });
    expect(fake.calls).toEqual([
      [
        "addCopies",
        "Ada",
        "a",
        [
          { component: "card", at: { x: 1, y: 2 }, own: [{ of: "title", fields: { text: "One", fill: null } }] },
          { component: "card", into: { frame: "page", index: 0 }, own: [] },
        ],
      ],
    ]);
    for (const place of [{}, { x: 1 }, { x: 1, y: 2, frame: "page" }, { x: 1, y: 2, index: 0 }]) {
      const wrong = await client.callTool({ name: "add_linked_copies", arguments: { canvasId: "a", copies: [{ component: "card", ...place }] } });
      expect(wrong.isError).toBe(true);
    }
    await client.close();
    fake.calls.length = 0;
  });

  it("adds many items in one call, some in frames made in it", async () => {
    const client = await connect(TOKEN);
    const items = [
      { kind: "shape", x: 1, y: 2, style: { shapeType: "frame" }, layout: { direction: "row" }, ref: "page" },
      { kind: "note", frame: "page", text: "Hi" },
    ];
    const answer = result(await client.callTool({ name: "add_items", arguments: { canvasId: "a", items } }));
    expect(answer).toEqual({
      url: "https://example.test/c/a",
      items: [
        { id: "new0", kind: "note", ref: "page", x: 1, y: 2 },
        { id: "new1", kind: "note", x: 0, y: 0 },
      ],
    });
    expect(fake.calls.at(-1)).toMatchObject([
      "addItems",
      "Ada",
      "a",
      [
        { item: { kind: "shape", layout: { direction: "row" } }, ref: "page" },
        { item: { kind: "note", text: "Hi" }, into: { frame: "page" } },
      ],
    ]);
    const before = fake.calls.length;
    const wrong = await client.callTool({ name: "add_items", arguments: { canvasId: "a", items: [items[0], { kind: "note", text: "Nowhere" }] } });
    expect(result(wrong).error).toMatch(/Nothing was added. Item 2 of 2: Give an item x and y/);
    const big = Array.from({ length: 500 }, (_, i) => ({ kind: "shape", x: i, y: 0, text: "A longer text, for a request over 64 KB".repeat(4) }));
    expect(result(await client.callTool({ name: "add_items", arguments: { canvasId: "a", items: big } })).items).toHaveLength(500);
    expect(fake.calls.length).toBe(before + 1);
    await client.close();
  });

  it("places a freeform shape by its points", async () => {
    const client = await connect(TOKEN);
    const points = [100, 230, 120, 200, 140, 230];
    const call = (name: string, args: object) => client.callTool({ name, arguments: { canvasId: "a", ...args } });
    await call("add_item", { kind: "shape", points, closed: true, text: "Island", style: { fill: "#dcfce7" } });
    expect(fake.calls.at(-1)).toMatchObject(["addItem", "Ada", "a", { kind: "shape", x: 100, y: 200, points, closed: true, text: "Island" }]);
    // Its box is worked out by the server, which knows whether it's closed and smooth.
    await call("update_item", { itemId: "s1", points });
    expect(fake.calls.at(-1)).toEqual(["updateItem", "Ada", "a", "s1", { points }]);
    expect(result(await call("add_item", { kind: "shape", points, style: { fill: "#dcfce7" } })).error).toMatch(/set closed to true/);
    // Smooth, it reaches beyond its points; its corners stay sharp.
    await call("add_item", { kind: "shape", points, closed: true, smooth: true });
    const [, , , round] = fake.calls.at(-1) as [string, string, string, { x: number; curves: number[] }];
    expect(round.x).toBeLessThan(100);
    expect(round.curves).toHaveLength(12);
    await call("add_item", { kind: "shape", points, closed: true, corners: [1] });
    expect((fake.calls.at(-1) as [string, string, string, { x: number; curves: number[] }])[3].curves.slice(4, 8)).toEqual([0, 0, 0, 0]);
    expect(result(await call("add_item", { kind: "shape", points, smooth: true, corners: [3] })).error).toMatch(/There's no point 3/);
    expect(result(await call("add_item", { kind: "shape", x: 0, y: 0, smooth: true })).error).toMatch(/give its points/);
    expect(result(await call("add_item", { kind: "note", points })).error).toMatch(/A note has no points/);
    await client.close();
  });

  it("refuses bad item arguments before calling the server, and shows the server's refusals", async () => {
    const client = await connect(TOKEN);
    const before = fake.calls.length;
    const wrongKind = await client.callTool({ name: "add_item", arguments: { canvasId: "a", kind: "note", x: 0, y: 0, mermaid: "graph TD" } });
    expect(wrongKind.isError).toBe(true);
    expect(result(wrongKind).error).toContain("A note has no mermaid");
    expect((await client.callTool({ name: "add_item", arguments: { canvasId: "a", kind: "video", x: 0, y: 0 } })).isError).toBe(true);
    expect((await client.callTool({ name: "add_item", arguments: { canvasId: "a", kind: "image", x: 0, y: 0 } })).isError).toBe(true);
    expect((await client.callTool({ name: "delete_items", arguments: { canvasId: "a", itemIds: [] } })).isError).toBe(true);
    const tooMany = Array.from({ length: MAX_BATCH + 1 }, (_, i) => `n${i}`);
    expect((await client.callTool({ name: "delete_items", arguments: { canvasId: "a", itemIds: tooMany } })).isError).toBe(true);
    expect(fake.calls.length).toBe(before);
    const gone = await client.callTool({ name: "update_item", arguments: { canvasId: "a", itemId: "gone", text: "Hi" } });
    expect(gone.isError).toBe(true);
    expect(result(gone).error).toContain("no note, checklist or diagram");
    await client.close();
  });

  it("with a token that can only comment, lists the comment tools and add_note, not the item tools", async () => {
    const client = await connect(COMMENT_TOKEN);
    expect(client.getInstructions()).toContain("can only comment");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "add_comment",
      "add_note",
      "find_space",
      "get_canvas",
      "get_canvas_file",
      "get_frame_html",
      "list_canvases",
      "list_feeds",
      "list_models",
      "reply",
      "resolve_thread",
      "search_comments",
    ]);
    // An unknown tool: an error result or a thrown protocol error, depending on the SDK's version.
    const refused = await client.callTool({ name: "delete_items", arguments: { canvasId: "a", itemIds: ["n1"] } }).then(
      (r) => r.isError === true,
      () => true,
    );
    expect(refused).toBe(true);
    await client.close();
  });

  it("refuses an invalid or malformed token with 401, rather than falling back to read-only", async () => {
    for (const authorization of ["Bearer ccp_wrong", "Basic abc"]) {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("invalid_token");
    }
  });

  it("refuses GET, with 405", async () => {
    const res = await fetch(url, { headers: { accept: "text/event-stream" } });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("refuses a body that isn't JSON, with 400", async () => {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{" });
    expect(res.status).toBe(400);
  });
});

describe("align_items", () => {
  const fake = fakeWrites();
  const two: McpData = {
    ...data([]),
    notes: (id) => (id === "a" ? [note, { ...note, id: "n2", x: 300, y: 50 }] : []),
    images: (id) => (id === "a" ? [image] : []),
    strokes: (id) => (id === "a" ? [stroke] : []),
    claims: () => [],
    colours: () => [],
    flags: () => ({ hidden: [], locked: [] }),
  };
  const tool = writeTools({ data: two, writes: fake.writes, origin: ORIGIN, version: "1" }, "Ada", "edit").find((t) => t.name === "align_items")!;
  const answer = async (args: Record<string, unknown>) => {
    const r = await tool.run(args);
    return { isError: r.isError === true, body: JSON.parse((r.content as { text: string }[])[0]!.text) };
  };

  it("moves the items that need it, by their boxes, as one move", async () => {
    await answer({ canvasId: "a", itemIds: ["n1", "n2"], align: "left" });
    expect(fake.calls.at(-1)).toEqual(["moveItems", "Ada", "a", [{ itemId: "n2", x: 1, y: 50 }]]);
    await answer({ canvasId: "a", itemIds: ["n1", "n2"], align: "bottom" });
    expect(fake.calls.at(-1)).toEqual(["moveItems", "Ada", "a", [{ itemId: "n1", x: 1, y: 50 }]]);
  });

  it("lines up pictures and highlighter strokes too", async () => {
    await answer({ canvasId: "a", itemIds: ["i1", "s9"], align: "top" });
    expect(fake.calls.at(-1)).toEqual(["moveItems", "Ada", "a", [{ itemId: "s9", x: -100, y: 0 }]]);
  });

  it("says when nothing moves, and refuses both or neither, and items that aren't there", async () => {
    const before = fake.calls.length;
    expect((await answer({ canvasId: "a", itemIds: ["n1", "n2"], distribute: "horizontal" })).body.items).toEqual([]);
    expect((await answer({ canvasId: "a", itemIds: ["n1", "n2"] })).isError).toBe(true);
    expect((await answer({ canvasId: "a", itemIds: ["n1", "n2"], align: "left", distribute: "vertical" })).isError).toBe(true);
    expect((await answer({ canvasId: "a", itemIds: ["n1", "gone"], align: "left" })).isError).toBe(true);
    expect(fake.calls.length).toBe(before);
  });
});
