import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { componentsOn, withLinks } from "../shared/components.js";
import { LAYOUT_DEFAULTS } from "../shared/autoLayout.js";
import { type AddedItem, type FrameLayout, LIMITS, type NewItemMessage, NOTE_SIZE, type ServerMessage, type Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** Components and their linked copies (componentMessages.ts, followOriginals() in index.ts), over real connections to the whole server. */

let server: TestServer;
let token: string;
beforeAll(async () => {
  server = await TestServer.start();
  token = (await server.tokens({ Ada: "edit" })).Ada!;
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const lines = (person: Person, from: number) => person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [m.entry.type] : []));
const rect = (x: number, y: number, text = "", more: object = {}): NewItemMessage => ({
  type: "shape.create",
  shapeType: "rect",
  x,
  y,
  w: 100,
  h: 40,
  text,
  ...more,
});
const frame = (x: number, y: number, more: object = {}): NewItemMessage => ({
  type: "shape.create",
  shapeType: "frame",
  x,
  y,
  w: 300,
  h: 200,
  text: "Card",
  ...more,
});
const column: FrameLayout = { ...LAYOUT_DEFAULTS, direction: "column" };

async function add(person: Person, ...items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
  return answer.items.map((i) => i.item.id);
}
/** What's on a canvas once all is done (a change is answered before copies follow it), as someone opening it then is told. */
async function shapesOn(canvasId: string): Promise<Map<string, Shape>> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const { shapes } = await visitor.sees("snapshot");
  visitor.leave();
  return new Map(shapes.map((s) => [s.id, s]));
}
/** Adds linked copies at these places, and gives their frames' ids. */
async function copy(person: Person, shapeId: string, ...places: [number, number][]): Promise<string[]> {
  const answer = await person.ask({ type: "component.copy", copies: places.map(([x, y]) => ({ shapeId, x, y })) });
  if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
  return answer.items.flatMap(({ item }) => ("copyOf" in item && item.copyOf ? [item.id] : []));
}
/** Two people, a component with a title and a body, and a linked copy of it at (1000, 0). */
async function card() {
  const canvasId = await server.canvas("Olga");
  const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
  const [of, title, body] = (await add(bo, frame(0, 0), rect(20, 20, "Title"), rect(20, 80, "Body"))) as [string, string, string];
  await bo.ask({ type: "component.make", shapeId: of });
  const [first] = (await copy(bo, of, [1000, 0])) as [string];
  await eve.settled();
  /** The copy's item that stands for one of the component's. */
  const part = async (id: string, copyId = first) => {
    const shapes = await shapesOn(canvasId);
    return shapes.get(shapes.get(copyId)?.parts?.[id]?.id ?? "");
  };
  return { canvasId, bo, eve, of, title, body, copy: first, part };
}
/** Every item on a canvas once all is done, by id. */
async function itemsOn(canvasId: string): Promise<Map<string, AddedItem>> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const s = await visitor.sees("snapshot");
  visitor.leave();
  const all = [
    ...s.notes.map((item) => ({ kind: "note" as const, item })),
    ...s.checklists.map((item) => ({ kind: "checklist" as const, item })),
    ...s.diagrams.map((item) => ({ kind: "diagram" as const, item })),
    ...s.shapes.map((item) => ({ kind: "shape" as const, item })),
    ...s.images.map((item) => ({ kind: "image" as const, item })),
    ...s.videos.map((item) => ({ kind: "video" as const, item })),
    ...s.widgets.map((item) => ({ kind: "widget" as const, item })),
    ...s.models.map((item) => ({ kind: "model" as const, item })),
    ...s.strokes.map((item) => ({ kind: "stroke" as const, item })),
  ];
  return new Map(all.map((f) => [f.item.id, f]));
}
/** What a copy's item has that isn't the component's to say, or is checked by its place. */
const NOT_ITS_LOOK = "id canvasId createdBy createdAt updatedBy updatedAt z x y locked hidden component copyOf parts ownSizes likes".split(" ");
/** Checks that every linked copy on a canvas is like its component, apart from what's its own, and gives how many there are. */
async function expectInStep(canvasId: string): Promise<number> {
  const items = await itemsOn(canvasId);
  const shapes = [...items.values()].flatMap((f) => (f.kind === "shape" ? [f.item] : []));
  const boxes = [...items.values()].map(({ kind, item }) => {
    const { w, h } = { w: NOTE_SIZE, h: NOTE_SIZE, ...item };
    return { id: item.id, x: item.x, y: item.y, w, h: kind === "checklist" ? 100 : h, frame: kind === "shape" && item.type === "frame" };
  });
  const { contents, loops } = componentsOn(withLinks(boxes, shapes), items);
  expect(loops).toBe(false);
  const look = ({ kind, item }: AddedItem, corner: Shape, own: readonly string[], wide: boolean) => [
    kind,
    ...(wide ? [] : [Math.round((item.x - corner.x) * 10), Math.round((item.y - corner.y) * 10)]),
    Object.fromEntries(Object.entries(item).filter(([key]) => !NOT_ITS_LOOK.includes(key) && !own.includes(key) && !(wide && (key === "w" || key === "h")))),
  ];
  let count = 0;
  for (const copyFrame of shapes) {
    const of = copyFrame.copyOf === null ? undefined : shapes.find((s) => s.id === copyFrame.copyOf);
    if (!of?.component) continue;
    count++;
    const all: AddedItem[] = [{ kind: "shape", item: of }, ...contents.get(of.id)!.inside];
    const parts = all.map((f) => copyFrame.parts![f.item.id]!);
    const wide = parts[0]!.w !== undefined;
    expect(parts.map((p) => look(items.get(p.id)!, copyFrame, p.own, wide))).toEqual(all.map((f, i) => look(f, of, parts[i]!.own, wide)));
    const others = Object.entries(copyFrame.parts!).filter(([id]) => !all.some((f) => f.item.id === id));
    expect(others.filter(([, { id }]) => items.has(id))).toEqual([]);
  }
  return count;
}

