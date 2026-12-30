import { readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { type AddedItem, type ClientMessage, LIMITS, type NewItemMessage, type ServerMessage, type Shape } from "../shared/protocol.js";
import { DEFAULT_ORIENTATION, DEFAULT_SHAPE, modelAsset } from "../shared/modelLibrary.js";
import { retypedFields } from "../shared/shapeLook.js";
import { type Person, TestServer } from "./testkit.js";

/**
 * The whole server, over its real connections: `index.ts` in a process of its own, people on `/ws`
 * and an assistant on `/mcp`. What each kind's fields may be is tested beside its rules; this is what
 * every kind of item has in common, whoever changes it: who's told, comments going along, history,
 * locks, undo and saving. A new item kind needs an entry in KINDS.
 */

type Kind = AddedItem["kind"];
interface Example {
  /** What adds one. */
  create: NewItemMessage;
  /** Its size, changed, for the kinds that have one. */
  size?: { w: number; h: number };
  /** What the history calls it. */
  subject?: string;
}

const at = { x: 1000, y: 2000 };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const KINDS: Record<Kind, Example> = {
  note: { create: { type: "note.create", ...at, color: "yellow", text: "Buy milk" }, subject: "Buy milk" },
  checklist: { create: { type: "checklist.create", ...at, title: "Trip", tasks: [{ text: "Pack" }] }, subject: "Trip" },
  diagram: { create: { type: "diagram.create", ...at, source: "flowchart LR\n  A --> B" }, size: { w: 600, h: 400 }, subject: "flowchart LR" },
  shape: { create: { type: "shape.create", shapeType: "rect", ...at, w: 200, h: 120, text: "Box" }, size: { w: 300, h: 200 }, subject: "Box" },
  image: { create: { type: "image.create", ...at, w: 300, h: 200, file: "", name: "Beach.png" }, size: { w: 600, h: 400 }, subject: "Beach.png" },
  video: {
    create: { type: "video.create", ...at, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    size: { w: 640, h: 400 },
    subject: "YouTube video",
  },
  widget: { create: { type: "widget.create", ...at, feedId: "sim.riders", view: "kpi" }, size: { w: 500, h: 400 }, subject: "Riders (simulated) · Number" },
  model: { create: { type: "model.create", ...at, assetId: "cube" }, size: { w: 400, h: 400 }, subject: "Cube" },
  stroke: { create: { type: "stroke.create", points: [1000, 2000, 1100, 2050, 1200, 2000], color: "yellow", width: 12 } },
};
const names = Object.keys(KINDS) as Kind[];
/** The names items go by in the messages people read. */
const PLAIN: Partial<Record<Kind, [one: string, many: string, max: number]>> = {
  image: ["picture", "pictures", LIMITS.imagesMax],
  video: ["video", "videos", LIMITS.videosMax],
  diagram: ["diagram", "diagrams", LIMITS.diagramsMax],
  note: ["note", "notes", LIMITS.notesMax],
  checklist: ["checklist", "checklists", LIMITS.checklistsMax],
  widget: ["widget", "widgets", LIMITS.widgetsMax],
  shape: ["shape", "shapes", LIMITS.shapesMax],
  stroke: ["highlighter stroke", "highlighter strokes", LIMITS.strokesMax],
  model: ["model", "3D models", LIMITS.modelsMax],
};

let server: TestServer;
let tokens: Record<string, string>;
/** Signed-in people whose assistants may edit: one for each test that has one, since the rate limit is per person. */
const EDITORS = Array.from({ length: 90 }, (_, i) => `Ada${i + 1}`);
let editor = 0;
const assistantThatEdits = () => server.assistant(tokens[EDITORS[editor++]!]!);

beforeAll(async () => {
  server = await TestServer.start();
  tokens = await server.tokens({ ...Object.fromEntries(EDITORS.map((name) => [name, "edit" as const])), Cleo: "comment" });
  const upload = await fetch(`${server.url}/api/images`, { method: "POST", body: PNG, headers: { origin: server.url } });
  expect(upload.status).toBe(200);
  (KINDS.image.create as { file: string }).file = ((await upload.json()) as { file: string }).file;
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

interface Placed {
  id: string;
  x: number;
  y: number;
  z: number;
  w?: number;
  h?: number;
}

/** A message about one item, by its kind: `{ type: "note.update", noteId, … }`. */
const about = (kind: Kind, action: "update" | "delete" | "restore", id: string, fields: object = {}) =>
  ({ type: `${kind}.${action}`, [`${kind}Id`]: id, ...fields }) as unknown as ClientMessage;
const itemIn = (kind: Kind, msg: ServerMessage) => (msg as unknown as Record<Kind, Placed>)[kind];

async function add(person: Person, kind: Kind): Promise<Placed> {
  const answer = await person.ask(KINDS[kind].create as ClientMessage);
  expect(answer.type, JSON.stringify(answer)).toBe(`${kind}.upsert`);
  return itemIn(kind, answer);
}

async function pin(person: Person, itemId: string, place: { x: number; y: number }): Promise<string> {
  const answer = await person.ask({ type: "thread.create", body: "Here", anchor: { x: place.x + 10, y: place.y + 10, objectId: itemId, zoom: 1 } });
  if (answer.type !== "thread.upsert") throw new Error(JSON.stringify(answer));
  return answer.thread.id;
}

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);

/** What a canvas holds, as someone opening it now is told. */
async function opened(canvasId: string, kind: Kind): Promise<Placed[]> {
  const person = await server.person("Visitor", canvasId);
  const snapshot = (await person.sees("snapshot")) as unknown as Record<string, Placed[]>;
  person.leave();
  return snapshot[`${kind}s`]!;
}

describe.each(names)("a person's %s", (kind) => {
  it("is added, moved, deleted and brought back for everyone on the canvas, and recorded", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const history = (type: string) => eve.sees("history.add", ({ entry }) => entry.type === type);

    const item = await add(bo, kind);
    // Everyone else is told the same, without the sender's request id.
    const added = await eve.sees(`${kind}.upsert`);
    expect(itemIn(kind, added)).toEqual(item);
    expect(added).not.toHaveProperty("requestId");
    expect((await history(`${kind}.added`)).entry).toMatchObject({ by: "Bo", [`${kind}Id`]: item.id });

    const from = eve.mark();
    const to = { x: item.x + 100, y: item.y + 50 };
    const moved = await bo.ask(about(kind, "update", item.id, to));
    expect(itemIn(kind, moved)).toMatchObject(to);
    expect(itemIn(kind, await eve.sees(`${kind}.upsert`, undefined, from))).toEqual(itemIn(kind, moved));
    expect((await history(`${kind}.moved`)).entry).toMatchObject({ by: "Bo", [`${kind}Id`]: item.id });

    const { size } = KINDS[kind];
    if (size) {
      expect(itemIn(kind, await bo.ask(about(kind, "update", item.id, size)))).toMatchObject(size);
      // Diagrams keep one line in the history for a move or a new size.
      if (kind !== "diagram") expect((await history(`${kind}.resized`)).entry.by).toBe("Bo");
    }

    expect(await bo.ask(about(kind, "delete", item.id))).toMatchObject({ type: `${kind}.remove`, [`${kind}Id`]: item.id, by: "Bo" });
    expect(await eve.sees(`${kind}.remove`)).not.toHaveProperty("requestId");
    const { subject } = KINDS[kind];
    expect((await history(`${kind}.deleted`)).entry).toMatchObject({ by: "Bo", ...(subject && { subject }) });
    expect(await opened(canvasId, kind)).toEqual([]);

    const back = await bo.ask(about(kind, "restore", item.id));
    expect(itemIn(kind, back)).toMatchObject({ id: item.id, ...to });
    expect(itemIn(kind, back)).not.toHaveProperty("deletedAt");
    expect((await history(`${kind}.restored`)).entry.by).toBe("Bo");
    expect((await opened(canvasId, kind)).map((i) => i.id)).toEqual([item.id]);

    // The sender is told of each change once: by its answer.
    await bo.settled();
    const own = bo.messages.filter((m) => m.type.startsWith(`${kind}.`));
    expect(own.map((m) => "requestId" in m)).toEqual(own.map(() => true));
  });

  it("answers only the sender when nothing changes, and records nothing", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const item = await add(bo, kind);
    await eve.sees("history.add", ({ entry }) => entry.type === `${kind}.added`);
    const from = eve.mark();
    expect(await bo.ask(about(kind, "update", item.id, { x: item.x, y: item.y }))).toMatchObject({ type: `${kind}.upsert` });
    expect(await bo.ask(about(kind, "restore", item.id))).toMatchObject({ type: `${kind}.upsert` });
    await eve.settled();
    expect(eve.messages.slice(from).map((m) => m.type)).toEqual(["ok"]);
  });

  it("changes layer without a line in the history", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const item = await add(bo, kind);
    await bo.sees("history.add", ({ entry }) => entry.type === `${kind}.added`);
    const from = bo.mark();
    expect(itemIn(kind, await bo.ask(about(kind, "update", item.id, { z: item.z + 5 }))).z).toBe(item.z + 5);
    await bo.settled();
    expect(bo.messages.slice(from).filter((m) => m.type === "history.add")).toEqual([]);
  });

  it("can't be changed once it's deleted, locked, or on a canvas someone else locked", async () => {
    const canvasId = await server.canvas("Olga");
    const [olga, bo] = [await server.person("Olga", canvasId), await server.person("Bo", canvasId)];
    const item = await add(bo, kind);
    const to = { x: item.x + 100, y: item.y };

    await bo.ask({ type: "items.flags", items: [{ id: item.id, locked: true }] });
    for (const msg of [about(kind, "update", item.id, to), about(kind, "delete", item.id)]) expect((await bo.ask(msg)).type).toBe("error");
    await bo.ask({ type: "items.flags", items: [{ id: item.id, locked: false }] });

    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    for (const msg of [about(kind, "update", item.id, to), about(kind, "delete", item.id), about(kind, "restore", item.id)])
      expect((await bo.ask(msg)).type).toBe("error");
    expect((await opened(canvasId, kind))[0]).toEqual(item); // none of them did anything
    expect((await olga.ask(about(kind, "delete", item.id))).type).toBe(`${kind}.remove`); // its owner still can
    await olga.ask({ type: "canvas.lock", canvasId, locked: false });

    const gone = [errorOf(await bo.ask(about(kind, "update", item.id, to))), errorOf(await bo.ask(about(kind, "delete", item.id)))];
    expect(gone[0]).toMatch(/no longer exists/);
    expect(gone[1]).toBe(gone[0]);
    if (PLAIN[kind]) expect(gone[0]).toBe(`That ${PLAIN[kind][0]} no longer exists.`);
    expect(errorOf(await bo.ask(about(kind, "restore", "nothing")))).toMatch(/deleted too long ago to bring back/);
  });
});

