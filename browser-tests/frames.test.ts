import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { App, drag, gone, isAt, isLive, placeOf, shows } from "./browserkit.js";

const app = App.forTests();

/** Bo's page, with a frame of Olga's on it selected: blue, with a heading and a sticky note. */
async function frameSelected(): Promise<Page> {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  await olga.ask({ type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 500, h: 300, text: "Hero", fill: "#1d4ed8" });
  await olga.ask({ type: "shape.create", shapeType: "text", x: 40, y: 40, w: 300, h: 60, text: "Fresh <b>bread</b>", fontSize: 32 });
  await olga.ask({ type: "note.create", x: 300, y: 100, color: "yellow", text: "Is this right?" });
  const page = await app.open("Bo", `/c/${canvasId}`, { acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  await isLive(page);
  await page.getByRole("img", { name: "Frame: Hero" }).click({ position: { x: 20, y: 20 } });
  return page;
}
async function download(page: Page, as: string): Promise<{ name: string; file: Buffer }> {
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: as }).click()]);
  return { name: saved.suggestedFilename(), file: await readFile(await saved.path()) };
}

it("a frame is saved as an image with what's in it", async () => {
  const page = await frameSelected();
  const { name, file } = await download(page, "Download as image");
  expect(name).toBe("Hero.png");
  const colour = await page.evaluate(`(async () => {
    const img = new Image();
    img.src = "data:image/png;base64,${file.toString("base64")}";
    await img.decode();
    const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
    ctx.drawImage(img, 0, 0);
    return [img.width, img.height, ...ctx.getImageData(20, 20, 1, 1).data];
  })()`);
  expect(colour).toEqual([1000, 600, 0x1d, 0x4e, 0xd8, 255]);
});

it("a frame is saved and copied as a web page, which says what it leaves out", async () => {
  const page = await frameSelected();
  const { name, file } = await download(page, "Download as HTML");
  expect(name).toBe("Hero.html");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await shows(page.getByText("The HTML leaves out 1 sticky note."));
  await page.getByRole("menuitem", { name: "Copy HTML" }).click();
  await shows(page.getByRole("menuitem", { name: "Copied" }));
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe(file.toString());
  await page.keyboard.press("Escape");

  await page.setContent(file.toString());
  await shows(page.getByText("Fresh <b>bread</b>", { exact: true }));
  expect(await page.getByRole("main").boundingBox()).toMatchObject({ width: 500, height: 300 });
  expect(await page.getByText("Is this right?").count()).toBe(0);
});

it("a page dragged over another leaves both whole, and Undo puts it back", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const at = { type: "shape.create", y: 0 } as const;
  const layout = { direction: "column", gap: 10, padding: 20, align: "start", length: "fit", justify: "start", wrap: false } as const;
  const words = (page: string, x: number) => [
    { ...at, shapeType: "frame", x, w: page === "One" ? 600 : 300, h: 300, text: page, layout } as const,
    { ...at, shapeType: "text", x: x + 20, y: 20, w: 200, h: 40, text: `${page} title` } as const,
    { ...at, shapeType: "rect", x: x + 20, y: 90, w: 200, h: 60, text: `${page} button` } as const,
  ];
  await olga.ask({ type: "items.create", items: [...words("One", 700), ...words("Two", 300)] });
  const page = await app.open("Bo", `/c/${canvasId}`);
  await isLive(page);
  const names = ["One title", "One button", "Two title", "Two button"];
  const places = () => Promise.all(names.map((text) => placeOf(page.getByText(text, { exact: true }))));
  const start = await places();
  const label = await page.getByText("One", { exact: true }).first().boundingBox();
  const from = { x: label!.x + 10, y: label!.y + label!.height / 2 };
  // One is the wider, so by places alone what's over Two would be Two's.
  const shift = (start[2]!.x - start[0]!.x) * 0.9;
  await drag(page, from, { x: from.x + shift, y: from.y + 10 });
  await isAt(page.getByText("One title", { exact: true }), { x: start[0]!.x + shift, y: start[0]!.y + 10 });
  await olga.ask({ type: "note.create", x: -600, y: 0, color: "yellow", text: "Something else" });
  await shows(page.getByText("Something else"));
  const over = await places();
  expect(over[1]!.x - over[0]!.x).toBeCloseTo(start[1]!.x - start[0]!.x, 0);
  expect(over.slice(2)).toEqual(start.slice(2));

  await page.keyboard.press("ControlOrMeta+z");
  for (const [i, text] of names.entries()) await isAt(page.getByText(text, { exact: true }), start[i]!);
});

it("a frame gets an outline and corners, which everyone sees and its web page has", async () => {
  const { canvasId, pages } = await app.together("Bo", "Eve");
  const [bo, eve] = pages;
  const olga = await app.server.person("Olga", canvasId);
  const frame = { type: "shape.create", shapeType: "frame" } as const;
  await olga.ask({ ...frame, x: 0, y: 0, w: 400, h: 300, text: "Page" });
  await olga.ask({ ...frame, x: 50, y: 60, w: 200, h: 120, text: "Card" });
  await olga.ask({ type: "colour.put", colour: { id: "b", name: "Brand", value: "#ff0000" } });
  const look = (page: Page) =>
    page.evaluate(`(() => {
      const box = document.querySelector('[data-shape][aria-label="Frame: Card"] [data-frame-box]');
      const { borderTopWidth, borderTopColor, borderTopLeftRadius } = getComputedStyle(box);
      return [borderTopWidth, borderTopColor, borderTopLeftRadius].join(" ");
    })()`);
  await bo.getByText("Card", { exact: true }).click();
  await bo.getByRole("button", { name: "Edit frame" }).click();
  const editor = bo.getByRole("dialog", { name: "Edit frame" });
  await shows(editor);
  expect(await editor.getByText(/Text colour|Turn/).count()).toBe(0); // which a frame doesn't have
  await editor.getByRole("radiogroup", { name: "Outline" }).getByRole("radio", { name: "Brand" }).click();
  await editor.getByRole("slider", { name: "Thickness" }).fill("4");
  await expect.poll(() => look(eve)).toBe("4px rgb(255, 0, 0) 8px"); // sent, so the next is an undo step of its own
  await editor.getByRole("slider", { name: "Corners" }).fill("30");
  for (const page of pages) await expect.poll(() => look(page)).toBe("4px rgb(255, 0, 0) 30px");

  // Its own colours open in the same place, instead.
  await bo.getByRole("button", { name: "Colours in this frame" }).click();
  await gone(editor);
  await shows(bo.getByLabel("Change Brand in this frame"));
  await bo.getByRole("button", { name: "Edit frame" }).click();
  await shows(editor);
  await gone(bo.getByLabel("Change Brand in this frame"));
  await bo.getByRole("button", { name: "Edit frame" }).click();
  await gone(editor);

  await eve.getByText("Page", { exact: true }).click();
  const { file } = await download(eve, "Download as HTML");
  expect(file.toString()).toContain("box-shadow: inset 0 0 0 4px var(--brand)");
  await bo.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => look(eve)).toBe("4px rgb(255, 0, 0) 8px");
});
