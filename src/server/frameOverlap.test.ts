import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { framesOf } from "../shared/frames.js";
import type { ItemPlacementChange, NewItemMessage, Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** Frames that overlap, over real connections to the whole server: what's in each stays in it (shared/autoLayout.ts). */

let server: TestServer;
let token: string;
beforeAll(async () => {
  server = await TestServer.start();
  token = (await server.tokens({ Ada: "edit" })).Ada!;
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const column = { direction: "column", gap: 10, padding: 20, align: "start", length: "fit", justify: "start", wrap: false } as const;
const shape = (shapeType: Shape["type"], text: string, x: number, y: number, w: number, h: number, more: object = {}): NewItemMessage => ({
  type: "shape.create",
  shapeType,
  text,
  x,
  y,
  w,
  h,
  ...more,
});
/** A page with a card with words and a button in it, its items' texts after `p`. P is the wider, so by places alone Q would take its card. */
const page = (p: string, x: number, layout: object | null): NewItemMessage[] => [
  shape("frame", p, x, 0, p === "P" ? 600 : 400, 300, { layout }),
  shape("frame", `${p} card`, x + 20, 20, 200, 120, { layout }),
  shape("text", `${p} words`, x + 40, 40, 120, 30),
  shape("rect", `${p} button`, x + 40, 80, 100, 40),
];
const names = (p: string) => [p, `${p} card`, `${p} words`, `${p} button`];

async function shapesOn(canvasId: string): Promise<Shape[]> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const { shapes } = await visitor.sees("snapshot");
  visitor.leave();
  return shapes;
}
const boxes = (shapes: readonly Shape[]) => shapes.map((s) => ({ ...s, frame: s.type === "frame", own: s.ownSizes }));
/** Each item's frame, by their texts. */
const inside = (shapes: readonly Shape[]) => {
  const text = new Map(shapes.map((s) => [s.id, s.text]));
  return Object.fromEntries([...framesOf(boxes(shapes))].map(([id, f]) => [text.get(id), text.get(f)]));
};
const places = (shapes: readonly Shape[]) => Object.fromEntries(shapes.map(({ text, x, y, w, h }) => [text, [x, y, w, h]]));
const theirs = (p: string) => ({ [`${p} card`]: p, [`${p} words`]: `${p} card`, [`${p} button`]: `${p} card` });
/** What the app sends when a page is dragged: all that's in it moves along. */
const moved = (shapes: readonly Shape[], p: string, dx: number, dy: number): ItemPlacementChange[] =>
  shapes.filter((s) => names(p).includes(s.text)).map((s) => ({ id: s.id, x: s.x + dx, y: s.y + dy }));

async function two(layout: object | null, x = 1000) {
  const canvasId = await server.canvas("Olga");
  const bo = await server.person("Bo", canvasId);
  await bo.ask({ type: "items.create", items: [...page("P", 0, layout), ...page("Q", x, layout)] });
  return { canvasId, bo, start: await shapesOn(canvasId) };
}
const move = (person: Person, items: ItemPlacementChange[]) => person.ask({ type: "items.update", items });

describe.each([
  ["in columns", column],
  ["without a layout", null],
])("a page dragged over another, %s", (_, layout) => {
  it("keeps what's in it, as the other does, also after a restart, and is as it was when that's undone", async () => {
    const { canvasId, bo, start } = await two(layout);
    await move(bo, moved(start, "P", 1110, 15));
    const over = await shapesOn(canvasId);
    expect(inside(over)).toEqual({ ...theirs("P"), ...theirs("Q") });
    expect(places(over)).toEqual(places(start.map((s) => (names("P").includes(s.text) ? { ...s, x: s.x + 1110, y: s.y + 15 } : s))));

    await server.restart();
    const eve = await server.person("Eve", canvasId);
    await eve.ask({ type: "note.create", x: -900, y: 0, color: "yellow", text: "Something else" });
    expect(places(await shapesOn(canvasId))).toEqual(places(over));
    await move(eve, moved(over, "P", -1110, -15));
    const back = await shapesOn(canvasId);
    expect(places(back)).toEqual(places(start));
    expect(back.map((s) => s.ownSizes)).toEqual(start.map((s) => s.ownSizes)); // nothing left to note
  });

  it("stays so in a copy of the canvas, and in its file", async () => {
    const { canvasId, bo, start } = await two(layout);
    await move(bo, moved(start, "P", 1110, 15));
    const over = await shapesOn(canvasId);
    const copy = await bo.ask({ type: "canvas.copy", canvasId });
    if (copy.type !== "canvas.upsert") throw new Error(JSON.stringify(copy));
    expect(inside(await shapesOn(copy.canvas.id))).toEqual(inside(over));
    const file = (await (await fetch(`${server.url}/api/canvases/${canvasId}/file`)).json()) as { version: number };
    expect(file.version).toBe(1); // the app before this can open it too
    const { files: _files, ...document } = file as typeof file & { files: object };
    const sent = await fetch(`${server.url}/api/canvas-files`, { method: "POST", body: JSON.stringify(document), headers: { origin: server.url } });
    const { openId } = (await sent.json()) as { openId: string };
    const opened = await bo.ask({ type: "canvas.open", openId });
    if (opened.type !== "canvas.upsert") throw new Error(JSON.stringify(opened));
    expect(inside(await shapesOn(opened.canvas.id))).toEqual(inside(over));
  });

  it("is the same when an assistant does it, and undoes it", async () => {
    const { canvasId, start } = await two(layout);
    const ada = await server.assistant(token);
    await ada.call("move_items", { canvasId, moves: [{ itemId: start.find((s) => s.text === "P")!.id, x: 1110, y: 15 }] });
    expect(inside(await shapesOn(canvasId))).toEqual({ ...theirs("P"), ...theirs("Q") });
    await ada.call("undo_last_change", { canvasId });
    expect(places(await shapesOn(canvasId))).toEqual(places(start));
  });
});

describe("a page that grows for something", () => {
  it("doesn't take what's in the page beside it, and gets its own width back on Undo", async () => {
    const { canvasId, bo, start } = await two(column, 620);
    const id = (text: string) => start.find((s) => s.text === text)!.id;
    await bo.ask({ type: "shape.update", shapeId: id("P words"), w: 700 });
    const grown = await shapesOn(canvasId);
    expect(places(grown).P![2]).toBe(780);
    expect(inside(grown)).toEqual({ ...theirs("P"), ...theirs("Q") });
    await bo.ask({ type: "note.create", x: -900, y: 0, color: "yellow", text: "Something else" });
    expect(places(await shapesOn(canvasId))).toEqual(places(grown));
    await bo.ask({ type: "shape.update", shapeId: id("P words"), w: 120 });
    expect(places(await shapesOn(canvasId))).toEqual(places(start));
  });
});