describe.each(names.filter((k) => k !== "stroke"))("a comment pinned to a %s", (kind) => {
  it("goes along when it's moved, by a person or an assistant", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const item = await add(bo, kind);
    const threadId = await pin(bo, item.id, item);
    await bo.ask(about(kind, "update", item.id, { x: item.x + 100, y: item.y + 50 }));
    const { threads } = await eve.sees("threads.upsert");
    expect(threads.map((t) => [t.id, t.anchor.x, t.anchor.y])).toEqual([[threadId, item.x + 110, item.y + 60]]);

    const from = eve.mark();
    const assistant = await assistantThatEdits();
    await assistant.call("move_items", { canvasId, moves: [{ itemId: item.id, x: item.x, y: item.y }] });
    await assistant.leave();
    const again = await eve.sees("threads.upsert", undefined, from);
    expect(again.threads.map((t) => [t.anchor.x, t.anchor.y])).toEqual([[item.x + 10, item.y + 10]]);
  });
});

describe.each(names)("an assistant's change to a %s", (kind) => {
  /** What others are told of a change to an item, whoever made it: without the times, ids and names that differ. */
  const told = (person: Person, from: number, id: string) =>
    person.messages
      .slice(from)
      .filter((m) => m.type.startsWith(`${kind}.`) || m.type === "history.add")
      .map((m) =>
        JSON.parse(
          JSON.stringify(m, (key, value: unknown) =>
            /^(z|at|createdAt|updatedAt|requestId)$/.test(key) || (key === "id" && value !== id)
              ? undefined
              : value === id
                ? "the item"
                : EDITORS.includes(value as string) || value === "Bo"
                  ? "someone"
                  : value,
          ),
        ),
      );

  it("tells everyone and records the same as a person's", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const assistant = await assistantThatEdits();
    const [byPerson, byAssistant] = [await add(bo, kind), await add(bo, kind)];
    await bo.settled();
    await eve.settled();
    const { size } = KINDS[kind];
    const to = { x: byPerson.x + 100, y: byPerson.y + 50 };

    let from = eve.mark();
    await bo.ask(about(kind, "update", byPerson.id, { ...to, ...size }));
    await bo.ask(about(kind, "delete", byPerson.id));
    await bo.ask(about(kind, "restore", byPerson.id));
    await eve.sees("history.add", ({ entry }) => entry.type === `${kind}.restored`, from);
    const person = told(eve, from, byPerson.id);

    from = eve.mark();
    await assistant.call("move_items", { canvasId, moves: [{ itemId: byAssistant.id, ...to, ...size }] });
    await assistant.call("delete_items", { canvasId, itemIds: [byAssistant.id] });
    await assistant.call("restore_items", { canvasId, itemIds: [byAssistant.id] });
    await eve.sees("history.add", ({ entry }) => entry.type === `${kind}.restored`, from);
    expect(told(eve, from, byAssistant.id)).toEqual(person);
    expect(person.length).toBeGreaterThanOrEqual(6); // three changes, each with its line in the history
    await assistant.leave();
  });

  it("to its layer is told, undone and left out of the history, as a person's", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const [item, over] = [await add(bo, kind), await add(bo, kind)];
    await bo.settled();
    const from = bo.mark();
    await assistant.call("arrange_items", { canvasId, itemIds: [item.id], to: "front" });
    expect(itemIn(kind, await bo.sees(`${kind}.upsert`, undefined, from)).z).toBeGreaterThan(over.z);
    await assistant.call("undo_last_change", { canvasId });
    expect((await opened(canvasId, kind)).map((i) => [i.id, i.z])).toEqual([item, over].map((i) => [i.id, i.z]));
    await bo.settled();
    expect(lines(bo, from)).toEqual([]);
    await assistant.leave();
  });

  it("is refused for a locked item, and undone with undo_last_change", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const assistant = await assistantThatEdits();
    const item = await add(bo, kind);
    const move = { canvasId, moves: [{ itemId: item.id, x: item.x + 100, y: item.y }] };

    await bo.ask({ type: "items.flags", items: [{ id: item.id, locked: true }] });
    await expect(assistant.call("move_items", move)).rejects.toThrow(/locked/);
    await expect(assistant.call("delete_items", { canvasId, itemIds: [item.id] })).rejects.toThrow(/locked/);
    await bo.ask({ type: "items.flags", items: [{ id: item.id, locked: false }] });

    await assistant.call("move_items", move);
    expect(await assistant.call("undo_last_change", { canvasId })).toMatchObject({ undone: 1, skipped: 0 });
    expect((await opened(canvasId, kind))[0]).toMatchObject({ x: item.x, y: item.y });
    await assistant.call("delete_items", { canvasId, itemIds: [item.id] });
    expect(await opened(canvasId, kind)).toEqual([]);
    expect(await assistant.call("undo_last_change", { canvasId })).toMatchObject({ undone: 1, skipped: 0 });
    expect((await opened(canvasId, kind)).map((i) => i.id)).toEqual([item.id]);
    await assistant.leave();
  });
});

describe("every kind that is changed in one place", () => {
  it.each(["image", "video", "diagram", "note", "checklist", "widget", "stroke", "shape", "model"] as const)(
    "a canvas with as many of the kind %s as it can hold takes no more, added or brought back",
    async (kind) => {
      const [, many, max] = PLAIN[kind]!;
      const canvasId = await server.canvas("Olga");
      const bo = await server.person("Bo", canvasId);
      const first = await add(bo, kind);
      await bo.ask(about(kind, "delete", first.id));
      const { create } = KINDS[kind];
      for (let left = max; left > 0; left -= LIMITS.batchMax) {
        const items = Array.from({ length: Math.min(left, LIMITS.batchMax) }, () => create);
        expect((await bo.ask({ type: "items.create", items })).type).toBe("items.added");
      }
      const full = `A canvas can hold at most ${max} ${many}.`;
      expect(errorOf(await bo.ask(create as ClientMessage))).toBe(full);
      expect(errorOf(await bo.ask(about(kind, "restore", first.id)))).toBe(full);
      const assistant = await assistantThatEdits();
      await expect(assistant.call("restore_items", { canvasId, itemIds: [first.id] })).rejects.toThrow(full);
      await assistant.leave();
    },
  );

  it("an assistant giving only a width keeps a picture's shape, and a video's height", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [image, video] = [await add(bo, "image"), await add(bo, "video")];
    const assistant = await assistantThatEdits();
    await assistant.call("update_item", { canvasId, itemId: image.id, w: 600 });
    await assistant.call("update_item", { canvasId, itemId: video.id, w: 600 });
    await assistant.leave();
    expect((await opened(canvasId, "image"))[0]).toMatchObject({ w: 600, h: 400 });
    expect((await opened(canvasId, "video"))[0]).toMatchObject({ w: 600, h: video.h });
  });

  it("a video's link can be changed by a person, and is recorded; a picture's file can't", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [image, video] = [await add(bo, "image"), await add(bo, "video")];
    const url = "https://vimeo.com/76979871";
    expect(itemIn("video", await bo.ask(about("video", "update", video.id, { url })))).toMatchObject({ url });
    expect((await bo.sees("history.add", ({ entry }) => entry.type === "video.changed")).entry.subject).toBe("Vimeo video");
    const same = await bo.ask(about("image", "update", image.id, { file: `${"0".repeat(64)}.png`, name: "Other.png" }));
    expect(itemIn("image", same)).toEqual(image);
  });
});

/** The history's lines a person was sent since a mark(). */
const lines = (person: Person, from: number) =>
  person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [`${m.entry.type} by ${m.entry.by}`] : []));

/** What typing in an item saves, by its kind. */
const TYPED = {
  diagram: (n: number) => ({ source: `flowchart LR\n  A --> B${n}` }),
  note: (n: number) => ({ text: `Buy milk ${n}` }),
  checklist: (n: number) => ({ title: `Trip ${n}` }),
  shape: (n: number) => ({ text: `Box ${n}` }),
};

describe.each(["diagram", "note", "checklist", "shape"] as const)("typing in a %s", (kind) => {
  it("by one person in a while is one line in the history, until something else happens", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const [item, other] = [await add(bo, kind), await add(bo, kind)];
    await bo.settled();
    const from = bo.mark();
    const edit = (person: Person, n: number, id = item.id) => person.ask(about(kind, "update", id, TYPED[kind](n)));
    // Each is recorded before the next: the server answers a change before its line is written.
    const step = async (change: Promise<ServerMessage>) => {
      expect((await change).type).toBe(`${kind}.upsert`);
      await bo.settled();
    };
    await step(edit(bo, 1));
    await step(edit(bo, 2));
    expect(lines(bo, from)).toEqual([`${kind}.edited by Bo`]);
    await step(edit(eve, 3)); // someone else
    await step(edit(eve, 4));
    await step(edit(eve, 1, other.id)); // another one
    await step(bo.ask(about(kind, "update", item.id, { x: 5, y: 5 })));
    await step(edit(eve, 5));
    expect(lines(bo, from)).toEqual(["edited by Bo", "edited by Eve", "edited by Eve", "moved by Bo", "edited by Eve"].map((line) => `${kind}.${line}`));
  });

  it("by an assistant is folded and undone the same way", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const assistant = await assistantThatEdits();
    const item = await add(bo, kind);
    await bo.settled();
    const from = bo.mark();
    const written = (n: number) => (kind === "diagram" ? { mermaid: TYPED.diagram(n).source } : TYPED[kind](n));
    for (const n of [1, 2]) await assistant.call("update_item", { canvasId, itemId: item.id, ...written(n) });
    await bo.settled();
    expect(lines(bo, from)).toHaveLength(1);
    expect((await opened(canvasId, kind))[0]).toMatchObject(TYPED[kind](2));
    await assistant.call("undo_last_change", { canvasId });
    expect((await opened(canvasId, kind))[0]).toMatchObject(TYPED[kind](1));
    await assistant.leave();
  });
});

describe("a diagram", () => {
  it("gets no line in the history for a new size alone, which an assistant gives whole", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const item = await add(bo, "diagram");
    await bo.settled();
    const from = bo.mark();
    expect((await bo.ask(about("diagram", "update", item.id, { w: 700, h: 500 }))).type).toBe("diagram.upsert");
    await bo.settled();
    expect(lines(bo, from)).toEqual([]);
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, w: 700 })).rejects.toThrow("Size a diagram with both w and h.");
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, text: "Hi" })).rejects.toThrow("A diagram has no text.");
    await assistant.leave();
  });
});

