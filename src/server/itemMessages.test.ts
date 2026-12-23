import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { modelAsset } from "../shared/modelLibrary.js";
import { type ClientMessage, type FrameLayout, LIMITS, type NewItemMessage, type ServerMessage } from "../shared/protocol.js";
import { type Message, type Person, TestServer } from "./testkit.js";

/**
 * People's messages that touch several items at once (itemMessages.ts), over real connections to the
 * whole server: a selection, hiding and locking, the eraser, taking 3D models apart and frames' layouts.
 * What every kind of item has in common, one at a time, is tested in server.test.ts.
 */

let server: TestServer;
beforeAll(async () => {
  server = await TestServer.start();
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const typesSince = (person: Person, from: number) => person.messages.slice(from).map((m) => m.type);
/** The history's lines a person was sent since a mark(): "note.moved". */
const entries = (person: Person, from: number) => person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [m.entry] : []));
const lines = (person: Person, from: number) => entries(person, from).map((e) => e.type);

const note = (x: number, y = 0, text = `Note ${x}`): NewItemMessage => ({ type: "note.create", x, y, color: "yellow", text });
const box = (x: number, y = 0): NewItemMessage => ({ type: "shape.create", shapeType: "rect", x, y, w: 100, h: 80, text: "Box" });
const line = (y: number): NewItemMessage => ({ type: "stroke.create", points: [0, y, 400, y], color: "yellow", width: 10 });

/** Adds items in one message, and gives their ids in order. */
async function add(person: Person, ...items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
  return answer.items.map((i) => i.item.id);
}
const flag = (person: Person, flags: { locked?: boolean; hidden?: boolean }, ...ids: string[]) =>
  person.ask({ type: "items.flags", items: ids.map((id) => ({ id, ...flags })) });
/** What someone opening a canvas now is told. */
async function opened(canvasId: string): Promise<Message<"snapshot">> {
  const visitor = await server.person("Visitor", canvasId);
  const snapshot = await visitor.sees("snapshot");
  visitor.leave();
  return snapshot;
}
/** Where a canvas's notes and shapes are, by id. */
async function places(canvasId: string): Promise<Record<string, [number, number]>> {
  const { notes, shapes } = await opened(canvasId);
  return Object.fromEntries([...notes, ...shapes].map((i) => [i.id, [i.x, i.y]]));
}
async function together() {
  const canvasId = await server.canvas("Olga");
  const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
  return { canvasId, bo, eve };
}

