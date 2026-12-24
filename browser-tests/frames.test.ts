import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { App, isLive, shows } from "./browserkit.js";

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
