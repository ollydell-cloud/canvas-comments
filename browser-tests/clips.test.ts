import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { App, type Colour, coloursAt, isLive, shows } from "./browserkit.js";

const app = App.forTests();

const at = (shapeType: string, x: number, y: number, w: number, h: number, more: object = {}) => ({ type: "shape.create", shapeType, x, y, w, h, ...more });
const RED = "#ff0000";
const name = ([r, g, b]: Colour) =>
  r > 200 && g < 60 && b < 60 ? "red" : g > 120 && r < 60 && b < 60 ? "green" : b > 200 && r < 60 && g < 60 ? "blue" : "none";

it("a frame cuts off what sticks out of it the same on the canvas and as a web page, and not what's selected", async () => {
  const { Cleo: token } = await app.server.tokens({ Cleo: "edit" }); // first: it starts the server again
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const made = await olga.ask({
    type: "items.create",
    items: [
      at("frame", -200, -150, 400, 300, { text: "Card", fill: "#ffffff", stroke: "#0000ff", strokeWidth: 8, radius: 60, clips: true }),
      at("rect", -260, -200, 520, 260, { fill: RED, stroke: null, radius: 0, text: "" }), // larger than the frame
      at("rect", 90, 60, 160, 40, { fill: "#009900", stroke: null, radius: 0, text: "", rotation: 45 }),
      at("frame", -150, 80, 100, 100, { text: "Low", fill: "#009900", stroke: null, clips: true }), // over the bottom edge
      at("rect", -130, 110, 60, 60, { fill: RED, stroke: null, radius: 0, text: "" }), // and over it, inside the inner one
    ],
  } as never);
  const ids = (made as unknown as { items: { item: { id: string } }[] }).items.map((i) => i.item.id);
  const page = await app.open("Ada", `/c/${canvasId}`, { viewport: { width: 1300, height: 900 } });
  await isLive(page);
  const card = (await page.locator(`[data-shape="${ids[0]}"]`).boundingBox())!;
  // Every 16 across the frame and round it: [from its left, from its top].
  const places = Array.from({ length: 30 }, (_, i) => -32 + i * 16).flatMap((x) =>
    Array.from({ length: 24 }, (_, j) => ({ x: x + 0.5, y: -32 + j * 16 + 0.5 })),
  );
  const looks = async (on: Page, { x, y }: { x: number; y: number }) =>
    (
      await coloursAt(
        on,
        places.map((p) => ({ x: x + p.x, y: y + p.y })),
      )
    ).map(name);
  const canvas = await looks(page, card);
  const seen = (x: number, y: number) => canvas[places.findIndex((p) => p.x === x + 0.5 && p.y === y + 0.5)];
  expect([seen(-16, 96), seen(192, -16), seen(0, 0), seen(192, 48), seen(0, 96), seen(64, 256), seen(96, 272), seen(96, 304)]).toEqual([
    "none",
    "none",
    "none",
    "red",
    "blue",
    "green",
    "red",
    "none",
  ]);

  const ada = await app.server.assistant(token!);
  const [, code] = await ada.texts("get_frame_html", { canvasId, frameId: ids[0] });
  const plain = await page.context().newPage();
  await plain.setViewportSize({ width: 1300, height: 900 });
  await plain.setContent(code!);
  const html = await looks(plain, (await plain.locator("main").boundingBox())!);
  // A point on an edge may be either.
  expect(html.flatMap((c, i) => (c === canvas[i] ? [] : [`${places[i]!.x},${places[i]!.y}: ${canvas[i]} and ${c}`])).length).toBeLessThan(8);
  await plain.close();

  // Where it's cut off, there's nothing to click. Selected, it shows whole.
  const outside = { x: card.x - 40, y: card.y + 100 };
  const there = async () => name((await coloursAt(page, [outside]))[0]!);
  await page.mouse.click(outside.x, outside.y);
  expect(await page.locator("[data-ring]").count()).toBe(0);
  await page.mouse.click(card.x + 200, card.y + 100);
  await expect.poll(there).toBe("red");
  await page.keyboard.press("Escape");
  await expect.poll(there).toBe("none");
});

it("is a frame's setting, that everyone sees and Undo takes back, and follows the frame while it's resized", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  await olga.ask({
    type: "items.create",
    items: [at("frame", -200, -150, 300, 200, { text: "Card" }), at("rect", -100, -100, 300, 100, { fill: RED, stroke: null, text: "" })],
  } as never);
  const [ada, bo] = [await app.open("Ada", `/c/${canvasId}`), await app.open("Bo", `/c/${canvasId}`)];
  await Promise.all([isLive(ada), isLive(bo)]);
  const frame = ada.locator('[data-shape][aria-label="Frame: Card"]');
  const box = (await frame.boundingBox())!;
  const red = async (page: Page, x: number) => name((await coloursAt(page, [{ x: box.x + x, y: box.y + 100 }]))[0]!);
  // The middle of the box has to be in the frame: at 250 of its 300.
  expect([await red(bo, 290), await red(bo, 310)]).toEqual(["red", "red"]);
  await ada.mouse.click(box.x + 20, box.y + 180);
  await ada.getByRole("button", { name: "Edit frame" }).click();
  await ada.getByRole("checkbox", { name: "Cut off what sticks out" }).check();
  await expect.poll(() => red(bo, 310)).toBe("none");
  expect(await red(bo, 290)).toBe("red");
  await ada.getByRole("button", { name: "Close the shape editor" }).click();

  const handle = (await frame.locator("[data-handle]").nth(5).boundingBox())!; // the right side
  await ada.mouse.move(handle.x + 6, handle.y + 6);
  await ada.mouse.down();
  await ada.mouse.move(handle.x + 46, handle.y + 6, { steps: 3 });
  await expect.poll(() => red(ada, 325)).toBe("red");
  expect(await red(ada, 355)).toBe("none");
  expect(await red(bo, 325)).toBe("none");
  await ada.mouse.up();
  await expect.poll(() => red(bo, 325)).toBe("red");
  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => red(bo, 325)).toBe("none");
  await expect.poll(() => red(ada, 325)).toBe("none");
  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => red(bo, 355)).toBe("red");
});

it("an SVG file that cuts off its parts at its edges becomes a frame that does", async () => {
  const {
    canvasId,
    pages: [ada],
  } = await app.together("Ada", "Bo");
  const choose = (file: string, code: string) =>
    ada.locator('input[type=file][accept="image/*"]').setInputFiles({ name: file, mimeType: "image/svg+xml", buffer: Buffer.from(code) });
  const svg = (circle: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#eee"/><circle ${circle} fill="red"/></svg>`;
  await choose("Sun.svg", svg('cx="180" cy="80" r="60"'));
  await shows(ada.getByRole("img", { name: "Frame: Sun" }));
  const { items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: object[] };
  expect(items).toMatchObject([
    { type: "frame", w: 200, h: 100, clips: true, scales: true },
    { type: "rect", w: 200 },
    { type: "ellipse", w: 120, h: 120 },
  ]);
  await choose("Dusk.svg", svg('cx="220" cy="80" r="60"'));
  await shows(ada.getByText("“Dusk” is added as a picture: it has parts cut off at its edges, which shapes can't show."));
});