describe("several items", () => {
  it("are added together or not at all, in one message and one line", async () => {
    const { canvasId, bo, eve } = await together();
    const from = eve.mark();
    const answer = await bo.ask({ type: "items.create", items: [note(1), box(2), note(3)] });
    if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
    const { requestId: _id, ...told } = answer;
    expect(await eve.sees("items.added", undefined, from)).toEqual(told);
    const layers = answer.items.map((i) => i.item.z);
    expect(layers).toEqual([layers[0], layers[0]! + 1, layers[0]! + 2]); // stacked in the order given
    const [single] = await add(bo, note(4)); // one in a batch is still answered as one
    await eve.settled();
    expect(typesSince(eve, from).filter((t) => /^(items|note|shape)\./.test(t))).toEqual(["items.added", "items.added"]);
    expect(entries(eve, from)).toMatchObject([
      { type: "items.added", by: "Bo", count: 3 },
      { type: "note.added", by: "Bo", noteId: single },
    ]);

    const bad = { ...note(6), color: "plaid" } as unknown as NewItemMessage;
    expect(errorOf(await bo.ask({ type: "items.create", items: [note(5), bad] }))).toMatch(/^Nothing was added\. Item 2 of 2: /);
    expect(errorOf(await bo.ask({ type: "items.create", items: [note(5), { type: "assistant.create" } as unknown as NewItemMessage] }))).toBe(
      "Nothing was added: item 2 isn't one that can be added.",
    );
    expect(errorOf(await bo.ask({ type: "items.create", items: [] }))).toBe("Give at least one item to add.");
    expect((await opened(canvasId)).notes).toHaveLength(3);
  });

  it("are moved and layered each by its kind's rules, those that can't be left out", async () => {
    const { canvasId, bo } = await together();
    const [one, two, locked, gone] = (await add(bo, note(0), box(0), note(0), note(0))) as [string, string, string, string];
    await flag(bo, { locked: true }, locked);
    await bo.ask({ type: "note.delete", noteId: gone });
    await bo.settled();
    const from = bo.mark();
    const update = (...items: object[]) => bo.ask({ type: "items.update", items } as unknown as ClientMessage);
    const to = { x: 50, y: 60 };
    expect((await update({ id: one, ...to }, { id: two, ...to }, { id: locked, ...to }, { id: gone, ...to }, { id: "nothing", ...to })).type).toBe("ok");
    await bo.settled();
    expect(lines(bo, from)).toEqual(["note.moved", "shape.moved"]);
    expect(await places(canvasId)).toEqual({ [one]: [50, 60], [two]: [50, 60], [locked]: [0, 0] });
    // A lock leaves its layer free.
    const z = Date.now() + 1000;
    await update({ id: locked, z });
    expect((await opened(canvasId)).notes.find((n) => n.id === locked)!.z).toBe(z);
    // When none can be, the first reason is given.
    expect(errorOf(await update({ id: locked, ...to }, { id: gone, ...to }))).toMatch(/^That item is locked/);
    expect(errorOf(await update({ id: gone, ...to }, { id: "nothing", ...to }))).toBe("Those items no longer exist.");
    expect(errorOf(await update({ id: one, x: 5 }))).toBe("Give an item's x and y together.");
  });

  it("move with their frame though they're locked, but not out of it", async () => {
    const { canvasId, bo } = await together();
    const [frame, inside] = (await add(bo, { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 600, h: 400 }, note(100, 100))) as [string, string];
    await flag(bo, { locked: true }, inside);
    const update = (...items: object[]) => bo.ask({ type: "items.update", items } as unknown as ClientMessage);
    await update({ id: frame, x: 1000, y: 0 }, { id: inside, x: 1100, y: 100 });
    expect(await places(canvasId)).toEqual({ [frame]: [1000, 0], [inside]: [1100, 100] });
    await update({ id: frame, x: 2000, y: 0 }, { id: inside, x: 1500, y: 100 }); // not where the frame takes it
    expect(await places(canvasId)).toEqual({ [frame]: [2000, 0], [inside]: [1100, 100] });
  });

  it("are deleted and brought back, those already so left out", async () => {
    const { canvasId, bo, eve } = await together();
    const [one, two, locked] = (await add(bo, note(1), box(2), note(3))) as [string, string, string];
    await flag(bo, { locked: true }, locked);
    await eve.settled();
    const from = eve.mark();
    const all = (type: "items.delete" | "items.restore", ...itemIds: string[]) => bo.ask({ type, itemIds });
    expect((await all("items.delete", one, two, locked, "nothing")).type).toBe("ok");
    expect(Object.keys(await places(canvasId))).toEqual([locked]);
    expect(errorOf(await all("items.delete", one, two))).toBe("Those items no longer exist.");
    expect(errorOf(await all("items.delete", locked))).toMatch(/^That item is locked/);
    expect((await all("items.restore", one, two, locked)).type).toBe("ok");
    expect((await all("items.restore", one, "nothing")).type).toBe("ok"); // already back
    await eve.settled();
    expect(lines(eve, from)).toEqual(["note.deleted", "shape.deleted", "note.restored", "shape.restored"]);
    expect(Object.keys(await places(canvasId)).sort()).toEqual([one, two, locked].sort());
  });

  it("are hidden and locked for everyone, one named in the history and several counted", async () => {
    const { canvasId, bo, eve } = await together();
    const olga = await server.person("Olga", canvasId);
    const [one, two] = (await add(bo, note(1, 0, "Buy milk"), box(2))) as [string, string];
    await eve.settled();
    const from = eve.mark();
    const hidden = await flag(bo, { hidden: true }, one, "nothing");
    if (hidden.type !== "canvas.upsert") throw new Error(JSON.stringify(hidden));
    expect(hidden.canvas).toMatchObject({ hiddenItems: [one], lockedItems: [] });
    expect((await eve.sees("canvas.upsert", undefined, from)).canvas).toEqual(hidden.canvas);
    expect((await flag(bo, { hidden: true }, one)).type).toBe("ok"); // already so
    await flag(bo, { hidden: false, locked: true }, one, two);
    await flag(bo, { locked: false }, two);
    await eve.settled();
    expect(typesSince(eve, from).filter((t) => t === "canvas.upsert")).toHaveLength(3);
    const said = entries(eve, from);
    expect(said.map((e) => [e.type, e.count, e.subject])).toEqual([
      ["items.hidden", 1, "Buy milk"],
      ["items.shown", 1, "Buy milk"],
      ["items.locked", 2, undefined],
      ["items.unlocked", 1, "Box"],
    ]);
    await server.restart();
    expect((await opened(canvasId)).canvas).toMatchObject({ hiddenItems: [], lockedItems: [one] });
    olga.leave();
  }, 60_000);

  it("can't be changed on a canvas someone else locked, nor from another", async () => {
    const { canvasId, bo } = await together();
    const [olga, elsewhere] = [await server.person("Olga", canvasId), await server.person("Bo", await server.canvas("Olga"))];
    const [one, frame, stroke] = (await add(bo, note(1), { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 600, h: 400 }, line(0))) as [
      string,
      string,
      string,
    ];
    const stool = await bo.ask({ type: "model.create", x: 0, y: 0, assetId: "bar-stool" });
    if (stool.type !== "model.upsert") throw new Error(JSON.stringify(stool));
    const parts = modelAsset("bar-stool")!.parts!.map((p) => ({ part: p.id, x: 0, y: 0, size: 200 }));
    const before = await opened(canvasId);
    const changes = [
      { type: "items.update", items: [{ id: one, x: 5, y: 5 }] },
      { type: "items.delete", itemIds: [one] },
      { type: "frame.layout", shapeId: frame, layout: null },
      { type: "model.extract", modelId: stool.model.id, parts },
    ] as ClientMessage[];
    for (const msg of changes) expect(errorOf(await elsewhere.ask(msg)), msg.type).toMatch(/no longer exist/);
    // These skip what isn't on the canvas.
    const skipping = [
      { type: "items.flags", items: [{ id: one, locked: true }] },
      { type: "stroke.erase", path: [200, -50, 200, 50], radius: 10 },
      { type: "strokes.swap", restore: [], remove: [stroke] },
      { type: "models.swap", restore: [], remove: [stool.model.id] },
    ] as ClientMessage[];
    for (const msg of skipping) expect((await elsewhere.ask(msg)).type, msg.type).toBe("ok");
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    for (const msg of [...changes, ...skipping, { type: "items.create", items: [note(1)] } as ClientMessage])
      expect(errorOf(await bo.ask(msg)), msg.type).toMatch(/^This canvas is locked/);
    expect({ ...(await opened(canvasId)), canvas: before.canvas }).toEqual(before);
  });
});

