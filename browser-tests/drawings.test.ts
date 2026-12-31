import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { App, isLive, shows } from "./browserkit.js";

const app = App.forTests();

type Item = Record<string, unknown> & { type: string; x: number; y: number; w: number; h: number };
const itemsOn = async (canvasId: string): Promise<Item[]> =>
  ((await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: Item[] }).items;
/** Chooses a file with the Image tool. */
const choose = (page: Page, name: string, code: string) =>
  page.locator('input[type=file][accept="image/*"]').setInputFiles({ name, mimeType: "image/svg+xml", buffer: Buffer.from(code) });

/** What logos and icons are made of; and what a file shouldn't be able to do. */
const LOGO = `<?xml version="1.0"?><!-- Made by hand --><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" viewBox="0 0 100 50" onload="parent.document.title='Taken'">
<script>parent.document.title = "Taken"</script><style>.ring{fill:#c2410c;fill-rule:evenodd}</style>
<defs><clipPath id="all"><rect width="100" height="50"/></clipPath><g id="dot"><circle r="2" fill="#0f766e" onclick="parent.document.title='Taken'"/></g></defs>
<g clip-path="url(#all)"><rect x="5" y="5" width="20" height="10" rx="2" fill="#1d4ed8"/><path class="ring" d="M30 5h20v20h-20zM35 10h10v10h-10z"/>
<g transform="translate(60 5) scale(2)" fill="none" stroke="#111827" stroke-width="1.5"><path d="M0 5a5 5 0 0 1 10 0"/><circle cx="5" cy="10" r="2" opacity=".4"/></g>
<use xlink:href="#dot" x="10" y="40"/><use href="#dot" x="20" y="40"/><path d="M0 0h9v9z" display="none"/></g><path d="M200 0h9v9z"/></svg>`;

it("an SVG file becomes shapes in a frame, that everyone sees, and that one Undo removes", async () => {
  const {
    canvasId,
    pages: [ada, bo],
  } = await app.together("Ada", "Bo");
  await choose(ada, "Our logo.svg", LOGO);
  await shows(bo.getByRole("img", { name: "Frame: Our logo" }));
  const items = await itemsOn(canvasId);
  const [frame] = items as [Item];
  const at = (i: Item) => ({ ...i, x: Math.round((i.x - frame.x) * 10) / 10, y: Math.round((i.y - frame.y) * 10) / 10 });
  // The hole goes round the other way from what it's in, though in the file both go the same way.
  expect(items[2]!.points).toEqual([0, 0, 40, 0, 40, 40, 0, 40, 10, 30, 30, 30, 30, 10, 10, 10]);
  // Twice as large as it's measured in, as it says.
  expect(items.map(at)).toMatchObject([
    { type: "frame", text: "Our logo", w: 200, h: 100, fillOpacity: 0, scales: true },
    { type: "rect", x: 10, y: 10, w: 40, h: 20, radius: 4, fill: "#1d4ed8", stroke: null },
    { type: "path", x: 60, y: 10, w: 40, h: 40, fill: "#c2410c", starts: [4], closed: true },
    { type: "path", x: 120, y: 10, w: 40, h: 20, stroke: "#111827", strokeWidth: 6 },
    { type: "path", x: 132, y: 42, w: 16, h: 16, stroke: "#111827", strokeWidth: 6, fillOpacity: 0.4 },
    { type: "ellipse", x: 16, y: 76, w: 8, h: 8, fill: "#0f766e" },
    { type: "ellipse", x: 36, y: 76, w: 8, h: 8, fill: "#0f766e" },
  ]);
  expect(items).toHaveLength(7);
  expect(await ada.title()).not.toBe("Taken");
  expect(await ada.locator("iframe").count()).toBe(0);
  // Its frame has nothing behind it, until it gets a colour.
  const looks = () =>
    bo.evaluate<string>(
      "(({ backgroundColor, borderTopColor }) => `${backgroundColor} ${borderTopColor}`)(getComputedStyle(document.querySelector('[data-frame-box]')))",
    );
  expect(await looks()).toBe("rgba(255, 255, 255, 0) rgba(0, 0, 0, 0)");
  await ada.getByRole("radio", { name: "#dcfce7" }).click();
  await expect.poll(looks).toMatch(/^rgb\(220, 252, 231\) (?!rgba\(0, 0, 0, 0\))/);
  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(looks).toBe("rgba(255, 255, 255, 0) rgba(0, 0, 0, 0)");
  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => bo.locator("[data-shape]").count()).toBe(0);
});

