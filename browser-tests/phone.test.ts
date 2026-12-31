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

/** Whether it can be pressed in its middle: nothing's over it, and it isn't cut off. */
const free = (what: Locator) =>
  what.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const page = globalThis as unknown as { document: { elementFromPoint(x: number, y: number): typeof el | null } };
    return el.contains(page.document.elementFromPoint(x + width / 2, y + height / 2));
  });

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
    await bar.getByRole("button", { name: "Colour" }).tap();
    await fits(page.getByRole("dialog", { name: "Colour" }), 0, width);
    const chosen = page.getByRole("dialog", { name: "Colour" });
    const edges = (await chosen.boundingBox())!;
    for (const colour of await chosen.getByRole("radiogroup", { name: "Fill" }).getByRole("radio").all()) {
      const { x, width: wide } = (await colour.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(edges.x);
      expect(x + wide).toBeLessThanOrEqual(edges.x + edges.width);
    }
    await chosen.getByRole("radio", { name: "No fill" }).tap();
    await gone(chosen);
    await shows(bar); // still selected

    await button(page, /^Actions for/).tap();
    const menu = page.getByRole("menu");
    await fits(menu, 0, width);
    for (const item of await menu.getByRole("menuitem").all()) await item.tap({ trial: true });
  });

  it("shows only what's used most, with the rest under More and ⋯", async () => {
    const page = await onPhone(width, height);
    // The top is one row, and the panel starts closed.
    expect((await page.getByRole("banner").boundingBox())!.height).toBeLessThan(56);
    await gone(page.locator("#comments-panel"));
    const tools = page.getByRole("toolbar", { name: "Canvas tools" });
    expect(await tools.getByRole("button").count()).toBe(7);
    const undo = page.getByRole("group", { name: "Undo and redo" });
    const zoom = page.getByRole("group", { name: "Canvas controls" });
    expect(await zoom.getByRole("button").evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => b.textContent))).toEqual(["Fit", "Map"]);
    for (const what of [...(await tools.getByRole("button").all()), ...(await undo.getByRole("button").all())]) expect(await free(what)).toBe(true);
    for (const name of ["Layers", "AI assistant", "Zoom to fit", "Map", "Comments"])
      expect([name, await free(button(page, new RegExp(`^${name}`)))]).toEqual([name, true]);

    await button(page, "More tools").tap();
    const more = page.getByRole("menu", { name: "More tools" });
    await fits(more, 0, width);
    expect(await more.getByRole("menuitem").count()).toBe(9);
    for (const item of await more.getByRole("menuitem").all()) expect(await free(item)).toBe(true);
    await more.getByRole("menuitem", { name: "Highlighter" }).tap();
    await gone(more);
    await shows(button(page, "More tools: Highlighter"));
    await shows(page.getByRole("radiogroup", { name: "Highlighter colour" }));

    // What was in the top row is in the canvas's menu.
    await button(page, /^Actions for/).tap();
    await page.getByRole("menuitem", { name: "Theme: System" }).tap();
    await page.getByRole("menuitem", { name: "Theme: Light" }).tap(); // the menu stays open for these
    await page.getByRole("menuitem", { name: "History" }).tap();
    await shows(page.getByRole("dialog", { name: /History/ }));
  });

  it("a selected shape's other options are under ⋯, and Escape closes only those", async () => {
    const page = await onPhone(width, height);
    await page.getByText("Box", { exact: true }).tap();
    const bar = page.getByRole("toolbar", { name: "Selected item" });
    await bar.getByRole("button", { name: "More", exact: true }).tap();
    const rest = page.getByRole("dialog", { name: "More", exact: true });
    const tools = (await page.getByRole("toolbar", { name: "Canvas tools" }).boundingBox())!;
    await fits(rest, tools.x + tools.width, width);
    await page.keyboard.press("Escape");
    await gone(rest);
    await shows(bar); // still selected
    await bar.getByRole("button", { name: "More", exact: true }).tap();
    await rest.getByRole("button", { name: "Bold" }).tap(); // and it stays open
    await rest.locator('[aria-label="Bold"][aria-pressed="true"]').waitFor();
    await page.keyboard.press("Escape");
    await gone(rest);
    await shows(bar);
    await bar.getByRole("button", { name: "More", exact: true }).tap();
    await rest.getByRole("button", { name: "Edit shape" }).tap();
    await gone(rest);
    await shows(page.getByRole("dialog", { name: "Edit rectangle" }));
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
      await button(page, "Comment (C)").tap();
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

it("whatever is selected on a small phone, its options are one row", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const shape = { type: "shape.create", x: -60, y: 0, w: 120, h: 80 } as const;
  const kinds = {
    shape: [
      { ...shape, shapeType: "rect" },
      { ...shape, shapeType: "text", text: "Text" },
      { ...shape, shapeType: "line", h: 20, strokeWidth: 20 },
      { ...shape, shapeType: "path", points: [0, 80, 60, 0, 120, 80], closed: true, fill: "#dbeafe" },
    ],
    note: [{ type: "note.create", x: -60, y: 0, color: "yellow", text: "Note" }],
    diagram: [{ type: "diagram.create", x: -60, y: 0, source: "graph TD; A-->B" }],
    widget: [{ type: "widget.create", x: -150, y: 0, feedId: "sim.riders", view: "kpi" }],
    model: [{ type: "model.create", x: -100, y: 0, assetId: "cube" }],
    checklist: [{ type: "checklist.create", x: -100, y: 0, title: "To do" }],
    stroke: [{ type: "stroke.create", points: [-60, 40, 60, 40], color: "yellow", width: 24 }],
    video: [{ type: "video.create", x: -100, y: 0, url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" }],
  } as const;
  const page = await app.open("Bo", `/c/${canvasId}`, { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  await isLive(page);
  const bar = page.getByRole("toolbar", { name: "Selected item" });
  for (const [kind, all] of Object.entries(kinds)) {
    for (const make of all) {
      await olga.ask(make as Parameters<typeof olga.ask>[0]);
      const item = page.locator(`[data-${kind}]`);
      await shows(item);
      const { x, y, width, height } = (await item.boundingBox())!;
      await page.touchscreen.tap(x + width / 2, y + (/shape|stroke|model|diagram/.test(kind) ? height * 0.6 : 8));
      await shows(bar);
      const points = bar.getByRole("button", { name: "Edit points" });
      if (await points.count()) {
        await points.tap(); // which brings its own buttons
        await shows(bar.getByRole("button", { name: "Delete point" }));
      }
      const box = (await bar.boundingBox())!;
      expect([kind, box.height < 50, box.x > 64, box.x + box.width <= 345]).toEqual([kind, true, true, true]);
      await bar.getByRole("button", { name: /^Delete (?!point)/ }).tap();
      await gone(item);
    }
  }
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