describe("the eraser", () => {
  const rub = (y: number): ClientMessage => ({ type: "stroke.erase", path: [200, y - 20, 200, y + 20], radius: 10 });

  it("leaves hidden lines whole, and is one line in the history for a while", async () => {
    const { canvasId, bo, eve } = await together();
    const [one, two, hidden] = (await add(bo, line(0), line(100), line(200))) as [string, string, string];
    await flag(bo, { hidden: true }, hidden);
    await eve.settled();
    const from = eve.mark();
    for (const y of [0, 100]) expect((await bo.ask(rub(y))).type).toBe("strokes.change");
    expect((await bo.ask(rub(200))).type).toBe("ok");
    expect((await bo.ask(rub(5000))).type).toBe("ok");
    expect((await bo.ask({ type: "stroke.erase", path: [1], radius: 10 })).type).toBe("error");
    await eve.settled();
    expect(entries(eve, from)).toMatchObject([{ type: "stroke.erased", by: "Bo", strokeId: one }]);
    const { strokes } = await opened(canvasId);
    expect(strokes.map((s) => s.id)).toContain(hidden);
    expect(strokes).toHaveLength(5);
    expect(strokes.map((s) => s.id)).not.toContain(two);
    // Erased lines are kept for undo, also over a restart.
    await server.restart();
    const again = await server.person("Bo", canvasId);
    const back = await again.ask({ type: "strokes.swap", restore: [one], remove: [] });
    expect(back).toMatchObject({ type: "strokes.change", strokes: [{ id: one }], removed: [] });
    const { strokes: now } = await opened(canvasId);
    expect(now).toHaveLength(6);
    await server.restart();
    expect((await opened(canvasId)).strokes).toEqual(now);
  }, 60_000);

  it("is refused when it would leave more lines than a canvas holds, and so is undoing it", async () => {
    const { canvasId, bo } = await together();
    const [one, spare] = (await add(bo, line(0), line(5000))) as [string, string];
    await bo.ask({ type: "stroke.delete", strokeId: spare });
    for (let left = LIMITS.strokesMax - 1; left > 0; left -= LIMITS.batchMax)
      await add(bo, ...Array.from({ length: Math.min(left, LIMITS.batchMax) }, () => line(1000)));
    expect(errorOf(await bo.ask(rub(0)))).toMatch(/^A canvas can hold at most .* highlighter strokes: erasing there would cut too many in two\.$/);
    expect(errorOf(await bo.ask({ type: "strokes.swap", restore: [spare], remove: [] }))).toBe(
      `A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes.`,
    );
    expect((await bo.ask({ type: "strokes.swap", restore: [spare], remove: [one] })).type).toBe("strokes.change"); // one for one
    const { strokes } = await opened(canvasId);
    expect(strokes).toHaveLength(LIMITS.strokesMax);
    expect(strokes.map((s) => s.id)).not.toContain(one);
  }, 60_000);

  it("is undone only for lines that can come back and aren't locked", async () => {
    const { bo } = await together();
    const [one, two] = (await add(bo, line(0), line(100))) as [string, string];
    const swap = (restore: string[], remove: string[]) => bo.ask({ type: "strokes.swap", restore, remove });
    expect(errorOf(await swap(["nothing"], []))).toBe("Those highlighter strokes were erased too long ago to bring back.");
    expect((await swap([one], [])).type).toBe("ok"); // already there
    await flag(bo, { locked: true }, one);
    expect(errorOf(await swap([], [one, two]))).toMatch(/^Some of those items are locked/);
    expect(errorOf(await swap("all" as unknown as string[], []))).toBe("Invalid list of strokes.");
    await bo.settled();
    const from = bo.mark();
    await swap([], [two]);
    await swap([two, "nothing"], []);
    await bo.settled();
    expect(entries(bo, from)).toMatchObject([
      { type: "stroke.erased", strokeId: two },
      { type: "stroke.restored", strokeId: two },
    ]);
  });
});