describe("linked copies", () => {
  it("are made of a component, and follow it in one message without lines in the history", async () => {
    const { canvasId, bo, eve, title, copy: id, part, of } = await card();
    expect(lines(eve, 0)).toEqual(["items.added", "component.made", "component.copied"]);
    expect(await part(title)).toMatchObject({ x: 1020, y: 20, text: "Title", createdBy: "Bo" });

    const from = eve.mark();
    await bo.ask({ type: "shape.update", shapeId: title, text: "New", w: 150 });
    const change = await eve.sees("items.change", undefined, from);
    expect(change).toMatchObject({ by: "Bo", removed: [], items: [{ kind: "shape", item: { text: "New", w: 150, x: 1020 } }] });
    await eve.settled();
    expect(lines(eve, from)).toEqual(["shape.edited", "shape.resized"]);

    const [tag] = await add(bo, rect(150, 20, "Tag"));
    expect(await part(tag!)).toMatchObject({ x: 1150, text: "Tag" });
    await bo.ask({ type: "shape.delete", shapeId: title });
    expect(await part(title)).toBeUndefined();
    await bo.ask({ type: "shape.restore", shapeId: title });
    expect(await part(title)).toMatchObject({ text: "New" });
    await bo.ask({ type: "items.update", items: [{ id: tag!, x: 5000, y: 0 }] }); // dragged out
    expect(await part(tag!)).toBeUndefined();
    await bo.ask({ type: "shape.update", shapeId: of, h: 260 });
    expect((await shapesOn(canvasId)).get(id)!.h).toBe(260);
    await expectInStep(canvasId);
  });

  it("follow a component once it's laid out, and make room for themselves in a layout round them", async () => {
    const { canvasId, bo, of, copy: first } = await card();
    const [page] = await add(bo, frame(3000, 0, { w: 900, h: 400, layout: { ...column, align: "stretch" } }));
    const [a, b] = (await copy(bo, of, [3024, 24], [3024, 260])) as [string, string];
    await bo.ask({ type: "frame.layout", shapeId: of, layout: { ...column, gap: 10, padding: 20 } });
    await add(bo, rect(20, 150, "Third", { h: 120 }));
    await expectInStep(canvasId);
    const shapes = await shapesOn(canvasId);
    const { h, w } = shapes.get(of)!;
    expect(shapes.get(a)).toMatchObject({ w, h }); // not stretched
    expect(shapes.get(b)!.y - shapes.get(a)!.y).toBe(h + LAYOUT_DEFAULTS.gap);
    expect(shapes.get(page!)!.h).toBe(2 * h + 3 * LAYOUT_DEFAULTS.gap);
    // Detached, it's an ordinary frame again: its layout does its work.
    await bo.ask({ type: "component.detach", shapeId: first });
    const [more] = await add(bo, rect(1100, 5, "More"));
    expect((await shapesOn(canvasId)).get(more!)).toMatchObject({ x: 1020 });
  });

  it("keep words and colours of their own, until they're given back", async () => {
    const { canvasId, bo, eve, title, copy: id, part } = await card();
    const mine = (await part(title))!.id;
    const from = bo.mark();
    await eve.ask({ type: "shape.update", shapeId: mine, text: "Mine" });
    const change = await bo.sees("items.change", undefined, from);
    expect(change.items).toMatchObject([{ kind: "shape", item: { id, parts: { [title]: { id: mine, own: ["text"] } } } }]);
    await bo.ask({ type: "shape.update", shapeId: title, text: "Theirs", fill: "#ff0000" });
    expect(await part(title)).toMatchObject({ text: "Mine", fill: "#ff0000" });

    const later = eve.mark();
    expect((await eve.ask({ type: "component.own", shapeId: id, parts: [{ id: mine, follow: ["text"] }] })).type).toBe("ok");
    expect(await part(title)).toMatchObject({ text: "Theirs" });
    await eve.settled();
    expect(lines(eve, later)).toEqual(["component.reset"]);
    // Undoing that: its own again.
    await eve.ask({ type: "component.own", shapeId: id, parts: [{ id: mine, own: { text: "Mine" } }] });
    await bo.ask({ type: "shape.update", shapeId: title, text: "Again" });
    expect(await part(title)).toMatchObject({ text: "Mine" });
    await expectInStep(canvasId);
    // A copy of the copy has the same of its own.
    const [other] = (await copy(bo, id, [2000, 0])) as [string];
    expect(await part(title, other)).toMatchObject({ text: "Mine", x: 2020 });
    await bo.ask({ type: "shape.update", shapeId: title, text: "Later" });
    expect(await part(title, other)).toMatchObject({ text: "Mine" });
    expect(errorOf(await eve.ask({ type: "component.own", shapeId: id, parts: [{ id: mine, follow: ["w" as never] }] }))).toContain("Only words and colours");
  });

  it("move and go as a whole, but nothing in them does, for people and assistants alike", async () => {
    const { canvasId, bo, of, title, body, copy: id, part } = await card();
    const [mine, its] = [(await part(title))!.id, (await part(body))!.id];
    const refused = /This is part of a linked copy/;
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: mine, x: 0, y: 0 }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: mine, fontSize: 40 }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "shape.delete", shapeId: mine }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "items.delete", itemIds: [title, mine] }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "items.update", items: [{ id: title, x: 0, y: 0 }, { id: mine, x: 0, y: 0 }] }))).toMatch(refused); // prettier-ignore
    const whole = /This is a linked copy/;
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, w: 400 }))).toContain("only if its component is a row or a column");
    expect(errorOf(await bo.ask({ type: "frame.layout", shapeId: id, layout: column }))).toMatch(whole);
    expect((await shapesOn(canvasId)).get(title)).toMatchObject({ x: 20 }); // nothing was half done

    const ada = await server.assistant(token);
    await expect(ada.call("update_item", { canvasId, itemId: mine, w: 300 })).rejects.toThrow(refused);
    await expect(ada.call("move_items", { canvasId, moves: [{ itemId: mine, x: 0, y: 0 }] })).rejects.toThrow(refused);
    await expect(ada.call("arrange_items", { canvasId, itemIds: [mine], to: "front" })).rejects.toThrow(refused);
    await expect(ada.call("delete_items", { canvasId, itemIds: [mine] })).rejects.toThrow(refused);
    await expect(ada.call("update_item", { canvasId, itemId: id, w: 400 })).rejects.toThrow("only if its component is a row or a column");
    await ada.call("move_items", { canvasId, moves: [{ itemId: id, x: 1500, y: 300 }] });
    expect(await part(title)).toMatchObject({ x: 1520, y: 320 });
    await ada.leave();

    await bo.ask({ type: "items.update", items: [{ id, x: 1200, y: 0 }, { id: mine, x: 1220, y: 20 }, { id: its, x: 1220, y: 80 }] }); // prettier-ignore
    await expectInStep(canvasId);
    await bo.ask({ type: "items.delete", itemIds: [id, mine, its] });
    await bo.ask({ type: "shape.update", shapeId: title, text: "Meanwhile" });
    expect((await shapesOn(canvasId)).size).toBe(3);
    await bo.ask({ type: "items.restore", itemIds: [id, mine, its] });
    expect(await part(title)).toMatchObject({ id: mine, text: "Meanwhile" });
    expect((await shapesOn(canvasId)).get(of)!.component).toBe(true);
  });

  it("take their comments along when the component moves what they're on", async () => {
    const { bo, title, part } = await card();
    const mine = (await part(title))!.id;
    const answer = await bo.ask({ type: "thread.create", body: "Here", anchor: { x: 1030, y: 30, objectId: mine, zoom: 1 } });
    if (answer.type !== "thread.upsert") throw new Error(JSON.stringify(answer));
    const from = bo.mark();
    await bo.ask({ type: "shape.update", shapeId: title, x: 60, y: 100 });
    const moved = await bo.sees("threads.upsert", undefined, from);
    expect(moved.threads).toMatchObject([{ id: answer.thread.id, anchor: { x: 1070, y: 110, objectId: mine } }]);
  });

  it("stay as they are when the component is deleted, and follow it again when it's back", async () => {
    const { canvasId, bo, of, title, copy: id, part } = await card();
    const [other] = (await copy(bo, of, [2000, 0])) as [string];
    await bo.ask({ type: "shape.delete", shapeId: of });
    expect((await shapesOn(canvasId)).get(id)).toMatchObject({ copyOf: of });
    await bo.ask({ type: "shape.update", shapeId: title, text: "Later" });
    expect(await part(title)).toMatchObject({ text: "Title" });
    // Something in the other is changed meanwhile: that one is detached for good, so it isn't overwritten.
    const theirs = (await part(title, other))!.id;
    expect((await bo.ask({ type: "shape.update", shapeId: theirs, x: 2100, y: 50 })).type).toBe("shape.upsert");
    expect(errorOf(await bo.ask({ type: "component.copy", copies: [{ shapeId: id, x: 0, y: 900 }] }))).toContain("has been deleted");
    await bo.ask({ type: "shape.restore", shapeId: of });
    const shapes = await shapesOn(canvasId);
    expect(shapes.get(other)).toMatchObject({ copyOf: null, parts: null });
    expect(shapes.get(theirs)).toMatchObject({ x: 2100, y: 50, text: "Title" });
    expect(await part(title)).toMatchObject({ text: "Later" });
    // The same when it's made an ordinary frame, and a component again.
    await bo.ask({ type: "component.unmake", shapeId: of });
    await bo.ask({ type: "shape.update", shapeId: title, text: "Last" });
    expect(await part(title)).toMatchObject({ text: "Later" });
    await bo.ask({ type: "component.make", shapeId: of });
    expect(await part(title)).toMatchObject({ text: "Last" });
  });

  it("can be detached, and linked again unless someone else has changed them since", async () => {
    const { canvasId, bo, eve, title, copy: id, part } = await card();
    const mine = (await part(title))!.id;
    await bo.ask({ type: "component.detach", shapeId: id });
    await bo.ask({ type: "shape.update", shapeId: title, text: "Later" });
    expect((await shapesOn(canvasId)).get(mine)).toMatchObject({ text: "Title" });
    await bo.ask({ type: "shape.update", shapeId: mine, x: 1100, y: 20 });
    expect((await bo.ask({ type: "component.attach", shapeId: id })).type).toBe("shape.upsert"); // only what they did themselves
    expect(await part(title)).toMatchObject({ x: 1020, text: "Later" });
    await bo.ask({ type: "component.detach", shapeId: id });
    await eve.ask({ type: "shape.update", shapeId: mine, x: 1100, y: 20 });
    expect(errorOf(await bo.ask({ type: "component.attach", shapeId: id }))).toContain("Someone has changed");
  });

  it("follow though they're locked, and a locked component stays as it is", async () => {
    const { canvasId, bo, of, title, copy: id, part } = await card();
    const mine = (await part(title))!.id;
    const reset = () => bo.ask({ type: "component.own", shapeId: id, parts: [{ id: mine, own: { text: "Mine" } }] });
    await bo.ask({ type: "items.flags", items: [{ id: mine, locked: true }] });
    expect(errorOf(await reset())).toContain("locked"); // the item, though not the copy
    await bo.ask({ type: "items.flags", items: [{ id, locked: true }] });
    expect(errorOf(await bo.ask({ type: "component.detach", shapeId: id }))).toContain("locked");
    expect(errorOf(await bo.ask({ type: "component.own", shapeId: id, parts: [{ id: mine, follow: ["text"] }] }))).toContain("locked");
    await bo.ask({ type: "shape.update", shapeId: title, text: "New" });
    expect(await part(title)).toMatchObject({ text: "New" });
    await bo.ask({ type: "items.flags", items: [{ id: of, locked: true }] });
    expect(errorOf(await bo.ask({ type: "component.unmake", shapeId: of }))).toContain("locked");
    await expectInStep(canvasId);
  });

  it("are refused when there are too many, or no room for what they'd get", async () => {
    const { canvasId, bo, of } = await card();
    expect(
      errorOf(await bo.ask({ type: "component.copy", copies: Array.from({ length: LIMITS.componentCopiesMax }, () => ({ shapeId: of, x: 0, y: 5000 })) })),
    ).toContain("at most 50");
    await copy(bo, of, ...Array.from({ length: 9 }, (_, i): [number, number] => [1000 * (i + 2), 0]));
    const filler = LIMITS.shapesMax - (await shapesOn(canvasId)).size - 6;
    for (let left = filler; left > 0; left -= 500) await add(bo, ...Array.from({ length: Math.min(left, 500) }, (_, i) => rect(i * 10, 20_000 + left)));
    const outside = (await shapesOn(canvasId)).size;
    // One more item in the component needs ten in its copies.
    const refusal = "A canvas can hold at most 1000 shapes: the linked copies would need 10 more, and there's room for 5.";
    expect(errorOf(await bo.ask(rect(150, 20)))).toBe(refusal);
    const ada = await server.assistant(token);
    await expect(ada.call("add_item", { canvasId, kind: "shape", shapeType: "rect", x: 150, y: 20 })).rejects.toThrow(refusal);
    await ada.leave();
    expect((await shapesOn(canvasId)).size).toBe(outside);
    const [far] = await add(bo, rect(0, 9000)); // not in it, so it's fine
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: far!, x: 150, y: 20 }))).toBe(refusal);
    expect(errorOf(await bo.ask({ type: "items.update", items: [{ id: far!, x: 150, y: 20 }] }))).toContain("would need 10 more");
    await expectInStep(canvasId);
  }, 30_000);

  it("can't be of a component with too much in it", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const many = Array.from({ length: LIMITS.componentItemsMax }, (_, i) => rect(i, i, "", { w: 10, h: 10 }));
    const [of, ...inside] = await add(bo, frame(0, 0), ...many);
    expect(errorOf(await bo.ask({ type: "component.make", shapeId: of! }))).toContain("at most 100 items");
    await bo.ask({ type: "shape.delete", shapeId: inside[0]! });
    await bo.ask({ type: "component.make", shapeId: of! });
    expect(errorOf(await bo.ask({ type: "component.make", shapeId: inside[1]! }))).toContain("Only a frame");
    await copy(bo, of!, [1000, 0]);
    expect(errorOf(await bo.ask({ type: "shape.restore", shapeId: inside[0]! }))).toContain("at most 100 items");
  });

  it("are still linked after a restart, and in a copy of the canvas", async () => {
    const { canvasId, bo, title, copy: id, part } = await card();
    await bo.ask({ type: "shape.update", shapeId: (await part(title))!.id, text: "Mine" });
    const answer = await bo.ask({ type: "canvas.copy", canvasId });
    if (answer.type !== "canvas.upsert") throw new Error(JSON.stringify(answer));
    server.owns(answer.canvas.id, "Bo");
    await server.restart();
    await expectInStep(canvasId);
    expect((await shapesOn(canvasId)).get(id)!.parts![title]!.own).toEqual(["text"]);

    const shapes = [...(await shapesOn(answer.canvas.id)).values()];
    const [there, linked] = [shapes.find((s) => s.component)!, shapes.find((s) => s.copyOf)!];
    expect(linked.copyOf).toBe(there.id);
    const cleo = await server.person("Cleo", answer.canvas.id);
    await cleo.ask({ type: "shape.update", shapeId: shapes.find((s) => s.text === "Body" && s.x === 20)!.id, text: "Changed", radius: 8 });
    await cleo.ask({ type: "shape.update", shapeId: shapes.find((s) => s.text === "Title")!.id, text: "Changed too" });
    await expectInStep(answer.canvas.id);
    const now = [...(await shapesOn(answer.canvas.id)).values()].filter((s) => s.x > 900).map((s) => s.text);
    expect(now.sort()).toEqual(["Card", "Changed", "Mine"]);
    expect([...(await shapesOn(canvasId)).values()].some((s) => s.text === "Changed")).toBe(false);
  });

  it("follow what assistants change, and what they undo", async () => {
    const { canvasId, title, body, copy: id, of, part } = await card();
    const ada = await server.assistant(token);
    const { frames } = (await ada.call("get_canvas", { canvasId })) as { frames: { id: string }[] };
    expect(frames.find((f) => f.id === of)).toMatchObject({ component: true, items: [title, body] });
    expect(frames.find((f) => f.id === id)).toMatchObject({ linkedCopyOf: of });

    await ada.call("update_item", { canvasId, itemId: title, text: "From Ada", w: 180 });
    expect(await part(title)).toMatchObject({ text: "From Ada", w: 180 });
    await ada.call("undo_last_change", { canvasId });
    expect(await part(title)).toMatchObject({ text: "Title", w: 100 });

    // A copy's own words, undone: they follow again, whatever the component says by then.
    await ada.call("update_item", { canvasId, itemId: (await part(title))!.id, text: "Only here" });
    const bo = await server.person("Bo", canvasId);
    await bo.ask({ type: "shape.update", shapeId: title, text: "Later" });
    expect(await part(title)).toMatchObject({ text: "Only here" });
    await ada.call("undo_last_change", { canvasId });
    expect(await part(title)).toMatchObject({ text: "Later" });

    await ada.call("add_item", { canvasId, kind: "shape", shapeType: "ellipse", x: 150, y: 20 });
    expect((await shapesOn(canvasId)).size).toBe(8);
    await ada.call("undo_last_change", { canvasId });
    expect((await shapesOn(canvasId)).size).toBe(6);
    await ada.call("arrange_items", { canvasId, itemIds: [title], to: "front" });
    const shapes = await shapesOn(canvasId);
    const z = (from: string) => shapes.get(shapes.get(id)!.parts![from]!.id)!.z;
    expect(z(title)).toBeGreaterThan(z(body));
    await ada.leave();
  });

  it("are the same for everyone when people change them and the component at once", async () => {
    const { canvasId, bo, eve, of, title, body, part } = await card();
    await copy(bo, of, [2000, 0], [3000, 0]);
    const mine = (await part(title))!.id;
    const asked: Promise<ServerMessage>[] = [];
    for (let n = 0; n < 40; n++) {
      asked.push(bo.ask({ type: "shape.update", shapeId: title, x: 20 + n, y: 20, text: `Title ${n}` }));
      asked.push(eve.ask({ type: "shape.update", shapeId: body, w: 100 + n, fill: n % 2 ? "#ff0000" : "#00ff00" }));
      if (n % 5 === 0) asked.push(eve.ask({ type: "shape.update", shapeId: mine, fill: "#123456" }), bo.ask(rect(150, 100, `Extra ${n}`)));
    }
    expect((await Promise.all(asked)).filter((m) => m.type === "error")).toEqual([]);
    await Promise.all([bo.settled(), eve.settled()]);
    await expectInStep(canvasId);
    expect(await part(title)).toMatchObject({ text: "Title 39", fill: "#123456" });
    // What each was sent adds up to what's there.
    const now = await shapesOn(canvasId);
    for (const person of [bo, eve]) {
      const seen = new Map<string, Shape>();
      for (const m of person.messages) {
        if (m.type === "snapshot") for (const s of m.shapes) seen.set(s.id, s);
        else if (m.type === "shape.upsert") seen.set(m.shape.id, m.shape);
        else if (m.type === "shape.remove") seen.delete(m.shapeId);
        else if (m.type === "items.added") for (const a of m.items) seen.set(a.item.id, a.item as Shape);
        else if (m.type === "items.change") {
          for (const a of m.items) seen.set(a.item.id, a.item as Shape);
          for (const id of m.removed) seen.delete(id);
        }
      }
      expect(new Map([...seen].sort())).toEqual(new Map([...now].sort()));
    }
  });
});