describe("a widget's feed", () => {
  const snapshots = (person: Person, from: number) => person.messages.slice(from).flatMap((m) => (m.type === "feed.snapshot" ? [m.feedId] : []));
  const setup = (id: string, fields: object) => about("widget", "update", id, fields);

  it("fills for everyone as soon as a widget shows it, and keeps coming", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const item = await add(bo, "widget");
    await eve.sees("feed.snapshot", ({ feedId }) => feedId === "sim.riders");

    const from = eve.mark();
    expect(itemIn("widget", await bo.ask(setup(item.id, { feedId: "sim.prices", view: "table" })))).toMatchObject({ feedId: "sim.prices", view: "table" });
    await eve.sees("feed.snapshot", ({ feedId }) => feedId === "sim.prices", from);
    await eve.sees("feed.batch", ({ feedId }) => feedId === "sim.prices", from);
    expect((await eve.sees("history.add", ({ entry }) => entry.type === "widget.edited")).entry.subject).toBe("Prices (simulated) · Table");
    // Nothing new to fill: another view of the same feed, and a move.
    await bo.ask(setup(item.id, { view: "chart" }));
    await bo.ask(setup(item.id, { x: 5, y: 5 }));
    await eve.settled();
    expect(snapshots(eve, from)).toEqual(["sim.prices"]);

    expect(errorOf(await bo.ask(setup(item.id, { view: "map" })))).toBe("Prices (simulated) can't be shown as a map.");
    expect((await opened(canvasId, "widget"))[0]).toMatchObject({ feedId: "sim.prices", view: "chart" });
  });

  it("stops with the widget and fills again when it's brought back, by a person or an assistant", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve, assistant] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId), await assistantThatEdits()];
    const item = await add(bo, "widget");
    const [remove, restore] = [
      [() => bo.ask(about("widget", "delete", item.id)), () => assistant.call("delete_items", { canvasId, itemIds: [item.id] })],
      [() => bo.ask(about("widget", "restore", item.id)), () => assistant.call("restore_items", { canvasId, itemIds: [item.id] })],
    ];
    for (const i of [0, 1]) {
      await remove[i]!();
      await eve.settled();
      const gone = eve.mark();
      await new Promise((resolve) => setTimeout(resolve, 1300)); // its feed sends every second
      expect(eve.messages.slice(gone).filter((m) => m.type.startsWith("feed."))).toEqual([]);
      await restore[i]!();
      await eve.sees("feed.snapshot", ({ feedId }) => feedId === "sim.riders", gone);
    }
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, text: "Hi" })).rejects.toThrow("A widget has no text.");
    await assistant.call("update_item", { canvasId, itemId: item.id, w: 600 });
    expect((await opened(canvasId, "widget"))[0]).toMatchObject({ w: 600, h: item.h });
    await assistant.leave();
  });
});

describe("shapes from assistants", () => {
  it("have no outline when only a fill is given, one at a time or several", async () => {
    const [canvasId, assistant] = [await server.canvas("Olga"), await assistantThatEdits()];
    const button = { kind: "shape", x: 0, y: 0, text: "Order", style: { fill: "#d97706" } };
    await assistant.call("add_item", { canvasId, ...button });
    await assistant.call("add_items", {
      canvasId,
      items: [button, { ...button, style: { fill: "#d97706", stroke: "#000000" } }, { kind: "shape", x: 0, y: 0 }],
    });
    const { shapes } = (await assistant.call("get_canvas", { canvasId })) as { shapes: { style: { stroke: string | null } }[] };
    expect(shapes.map((s) => s.style.stroke).sort()).toEqual(["#000000", "#3b82f6", null, null]);
    await assistant.leave();
  });
});

describe("text boxes from assistants without a size", () => {
  interface Box {
    text: string;
    x: number;
    y: number;
    w: number;
    h: number;
  }
  const heading = "Fresh bread, baked every morning";
  const big = { shapeType: "text", fontSize: 44, fontWeight: 700 };
  const text = (words: string, more: object = {}, style: object = {}) => ({ kind: "shape", text: words, style: { ...big, ...style }, ...more });
  const frame = (ref: string, layout: object | undefined, more: object) => ({ kind: "shape", text: ref, ref, style: { shapeType: "frame" }, layout, ...more });

  /** Adds these to an empty canvas, at once or one by one, and gives what's there by its text. */
  async function added(items: object[], atOnce = true): Promise<Record<string, Box>> {
    const [canvasId, assistant] = [await server.canvas("Olga"), await assistantThatEdits()];
    if (atOnce) await assistant.call("add_items", { canvasId, items });
    else {
      const ids = new Map<string, string>();
      for (const { ref, ...item } of items as { ref?: string; frame?: string }[]) {
        const answer = await assistant.call("add_item", { canvasId, ...item, ...(item.frame && { frame: ids.get(item.frame) }) });
        if (ref) ids.set(ref, (answer as { item: { id: string } }).item.id);
      }
    }
    const { shapes } = (await assistant.call("get_canvas", { canvasId })) as { shapes: Box[] };
    await assistant.leave();
    return Object.fromEntries(shapes.map((s) => [s.text, s]));
  }

  it.each([true, false])("fit their words in a column, in the frame's width, at once: %s", async (atOnce) => {
    const inPage = { frame: "Page" };
    const all = await added(
      [
        frame("Page", { direction: "column", gap: 16, padding: 32 }, { x: 0, y: 0, w: 672 }),
        text(heading, inPage),
        text("Short", inPage),
        text("Handmade bread, buns and cakes, baked in our own small kitchen, six days a week.", { ...inPage, w: 200 }, { fontSize: 20 }),
        text("As it is", { ...inPage, w: 90, h: 30 }),
      ],
      atOnce,
    );
    expect(all.Page!.w).toBe(672);
    expect(all[heading]).toMatchObject({ w: 608, h: 110 }); // two lines
    expect(all.Short).toMatchObject({ w: 240, h: 55 });
    const line = Object.values(all).find((s) => s.w === 200)!;
    expect(line.h).toBeGreaterThanOrEqual(100);
    expect(all["As it is"]).toMatchObject({ w: 90, h: 30 });
    // Below each other, with the gap between.
    const column = Object.values(all)
      .filter((s) => s.text !== "Page")
      .sort((a, b) => a.y - b.y);
    column.slice(1).forEach((s, i) => expect(s.y).toBe(column[i]!.y + column[i]!.h + 16));
  });

  it("are as high as the width that their frame stretches them to needs", async () => {
    const all = await added([
      frame("Page", { direction: "column", gap: 0, padding: 0, align: "stretch" }, { x: 0, y: 0, w: 1000 }),
      frame("Hero", { direction: "column", gap: 16, padding: 50, align: "stretch" }, { frame: "Page" }),
      frame("Prices", { direction: "column", gap: 16, padding: 50, align: "stretch" }, { frame: "Page" }),
      frame("Footer", { direction: "column", gap: 16, padding: 50, align: "stretch" }, { frame: "Page" }),
      text(heading, { frame: "Hero" }),
      text("Bread, cakes and buns for every day", { frame: "Prices" }),
      text("Open every day but the first of May", { frame: "Footer" }),
    ]);
    expect(all.Page!.w).toBe(1000);
    for (const section of ["Hero", "Prices", "Footer"]) expect(all[section]).toMatchObject({ w: 1000, h: 155 });
    expect(all.Hero).toMatchObject({ w: 1000, h: 155 });
    expect(all[heading]).toMatchObject({ w: 900, h: 55 }); // one line
  });

  it("keep a width or height they're given, and fit the other", async () => {
    const all = await added([
      frame("Page", { direction: "column", gap: 0, padding: 0, align: "stretch" }, { x: 0, y: 0, w: 1000 }),
      frame("Hero", { direction: "column", gap: 0, padding: 0, align: "stretch" }, { frame: "Page" }),
      text(heading, { frame: "Hero", w: 100 }),
      text("Handmade every single morning", { x: 2000, y: 0, h: 30 }),
    ]);
    expect(all[heading]).toMatchObject({ w: 1000, h: 55 }); // the frame's width, whatever its own
    expect(all["Handmade every single morning"]!.h).toBe(30);
    expect(all["Handmade every single morning"]!.w).toBeGreaterThan(600);
  });

  it("fit the cards of a row that shares out its width", async () => {
    const cards = ["Bread", "Cake", "Buns"];
    const all = await added([
      frame("Page", { direction: "column", gap: 0, padding: 0, align: "stretch" }, { x: 0, y: 0, w: 1200 }),
      text("Our prices", { frame: "Page" }),
      frame("Row", { direction: "row", gap: 0, padding: 0, align: "stretch", length: "fixed", justify: "stretch" }, { frame: "Page" }),
      ...cards.flatMap((c) => [
        frame(c, { direction: "column", gap: 0, padding: 20, align: "stretch" }, { frame: "Row" }),
        text(`${c} baked every day`, { frame: c }, { fontSize: 30 }),
      ]),
    ]);
    for (const c of cards) {
      expect(all[c]).toMatchObject({ w: 400, h: all.Bread!.h });
      expect(all[`${c} baked every day`]).toMatchObject({ w: 360, h: 48 });
    }
  });

  it("keep their width in a row, but for a long word, and grow in height", async () => {
    const all = await added([
      frame("Row", { direction: "row", gap: 10, padding: 10 }, { x: 0, y: 0 }),
      text(heading, { frame: "Row" }),
      text("Incomprehensibilities", { frame: "Row" }),
    ]);
    expect(all[heading]!.w).toBe(240);
    expect(all[heading]!.h).toBeGreaterThanOrEqual(165);
    expect(all.Incomprehensibilities!.w).toBeGreaterThan(400);
    expect(all.Incomprehensibilities!.h).toBe(55);
    expect(all.Row!.h).toBe(all[heading]!.h + 20);
  });

  it("stay inside a frame without a layout, and elsewhere get a line that can be read", async () => {
    const all = await added([
      frame("Plain", undefined, { x: 0, y: 0, w: 500, h: 400 }),
      text(heading, { x: 100, y: 20 }),
      text(`${heading} and ${heading}`, { x: 2000, y: 0 }),
    ]);
    expect(all[heading]).toMatchObject({ w: 400, h: 165 });
    expect(all[`${heading} and ${heading}`]).toMatchObject({ w: 880, h: 110 });
  });
});