describe("taking a 3D model apart", () => {
  const stool = async (person: Person) => {
    const answer = await person.ask({ type: "model.create", x: 0, y: 0, assetId: "bar-stool" });
    if (answer.type !== "model.upsert") throw new Error(JSON.stringify(answer));
    return answer.model.id;
  };
  const whole = modelAsset("bar-stool")!.parts!;
  const extract = async (person: Person, modelId: string, parts: object[]) => {
    const answer = await person.ask({ type: "model.extract", modelId, parts } as ClientMessage);
    if (answer.type !== "models.change") throw new Error(JSON.stringify(answer));
    return answer;
  };
  const inParts = (person: Person, id: string) =>
    extract(
      person,
      id,
      whole.map((p) => ({ part: p.id, x: 0, y: 0, size: 200 })),
    );

  it("goes on to the pieces of a part, and is undone and redone with a line that says which", async () => {
    const { canvasId, bo, eve } = await together();
    const id = await stool(bo);
    const [over] = await add(bo, note(1));
    await eve.settled();
    const from = eve.mark();
    const apart = await inParts(bo, id);
    const { requestId: _id, ...told } = apart;
    expect(await eve.sees("models.change", undefined, from)).toEqual(told);
    const { notes } = await opened(canvasId);
    expect(Math.min(...apart.models.map((m) => m.z))).toBeGreaterThan(notes.find((n) => n.id === over)!.z); // on top
    const legs = apart.models.find((m) => m.part === "legs")!;
    const pieces = await extract(
      bo,
      legs.id,
      Array.from({ length: whole.find((p) => p.id === "legs")!.pieces }, (_, piece) => ({ part: "legs", piece, x: piece * 100, y: 0, size: 100 })),
    );
    const swap = (restore: string[], remove: string[]) => bo.ask({ type: "models.swap", restore, remove });
    const [partIds, pieceIds] = [apart.models.map((m) => m.id), pieces.models.map((m) => m.id)];
    await swap([legs.id], pieceIds); // undone
    await swap(pieceIds, [legs.id]); // redone
    await swap([legs.id], pieceIds);
    await swap([id], partIds);
    await swap(partIds, [id]);
    await swap([], [partIds[0]!]); // one alone
    await swap([partIds[0]!], []);
    await eve.settled();
    expect(entries(eve, from).map((e) => [e.type, e.modelId, e.subject])).toEqual([
      ["model.extracted", id, "Bar stool"],
      ["model.extracted", legs.id, "Bar stool legs"],
      ["model.restored", legs.id, "Bar stool legs"],
      ["model.extracted", legs.id, "Bar stool legs"],
      ["model.restored", legs.id, "Bar stool legs"],
      ["model.restored", id, "Bar stool"],
      ["model.extracted", id, "Bar stool"],
      ["model.deleted", partIds[0], expect.stringMatching(/^Bar stool /)],
      ["model.restored", partIds[0], expect.stringMatching(/^Bar stool /)],
    ]);
    await server.restart();
    expect((await opened(canvasId)).models.map((m) => m.id).sort()).toEqual([...partIds].sort());
  }, 60_000);

  it("is refused for a locked one, one that's gone, and where there's no room", async () => {
    const { canvasId, bo } = await together();
    const id = await stool(bo);
    const parts = whole.map((p) => ({ part: p.id, x: 0, y: 0, size: 200 }));
    const swap = (restore: string[], remove: string[]) => bo.ask({ type: "models.swap", restore, remove });
    await flag(bo, { locked: true }, id);
    expect(errorOf(await bo.ask({ type: "model.extract", modelId: id, parts }))).toMatch(/^That item is locked/);
    expect(errorOf(await swap([], [id]))).toMatch(/^That item is locked/);
    await flag(bo, { locked: false }, id);
    expect(errorOf(await swap(["nothing"], []))).toBe("Those models were deleted too long ago to bring back.");
    expect((await swap([id], [])).type).toBe("ok");
    expect(errorOf(await swap("all" as unknown as string[], []))).toBe("Invalid list of models.");

    const cube: NewItemMessage = { type: "model.create", x: 0, y: 0, assetId: "cube" };
    const [spare] = (await add(bo, cube)) as [string];
    await bo.ask({ type: "model.delete", modelId: spare });
    await add(bo, ...Array.from({ length: LIMITS.modelsMax - 1 }, () => cube));
    expect(errorOf(await bo.ask({ type: "model.extract", modelId: id, parts }))).toBe(
      `A canvas can hold at most ${LIMITS.modelsMax} 3D models: there's no room for this one's parts.`,
    );
    expect(errorOf(await swap([spare], []))).toBe(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
    expect((await swap([spare], [id])).type).toBe("models.change");
    expect((await opened(canvasId)).models).toHaveLength(LIMITS.modelsMax);
  });
});

describe("undoing a frame's layout", () => {
  it("puts back only what's in that frame, and is refused while the frame is locked", async () => {
    const { canvasId, bo } = await together();
    const [frame, inside, outside] = (await add(
      bo,
      { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 600, h: 400 },
      note(100, 100),
      note(5000, 5000),
    )) as [string, string, string];
    const layout = { direction: "row", gap: 10, padding: 20, align: "start", length: "fit", justify: "start", wrap: false } as FrameLayout;
    await bo.ask({ type: "frame.layout", shapeId: frame, layout });
    await bo.settled();
    expect((await places(canvasId))[inside]).toEqual([20, 20]);
    await flag(bo, { locked: true }, frame);
    const undo = {
      type: "frame.layout",
      shapeId: frame,
      layout: null,
      w: 600,
      h: 400,
      items: [
        { id: inside, x: 100, y: 100 },
        { id: outside, x: 1, y: 1 },
      ],
    } as ClientMessage;
    expect(errorOf(await bo.ask(undo))).toMatch(/^That item is locked/);
    await flag(bo, { locked: false }, frame);
    await bo.settled();
    const from = bo.mark();
    expect((await bo.ask(undo)).type).toBe("shape.upsert");
    await bo.settled();
    expect(await places(canvasId)).toEqual({ [frame]: [0, 0], [inside]: [100, 100], [outside]: [5000, 5000] });
    expect(lines(bo, from)).not.toContain("shape.resized");
    expect(errorOf(await bo.ask({ ...undo, items: "all" } as unknown as ClientMessage))).toBe("Choose at least one item.");
    expect(errorOf(await bo.ask({ type: "frame.layout", shapeId: (await add(bo, box(0)))[0]!, layout: null }))).toBe("Only a frame has a layout.");
  });
});

describe("rows and columns, when changes overlap", () => {
  it("end up laid out, whoever changes what meanwhile", async () => {
    const { canvasId, bo, eve } = await together();
    const column: FrameLayout = { direction: "column", gap: 10, padding: 20, align: "start", length: "fit", justify: "start", wrap: false };
    const frame = (y: number, h: number): NewItemMessage => ({ type: "shape.create", shapeType: "frame", x: 0, y, w: 300, h, text: "", layout: column });
    // A column of three columns, each with two boxes: a box that grows moves everything under it, in its own and in the ones after.
    const inner = [0, 1, 2].flatMap((i) => [{ ...frame(20 + i * 300, 280), x: 20, w: 200 }, box(40, 40 + i * 300), box(40, 160 + i * 300)]);
    const ids = await add(bo, frame(0, 1000), ...(inner as NewItemMessage[]));
    await bo.settled();
    const asked: Promise<ServerMessage>[] = [];
    for (let n = 1; n <= 30; n++) {
      asked.push(bo.ask({ type: "shape.update", shapeId: ids[2]!, h: 80 + ((n * 37) % 90) }));
      asked.push(eve.ask({ type: "shape.update", shapeId: ids[5]!, h: 80 + ((n * 53) % 90) }));
    }
    expect((await Promise.all(asked)).filter((m) => m.type === "error")).toEqual([]);
    await Promise.all([bo.settled(), eve.settled()]);
    const shapes = new Map((await opened(canvasId)).shapes.map((s) => [s.id, s]));
    const at = (i: number) => shapes.get(ids[i]!)!;
    for (const f of [1, 4, 7]) {
      expect([at(f + 1).y - at(f).y, at(f + 2).y - at(f + 1).y - at(f + 1).h, at(f).y + at(f).h - at(f + 2).y - at(f + 2).h]).toEqual([20, 10, 20]);
    }
    expect([at(4).y - at(1).y - at(1).h, at(7).y - at(4).y - at(4).h]).toEqual([10, 10]);
  });
});