describe("what can be in a component", () => {
  const note = (x: number, y: number, text: string): NewItemMessage => ({ type: "note.create", x, y, color: "yellow", text });
  /** A component with every kind of item in it that needs no file or feed, and a linked copy at (3000, 0). */
  async function full() {
    const canvasId = await server.canvas("Olga");
    const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
    const [of, sticky, list, chart, pen, clock, film] = (await add(
      bo,
      frame(0, 0, { w: 1200, h: 900 }),
      note(20, 20, "Sticky"),
      { type: "checklist.create", x: 300, y: 20, w: 240, title: "To do", tasks: [{ text: "One" }, { text: "Two" }] }, // prettier-ignore
      { type: "diagram.create", x: 20, y: 300, w: 300, h: 200, source: "graph TD; A-->B" },
      { type: "stroke.create", points: [600, 40, 640, 80, 700, 60], color: "pink", width: 6 },
      { type: "widget.create", x: 600, y: 300, w: 300, h: 160, feedId: "sim.aircraft", view: "table", key: null },
      { type: "video.create", x: 20, y: 550, w: 320, h: 180, url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
    )) as [string, string, string, string, string, string, string];
    await bo.ask({ type: "component.make", shapeId: of });
    const [first] = (await copy(bo, of, [3000, 0])) as [string];
    await eve.settled();
    const part = async (id: string) => {
      const items = await itemsOn(canvasId);
      const frameOf = items.get(first)?.item as Shape;
      return items.get(frameOf.parts?.[id]?.id ?? "")?.item as (Record<string, unknown> & { id: string }) | undefined;
    };
    return { canvasId, bo, eve, of, sticky, list, chart, pen, clock, film, copy: first, part };
  }

  it("is any kind of item, and all of them follow", async () => {
    const { canvasId, bo, eve, sticky, list, chart, pen, clock, film, part } = await full();
    expect((await itemsOn(canvasId)).size).toBe(14);
    expect(await part(sticky)).toMatchObject({ x: 3020, y: 20, text: "Sticky" });
    expect(await part(pen)).toMatchObject({ points: expect.any(Array), color: "pink" });
    const from = eve.mark();
    await bo.ask({ type: "note.update", noteId: sticky, text: "New", x: 40, y: 20 });
    const change = await eve.sees("items.change", undefined, from);
    expect(change).toMatchObject({ by: "Bo", removed: [], items: [{ kind: "note", item: { text: "New", x: 3040 } }] });
    await bo.ask({ type: "checklist.update", checklistId: list, title: "Today", w: 300 });
    await bo.ask({ type: "diagram.update", diagramId: chart, source: "graph TD; A-->C", h: 260 });
    await bo.ask({ type: "widget.update", widgetId: clock, w: 400, h: 160 });
    await bo.ask({ type: "video.delete", videoId: film });
    await bo.ask({ type: "stroke.delete", strokeId: pen });
    await bo.ask({ type: "stroke.restore", strokeId: pen });
    expect(await part(film)).toBeUndefined();
    expect(await part(pen)).toBeDefined();
    expect(await expectInStep(canvasId)).toBe(1);
    await server.restart();
    expect(await expectInStep(canvasId)).toBe(1);
  }, 30_000);

  it("has words, colours and ticks of its own in each copy, and nothing else", async () => {
    const { canvasId, bo, of, sticky, list, chart, pen, clock, copy: id, part } = await full();
    const [mine, tasks, theirs, line, time] = (await Promise.all([sticky, list, chart, pen, clock].map(part))).map((p) => p!.id) as [
      string,
      string,
      string,
      string,
      string,
    ];
    await bo.ask({ type: "note.update", noteId: mine, text: "Mine", color: "blue" });
    const { tasks: before } = (await part(list)) as unknown as { tasks: { id: string }[] };
    await bo.ask({ type: "checklist.tick", checklistId: tasks, taskId: before[1]!.id, done: true });
    await bo.ask({ type: "note.update", noteId: sticky, text: "Theirs", color: "pink" });
    await bo.ask({ type: "checklist.update", checklistId: list, title: "Later", tasks: [{ id: "new", text: "Other", done: false }] });
    expect(await part(sticky)).toMatchObject({ text: "Mine", color: "blue" });
    expect(await part(list)).toMatchObject({
      title: "Later",
      tasks: [
        { text: "One", done: false },
        { text: "Two", done: true },
      ],
    });
    // The eraser leaves a copy's lines whole.
    const { size } = await itemsOn(canvasId);
    await bo.ask({ type: "stroke.erase", path: [3640, 0, 3640, 200], radius: 20 });
    expect(await part(pen)).toMatchObject({ id: line });
    expect((await itemsOn(canvasId)).size).toBe(size);
    const refused = /part of a linked copy/;
    expect(errorOf(await bo.ask({ type: "note.update", noteId: mine, x: 0, y: 0 }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "diagram.update", diagramId: theirs, w: 500 }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "stroke.delete", strokeId: line }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "widget.update", widgetId: time, w: 500 }))).toMatch(refused);
    expect(errorOf(await bo.ask({ type: "component.own", shapeId: id, parts: [{ id: mine, own: { x: 5 } as object }] }))).toContain("Only words and colours");
    const ada = await server.assistant(token);
    await expect(ada.call("update_item", { canvasId, itemId: mine, x: 0, y: 0 })).rejects.toThrow(refused);
    await expect(ada.call("delete_items", { canvasId, itemIds: [time] })).rejects.toThrow(refused);
    await ada.call("update_item", { canvasId, itemId: mine, text: "Ada's" });
    await ada.call("undo_last_change", { canvasId });
    expect(await part(sticky)).toMatchObject({ text: "Mine" });
    await ada.leave();
    await bo.ask({
      type: "component.own",
      shapeId: id,
      parts: [
        { id: mine, follow: ["text", "color"] },
        { id: tasks, follow: ["tasks"] },
      ],
    });
    expect(await part(sticky)).toMatchObject({ text: "Theirs", color: "pink" });
    expect(await part(list)).toMatchObject({ tasks: [{ text: "Other", done: false }] });
    expect(((await itemsOn(canvasId)).get(of)!.item as Shape).component).toBe(true);
    await expectInStep(canvasId);
  });

  it("can be a linked copy of another component, which both follow", async () => {
    const { canvasId, bo, of: button, title: label, copy: far, part: ofButton } = await card();
    await bo.ask({ type: "shape.delete", shapeId: far });
    const [page] = await add(bo, frame(0, 3000, { w: 900, h: 700, text: "Page" }));
    const [inPage] = (await copy(bo, button, [50, 3050])) as [string];
    await bo.ask({ type: "shape.update", shapeId: (await ofButton(label, inPage))!.id, text: "Buy" });
    await bo.ask({ type: "component.make", shapeId: page! });
    const [one, two] = (await copy(bo, page!, [2000, 3000], [4000, 3000])) as [string, string];
    expect(await expectInStep(canvasId)).toBe(3);
    // The button changes, and so do the page's button and both pages' buttons, with the page's own word on it.
    const [extra] = await add(bo, rect(200, 100, "New"));
    await bo.ask({ type: "shape.update", shapeId: label, x: 60, y: 20, fill: "#00ff00", text: "Sell" });
    expect(await expectInStep(canvasId)).toBe(3);
    const shapes = await shapesOn(canvasId);
    const inner = shapes.get(inPage)!.parts!;
    for (const [id, x] of [
      [one, 2000],
      [two, 4000],
    ] as const) {
      const outer = shapes.get(id)!.parts!;
      expect(shapes.get(outer[inner[label]!.id]!.id)).toMatchObject({ text: "Buy", fill: "#00ff00", x: x + 110 });
      expect(shapes.get(outer[inner[extra!]!.id]!.id)).toMatchObject({ text: "New", x: x + 250 });
    }
    // What's in the inner copy goes with it when it's dragged out of the page.
    const whole = Object.values(inner).map((p) => ({ id: p.id, x: shapes.get(p.id)!.x, y: shapes.get(p.id)!.y - 2000 }));
    await bo.ask({ type: "items.update", items: whole });
    expect(await expectInStep(canvasId)).toBe(3);
    expect((await shapesOn(canvasId)).get(shapes.get(one)!.parts![inPage]!.id)).toBeUndefined();
  });

  it("can't be a copy of itself, by a detour or not", async () => {
    // Only a narrower copy fits in what it's a copy of.
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const layout: FrameLayout = { ...column, align: "stretch", length: "fixed" };
    const [a] = (await add(bo, frame(0, 0, { layout, w: 600, h: 300 }), rect(30, 30, "In A"))) as [string];
    await bo.ask({ type: "component.make", shapeId: a });
    const [narrow] = (await copy(bo, a, [1000, 0])) as [string];
    await bo.ask({ type: "shape.update", shapeId: narrow, w: 200 });
    const dragTo = async (id: string, x: number, y: number) => {
      const shapes = await shapesOn(canvasId);
      const root = shapes.get(id)!;
      const items = Object.values(root.parts!).map((p) => ({ id: p.id, x: shapes.get(p.id)!.x + x - root.x, y: shapes.get(p.id)!.y + y - root.y }));
      return bo.ask({ type: "items.update", items });
    };
    const loop = "A component can't have a linked copy of itself in it.";
    expect(errorOf(await dragTo(narrow, 200, 0))).toBe(loop);
    // B has the narrow A in it, so A can't have B.
    const [b] = await add(bo, frame(0, 3000, { w: 400, h: 300, text: "B" }));
    expect((await dragTo(narrow, 100, 3000)).type).not.toBe("error");
    await bo.ask({ type: "component.make", shapeId: b! });
    const [ofB] = (await copy(bo, b!, [3000, 3000])) as [string];
    expect(errorOf(await dragTo(ofB, 100, 0))).toBe(loop);
    const ada = await server.assistant(token);
    for (const component of [a, b!]) await expect(ada.call("add_linked_copies", { canvasId, copies: [{ component, frame: a }] })).rejects.toThrow(loop);
    await ada.leave();
    await expectInStep(canvasId);
    // One that grows over its own copy isn't stopped: the copy grows too.
    const [c] = (await add(bo, frame(0, 6000), rect(20, 6020, "In C"))) as [string];
    await bo.ask({ type: "component.make", shapeId: c });
    await copy(bo, c, [400, 6000]);
    expect((await bo.ask({ type: "shape.update", shapeId: c, w: 1000, h: 900 })).type).not.toBe("error");
    expect(await expectInStep(canvasId)).toBe(3);
  });

  it("takes the room of each kind", async () => {
    const { canvasId, bo, of } = await full();
    await copy(bo, of, [6000, 0], [9000, 0]);
    const here = [...(await itemsOn(canvasId)).values()].filter((f) => f.kind === "note").length;
    const filler = LIMITS.notesMax - here - 3;
    for (let left = filler; left > 0; left -= 500) await add(bo, ...Array.from({ length: Math.min(left, 500) }, (_, i) => note(i * 10, 20_000 + left, "")));
    expect(errorOf(await bo.ask(note(500, 600, "One more")))).toContain("the linked copies would need 3 more, and there's room for 2");
    expect(errorOf(await bo.ask({ type: "component.copy", copies: [1, 2, 3, 4].map((n) => ({ shapeId: of, x: n * 3000, y: 5000 })) }))).toContain("notes");
    await expectInStep(canvasId);
  }, 30_000);
});