describe("a frame as HTML, for assistants", () => {
  it("is the page that people download, with links to its pictures, and says what's left out", async () => {
    const [canvasId, assistant] = [await server.canvas("Olga"), await assistantThatEdits()];
    const made = (await assistant.call("add_items", {
      canvasId,
      items: [
        { kind: "shape", ref: "page", text: "Page", style: { shapeType: "frame" }, layout: { direction: "column", gap: 16, padding: 24 }, x: 0, y: 0, w: 600 },
        { kind: "shape", frame: "page", text: "Bread & <buns>", style: { shapeType: "text", fontSize: 30 } },
        { kind: "shape", frame: "page", text: "Order", w: 120, h: 40, style: { fill: "#d97706" } },
        { kind: "shape", frame: "page", text: "Hidden", style: { shapeType: "text", fontSize: 12 } },
        { kind: "note", frame: "page", text: "Is this right?" },
        { kind: "model", frame: "page", model: "gear" },
        { kind: "note", x: 2000, y: 0, text: "Elsewhere" },
      ],
    })) as { items: { id: string; text?: string }[] };
    const [frameId, , buttonId, hiddenId, noteId] = made.items.map((i) => i.id);
    const olga = await server.person("Olga", canvasId);
    const file = (KINDS.image.create as { file: string }).file;
    await olga.ask({ type: "image.create", x: 100, y: 60, w: 74, h: 42, file, name: "Loaf" });
    await olga.ask({ type: "items.flags", items: [{ id: hiddenId!, hidden: true }] });

    const [about, html] = await assistant.texts("get_frame_html", { canvasId, frameId });
    expect(JSON.parse(about!)).toMatchObject({ name: "Page", w: 600, leftOut: "1 sticky note and 1 3D model" });
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toMatch(/<main class="page">[^]*Bread &amp; &lt;buns&gt;[^]*Order[^]*<\/main>/);
    expect(html).toContain(`src="${server.url}/api/images/${file}" alt="Loaf"`);
    expect(html).not.toMatch(/Hidden|Is this right|Elsewhere/);

    for (const other of [noteId, buttonId]) await expect(assistant.texts("get_frame_html", { canvasId, frameId: other })).rejects.toThrow("No frame with id");
    await expect(assistant.texts("get_frame_html", { canvasId: "nowhere", frameId })).rejects.toThrow("No frame with id");
    await expect(assistant.texts("get_frame_html", { canvasId: await server.canvas("Olga"), frameId })).rejects.toThrow("No frame with id");
    await assistant.leave();
    olga.leave();
  });

  it("stacks what lies on each other as the canvas does, and refuses a page too long for an answer", async () => {
    const [canvasId, assistant] = [await server.canvas("Olga"), await assistantThatEdits()];
    const box = (text: string) => ({ kind: "shape", x: 20, y: 20, w: 100, h: 100, text, style: { fill: "#dbeafe" } });
    const made = (await assistant.call("add_items", {
      canvasId,
      items: [{ kind: "shape", x: 0, y: 0, w: 400, h: 400, text: "Page", style: { shapeType: "frame" } }, box("first"), box("second")],
    })) as { items: { id: string }[] };
    const [frameId, first] = made.items.map((i) => i.id);
    await assistant.call("arrange_items", { canvasId, to: "front", itemIds: [first] });
    expect((await assistant.texts("get_frame_html", { canvasId, frameId }))[1]).toMatch(/second[^]*first/);
    for (let i = 0; i < 3; i++) await assistant.call("add_items", { canvasId, items: Array.from({ length: 40 }, () => box("long ".repeat(390))) });
    await expect(assistant.texts("get_frame_html", { canvasId, frameId })).rejects.toThrow("too long for an answer");
    await assistant.leave();
  });
});

describe("videos and live data from assistants", () => {
  const link = "https://youtu.be/aqz-KE-bpKQ?t=5";
  const seen = "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=5s";

  it("are added, changed and undone for everyone, and the feeds run while they're shown", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    type One = { item: Record<string, unknown> & { id: string } };
    const video = (await assistant.call("add_item", { canvasId, kind: "video", url: link, x: 0, y: 0, w: 960 })) as One;
    expect(video.item).toMatchObject({ kind: "video", url: seen, w: 960, h: 604 }); // its shape kept
    expect((await bo.sees("video.upsert")).video).toMatchObject({ id: video.item.id, url: seen });
    const widget = (await assistant.call("add_item", { canvasId, kind: "widget", feed: "sim.prices", x: 1200, y: 0 })) as One;
    expect(widget.item).toMatchObject({ kind: "widget", feed: "sim.prices", view: "chart", key: null, w: 480, h: 280 });
    expect((await bo.sees("feed.snapshot")).feedId).toBe("sim.prices");

    const change = (itemId: string, changes: object) => assistant.call("update_item", { canvasId, itemId, ...changes }) as Promise<One>;
    expect((await change(widget.item.id, { view: "kpi", key: "KITE" })).item).toMatchObject({ view: "kpi", key: "KITE" });
    // Another feed: the view goes with it, as aircraft have no number, and so does the price.
    expect((await change(widget.item.id, { feed: "sim.aircraft" })).item).toMatchObject({ feed: "sim.aircraft", view: "map", key: null });
    await bo.sees("feed.snapshot", (m) => m.feedId === "sim.aircraft");
    const from = bo.mark();
    await assistant.call("undo_last_change", { canvasId });
    expect((await bo.sees("widget.upsert", undefined, from)).widget).toMatchObject({ feedId: "sim.prices", view: "kpi", key: "KITE", w: 480 });
    expect((await change(video.item.id, { url: "https://vimeo.com/76979871" })).item).toMatchObject({ url: "https://vimeo.com/76979871" });
    await assistant.call("undo_last_change", { canvasId });
    expect(((await assistant.call("get_canvas", { canvasId })) as { videos: object[] }).videos).toMatchObject([{ url: seen, w: 960 }]);
    await assistant.leave();
  });

  it("are refused when they'd show nothing, and then nothing changes", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const add = (more: object) => assistant.call("add_item", { canvasId, x: 0, y: 0, ...more });
    await expect(add({ kind: "video", url: "https://example.com/watch" })).rejects.toThrow("isn't a link to a video");
    await expect(add({ kind: "widget", feed: "weather.mars" })).rejects.toThrow("Use list_feeds");
    await expect(add({ kind: "widget", feed: "oxyfi.trains" })).rejects.toThrow("isn't set up on this server");
    await expect(add({ kind: "widget", feed: "sim.prices", view: "map" })).rejects.toThrow("can't be shown as a map");
    await expect(add({ kind: "widget", feed: "sim.prices", key: "GOLD" })).rejects.toThrow("only NORD, KITE, OPAL, VEGA");
    await expect(add({ kind: "widget", feed: "sim.vehicles", key: "bus-1" })).rejects.toThrow("leave key out");
    const items = [
      { kind: "note", x: 0, y: 0, text: "Before" },
      { kind: "widget", x: 300, y: 0, feed: "nothing" },
    ];
    await expect(assistant.call("add_items", { canvasId, items })).rejects.toThrow("Item 2 of 2");
    const { item } = (await add({ kind: "widget", feed: "sim.prices", view: "table" })) as { item: { id: string } };
    const change = (changes: object) => assistant.call("update_item", { canvasId, itemId: item.id, ...changes });
    await expect(change({ key: "GOLD" })).rejects.toThrow("only NORD");
    await expect(change({ feed: "oxyfi.trains" })).rejects.toThrow("isn't set up");
    await expect(change({ url: link })).rejects.toThrow("A widget has no url");
    await bo.settled();
    expect(bo.messages.filter((m) => m.type.endsWith(".upsert"))).toHaveLength(1);
    await assistant.leave();
  });

  it("go in a frame with a layout, a page at once", async () => {
    const canvasId = await server.canvas("Olga");
    const assistant = await assistantThatEdits();
    const items = [
      { kind: "shape", ref: "page", x: 0, y: 0, text: "Travel", style: { shapeType: "frame" }, layout: { direction: "row", gap: 24, padding: 24 } },
      { kind: "widget", frame: "page", feed: "sim.aircraft", view: "map" },
      { kind: "video", frame: "page", url: link },
    ];
    const added = (await assistant.call("add_items", { canvasId, items })) as { items: { x: number; y: number }[] };
    expect(added.items).toMatchObject([
      { x: 0, w: 1032 },
      { x: 24, y: 24, w: 480 },
      { x: 528, y: 24, w: 480 },
    ]);
    await assistant.leave();
  });
});

describe.each([
  ["a picture", "/api/images/fetch", "Give the picture's link, as url."],
  ["a web page", "/api/pages/fetch", "Give the page's link, as url."],
])("%s from another website, for a web page someone adds", (_what, path, noLink) => {
  const ask = (body: string, origin = server.url) =>
    fetch(`${server.url}${path}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body });
  const refusal = async (body: string) => {
    const res = await ask(body);
    return [res.status, ((await res.json()) as { error: string }).error] as const;
  };

  it("is fetched only for this site's own pages", async () => {
    expect((await ask(JSON.stringify({ url: "https://example.com/a.png" }), "https://evil.example")).status).toBe(403);
  });
  it("is never fetched from this server's own network", async () => {
    for (const url of ["https://127.0.0.1/a.png", "https://localhost/a.png", "https://169.254.169.254/latest/"]) {
      const [status, error] = await refusal(JSON.stringify({ url }));
      expect(status, url).toBe(422);
      expect(error, url).not.toBe("");
    }
  });
  it("needs a link that can be fetched", async () => {
    for (const body of ["", "not json", "{}", '{"url":5}']) expect(await refusal(body)).toEqual([422, noLink]);
    for (const url of ["file:///etc/passwd", "ftp://example.com/a.png"]) expect((await refusal(JSON.stringify({ url })))[0]).toBe(422);
    expect((await ask(JSON.stringify({ url: `https://example.com/${"a".repeat(11_000)}` }))).status).toBe(413);
  });
});

it("web pages are fetched a few at a time", async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const res = await fetch(`${server.url}/api/pages/fetch`, { method: "POST", headers: { origin: server.url }, body: "{}" });
    statuses.push(res.status);
  }
  expect(statuses.at(-1)).toBe(429);
});

