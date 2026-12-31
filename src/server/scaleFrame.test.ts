import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AddedItem, NewItemMessage, ScaledItem, ServerMessage, Shape } from "../shared/protocol.js";
import { scaledFrame } from "../shared/scaleFrame.js";
import { linkedParts } from "../shared/components.js";
import { type Person, TestServer } from "./testkit.js";

/** Resizing a frame with what's in it (`frame.scale`), over real connections to the whole server. */

let server: TestServer;
beforeAll(async () => {
  server = await TestServer.start();
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const at = (shapeType: string, x: number, y: number, w: number, h: number, more: object = {}) =>
  ({ type: "shape.create", shapeType, x, y, w, h, ...more }) as NewItemMessage;
async function add(person: Person, ...items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(errorOf(answer));
  return answer.items.map((i) => i.item.id);
}
async function itemsOn(canvasId: string): Promise<AddedItem[]> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const { shapes, notes } = await visitor.sees("snapshot");
  visitor.leave();
  return [...shapes.map((item) => ({ kind: "shape" as const, item })), ...notes.map((item) => ({ kind: "note" as const, item }))];
}
const places = (items: AddedItem[]) =>
  Object.fromEntries(
    items.map(({ kind, item }) => [
      item.id,
      kind === "shape" ? [item.x, item.y, item.w, item.h, item.strokeWidth, item.fontSize, item.layout] : [item.x, item.y],
    ]),
  );
/** What a person's browser sends for a frame `by` times as large, where it is. */
const scaled = (items: AddedItem[], id: string, inside: string[], by: number): ScaledItem[] => {
  const frame = items.find((i) => i.item.id === id)!.item as Shape;
  const links = linkedParts(items.flatMap((i) => (i.kind === "shape" ? [i.item] : [])));
  return scaledFrame(
    frame,
    items.filter((i) => inside.includes(i.item.id)),
    links,
    by,
    frame.x,
    frame.y,
  );
};

describe("a frame resized with what's in it", () => {
  it("changes everything at once with one line in the history, and goes back exactly", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [id, ...inside] = (await add(
      bo,
      at("frame", 0, 0, 300, 200, { text: "Card", scales: true }),
      at("rect", 20, 20, 33, 15, { text: "Hi", fontSize: 13 }),
      {
        type: "note.create",
        x: 50,
        y: 0,
        color: "yellow",
        text: "Note",
      } as NewItemMessage,
    )) as [string, ...string[]];
    const [outside] = await add(bo, at("rect", 500, 0, 50, 50));
    await bo.settled();
    const before = await itemsOn(canvasId);
    const from = bo.mark();
    expect((await bo.ask({ type: "frame.scale", shapeId: id, items: scaled(before, id, inside, 1.37) })).type).toBe("shape.upsert");
    const after = places(await itemsOn(canvasId));
    expect(after[id]!.slice(0, 4)).toEqual([0, 0, 411, 274]);
    expect(after[inside[0]!]!.slice(0, 6)).toEqual([27.4, 27.4, 45.2, 20.6, 2.7, 17.8]);
    expect(after[inside[1]!]).toEqual([105.5, 37]);
    await bo.settled();
    expect(bo.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [[m.entry.type, m.entry.subject]] : []))).toEqual([["shape.resized", "Card"]]);

    // Back, as Undo sends it. Another item, or one that isn't in the frame any more, is left alone.
    const back = before.map(({ kind, item }) => ({
      id: item.id,
      x: item.x,
      y: item.y,
      ...(kind === "shape" && { w: item.w, h: item.h, strokeWidth: item.strokeWidth, fontSize: item.fontSize }),
    }));
    await bo.ask({ type: "shape.update", shapeId: outside!, x: 600, y: 10 });
    await bo.ask({ type: "frame.scale", shapeId: id, items: back });
    expect(places(await itemsOn(canvasId))).toEqual({ ...places(before), [outside!]: [600, 10, ...places(before)[outside!]!.slice(2)] });
  });

  it("changes nothing when something in it is locked, or breaks a rule", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [id, one, two] = (await add(bo, at("frame", 0, 0, 300, 200), at("rect", 20, 20, 30, 30), at("rect", 80, 20, 30, 30))) as [string, string, string];
    const before = await itemsOn(canvasId);
    const items = scaled(before, id, [one, two], 2);
    await bo.ask({ type: "items.flags", items: [{ id: two, locked: true }] });
    expect(errorOf(await bo.ask({ type: "frame.scale", shapeId: id, items }))).toContain("locked");
    await bo.ask({ type: "items.flags", items: [{ id: two, locked: false }] });
    const bad = (more: object) => items.map((i) => (i.id === two ? { ...i, ...more } : i));
    expect(errorOf(await bo.ask({ type: "frame.scale", shapeId: id, items: bad({ w: 0 }) }))).toContain("width");
    expect(errorOf(await bo.ask({ type: "frame.scale", shapeId: id, items: items.slice(1) }))).toContain("own new size");
    expect(errorOf(await bo.ask({ type: "frame.scale", shapeId: one, items }))).toContain("Only a frame");
    expect(errorOf(await bo.ask({ type: "frame.scale", shapeId: id, items: [] }))).toContain("at least one");
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: one, scales: true }))).toContain("Only a frame");
    expect(places(await itemsOn(canvasId))).toEqual(places(before));
  });

  it("keeps rows as they were, with what they stretch, and gives that its size back as many times larger", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const layout = { direction: "row", gap: 10, padding: 10, align: "stretch", length: "fit", justify: "start", wrap: false };
    const [id, row, a, b] = (await add(
      bo,
      at("frame", 0, 0, 400, 300),
      at("frame", 20, 20, 200, 100, { layout }),
      at("rect", 30, 30, 50, 40),
      at("rect", 90, 30, 50, 80),
    )) as [string, string, string, string];
    const before = await itemsOn(canvasId);
    await bo.ask({ type: "frame.scale", shapeId: id, items: scaled(before, id, [row, a, b], 2) });
    const after = places(await itemsOn(canvasId));
    const twice = (list: unknown[]) => list.slice(0, 4).map((n) => (n as number) * 2);
    for (const each of [row, a, b]) expect(after[each]!.slice(0, 4)).toEqual(twice(places(before)[each]!));
    expect(after[row]![6]).toMatchObject({ gap: 20, padding: 20 });
    await bo.ask({ type: "frame.layout", shapeId: row, layout: null });
    expect(places(await itemsOn(canvasId))[a]![3]).toBe(80); // 40 before it was stretched
  });

  it("keeps what's in it where another frame lies too, and the other keeps its own", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    // The logo's part and note come to lie in the card, and the card's part in the logo.
    const [card, title] = (await add(bo, at("frame", 0, 210, 240, 250, { text: "Card" }), at("rect", 20, 220, 30, 20))) as [string, string];
    const [logo, ray] = (await add(
      bo,
      at("frame", 0, 0, 200, 200, { text: "Logo", scales: true }),
      at("path", 40, 150, 20, 10, { points: [0, 0, 20, 10], closed: false }),
    )) as [string, string];
    const [note] = await add(bo, { type: "note.create", x: -5, y: 0, color: "yellow", text: "Note" } as NewItemMessage);
    const before = await itemsOn(canvasId);
    await bo.ask({ type: "frame.scale", shapeId: logo, items: scaled(before, logo, [ray, note!], 1.9) });
    const then = places(await itemsOn(canvasId));
    expect(then[ray]!.slice(0, 2)).toEqual([76, 285]);
    // Moved, each takes only its own.
    const ada = await server.assistant((await server.tokens({ Ada: "edit" })).Ada!);
    await ada.call("move_items", { canvasId, moves: [{ itemId: card, x: 1000, y: 210 }] });
    const now = places(await itemsOn(canvasId));
    expect([now[title]![0], now[ray]![0], now[note!]![0]]).toEqual([1020, 76, then[note!]![0]]);
  });

  it("moves a linked copy in it whole, and a component in it takes its copies along", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [card, title] = (await add(bo, at("frame", 0, 600, 100, 60, { text: "Card", scales: true }), at("rect", 10, 610, 30, 20))) as [string, string];
    await bo.ask({ type: "component.make", shapeId: card });
    const [id] = (await add(bo, at("frame", 0, 0, 400, 300))) as [string];
    const made = await bo.ask({ type: "component.copy", copies: [{ shapeId: card, x: 100, y: 100 }] });
    if (made.type !== "items.added") throw new Error(errorOf(made));
    const [copy, part] = made.items.map((i) => i.item.id) as [string, string];
    // For when it's detached.
    expect((await itemsOn(canvasId)).find((i) => i.item.id === copy)!.item).toMatchObject({ scales: true });
    await bo.ask({ type: "shape.update", shapeId: card, scales: false });
    expect((await itemsOn(canvasId)).find((i) => i.item.id === copy)!.item).toMatchObject({ scales: false });
    const sent = scaled(await itemsOn(canvasId), id, [copy, part], 2);
    expect((await bo.ask({ type: "frame.scale", shapeId: id, items: sent })).type).toBe("shape.upsert");
    let now = places(await itemsOn(canvasId));
    expect([now[copy]!.slice(0, 4), now[part]!.slice(0, 4)]).toEqual([
      [250, 230, 100, 60],
      [260, 240, 30, 20],
    ]);
    await bo.ask({ type: "frame.scale", shapeId: card, items: scaled(await itemsOn(canvasId), card, [title], 1.5) });
    now = places(await itemsOn(canvasId));
    expect([now[copy]!.slice(0, 4), now[part]!.slice(0, 4)]).toEqual([
      [250, 230, 150, 90],
      [265, 245, 45, 30],
    ]);
  });
});
