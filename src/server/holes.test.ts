import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type NewItemMessage, type ServerMessage, type Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** Freeform shapes with holes (`starts`), over real connections to the whole server: people, linked copies, copies, HTML and assistants. */

let server: TestServer;
let token: string;
beforeAll(async () => {
  server = await TestServer.start();
  token = (await server.tokens({ Ada: "edit" })).Ada!;
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const points = [0, 0, 60, 0, 60, 60, 0, 60, 20, 20, 20, 40, 40, 40, 40, 20];
const ring = (more: object = {}): NewItemMessage =>
  ({ type: "shape.create", shapeType: "path", x: 20, y: 20, w: 60, h: 60, points, starts: [4], closed: true, fill: "#ff0000", ...more }) as NewItemMessage;
const frame: NewItemMessage = { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Card" };
async function add(person: Person, ...items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(errorOf(answer));
  return answer.items.map((i) => i.item.id);
}
async function shapesOn(canvasId: string): Promise<Shape[]> {
  const visitor = await server.person("Visitor", canvasId);
  const { shapes } = await visitor.sees("snapshot");
  visitor.leave();
  return shapes;
}
const pathsOn = async (canvasId: string) => (await shapesOn(canvasId)).filter((s) => s.type === "path");

describe("a freeform shape with a hole", () => {
  it("keeps it when it's saved, resized, copied with its canvas and downloaded, and can't be opened", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [id] = (await add(bo, ring())) as [string];
    await bo.ask({ type: "shape.update", shapeId: id, w: 90, h: 30 });
    expect(await pathsOn(canvasId)).toMatchObject([{ w: 90, h: 30, points, starts: [4] }]);
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, closed: false }))).toContain("has to stay closed");
    expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, starts: [2] }))).toContain("with its points");
    const copied = await bo.ask({ type: "canvas.copy", canvasId });
    if (copied.type !== "canvas.upsert") throw new Error(errorOf(copied));
    expect(await pathsOn(copied.canvas.id)).toMatchObject([{ points, starts: [4] }]);
    const file = (await (await fetch(`${server.url}/api/canvases/${canvasId}/file`)).json()) as { version: number; items: object[] };
    expect(file).toMatchObject({ version: 5, items: [{ points, starts: [4] }] });
    // Drawn again as one outline, it has none.
    await bo.ask({ type: "shape.update", shapeId: id, points: points.slice(0, 8) });
    expect(await pathsOn(canvasId)).toMatchObject([{ starts: null }]);
  });

  it("is in linked copies, and changes in them", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [of, hole] = (await add(bo, frame, ring())) as [string, string];
    await bo.ask({ type: "component.make", shapeId: of });
    await bo.ask({ type: "component.copy", copies: [{ shapeId: of, x: 500, y: 0 }] });
    expect((await pathsOn(canvasId)).map((s) => s.starts)).toEqual([[4], [4]]);
    const more = [...points, 5, 5, 5, 10, 10, 10];
    await bo.ask({ type: "shape.update", shapeId: hole, points: more, starts: [4, 8] });
    expect((await pathsOn(canvasId)).map((s) => [s.points, s.starts])).toEqual([
      [more, [4, 8]],
      [more, [4, 8]],
    ]);
  });

  it("is told as such to assistants, who can change its look, smooth it, copy it, draw it again and undo that", async () => {
    const canvasId = await server.canvas("Olga");
    const bo = await server.person("Bo", canvasId);
    const [of, id] = (await add(bo, frame, ring())) as [string, string];
    const ada = await server.assistant(token);
    const read = async () => ((await ada.call("get_canvas", { canvasId })) as { shapes: { id: string }[] }).shapes.find((s) => s.id === id)!;
    expect(await read()).toMatchObject({ outlines: 2, pointCount: 8, closed: true });
    expect(await read()).not.toHaveProperty("points"); // sent back, they'd be one outline
    await ada.call("update_item", { canvasId, itemId: id, style: { fill: "#00ff00" }, smooth: true });
    const [smooth] = await pathsOn(canvasId);
    expect(smooth).toMatchObject({ fill: "#00ff00", starts: [4] });
    expect(smooth!.curves!.slice(16).some((n) => n !== 0)).toBe(true);
    await ada.call("copy_frame", { canvasId, frame: of, copies: [{ name: "B" }] });
    expect((await pathsOn(canvasId)).map((s) => s.starts)).toEqual([[4], [4]]);
    const [, page] = await ada.texts("get_frame_html", { canvasId, frameId: of });
    expect(/<path d="([^"]*)"/.exec(page!)![1]!.match(/Z/g)).toHaveLength(2);

    await ada.call("update_item", { canvasId, itemId: id, points: [20, 20, 80, 20, 80, 80] });
    expect((await pathsOn(canvasId)).find((s) => s.id === id)).toMatchObject({ starts: null });
    await ada.call("undo_last_change", { canvasId });
    expect((await pathsOn(canvasId)).find((s) => s.id === id)).toMatchObject({ points: smooth!.points, curves: smooth!.curves, starts: [4] });

    // Drawn again by someone else since, it stays as they drew it: the hole's place would mean nothing there.
    await ada.call("update_item", { canvasId, itemId: id, points: [20, 20, 80, 20, 80, 80] });
    await bo.ask({ type: "shape.update", shapeId: id, points: [0, 0, 9, 0, 9, 9, 0, 9, 4, 4, 5, 5] });
    await ada.call("undo_last_change", { canvasId }).catch(() => {});
    expect((await pathsOn(canvasId)).find((s) => s.id === id)).toMatchObject({ points: [0, 0, 9, 0, 9, 9, 0, 9, 4, 4, 5, 5], starts: null });
  });
});