describe("a linked copy's own width", () => {
  async function wide() {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const layout: FrameLayout = { ...column, align: "stretch", padding: 20, gap: 10 };
    const [of, title, body] = (await add(bo, frame(0, 0, { layout }), rect(20, 20, "Title"), rect(20, 80, "Body"))) as [string, string, string];
    await bo.ask({ type: "component.make", shapeId: of });
    const [id] = (await copy(bo, of, [1000, 0])) as [string];
    const part = async (item: string, copyId = id) => {
      const shapes = await shapesOn(canvasId);
      return shapes.get(shapes.get(copyId)!.parts![item]!.id)!;
    };
    return { canvasId, bo, of, title, body, copy: id, part };
  }

  it("lays out what's in it to fit, and stays when the component changes", async () => {
    const { canvasId, bo, of, title, body, copy: id, part } = await wide();
    await bo.ask({ type: "shape.update", shapeId: id, w: 500 });
    expect(await part(of)).toMatchObject({ w: 500 });
    expect(await part(title)).toMatchObject({ x: 1020, w: 460 });
    await bo.ask({ type: "shape.update", shapeId: title, h: 90 });
    await add(bo, rect(20, 190, "Third"));
    const { h } = (await shapesOn(canvasId)).get(of)!;
    expect(await part(of)).toMatchObject({ w: 500, h });
    expect(await part(body)).toMatchObject({ w: 460, y: 120 });
    // Another like it has the width too, and one that's reset doesn't.
    const [like] = (await copy(bo, id, [2000, 0])) as [string];
    expect(await part(title, like)).toMatchObject({ x: 2020, w: 460 });
    await bo.ask({ type: "component.own", shapeId: id, parts: [{ id, follow: ["w"] }] });
    expect(await part(of)).toMatchObject({ w: 300 });
    expect(await part(title)).toMatchObject({ w: 260 });
    expect(await part(title, like)).toMatchObject({ w: 460 });
    const [reset] = (await copy(bo, id, [3000, 0])) as [string];
    expect(await part(title, reset)).toMatchObject({ w: 260 }); // nor does one like that
    await server.restart();
    expect(await part(title, like)).toMatchObject({ w: 460 });
  });

  it("is for rows and columns, and only a width", async () => {
    const { canvasId, bo, of, copy: id } = await wide();
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, w: 500, h: 700 }))).toMatch(/This is a linked copy/);
    await bo.ask({ type: "frame.layout", shapeId: of, layout: null });
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, w: 500 }))).toContain("only if its component is a row or a column");
    await bo.ask({ type: "frame.layout", shapeId: of, layout: { ...column, direction: "row", length: "fit" } });
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, w: 500 }))).toContain("as wide as what's in it");
    await expectInStep(canvasId);
  });

  it("can be given and undone by an assistant", async () => {
    const { canvasId, bo, of, title, copy: id, part } = await wide();
    const ada = await server.assistant(token);
    await ada.call("update_item", { canvasId, itemId: id, w: 640 });
    expect(await part(title)).toMatchObject({ w: 600 });
    await bo.ask({ type: "shape.update", shapeId: of, w: 400 });
    expect(await part(title)).toMatchObject({ w: 600 });
    await ada.call("undo_last_change", { canvasId });
    expect(await part(title)).toMatchObject({ w: 360 }); // it follows again
    const [like] = (await copy(bo, id, [5000, 0])) as [string];
    expect(await part(title, like)).toMatchObject({ w: 360 });
    const { copies } = (await ada.call("add_linked_copies", { canvasId, copies: [{ component: of, x: 2000, y: 0, w: 700 }, { component: of, x: 3000, y: 0 }] })) as { copies: { id: string; w: number }[] }; // prettier-ignore
    expect(copies.map((c) => c.w)).toEqual([700, 400]);
    expect(await part(title, copies[0]!.id)).toMatchObject({ w: 660 });
    await expect(ada.call("add_linked_copies", { canvasId, copies: [{ component: of, x: 2000, y: 0, w: 0 }] })).rejects.toThrow();
    await ada.leave();
  });
});