describe("pictures from assistants", () => {
  const HOUSE = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAACUAAAAVCAIAAABOhrD5AAAAJ0lEQVR42mM8EaDBQEfAxEBfMGrfqH2j9o3aN2rfqH2j9o3aRykAAET0AWp0MzlIAAAAAElFTkSuQmCC",
    "base64",
  ); // 37 by 21 pixels
  /** A picture someone added before, by its link in get_canvas. */
  async function start() {
    const upload = await fetch(`${server.url}/api/images`, { method: "POST", body: HOUSE, headers: { origin: server.url } });
    const { file } = (await upload.json()) as { file: string };
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    await bo.ask({ type: "image.create", x: 0, y: 0, w: 74, h: 42, file, name: "Red house" });
    const { images } = (await assistant.call("get_canvas", { canvasId })) as { images: { url: string }[] };
    return { canvasId, bo, assistant, file, url: images[0]!.url };
  }
  type One = { item: Record<string, unknown> & { id: string } };

  it("are added from a link, in their own shape, and undone", async () => {
    const { canvasId, bo, assistant, file, url } = await start();
    expect(url).toContain(`/api/images/${file}`);
    const { item } = (await assistant.call("add_item", { canvasId, kind: "image", url, x: 200, y: 0 })) as One;
    expect(item).toMatchObject({ kind: "image", name: "Red house", w: 42, h: 24 }); // as large as it is, but no side under the least
    const wide = (await assistant.call("add_item", { canvasId, kind: "image", url, name: "Our new  house", x: 400, y: 0, w: 370 })) as One;
    expect((await bo.sees("image.upsert", (m) => m.image.id === wide.item.id)).image).toMatchObject({ file, name: "Our new house", w: 370, h: 210 });
    await assistant.call("undo_last_change", { canvasId });
    await bo.sees("image.remove", (m) => m.imageId === wide.item.id);
    await assistant.leave();
  });

  it("go in a page with the rest, all or none", async () => {
    const { canvasId, assistant, url } = await start();
    const page = (link: string) => ({
      canvasId,
      items: [
        { kind: "shape", ref: "card", x: 0, y: 500, text: "Card", style: { shapeType: "frame" }, layout: { direction: "column", gap: 10, padding: 20 } },
        { kind: "image", frame: "card", url, w: 370 },
        { kind: "image", frame: "card", url: link, w: 185 },
      ],
    });
    const size = async () => ((await assistant.call("get_canvas", { canvasId })) as { images: object[]; shapes: object[] }).images.length;
    await expect(assistant.call("add_items", page("https://127.0.0.1/a.png"))).rejects.toThrow(/Item 3 of 3: .*public website/);
    await expect(assistant.call("add_items", page("a house"))).rejects.toThrow("Item 3 of 3: A picture needs a full link");
    expect(await size()).toBe(1);
    const { items } = (await assistant.call("add_items", page(url))) as { items: object[] };
    expect(items).toMatchObject([{ w: 410 }, { x: 20, y: 520, w: 370, h: 210 }, { x: 20, y: 740, w: 185, h: 105 }]);
    await assistant.leave();
  });

  it("are never fetched from the server's own network, nor for a canvas that can't be changed", async () => {
    const { canvasId, bo, assistant, url } = await start();
    const add = (link: string, more: object = {}) => assistant.call("add_item", { canvasId, kind: "image", url: link, x: 0, y: 900, ...more });
    await expect(add("https://localhost/a.png")).rejects.toThrow("public website");
    await expect(add(server.url)).rejects.toThrow("must start with https://");
    await expect(add(`https://example.com/api/images/${"0".repeat(64)}.svg`, { feed: "sim.prices" })).rejects.toThrow("has no feed");
    const many = Array.from({ length: 21 }, (_, i) => ({ kind: "image", url, x: i * 50, y: 900 }));
    await expect(assistant.call("add_items", { canvasId, items: many })).rejects.toThrow("At most 20 pictures at once");
    await expect(assistant.call("add_item", { canvasId, kind: "image", x: 0, y: 0 })).rejects.toThrow("needs its link");
    const olga = await server.person("Olga", canvasId);
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    await expect(add("https://localhost/a.png")).rejects.toThrow(/locked/i); // before it's looked up
    await bo.settled();
    expect(bo.messages.filter((m) => m.type === "image.upsert")).toHaveLength(1);
    await assistant.leave();
  });
});

describe("highlighter strokes", () => {
  const change = (person: Person, id: string, fields: object) => person.ask(about("stroke", "update", id, fields));

  it("drawn, moved or recoloured again and again by one person are one line in the history each", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const from = bo.mark();
    const [one, two] = [await add(bo, "stroke"), await add(bo, "stroke")];
    const done = async (...asked: Promise<ServerMessage>[]) => {
      for (const answer of asked) expect((await answer).type).toBe("stroke.upsert");
      await bo.settled();
    };
    await done(change(bo, one.id, { x: 10, y: 10 }));
    await done(change(bo, one.id, { x: 20, y: 20 }));
    await done(change(bo, two.id, { x: 30, y: 30 })); // another stroke
    await done(change(eve, two.id, { x: 40, y: 40 })); // someone else
    await done(change(eve, two.id, { color: "pink" }));
    await done(change(eve, two.id, { color: "green" }));
    expect(lines(bo, from)).toEqual(["added by Bo", "moved by Bo", "moved by Bo", "moved by Eve", "recoloured by Eve"].map((line) => `stroke.${line}`));
    const entries = bo.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [m.entry] : []));
    expect(entries.map((e) => e.strokeId)).toEqual([one.id, one.id, two.id, two.id, two.id]);
    for (const entry of entries) expect(entry).not.toHaveProperty("subject"); // a line has no words
    // Hiding or locking one has to call it something.
    await bo.ask({ type: "items.flags", items: [{ id: one.id, locked: true }] });
    expect((await bo.sees("history.add", ({ entry }) => entry.type === "items.locked")).entry.subject).toBe("Highlight");
  });

  it("don't take comments along", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const item = await add(bo, "stroke");
    await pin(bo, item.id, item);
    const from = bo.mark();
    await change(bo, item.id, { x: 10, y: 10 });
    await assistant.call("move_items", { canvasId, moves: [{ itemId: item.id, x: 50, y: 50 }] });
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, w: 50 })).rejects.toThrow(
      "A highlighter stroke has no w: the tools only move it and change its layer.",
    );
    await bo.settled();
    expect(bo.messages.slice(from).filter((m) => m.type.startsWith("thread"))).toEqual([]);
    await assistant.leave();
  });

  it("are cut by the eraser, except locked ones, and swapped back by undo", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const draw = async (y: number) => itemIn("stroke", await bo.ask({ type: "stroke.create", points: [0, y, 400, y], color: "yellow", width: 10 }));
    const [cut, locked] = [await draw(0), await draw(50)];
    await bo.ask({ type: "items.flags", items: [{ id: locked.id, locked: true }] });
    await bo.settled();
    const from = eve.mark();
    const rub: ClientMessage = { type: "stroke.erase", path: [200, -50, 200, 100], radius: 10 };
    const erased = await bo.ask(rub);
    if (erased.type !== "strokes.change") throw new Error(JSON.stringify(erased));
    expect(erased.removed).toEqual([cut.id]);
    expect(erased.strokes).toHaveLength(2);
    expect(await eve.sees("strokes.change", undefined, from)).toEqual({ ...erased, requestId: undefined });
    expect((await bo.ask(rub)).type).toBe("ok"); // nothing left there to erase
    const pieces = erased.strokes.map((s) => s.id);

    const back = await bo.ask({ type: "strokes.swap", restore: [cut.id], remove: pieces });
    expect(back).toMatchObject({ type: "strokes.change", removed: pieces, strokes: [{ id: cut.id }] });
    expect((await opened(canvasId, "stroke")).map((s) => s.id)).toEqual([cut.id, locked.id]);
    await bo.ask({ type: "strokes.swap", restore: [], remove: [cut.id] });
    await eve.settled();
    expect(lines(eve, from)).toEqual(["stroke.erased by Bo", "stroke.restored by Bo", "stroke.erased by Bo"]);
  });
});

describe("a checklist's tasks", () => {
  type Task = { id: string; text: string; done: boolean };
  const tasksOf = (item: unknown) => (item as { tasks: Task[] }).tasks;
  const ticks = (person: Person, from: number) =>
    person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [[m.entry.type, m.entry.to].filter(Boolean).join(" ")] : []));

  it("are ticked and unticked by a person, each with its line in the history", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const item = await add(bo, "checklist");
    const [task] = tasksOf(item);
    await eve.settled();
    const from = eve.mark();
    const tick = (done: unknown, taskId = task!.id) => bo.ask({ type: "checklist.tick", checklistId: item.id, taskId, done } as ClientMessage);
    expect(tasksOf(itemIn("checklist", await tick(true)))).toEqual([{ ...task, done: true }]);
    expect(await eve.sees("checklist.upsert", undefined, from)).not.toHaveProperty("requestId");
    expect((await tick(true)).type).toBe("checklist.upsert"); // it was already: only Bo is told
    // An edit never undoes a tick, and can't make one.
    await bo.ask(about("checklist", "update", item.id, { tasks: [{ ...task, done: false }], ticks: [{ id: task!.id, done: false }] }));
    expect(tasksOf((await opened(canvasId, "checklist"))[0])).toEqual([{ ...task, done: true }]);
    await tick(false);
    await eve.settled();
    expect(eve.messages.slice(from).filter((m) => m.type === "checklist.upsert")).toHaveLength(2);
    expect(ticks(eve, from)).toEqual(["checklist.ticked Pack", "checklist.unticked Pack"]);

    expect(errorOf(await tick(true, "gone"))).toBe("That task no longer exists.");
    expect(errorOf(await tick("yes"))).toBe("A task is done or not.");
    await bo.ask({ type: "items.flags", items: [{ id: item.id, locked: true }] });
    expect(errorOf(await tick(true))).toMatch(/locked/);
  });

  it("are written and ticked by an assistant in one change, and undone together", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const item = await add(bo, "checklist");
    const [task] = tasksOf(item);
    await bo.settled();
    const from = bo.mark();
    const change = { title: "Trip to Rome", tasks: [{ id: task!.id, text: "Pack light", done: true }, { text: "Book" }, { text: "Passport", done: true }] };
    await assistant.call("update_item", { canvasId, itemId: item.id, ...change, x: item.x + 10, y: item.y, w: 300 });
    await bo.settled();
    const [after] = await opened(canvasId, "checklist");
    expect(after).toMatchObject({ title: "Trip to Rome", x: item.x + 10, w: 300 });
    expect(tasksOf(after).map((t) => [t.text, t.done])).toEqual([
      ["Pack light", true],
      ["Book", false],
      ["Passport", true], // new, so it's part of the edit, not a tick
    ]);
    expect(new Set(tasksOf(after).map((t) => t.id)).size).toBe(3);
    expect(tasksOf(after)[0]!.id).toBe(task!.id);
    expect(bo.messages.slice(from).filter((m) => m.type === "checklist.upsert")).toHaveLength(1);
    expect(ticks(bo, from)).toEqual(["checklist.edited", "checklist.moved", "checklist.ticked Pack light"]);

    // Only a tick: only its line.
    const later = bo.mark();
    await assistant.call("update_item", { canvasId, itemId: item.id, tasks: tasksOf(after).map((t) => ({ ...t, done: true })) });
    await bo.settled();
    expect(ticks(bo, later)).toEqual(["checklist.ticked Book"]);
    await assistant.call("undo_last_change", { canvasId });
    expect((await opened(canvasId, "checklist"))[0]).toMatchObject({ tasks: tasksOf(after) });
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, h: 300 })).rejects.toThrow("A checklist has no h.");
    await assistant.leave();
  });
});

