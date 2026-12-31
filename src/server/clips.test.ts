import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import type { NewItemMessage, ServerMessage, Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** Frames that cut off what sticks out (`clips`), over real connections to the whole server: people, linked copies and assistants. */

let server: TestServer;
let token: string;
beforeAll(async () => {
  server = await TestServer.start();
  token = (await server.tokens({ Ada: "edit" })).Ada!;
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
async function shapesOn(canvasId: string): Promise<Map<string, Shape>> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const { shapes } = await visitor.sees("snapshot");
  visitor.leave();
  return new Map(shapes.map((s) => [s.id, s]));
}
const corner = async (canvasId: string, id: string) => {
  const { x, y } = (await shapesOn(canvasId)).get(id)!;
  return [x, y];
};

it("only a frame cuts off what sticks out, and what's larger then goes with it", async () => {
  const canvasId = await server.canvas("Olga");
  const bo = await server.person("Bo", canvasId);
  const ada = await server.assistant(token);
  /** As an assistant moves it, the server works out what goes with it. */
  const move = (x: number, y: number) => ada.call("move_items", { canvasId, moves: [{ itemId: id, x, y }] });
  const [id, large] = (await add(bo, at("frame", 0, 0, 100, 100), at("rect", -100, -50, 300, 200))) as [string, string];
  expect((await shapesOn(canvasId)).get(id)).toMatchObject({ clips: false });
  expect(errorOf(await bo.ask({ type: "shape.update", shapeId: large, clips: true }))).toContain("Only a frame cuts off");
  expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id, clips: "yes" } as never))).toContain("true or false");
  await move(10, 0);
  expect(await corner(canvasId, large)).toEqual([-100, -50]);
  await bo.ask({ type: "shape.update", shapeId: id, clips: true });
  await move(30, 5);
  expect(await corner(canvasId, large)).toEqual([-80, -45]);
  // With a layout, it grows round it.
  await bo.ask({
    type: "shape.update",
    shapeId: id,
    layout: { direction: "row", gap: 0, padding: 0, align: "start", length: "fit", justify: "start", wrap: false },
  });
  const [frame, inside] = [(await shapesOn(canvasId)).get(id)!, (await shapesOn(canvasId)).get(large)!];
  expect([frame.w, frame.h]).toEqual([300, 200]);
  expect([inside.x, inside.y]).toEqual([frame.x, frame.y]);
});

it("linked copies cut off as their component does, with what's larger than a frame in it", async () => {
  const canvasId = await server.canvas("Olga");
  const bo = await server.person("Bo", canvasId);
  const [card] = (await add(
    bo,
    at("frame", 0, 0, 300, 200, { text: "Card" }),
    at("frame", 20, 20, 80, 80, { clips: true, radius: 40 }),
    at("rect", -10, 0, 140, 120, { text: "Photo" }),
  )) as [string];
  await bo.ask({ type: "component.make", shapeId: card });
  const made = await bo.ask({ type: "component.copy", copies: [{ shapeId: card, x: 1000, y: 0 }] });
  if (made.type !== "items.added") throw new Error(errorOf(made));
  const copies = [...(await shapesOn(canvasId)).values()].filter((s) => s.x > 900);
  expect(copies.map((s) => [s.type, s.x, s.clips]).sort()).toEqual([
    ["frame", 1000, false],
    ["frame", 1020, true],
    ["rect", 990, false],
  ]);
  await bo.ask({ type: "shape.update", shapeId: card, clips: true });
  // Now also what's larger than the component itself is in it, and in its copy.
  await add(bo, at("rect", -50, -50, 400, 300, { text: "Sky" }));
  const now = [...(await shapesOn(canvasId)).values()].filter((s) => s.x > 900);
  expect(now.filter((s) => s.clips)).toHaveLength(2);
  expect(now.find((s) => s.text === "Sky")).toMatchObject({ x: 950, y: -50 });
  // The photo is in the frame that cuts it off there too.
  const ada = await server.assistant(token);
  const html = async (x: number) =>
    (
      await ada.texts("get_frame_html", {
        canvasId,
        frameId: [...(await shapesOn(canvasId)).values()].find((s) => s.x === x && s.y === 0 && s.type === "frame")!.id,
      })
    )[1];
  expect(await html(1000)).toContain("Photo");
  expect(await html(1000)).toBe(await html(0));
});

it("an assistant sets it, sees it, and undoes it", async () => {
  const canvasId = await server.canvas("Olga");
  const ada = await server.assistant(token);
  await ada.call("add_item", { canvasId, kind: "shape", x: 0, y: 0, w: 200, h: 100, style: { shapeType: "frame", clips: true } });
  const [frame] = [...(await shapesOn(canvasId)).values()] as [Shape];
  expect(frame.clips).toBe(true);
  const { shapes } = (await ada.call("get_canvas", { canvasId })) as { shapes: { style: object }[] };
  expect(shapes[0]!.style).toMatchObject({ clips: true });
  await ada.call("update_item", { canvasId, itemId: frame.id, style: { clips: false } });
  expect((await shapesOn(canvasId)).get(frame.id)!.clips).toBe(false);
  await ada.call("undo_last_change", { canvasId });
  expect((await shapesOn(canvasId)).get(frame.id)!.clips).toBe(true);
  expect(await (await fetch(`${server.url}/api/canvases/${canvasId}/file`)).json()).toMatchObject({ version: 8, items: [{ clips: true }] });
});