describe("assistants' components", () => {
  /** A canvas with a card, Ada's assistant, and Bo. */
  async function start() {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const ada = await server.assistant(token);
    const made = (await ada.call("add_items", {
      canvasId,
      items: [
        { kind: "shape", ref: "card", x: 0, y: 0, w: 240, text: "Card", style: { shapeType: "frame" }, layout: { direction: "column", align: "stretch" } },
        { kind: "shape", frame: "card", w: 160, h: 40, text: "Title", style: { shapeType: "text" } },
        { kind: "shape", frame: "card", w: 160, h: 60, text: "Body", style: { shapeType: "rect" } },
      ],
    })) as { items: { id: string }[] };
    const [card, title, body] = made.items.map((i) => i.id) as [string, string, string];
    return { canvasId, bo, ada, card, title, body };
  }
  type Added = { copies: { id: string; x: number; y: number; w: number; items: { id: string; of: string }[] }[] };

  it("fill a page with cards in one change, each with its own words", async () => {
    const { canvasId, bo, ada, card, title, body } = await start();
    expect(await ada.call("make_component", { canvasId, itemId: card })).toMatchObject({
      component: { id: card, name: "Card" },
      itemsInside: 2,
      otherItemsNotCopied: 0,
    });
    const page = (await ada.call("add_item", {
      canvasId,
      kind: "shape",
      x: 2000,
      y: 0,
      text: "Page",
      style: { shapeType: "frame" },
      layout: { direction: "row" },
    })) as { item: { id: string } };
    await bo.settled();
    const from = bo.mark();
    const words = ["One", "Two", "Three"];
    const { copies } = (await ada.call("add_linked_copies", {
      canvasId,
      copies: words.map((text) => ({ component: card, frame: page.item.id, changes: [{ item: title, text, textColor: "#ff0000" }] })),
    })) as Added;
    await bo.settled();
    expect(bo.messages.slice(from).filter((m) => m.type === "items.added")).toHaveLength(1);
    expect(lines(bo, from)).toEqual(["component.copied"]);
    // In the order given, and told as they lie in the end.
    expect(copies.map((c) => c.x)).toEqual([2024, 2288, 2552]);
    let shapes = await shapesOn(canvasId);
    const part = (n: number, of: string) => shapes.get(copies[n]!.items.find((i) => i.of === of)!.id)!;
    expect(words.map((_, n) => part(n, title).text)).toEqual(words);
    expect(part(1, title)).toMatchObject({ textColor: "#ff0000", x: 2288 + 24 });
    await expectInStep(canvasId);

    await ada.call("update_item", { canvasId, itemId: title, text: "Changed", h: 80 });
    await ada.call("update_item", { canvasId, itemId: body, text: "For all" });
    await expectInStep(canvasId);
    shapes = await shapesOn(canvasId);
    expect([part(0, title).text, part(0, title).h, part(2, body).text]).toEqual(["One", 80, "For all"]);
    await ada.leave();
  });

  it("can have words of their own in a diagram, a note and a list", async () => {
    const { canvasId, ada } = await start();
    const made = (await ada.call("add_items", {
      canvasId,
      items: [
        { kind: "shape", x: 0, y: 3000, w: 900, h: 700, text: "Plan", style: { shapeType: "frame" } },
        { kind: "diagram", x: 20, y: 3020, mermaid: "graph TD; A-->B" },
        { kind: "note", x: 600, y: 3020, text: "Sticky" },
        { kind: "checklist", x: 600, y: 3300, title: "To do" },
      ],
    })) as { items: { id: string }[] };
    const [plan, diagram, note, list] = made.items.map((i) => i.id) as [string, string, string, string];
    await ada.call("make_component", { canvasId, itemId: plan });
    const changes = [
      { item: diagram, mermaid: "graph TD; A-->C" },
      { item: note, text: "Mine", color: "blue" },
      { item: list, title: "Later" },
    ];
    const { copies } = (await ada.call("add_linked_copies", { canvasId, copies: [{ component: plan, x: 2000, y: 3000, changes }] })) as Added;
    const items = await itemsOn(canvasId);
    const mine = (of: string) => items.get(copies[0]!.items.find((i) => i.of === of)!.id)!.item;
    expect(mine(diagram)).toMatchObject({ source: "graph TD; A-->C" });
    expect(mine(note)).toMatchObject({ text: "Mine", color: "blue" });
    expect(mine(list)).toMatchObject({ title: "Later" });
    expect(items.get(diagram)!.item).toMatchObject({ source: "graph TD; A-->B" });
    await ada.leave();
  });

  it("are taken back whole, with what copies were given since, unless someone has worked on them", async () => {
    const { canvasId, bo, ada, card, title } = await start();
    await ada.call("make_component", { canvasId, itemId: card });
    const add = async () => (await ada.call("add_linked_copies", { canvasId, copies: [500, 1000].map((x) => ({ component: card, x, y: 0, changes: [{ item: title, text: `At ${x}` }] })) })) as Added; // prettier-ignore
    await add();
    await bo.ask(rect(30, 90, "Third"));
    expect((await shapesOn(canvasId)).size).toBe(12);
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ skipped: 0 });
    expect((await shapesOn(canvasId)).size).toBe(4);

    const { copies } = await add();
    const touched = copies[0]!.items.find((i) => i.of === title)!.id;
    await bo.ask({ type: "shape.update", shapeId: touched, text: "Bo's" });
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ skipped: 1 });
    const shapes = await shapesOn(canvasId);
    expect(shapes.size).toBe(8); // the one Bo wrote in stays, whole
    expect(shapes.get(touched)).toMatchObject({ text: "Bo's" });
    await expectInStep(canvasId);
    await ada.leave();
  });

  it("can be made ordinary frames again by undoing that", async () => {
    const { canvasId, bo, ada, card } = await start();
    await ada.call("make_component", { canvasId, itemId: card });
    await bo.settled();
    const from = bo.mark();
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ undone: 1, skipped: 0 });
    await bo.settled();
    expect(lines(bo, from)).toEqual(["component.unmade"]);
    expect((await shapesOn(canvasId)).get(card)!.component).toBe(false);
    await ada.leave();
  });

  it("are refused when they can't be, and then nothing is added", async () => {
    const { canvasId, bo, ada, card, title } = await start();
    const copies = (more: object) => ada.call("add_linked_copies", { canvasId, copies: [{ component: card, x: 900, y: 0 }, { component: card, x: 0, y: 900, ...more }] }); // prettier-ignore
    await expect(copies({})).rejects.toThrow("Make that frame a component first");
    await expect(ada.call("make_component", { canvasId, itemId: title })).rejects.toThrow("Only a frame");
    await bo.ask({ type: "items.flags", items: [{ id: card, locked: true }] });
    await expect(ada.call("make_component", { canvasId, itemId: card })).rejects.toThrow("locked");
    await bo.ask({ type: "items.flags", items: [{ id: card, locked: false }] });
    await ada.call("make_component", { canvasId, itemId: card });
    await expect(copies({ changes: [{ item: "nothing", text: "Hi" }] })).rejects.toThrow("There's no item nothing in that component");
    await expect(copies({ x: undefined, y: undefined, frame: card })).rejects.toThrow("can't have a linked copy of itself in it");
    expect((await shapesOn(canvasId)).size).toBe(3);
    await expect(ada.call("make_component", { canvasId, itemId: "gone" })).rejects.toThrow("no item with the id");
    await ada.leave();
  });
});