describe("a note's history", () => {
  it("names the note by its first words, but not for an edit, whose words may be half written", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const item = await add(bo, "note");
    const line = async (type: string) => (await bo.sees("history.add", ({ entry }) => entry.type === type)).entry;
    // One message, both changes: a line each.
    const answer = await bo.ask(about("note", "update", item.id, { text: "Buy bread\nand eggs", color: "pink" }));
    expect(itemIn("note", answer)).toMatchObject({ text: "Buy bread\nand eggs", color: "pink" });
    expect(await line("note.edited")).not.toHaveProperty("subject");
    expect(await line("note.recoloured")).toMatchObject({ noteId: item.id, by: "Bo", subject: "Buy bread and eggs" });
    await bo.ask(about("note", "update", item.id, { x: 5, y: 5 }));
    expect((await line("note.moved")).subject).toBe("Buy bread and eggs");
    await bo.ask(about("note", "delete", item.id));
    expect((await line("note.deleted")).subject).toBe("Buy bread and eggs");
  });

  it("has an assistant's new words and colour as a person's, and a size is refused", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const item = await add(bo, "note");
    await bo.settled();
    const from = bo.mark();
    await assistant.call("update_item", { canvasId, itemId: item.id, text: "Done", color: "green" });
    await bo.settled();
    expect(lines(bo, from).map((l) => l.split(" ")[0])).toEqual(["note.edited", "note.recoloured"]);
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, w: 300 })).rejects.toThrow("A note has no w.");
    await assistant.call("undo_last_change", { canvasId });
    expect((await opened(canvasId, "note"))[0]).toMatchObject({ text: "Buy milk", color: "yellow" });
    await assistant.leave();
  });
});

describe("3D models", () => {
  const change = (person: Person, id: string, fields: object) => person.ask(about("model", "update", id, fields));
  const shape = { ...DEFAULT_SHAPE, twist: 90 };
  const orientation = { ...DEFAULT_ORIENTATION, y: 45 };
  /** What a change's lines in the history are: "edited by Bo". */
  const said = (person: Person, from: number) => lines(person, from).map((l) => l.replace("model.", ""));

  it("tried out by one person are one line in the history for each kind of change, but not for a place or size", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const [item, other] = [await add(bo, "model"), await add(bo, "model")];
    await bo.settled();
    const from = bo.mark();
    const done = async (person: Person, fields: object, id = item.id) => {
      expect((await change(person, id, fields)).type).toBe("model.upsert");
      await bo.settled();
    };
    await done(bo, { color: "#ff0000" });
    await done(bo, { finish: "metal" });
    await done(bo, { wireframe: true });
    await done(bo, { shape });
    await done(bo, { explode: 0.5 });
    await done(bo, { orientation });
    await done(bo, { orientation: { ...orientation, x: 10 } });
    await done(eve, { orientation: { ...orientation, x: 20 } }); // someone else
    await done(eve, { orientation }, other.id); // another one
    await done(bo, { x: 5, y: 5 });
    await done(bo, { x: 6, y: 6 });
    await done(bo, { w: 300, h: 300 });
    await done(bo, { w: 310, h: 310 });
    expect(said(bo, from)).toEqual([
      "edited by Bo",
      "reshaped by Bo",
      "turned by Bo",
      "turned by Eve",
      "turned by Eve",
      "moved by Bo",
      "moved by Bo",
      "resized by Bo",
      "resized by Bo",
    ]);
    // One message with every change: a line each.
    const all = bo.mark();
    await done(eve, { color: "#00ff00", shape: DEFAULT_SHAPE, explode: 0, orientation: DEFAULT_ORIENTATION, x: 1, y: 2, w: 200, h: 200 });
    expect(said(bo, all)).toEqual(["edited", "reshaped", "turned", "moved", "resized"].map((l) => `${l} by Eve`));
  });

  it("take an assistant's look in part, and are put back whole by undo", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const made = await add(bo, "model");
    await change(bo, made.id, { shape, orientation });
    await bo.settled();
    const before = (await opened(canvasId, "model"))[0]!;
    const from = bo.mark();
    const look = { color: "#123456", shape: { bulge: 0.5 }, orientation: { x: 30 } };
    await assistant.call("update_item", { canvasId, itemId: made.id, model: "torus-knot", w: 400, look });
    await bo.settled();
    expect(said(bo, from).map((l) => l.split(" ")[0])).toEqual(["edited", "reshaped", "turned", "resized"]);
    expect((await opened(canvasId, "model"))[0]).toMatchObject({
      assetId: "torus-knot",
      color: "#123456",
      shape: { ...shape, bulge: 0.5 },
      orientation: { ...orientation, x: 30 },
      w: 400,
      h: made.h,
    });
    await assistant.call("undo_last_change", { canvasId });
    const { updatedAt: _at, updatedBy: _by, ...was } = before as Placed & { updatedAt: string; updatedBy: string };
    expect((await opened(canvasId, "model"))[0]).toMatchObject(was);
    await expect(assistant.call("update_item", { canvasId, itemId: made.id, model: "no-such" })).rejects.toThrow(/in the 3D model library/);
    await expect(assistant.call("update_item", { canvasId, itemId: made.id, text: "Hi" })).rejects.toThrow("A 3D model has no text.");
    await assistant.leave();
  });

  it("taken out of another are replaced by an assistant, and are that part again after undo", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const leg = itemIn("model", await bo.ask({ type: "model.create", ...at, assetId: "bar-stool", part: "legs", piece: 1 }));
    await assistant.call("update_item", { canvasId, itemId: leg.id, model: "cube" });
    expect((await opened(canvasId, "model"))[0]).toMatchObject({ assetId: "cube", part: null, piece: null });
    await assistant.call("undo_last_change", { canvasId });
    expect((await opened(canvasId, "model"))[0]).toMatchObject({ assetId: "bar-stool", part: "legs", piece: 1 });
    await assistant.leave();
  });

  it("become another only while its file is here, and not once they're deleted", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const item = await add(bo, "model");
    const glb = await readFile("public/models/cube.glb");
    const upload = await fetch(`${server.url}/api/models`, { method: "POST", body: new Uint8Array(glb), headers: { origin: server.url } });
    const { file } = (await upload.json()) as { file: string };
    const uploaded = { assetId: `uploaded-${file.replace(".glb", "")}`, name: "My cube" };
    const lost = { assetId: `uploaded-${"0".repeat(64)}` };

    const gone = "That 3D model's file is gone. Upload it, or ask for it to be made, again.";
    expect(errorOf(await change(bo, item.id, lost))).toBe(gone);
    expect((await opened(canvasId, "model"))[0]).toEqual(item);
    expect(itemIn("model", await change(bo, item.id, uploaded))).toMatchObject(uploaded);
    await bo.settled();
    expect((await bo.sees("history.add", ({ entry }) => entry.type === "model.edited")).entry.subject).toBe("My cube");

    // Looking for the file takes a moment, so the model is only looked up after it: deleted meanwhile, it isn't changed.
    await bo.ask(about("model", "delete", item.id));
    expect(errorOf(await change(bo, item.id, lost))).toBe(gone);
    expect(errorOf(await change(bo, item.id, uploaded))).toBe("That model no longer exists.");
  });

  it("are taken apart, and put together again by undo", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const made = itemIn("model", await bo.ask({ type: "model.create", ...at, assetId: "bar-stool" }));
    await bo.settled();
    const from = eve.mark();
    const parts = modelAsset("bar-stool")!.parts!.map((p, i) => ({ part: p.id, x: i * 300, y: 0, size: 200 }));
    const apart = await bo.ask({ type: "model.extract", modelId: made.id, parts });
    if (apart.type !== "models.change") throw new Error(JSON.stringify(apart));
    expect(apart.models.map((m) => m.part)).toEqual(parts.map((p) => p.part));
    expect(apart.removed).toEqual([made.id]);
    expect(errorOf(await bo.ask({ type: "model.extract", modelId: made.id, parts }))).toBe("That model no longer exists.");
    await bo.ask({ type: "models.swap", restore: [made.id], remove: apart.models.map((m) => m.id) });
    expect((await opened(canvasId, "model")).map((m) => m.id)).toEqual([made.id]);
    await eve.settled();
    expect(said(eve, from)).toEqual(["extracted by Bo", "restored by Bo"]);
  });
});