it("an icon's hole can be changed by its points, and goes with its last three", async () => {
  const canvasId = await app.server.canvas("Olga");
  const page = await app.open("Ada", `/c/${canvasId}`, { permissions: ["clipboard-read", "clipboard-write"] });
  await isLive(page);
  // Pasted, as a web page has it: without what makes it a file.
  const icon = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0zM6 6v12h12z"/></svg>';
  await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(icon)})`);
  await page.keyboard.press("ControlOrMeta+v");
  const shape = page.locator("[data-shape]");
  await shows(shape);
  expect(await itemsOn(canvasId)).toMatchObject([{ type: "path", w: 120, h: 120, fill: "#000000", starts: [4], text: "Drawing" }]);
  await expect.poll(() => page.getByRole("button", { name: "Open shape" }).count()).toBe(0);
  await page.getByRole("button", { name: "Edit points" }).click();
  const points = page.getByRole("button", { name: /^Point \d+ of/ });
  await page.getByRole("button", { name: "Add a point after point 7" }).click();
  await expect.poll(() => points.count()).toBe(8);
  for (const [name, left] of [
    ["Point 8 of 8", 7],
    ["Point 7 of 7", 4],
  ] as const) {
    await page.getByRole("button", { name }).click();
    await page.keyboard.press("Delete");
    await expect.poll(() => points.count()).toBe(left);
  }
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => points.count()).toBe(7);
  expect(await itemsOn(canvasId)).toMatchObject([{ starts: [4] }]);
});

it("a drawing that shapes can't show stays a picture, and says why", async () => {
  const {
    pages: [ada],
  } = await app.together("Ada", "Bo");
  const shine =
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><radialGradient id="g"><stop stop-color="red"/><stop offset="1"/></radialGradient><path fill="url(#g)" d="M0 0h80v40z"/></svg>';
  await choose(ada, "Shine.svg", shine);
  await shows(ada.getByText("“Shine” is added as a picture: it has a round gradient, which shapes can't show."));
  await shows(ada.getByRole("img", { name: "Shine" }));
  expect(await ada.locator("[data-shape]").count()).toBe(0);
});

it("a drawing is resized as one by a corner, as it's shown on the way, and undone exactly", async () => {
  const {
    canvasId,
    pages: [ada, bo],
  } = await app.together("Ada", "Bo");
  await choose(ada, "Our logo.svg", LOGO);
  const frame = ada.getByRole("img", { name: "Frame: Our logo" });
  await shows(frame);
  const before = await itemsOn(canvasId);
  const parts = ada.locator("[data-shape]");
  const boxes = () => Promise.all(Array.from({ length: 7 }, async (_, i) => (await parts.nth(i).boundingBox())!));
  expect(await frame.locator("[data-handle]").count()).toBe(4); // it keeps its shape: corners only
  const [was, corner] = [await boxes(), (await frame.locator("[data-handle]").nth(2).boundingBox())!];
  await ada.mouse.move(corner.x + 6, corner.y + 6);
  await ada.mouse.down();
  await ada.mouse.move(corner.x + 56, corner.y + 31, { steps: 4 });
  const during = await boxes();
  await ada.mouse.move(corner.x + 106, corner.y + 56, { steps: 4 });
  const shown = await boxes();
  await ada.mouse.up();
  await expect.poll(async () => (await bo.locator("[data-frame-box]").boundingBox())!.width).toBeCloseTo(300, 0);
  await expect.poll(() => ada.evaluate<string>("[...document.querySelectorAll('[data-shape]')].map((el) => el.style.scale).join('')")).toBe("");
  const after = await boxes();
  for (const [i, box] of after.entries())
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(box[key] - shown[i]![key]), `${i} ${key}`).toBeLessThan(1);
      const by = key === "x" || key === "y" ? was[0]![key] + (was[i]![key] - was[0]![key]) * 1.25 : was[i]![key] * 1.25;
      expect(Math.abs(during[i]![key] - by), `halfway ${i} ${key}`).toBeLessThan(1);
    }
  expect(await itemsOn(canvasId)).toMatchObject([
    { w: 300, h: 150 },
    { w: 60, h: 30, radius: 6 },
    { w: 60, h: 60 },
    { strokeWidth: 9 },
    { w: 24, strokeWidth: 9 },
    { w: 12, h: 12 },
    { w: 12 },
  ]);
  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await bo.locator("[data-frame-box]").boundingBox())!.width).toBeCloseTo(200, 0);
  expect(await itemsOn(canvasId)).toEqual(before);
  // Turned off, a side moves by itself.
  await ada.getByRole("button", { name: "Edit frame" }).click();
  await ada.getByRole("checkbox", { name: "Resize what's in it too" }).uncheck();
  await expect.poll(() => frame.locator("[data-handle]").count()).toBe(8);
});
