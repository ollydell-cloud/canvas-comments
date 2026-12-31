import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type NewItemMessage, type ServerMessage, type Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** See-through fills (`fillOpacity`), over real connections to the whole server: people, linked copies, named colours and assistants. */

let server: TestServer;
let token: string;
beforeAll(async () => {
  server = await TestServer.start();
  token = (await server.tokens({ Ada: "edit" })).Ada!;
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const rect = (x: number, more: object = {}): NewItemMessage => ({ type: "shape.create", shapeType: "rect", x, y: 20, w: 100, h: 40, text: "One", ...more });
const frame = (more: object = {}): NewItemMessage => ({ type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Card", ...more });
async function add(person: Person, ...items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(errorOf(answer));
  return answer.items.map((i) => i.item.id);
}
/** The shapes on a canvas once all is done, as someone opening it then sees them. */
async function shapesOn(canvasId: string): Promise<Shape[]> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const { shapes } = await visitor.sees("snapshot");
  visitor.leave();
  return shapes;
}

describe("a see-through fill", () => {
  it("is solid unless told, to a hundredth, and from 0.05 to 1", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [plain, half] = (await add(bo, rect(0), rect(200, { fillOpacity: 0.456 }))) as [string, string];
    const solid = async () => new Map((await shapesOn(canvasId)).map((s) => [s.id, s.fillOpacity]));
    expect(Object.fromEntries(await solid())).toEqual({ [plain]: 1, [half]: 0.46 });
    for (const fillOpacity of [0, 0.04, 1.01, -1, Number.NaN, "0.5", null])
      expect(errorOf(await bo.ask({ type: "shape.update", shapeId: plain, fillOpacity } as never))).toContain("must be from 0.05 to 1");
    await bo.ask({ type: "shape.update", shapeId: plain, fillOpacity: 0.05 });
    // Another colour is as see-through as the one before.
    await bo.ask({ type: "shape.update", shapeId: half, fill: "#ff0000" });
    expect(Object.fromEntries(await solid())).toEqual({ [plain]: 0.05, [half]: 0.46 });
    // Also on a copy of the canvas.
    const copied = await bo.ask({ type: "canvas.copy", canvasId });
    if (copied.type !== "canvas.upsert") throw new Error(errorOf(copied));
    expect((await shapesOn(copied.canvas.id)).map((s) => s.fillOpacity).sort()).toEqual([0.05, 0.46]);
  });

  it("can be nothing at all only for a frame", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [id] = (await add(bo, frame({ fill: "#ff0000", fillOpacity: 0 }))) as [string];
    expect(await shapesOn(canvasId)).toMatchObject([{ fillOpacity: 0 }]);
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, fillOpacity: -0.1 }))).toContain("must be from 0 to 1");
    // An app from before couldn't open a file with one.
    const file = async () => (await (await fetch(`${server.url}/api/canvases/${canvasId}/file`)).json()) as object;
    expect(await file()).toMatchObject({ version: 5 });
    await bo.ask({ type: "shape.update", shapeId: id, fillOpacity: 0.05 });
    expect(await file()).toMatchObject({ version: 4 });
    const ada = await server.assistant(token);
    await ada.call("update_item", { canvasId, itemId: id, style: { fillOpacity: 0 } });
    expect((await ada.texts("get_frame_html", { canvasId, frameId: id }))[1]).toContain("rgb(255 0 0 / 0%)");
    // A colour chosen for it is to be seen; undone, it's as it was.
    await ada.call("update_item", { canvasId, itemId: id, style: { fill: "#00ff00" } });
    expect(await shapesOn(canvasId)).toMatchObject([{ fill: "#00ff00", fillOpacity: 1 }]);
    await ada.call("undo_last_change", { canvasId });
    expect(await shapesOn(canvasId)).toMatchObject([{ fill: "#ff0000", fillOpacity: 0 }]);
  });

  it("stays as see-through when its named colour changes", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    await add(bo, rect(0, { fill: "#ff0000", fillOpacity: 0.4 }));
    await bo.ask({ type: "colour.put", colour: { id: "b", name: "Brand", value: "#ff0000" }, use: "everywhere" });
    await bo.ask({ type: "colour.put", colour: { id: "b", name: "Brand", value: "#0000ff" } });
    expect(await shapesOn(canvasId)).toMatchObject([{ fill: "#0000ff", fillName: "b", fillOpacity: 0.4 }]);
  });

  it("is one thing with the fill in a linked copy, and follows again as one", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [of, title] = (await add(bo, frame(), rect(20, { fill: "#ff0000" }))) as [string, string];
    await bo.ask({ type: "component.make", shapeId: of });
    const made = await bo.ask({ type: "component.copy", copies: [{ shapeId: of, x: 500, y: 0 }] });
    if (made.type !== "items.added") throw new Error(errorOf(made));
    const [copy, mine] = made.items.map((i) => i.item.id) as [string, string];
    const now = async () => (await shapesOn(canvasId)).find((s) => s.id === mine)!;
    await bo.ask({ type: "shape.update", shapeId: title, fillOpacity: 0.3 });
    expect(await now()).toMatchObject({ fill: "#ff0000", fillOpacity: 0.3 });
    expect((await bo.ask({ type: "shape.update", shapeId: mine, fillOpacity: 0.8 })).type).toBe("shape.upsert");
    await bo.ask({ type: "shape.update", shapeId: title, fill: "#0000ff", fillOpacity: 0.5 });
    expect(await now()).toMatchObject({ fill: "#ff0000", fillOpacity: 0.8 });
    await bo.ask({ type: "component.own", shapeId: copy, parts: [{ id: mine, follow: ["fill"] }] });
    expect(await now()).toMatchObject({ fill: "#0000ff", fillOpacity: 0.5 });

    // An assistant's own for the copy, undone: it follows again.
    const ada = await server.assistant(token);
    await ada.call("update_item", { canvasId, itemId: mine, style: { fillOpacity: 0.9 } });
    expect(await now()).toMatchObject({ fillOpacity: 0.9 });
    await ada.call("undo_last_change", { canvasId });
    await bo.ask({ type: "shape.update", shapeId: title, fillOpacity: 0.7 });
    expect(await now()).toMatchObject({ fillOpacity: 0.7 });
  });

  it("fades to another colour, a named one too, and keeps its place in a copy of the canvas", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [id] = (await add(bo, rect(0, { fill: "#ff0000", fade: "#00FF00", fadeAngle: -90, fadeOpacity: 0, fadeFrom: 12.34 }))) as [string];
    const is = { fill: "#ff0000", fade: "#00ff00", fadeAngle: 270, fadeOpacity: 0, fadeFrom: 12.3, fadeTo: 100 };
    expect(await shapesOn(canvasId)).toMatchObject([is]);
    for (const bad of [{ fade: "green" }, { fadeOpacity: 1.1 }, { fadeAngle: 400 }, { fadeFrom: -1001 }, { fadeTo: "50" }])
      expect((await bo.ask({ type: "shape.update", shapeId: id, ...bad } as never)).type).toBe("error");
    await bo.ask({ type: "colour.put", colour: { id: "g", name: "Leaf", value: "#00ff00" }, use: { shapeId: id, field: "fade" } });
    await bo.ask({ type: "colour.put", colour: { id: "g", name: "Leaf", value: "#008800" } });
    expect(await shapesOn(canvasId)).toMatchObject([{ ...is, fade: "#008800", fadeName: "g" }]);
    const copied = await bo.ask({ type: "canvas.copy", canvasId });
    if (copied.type !== "canvas.upsert") throw new Error(errorOf(copied));
    expect(await shapesOn(copied.canvas.id)).toMatchObject([{ ...is, fade: "#008800", fadeName: "g" }]);

    // Assistants give and read it by its name; undone, it's all as it was.
    const ada = await server.assistant(token);
    const style = async () => ((await ada.call("get_canvas", { canvasId })) as { shapes: { style: object }[] }).shapes[0]!.style;
    expect(await style()).toMatchObject({ fade: "Leaf", fadeAngle: 270, fadeOpacity: 0 });
    await ada.call("update_item", { canvasId, itemId: id, style: { fade: "#123456", fadeAngle: 10 } });
    expect(await shapesOn(canvasId)).toMatchObject([{ fade: "#123456", fadeName: null, fadeAngle: 10 }]);
    await ada.call("undo_last_change", { canvasId });
    expect(await shapesOn(canvasId)).toMatchObject([{ ...is, fade: "#008800", fadeName: "g" }]);
  });

  it("is given, read, copied and undone by assistants", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [of, box] = (await add(bo, frame(), rect(20, { fill: "#ff0000" }))) as [string, string];
    const ada = await server.assistant(token);
    const styles = async () => ((await ada.call("get_canvas", { canvasId })) as { shapes: { id: string; style: object }[] }).shapes;
    expect((await styles()).find((s) => s.id === box)!.style).not.toHaveProperty("fillOpacity"); // nothing to say
    await ada.call("update_item", { canvasId, itemId: box, style: { fillOpacity: 0.25 } });
    expect((await styles()).find((s) => s.id === box)!.style).toMatchObject({ fill: "#ff0000", fillOpacity: 0.25 });
    await ada.call("copy_frame", { canvasId, frame: of, copies: [{ name: "B" }] });
    expect((await shapesOn(canvasId)).filter((s) => s.type === "rect").map((s) => s.fillOpacity)).toEqual([0.25, 0.25]);
    const [, page] = await ada.texts("get_frame_html", { canvasId, frameId: of });
    expect(page).toContain("background-color: rgb(255 0 0 / 25%)");
    await ada.call("undo_last_change", { canvasId });

    await ada.call("update_item", { canvasId, itemId: box, style: { fillOpacity: 0.5 } });
    await bo.ask({ type: "shape.update", shapeId: box, fill: "#00ff00" }); // someone's own since
    await ada.call("undo_last_change", { canvasId });
    expect((await shapesOn(canvasId)).find((s) => s.id === box)).toMatchObject({ fill: "#00ff00", fillOpacity: 0.25 });
  });
});