describe("freeform shapes", () => {
  const island = [100, 230, 120, 200, 140, 230];
  it("are placed by an assistant by their points, stretched by a person, and undone exactly", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    await assistant.call("add_items", {
      canvasId,
      items: [
        { kind: "shape", points: island, closed: true, text: "Island" },
        { kind: "shape", points: [0, 0, 50, 0] },
      ],
    });
    const [shape] = (await bo.sees("items.added")).items;
    const made = { type: "path", x: 100, y: 200, w: 40, h: 30, points: [0, 30, 20, 0, 40, 30], closed: true, text: "Island" };
    expect(shape!.item).toMatchObject(made);
    const itemId = shape!.item.id;

    expect(itemIn("shape", await bo.ask(about("shape", "update", itemId, { w: 77.7, h: 13 })))).toMatchObject({ w: 77.7, h: 13, points: made.points });
    expect(itemIn("shape", await bo.ask(about("shape", "update", itemId, { w: 40, h: 30 })))).toMatchObject(made);

    const from = bo.mark();
    await assistant.call("update_item", { canvasId, itemId, points: [0, 0, 10, 0, 10, 10], closed: false });
    expect(itemIn("shape", await bo.sees("shape.upsert", undefined, from))).toMatchObject({ x: 0, y: 0, w: 10, h: 10, closed: false });
    const undone = bo.mark();
    await assistant.call("undo_last_change", { canvasId });
    expect(itemIn("shape", await bo.sees("shape.upsert", undefined, undone))).toMatchObject(made);
  });

  it("are smooth for an assistant until it says otherwise, and undone with their curves", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const square = [0, 0, 60, 0, 60, 60, 0, 60];
    await assistant.call("add_item", { canvasId, kind: "shape", points: square, closed: true, smooth: true, corners: [2] });
    const made = itemIn("shape", await bo.sees("shape.upsert")) as unknown as Shape;
    expect(made.curves!.slice(8, 12)).toEqual([0, 0, 0, 0]);
    expect(made.x).toBeLessThan(0);
    const read = async () => ((await assistant.call("get_canvas", { canvasId })) as { shapes: object[] }).shapes[0];
    expect(await read()).toMatchObject({ smooth: true, corners: [2], points: square });

    const change = async (args: object) => {
      const from = bo.mark();
      await assistant.call("update_item", { canvasId, itemId: made.id, ...args });
      return itemIn("shape", await bo.sees("shape.upsert", undefined, from)) as unknown as Shape;
    };
    // New points: still smooth, the same corner.
    const wider = await change({ points: [0, 0, 90, 0, 90, 60, 0, 60] });
    expect(wider.curves!.slice(8, 12)).toEqual([0, 0, 0, 0]);
    expect(wider.w).toBeGreaterThan(90);
    // Opened: the side that's gone no longer counts for its box.
    const opened = await change({ closed: false });
    expect(opened).toMatchObject({ x: 0, closed: false });
    expect(await read()).toMatchObject({ points: [0, 0, 90, 0, 90, 60, 0, 60] });
    const straight = await change({ smooth: false });
    expect(straight).toMatchObject({ x: 0, y: 0, w: 90, h: 60, curves: null });
    const undone = bo.mark();
    await assistant.call("undo_last_change", { canvasId });
    expect(itemIn("shape", await bo.sees("shape.upsert", undefined, undone))).toMatchObject({ curves: opened.curves, points: opened.points, w: opened.w });
  });

  it("keep their comments in place when a point is moved, in one line of the history", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const made = await bo.ask({ type: "shape.create", shapeType: "path", x: 100, y: 200, w: 40, h: 30, points: island, closed: true });
    const { id } = itemIn("shape", made);
    const threadId = await pin(bo, id, { x: 110, y: 210 });
    await bo.settled();
    const from = bo.mark();
    const redrawn = { x: 60, y: 200, w: 80, h: 30, points: [0, 30, 60, 0, 80, 30] };
    expect(itemIn("shape", await bo.ask(about("shape", "update", id, redrawn)))).toMatchObject(redrawn);
    await bo.settled();
    const since = bo.messages.slice(from);
    expect(since.flatMap((m) => (m.type === "history.add" ? [m.entry.type] : []))).toEqual(["shape.edited"]);
    expect(since.some((m) => m.type === "threads.upsert")).toBe(false);
    // Moved whole, they go along.
    await bo.ask(about("shape", "update", id, { x: 160, y: 200 }));
    const moved = await bo.sees("threads.upsert", undefined, from);
    expect(moved.threads.find((t) => t.id === threadId)!.anchor.x).toBe(220);
  });

  it("keep their comments in place when an assistant redraws them, and take them along when it moves them", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const made = await bo.ask({ type: "shape.create", shapeType: "path", x: 100, y: 200, w: 40, h: 30, points: island, closed: true });
    const itemId = itemIn("shape", made).id;
    await pin(bo, itemId, { x: 100, y: 200 });
    await bo.settled();
    const from = bo.mark();
    await assistant.call("update_item", { canvasId, itemId, points: [60, 230, 120, 200, 140, 230] });
    await bo.settled();
    expect(lines(bo, from).map((l) => l.split(" ")[0])).toEqual(["shape.edited"]);
    expect(bo.messages.slice(from).filter((m) => m.type === "threads.upsert")).toEqual([]);
    await assistant.call("update_item", { canvasId, itemId, x: 160, y: 250 });
    expect((await bo.sees("threads.upsert", undefined, from)).threads.map((t) => [t.anchor.x, t.anchor.y])).toEqual([[210, 260]]);
    await assistant.leave();
  });

  it("stay freeform, and aren't added in part", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const items = [
      { kind: "shape", points: island },
      { kind: "shape", points: island, style: { shapeType: "rect" } },
    ];
    await expect(assistant.call("add_items", { canvasId, items })).rejects.toThrow("Item 2 of 2: Only a path has points.");
    expect(await opened(canvasId, "shape")).toEqual([]);
    const rect = await add(bo, "shape");
    expect(errorOf(await bo.ask(about("shape", "update", rect.id, { shapeType: "path" })))).toMatch(/can't become a path/);
  });
});

describe("shapes and frames", () => {
  it("become another type by a person or an assistant, with what they need to be seen, but not a frame", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const item = await add(bo, "shape");
    expect(itemIn("shape", await bo.ask(about("shape", "update", item.id, { shapeType: "ellipse", fill: "#FF0000", strokeWidth: 0 })))).toMatchObject({
      type: "ellipse",
      fill: "#ff0000",
      text: "Box",
    });
    await bo.settled();
    const from = bo.mark();
    await assistant.call("update_item", { canvasId, itemId: item.id, style: { shapeType: "line" } });
    // Without an outline, a line couldn't be seen.
    const line = itemIn("shape", await bo.sees("shape.upsert", undefined, from)) as unknown as { type: string; strokeWidth: number };
    expect(line.type).toBe("line");
    expect(line.strokeWidth).toBeGreaterThan(0);
    expect(errorOf(await bo.ask(about("shape", "update", item.id, { shapeType: "frame" })))).toMatch(/can't become a frame/);
    await expect(assistant.call("update_item", { canvasId, itemId: item.id, title: "Hi" })).rejects.toThrow("A shape has no title.");
    await assistant.call("undo_last_change", { canvasId });
    expect((await opened(canvasId, "shape"))[0]).toMatchObject({ type: "ellipse", fill: "#ff0000", w: item.w, h: item.h });
    await assistant.leave();
  });

  it.each([
    ["rightwards", { x: 100, y: 100, w: 200, h: 0 }],
    ["leftwards", { x: 300, y: 100, w: -200, h: 0 }],
    ["up and to the left", { x: 300, y: 300, w: -200, h: -200 }],
  ])("keep their comments where they are when a line drawn %s becomes a box, and back", async (_way, line) => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const made = itemIn("shape", await bo.ask({ type: "shape.create", shapeType: "line", ...line })) as unknown as Shape;
    const middle = { x: line.x + line.w / 2, y: line.y + line.h / 2 };
    const threadId = await pin(bo, made.id, { x: middle.x - 10, y: middle.y - 10 });
    const pinned = async () => {
      const visitor = await server.person("Visitor", canvasId);
      const { anchor } = (await visitor.sees("snapshot")).threads.find((t) => t.id === threadId)!;
      visitor.leave();
      return { x: anchor.x, y: anchor.y };
    };
    // As the app sends it, and its undo.
    const box = await bo.ask({ type: "shape.update", shapeId: made.id, shapeType: "rect", ...retypedFields(made, "rect") });
    expect(itemIn("shape", box).w).toBe(200);
    await bo.settled();
    expect(await pinned()).toEqual(middle);
    await bo.ask({ type: "shape.update", shapeId: made.id, shapeType: "line", ...line });
    await bo.settled();
    expect(await pinned()).toEqual(middle);
    // Only resized from its far corner, it leaves them too.
    await bo.ask({ type: "shape.update", shapeId: made.id, w: line.w * 2, h: line.h });
    await bo.settled();
    expect(await pinned()).toEqual(middle);
    await bo.ask({ type: "shape.update", shapeId: made.id, w: line.w, h: line.h });
    await bo.settled();
    // By an assistant, and undone.
    await assistant.call("update_item", { canvasId, itemId: made.id, style: { shapeType: "ellipse" } });
    await bo.settled();
    expect(await pinned()).toEqual(middle);
    await assistant.call("undo_last_change", { canvasId });
    await bo.settled();
    expect(await pinned()).toEqual(middle);
    // Moved as it becomes a box, it takes them along.
    const { x, y } = { x: line.x + 1000, y: line.y + 500 };
    await bo.ask({ type: "shape.update", shapeId: made.id, shapeType: "rect", ...retypedFields({ ...made, x, y }, "rect") });
    await bo.settled();
    expect(await pinned()).toEqual({ x: middle.x + 1000, y: middle.y + 500 });
    await assistant.leave();
  });

  it("lay out what a frame holds in one change, which undo puts back", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const frame = itemIn("shape", await bo.ask({ type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 900, h: 600 }));
    const note = async (x: number, y: number) => itemIn("note", await bo.ask({ type: "note.create", x, y, color: "yellow" }));
    const [one, two] = [await note(50, 60), await note(400, 300)];
    await eve.settled();
    const from = eve.mark();
    const layout = { direction: "row", gap: 10, padding: 20, align: "start", length: "fit", justify: "start", wrap: false } as const;
    const laid = await bo.ask({ type: "frame.layout", shapeId: frame.id, layout });
    expect(itemIn("shape", laid)).toMatchObject({ id: frame.id, layout });
    // Answered first, then laid out.
    await eve.sees("note.upsert", ({ note: n }) => n.id === two.id && n.x === 230, from);
    await eve.sees("shape.upsert", ({ shape }) => shape.w === 450, from);
    await eve.settled();
    const places = async () => (await opened(canvasId, "note")).map((n) => [n.id, n.x, n.y]);
    expect(await places()).toEqual([
      [one.id, 20, 20],
      [two.id, 230, 20],
    ]);
    const shrunk = (await opened(canvasId, "shape"))[0]!;
    expect(shrunk.w).toBe(450);
    expect(lines(eve, from)).toEqual(["shape.edited by Bo"]);

    const items = [one, two].map(({ id, x, y }) => ({ id, x, y }));
    await bo.ask({ type: "frame.layout", shapeId: frame.id, layout: null, w: 900, h: 600, items });
    expect(await places()).toEqual([
      [one.id, 50, 60],
      [two.id, 400, 300],
    ]);
    expect((await opened(canvasId, "shape"))[0]).toMatchObject({ layout: null, w: 900, h: 600 });
    await eve.settled();
    expect(lines(eve, from)).toEqual(["shape.edited by Bo"]); // a moment later, and its size isn't a line of its own

    const box = await add(bo, "shape");
    expect(errorOf(await bo.ask({ type: "frame.layout", shapeId: box.id, layout }))).toBe("Only a frame has a layout.");
    expect(errorOf(await bo.ask({ type: "frame.layout", shapeId: frame.id } as unknown as ClientMessage))).toBe("Say which layout, or none.");
    expect((await bo.ask({ type: "frame.layout", shapeId: frame.id, layout: null })).type).toBe("shape.upsert"); // already so
  });

  it("change part of a frame's layout for an assistant, and move what it holds with it", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const frame = itemIn("shape", await bo.ask({ type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 900, h: 600 }));
    const note = itemIn("note", await bo.ask({ type: "note.create", x: 50, y: 60, color: "yellow" }));
    await assistant.call("update_item", { canvasId, itemId: frame.id, layout: { direction: "column", gap: 10, padding: 20 } });
    await assistant.call("update_item", { canvasId, itemId: frame.id, layout: { padding: 40 } });
    expect((await opened(canvasId, "shape"))[0]).toMatchObject({ layout: { direction: "column", gap: 10, padding: 40 } });
    expect((await opened(canvasId, "note"))[0]).toMatchObject({ id: note.id, x: 40, y: 40 });
    await assistant.call("move_items", { canvasId, moves: [{ itemId: frame.id, x: 100, y: 100 }] });
    expect((await opened(canvasId, "note"))[0]).toMatchObject({ x: 140, y: 140 });
    await assistant.leave();
  });
});

