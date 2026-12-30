import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { App, gone, isLive, polling, shows } from "./browserkit.js";

const app = App.forTests();

/** Bo on a phone, on a canvas of Olga's with a box in the middle. */
async function onPhone(width: number, height: number): Promise<Page> {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  await olga.ask({ type: "canvas.rename", canvasId, name: "Plans for the summer" });
  await olga.ask({ type: "shape.create", shapeType: "rect", x: 60, y: 420, w: 120, h: 80, text: "Box" });
  const page = await app.open("Bo", `/c/${canvasId}`, { viewport: { width, height }, isMobile: true, hasTouch: true });
  await isLive(page);
  await shows(page.getByText("Box", { exact: true }));
  return page;
}
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).first();
const newComment = (page: Page) => page.getByRole("dialog", { name: "New comment" });
/** All of it's between these edges, with some room to spare. */
async function fits(what: Locator, left: number, right: number): Promise<void> {
  const box = (await what.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(left + 8);
  expect(box.x + box.width).toBeLessThanOrEqual(right - 7);
}

describe.each([
  ["upright", 390, 844],
  ["small and upright", 360, 640],
  ["on its side", 844, 390],
])("on a phone, %s", (_, width, height) => {
  it("the canvas's menu and a shape's colours can be reached with the shape selected", async () => {
    const page = await onPhone(width, height);
    await page.getByText("Box", { exact: true }).tap();
    const bar = page.getByRole("toolbar", { name: "Selected item" });
    await shows(bar);
    const edges = (await bar.boundingBox())!;
    for (const colour of await bar.getByRole("radiogroup", { name: "Fill" }).getByRole("radio").all()) {
      const { x, width: wide } = (await colour.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(edges.x);
      expect(x + wide).toBeLessThanOrEqual(edges.x + edges.width);
    }

    await button(page, /^Actions for/).tap();
    const menu = page.getByRole("menu");
    await fits(menu, 0, width);
    for (const item of await menu.getByRole("menuitem").all()) await item.tap({ trial: true });
  });

  it("a new comment's box fits, is ready to write in, and leaves the canvas where it was", async () => {
    const page = await onPhone(width, height);
    const box = page.getByText("Box", { exact: true });
    const place = async () => {
      const { x, y } = (await box.boundingBox())!;
      return [Math.round(x), Math.round(y)];
    };
    const start = await place();
    const tools = (await page.getByRole("toolbar", { name: "Canvas tools" }).boundingBox())!;
    const canvas = (await page.getByRole("region", { name: "Canvas", exact: true }).boundingBox())!;
    /** Taps just beside the tools, where there's no room for the pin and its box, and where the box won't be under the finger. */
    const comment = async () => {
      await button(page, /^Comment/).tap();
      await page.touchscreen.tap(tools.x + tools.width + 8, height * 0.6);
      await shows(newComment(page));
    };
    await comment();
    await expect.poll(place, polling).not.toEqual(start);
    const pin = newComment(page).locator("xpath=..");
    expect((await pin.boundingBox())!.x).toBeGreaterThanOrEqual(tools.x + tools.width + 4);
    await fits(newComment(page), tools.x + tools.width, canvas.x + canvas.width);
    await page.keyboard.type("Bigger?"); // without a tap on it
    await expect.poll(() => newComment(page).locator("textarea").inputValue(), polling).toBe("Bigger?");

    await newComment(page).getByRole("button", { name: "Cancel" }).tap();
    await gone(newComment(page));
    await expect.poll(place, polling).toEqual(start);

    await comment();
    await page.keyboard.type("Bigger?");
    await newComment(page).getByRole("button", { name: "Send" }).tap();
    await shows(page.getByText("Bigger?"));
    expect(await place()).not.toEqual(start); // its pin stays in view
  });
});

it("a cancelled comment doesn't take back the canvas from someone who has moved it", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  await olga.ask({ type: "note.create", x: 0, y: 0, color: "yellow", text: "Buy milk" });
  const page = await app.open("Bo", `/c/${canvasId}`);
  await isLive(page);
  const note = page.getByText("Buy milk");
  await shows(note);
  const x = async () => Math.round((await note.boundingBox())!.x);
  const start = await x();
  const canvas = (await page.getByRole("region", { name: "Canvas", exact: true }).boundingBox())!;
  await page.keyboard.press("c");
  await page.keyboard.press("Escape");
  await button(page, /^Comment/).click();
  await page.mouse.click(canvas.x + canvas.width - 30, canvas.y + 300);
  await shows(newComment(page));
  await expect.poll(x, polling).not.toBe(start);
  const revealed = await x();
  await page.mouse.move(canvas.x + 300, canvas.y + 500);
  await page.mouse.wheel(-120, 0);
  await expect.poll(x, polling).not.toBe(revealed);
  const moved = await x();
  await newComment(page).locator("textarea").press("Escape");
  await gone(newComment(page));
  expect(await x()).toBe(moved);
});