describe("stretching, wrapping and a fixed length", () => {
  const shapesOn = async (canvasId: string) => new Map(((await opened(canvasId, "shape")) as unknown as Shape[]).map((x) => [x.text, x]));
  const boxesOn = async (canvasId: string) => Object.fromEntries([...(await shapesOn(canvasId))].map(([name, { x, y, w, h }]) => [name, [x, y, w, h]]));

  it("let an assistant build a page in one call, which follows its width, and is undone with it", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, assistant] = [await server.person("Bo", canvasId), await assistantThatEdits()];
    const card = (text: string) => ({ kind: "shape", frame: "cards", w: 200, h: 100, text });
    await assistant.call("add_items", {
      canvasId,
      items: [
        {
          kind: "shape",
          ref: "page",
          x: 0,
          y: 0,
          w: 720,
          text: "Page",
          style: { shapeType: "frame" },
          layout: { direction: "column", padding: 20, gap: 10, align: "stretch" },
        },
        { kind: "shape", ref: "top", frame: "page", text: "Top", style: { shapeType: "frame" }, layout: { direction: "row", padding: 10, justify: "between" } },
        { kind: "shape", frame: "top", w: 80, h: 30, text: "Logo" },
        { kind: "shape", frame: "top", w: 60, h: 30, text: "Sign in" },
        {
          kind: "shape",
          ref: "cards",
          frame: "page",
          text: "Cards",
          style: { shapeType: "frame" },
          layout: { direction: "row", padding: 10, gap: 10, wrap: true, justify: "stretch", align: "stretch" },
        },
        ...["A", "B", "C", "D"].map(card),
        { kind: "shape", frame: "page", w: 200, h: 40, text: "Footer" },
      ],
    });
    await bo.sees("items.added");
    const page = await boxesOn(canvasId);
    expect(page.Top).toEqual([20, 20, 680, 50]);
    expect(page["Sign in"]).toEqual([630, 30, 60, 30]);
    expect([page.A, page.C, page.D]).toEqual([
      [30, 90, 214, 100],
      [477, 90, 213, 100],
      [30, 200, 214, 100],
    ]);

    // A person makes the page narrower, and undoes it.
    const { id } = (await shapesOn(canvasId)).get("Page")!;
    // Everything in it moves one after another, which on a busy machine can pause for longer than settled() waits.
    const laidOut = { timeout: 5000, interval: 50 };
    await bo.ask(about("shape", "update", id, { w: 300 }));
    await expect.poll(async () => (await boxesOn(canvasId)).D, laidOut).toEqual([30, 420, 240, 100]);
    await expect.poll(async () => (await boxesOn(canvasId)).Footer, laidOut).toEqual([20, 540, 260, 40]);
    await bo.ask(about("shape", "update", id, { w: 720 }));
    await expect.poll(() => boxesOn(canvasId), laidOut).toEqual(page);

    // The assistant takes the layout away: each gets its own size back, and undoing that stretches them again.
    await assistant.call("update_item", { canvasId, itemId: id, layout: { align: "start" } });
    const loose = await boxesOn(canvasId);
    expect(loose.Footer![2]).toBe(200);
    expect([loose.Top, loose.A]).toEqual([page.Top, page.A]); // sections made in the page never had another
    await assistant.call("undo_last_change", { canvasId });
    expect(await boxesOn(canvasId)).toEqual(page);
    await assistant.leave();
  });

  it("give an item its own size back when it's dragged out, and put it back exactly", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const layout = { direction: "column", gap: 10, padding: 20, align: "stretch", length: "fit", justify: "start", wrap: false } as const;
    const make = async (text: string, extra: object) =>
      itemIn("shape", await bo.ask({ type: "shape.create", shapeType: "rect", x: 0, y: 0, w: 100, h: 50, text, ...extra }));
    const frame = await make("Page", { shapeType: "frame", w: 400, h: 300, layout });
    const a = await make("A", { x: 20, y: 20 });
    await make("B", { x: 20, y: 80, w: 80 });
    await bo.settled();
    const laid = await boxesOn(canvasId);
    expect([laid.A, laid.B]).toEqual([
      [20, 20, 360, 50],
      [20, 80, 360, 50],
    ]);
    await bo.ask(about("shape", "update", a.id, { x: 900, y: 0 }));
    await bo.settled();
    expect((await boxesOn(canvasId)).A).toEqual([900, 0, 100, 50]);
    await bo.ask(about("shape", "update", a.id, { x: 20, y: 20 }));
    await bo.settled();
    expect(await boxesOn(canvasId)).toEqual(laid);
    // Deleting only the frame leaves them as they were before it stretched them.
    await bo.ask(about("shape", "delete", frame.id));
    await bo.settled();
    expect((await boxesOn(canvasId)).B).toEqual([20, 80, 80, 50]);
    await bo.ask(about("shape", "restore", frame.id));
    await bo.settled();
    expect(await boxesOn(canvasId)).toEqual(laid);

    // A copy of the canvas knows their own sizes too.
    const copied = await bo.ask({ type: "canvas.copy", canvasId, name: "Copy" } as unknown as ClientMessage);
    if (copied.type !== "canvas.upsert") throw new Error(JSON.stringify(copied));
    const copy = await shapesOn(copied.canvas.id);
    expect(copy.get("Page")!.ownSizes).toEqual({ [copy.get("A")!.id]: { w: 100 }, [copy.get("B")!.id]: { w: 80 } });
  });
});

describe("the server", () => {
  it("moves, deletes and brings back a selection of every kind at once", async () => {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const answer = await bo.ask({ type: "items.create", items: names.map((k) => KINDS[k].create) });
    if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
    expect(answer.items.map((i) => i.kind)).toEqual(names);
    const itemIds = answer.items.map((i) => i.item.id);

    expect((await bo.ask({ type: "items.update", items: answer.items.map(({ item }) => ({ id: item.id, x: item.x + 7, y: item.y })) })).type).toBe("ok");
    for (const { kind, item } of answer.items) expect(itemIn(kind, await eve.sees(`${kind}.upsert`)).x).toBe(item.x + 7);
    expect((await bo.ask({ type: "items.delete", itemIds })).type).toBe("ok");
    for (const kind of names) await eve.sees(`${kind}.remove`);
    const from = eve.mark();
    expect((await bo.ask({ type: "items.restore", itemIds })).type).toBe("ok");
    for (const kind of names) await eve.sees(`${kind}.upsert`, undefined, from);
  });

  it("keeps changes to its own canvas, and refuses items of another", async () => {
    const [one, other] = [await server.canvas("Olga"), await server.canvas("Olga")];
    const [bo, eve] = [await server.person("Bo", one), await server.person("Eve", other)];
    const from = eve.mark();
    const image = await add(bo, "image");
    expect(errorOf(await eve.ask(about("image", "delete", image.id)))).toBe("That picture no longer exists.");
    expect(eve.messages.slice(from).filter((m) => m.type.startsWith("image."))).toEqual([]);
  });

  it("offers an assistant only what its token allows", async () => {
    const [reader, commenter, editor] = [await server.assistant(), await server.assistant(tokens.Cleo), await assistantThatEdits()];
    const [reads, comments, edits] = [await reader.tools(), await commenter.tools(), await editor.tools()];
    expect(reads).not.toContain("add_comment");
    expect(comments).toContain("add_comment");
    expect(comments).not.toContain("move_items");
    expect(edits).toContain("move_items");
    await expect(server.assistant("ccp_wrong")).rejects.toThrow();
    await Promise.all([reader.leave(), commenter.leave(), editor.leave()]);
  });

  it("won't let anyone type a signed-in person's name", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    bo.send({ type: "hello", author: EDITORS[0]!, canvasId });
    expect((await bo.sees("error")).message).toMatch(/signed-in account/);
  });

  it("answers what isn't a message it knows with an error, and carries on", async () => {
    const bo = await server.person("Bo", await server.canvas("Olga"));
    expect(errorOf(await bo.ask({ type: "nonsense" } as unknown as ClientMessage))).toBe("Unknown message type: nonsense");
    expect((await add(bo, "note")).id).toBeTruthy();
  });

  // Last: it restarts the server the others use.
  it("closes a connection that sends a message too big or not valid text, and carries on for everyone else", async () => {
    const bo = await server.person("Bo", await server.canvas("Olga"));
    const closedAfter = (send: (ws: WebSocket) => void) =>
      new Promise<number>((resolve, reject) => {
        const ws = new WebSocket(`${server.url.replace("http", "ws")}/ws`, { headers: { "x-forwarded-for": "10.9.0.1" } });
        ws.once("open", () => send(ws));
        ws.once("close", resolve);
        ws.once("error", reject);
      });
    expect(await closedAfter((ws) => ws.send("x".repeat(LIMITS.messageBytesMax + 1)))).toBe(1009);
    expect(await closedAfter((ws) => ws.send(Buffer.from([0xc3, 0x28]), { binary: false }))).toBe(1007);
    expect((await add(bo, "note")).id).toBeTruthy();
  });

  it("has everything after a restart: items, deleted ones, comments, locks and history", async () => {
    const canvasId = await server.canvas("Olga");
    let bo = await server.person("Bo", canvasId);
    const items = new Map<Kind, Placed>();
    for (const kind of names) items.set(kind, await add(bo, kind));
    const deleted = await add(bo, "image");
    await bo.ask(about("image", "delete", deleted.id));
    const threadId = await pin(bo, items.get("video")!.id, at);
    await bo.ask({ type: "items.flags", items: [{ id: items.get("video")!.id, locked: true }] });
    await bo.settled();

    await server.restart();
    bo = await server.person("Bo", canvasId);
    const snapshot = await bo.sees("snapshot");
    for (const kind of names) expect((snapshot as unknown as Record<string, Placed[]>)[`${kind}s`]).toEqual([items.get(kind)]);
    expect(snapshot.threads.map((t) => t.id)).toEqual([threadId]);
    expect(snapshot.canvas.lockedItems).toEqual([items.get("video")!.id]);
    expect((await bo.ask(about("image", "restore", deleted.id))).type).toBe("image.upsert");
    const history = await bo.ask({ type: "history.get" });
    expect(JSON.stringify(history)).toContain("image.deleted");
  }, 60_000);
});
