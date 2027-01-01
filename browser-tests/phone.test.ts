import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { App, gone, isLive, pinWith, polling, shows } from "./browserkit.js";

const app = App.forTests();

const PHONE = { isMobile: true, hasTouch: true };

/** Bo on a canvas of Olga's with a box in the middle: in a small window on a computer, or on a phone. */
async function open(width: number, height: number, phone = {}) {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  await olga.ask({ type: "canvas.rename", canvasId, name: "Plans for the summer" });
  await olga.ask({ type: "shape.create", shapeType: "rect", x: 60, y: 420, w: 120, h: 80, text: "Box" });
  const page = await app.open("Bo", `/c/${canvasId}`, { viewport: { width, height }, ...phone });
  await isLive(page);
  await shows(page.getByText("Box", { exact: true }));
  return { page, olga, canvasId };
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
])("on a phone, %s, a canvas is for reading and commenting", (_, width, height) => {
  const box = (page: Page) => page.getByText("Box", { exact: true });
  const middle = async (what: Locator) => {
    const b = (await what.boundingBox())!;
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  };
  /** One finger, from a point, this far to the left. */
  async function drag(page: Page, from: { x: number; y: number }, left: number): Promise<void> {
    const touch = await page.context().newCDPSession(page);
    const at = (x: number) => [{ x, y: from.y }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from.x) });
    for (let i = 1; i <= 6; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from.x - (left * i) / 6) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  it("has no tools, and a finger moves the view, not an item or a pin", async () => {
    const { page, olga } = await open(width, height, PHONE);
    await olga.ask({ type: "thread.create", body: "Too small?", anchor: { x: 300, y: 300, objectId: null, zoom: 1 } });
    for (const name of ["Canvas tools", "Selected item"]) await gone(page.getByRole("toolbar", { name }));
    await gone(page.getByRole("group", { name: "Undo and redo" }));
    await gone(button(page, "Layers"));
    for (const name of ["New comment", "AI assistant", "Zoom to fit", "Map", "Comments"])
      expect([name, await free(button(page, new RegExp(`^${name}`)))]).toEqual([name, true]);

    const start = await middle(box(page));
    await box(page).tap();
    await drag(page, start, 60);
    // The box went along with the view, and so did the pin: nothing was moved on the canvas.
    await expect.poll(async () => (await middle(box(page))).x, polling).toBeLessThan(start.x - 30);
    await gone(page.getByRole("toolbar", { name: "Selected item" }));
    await gone(page.getByRole("group", { name: "Undo and redo" }));
  });

  it("two fingers on an item zoom, and add no comment", async () => {
    const { page } = await open(width, height, PHONE);
    await button(page, "New comment").tap();
    const { x, y } = await middle(box(page));
    const wide = (await box(page).boundingBox())!.width;
    const touch = await page.context().newCDPSession(page);
    const fingers = (apart: number) => [
      { x: x - apart, y, id: 1 },
      { x: x + apart, y, id: 2 },
    ];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(4).slice(0, 1) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(4) });
    for (let apart = 5; apart <= 12; apart++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(apart) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(async () => (await box(page).boundingBox())!.width, polling).toBeGreaterThan(wide * 1.5);
    await gone(newComment(page));
    await shows(page.getByText("Tap where your comment should go.")); // still waiting for its place
  });

  it("New comment waits for a tap, also on an item, and its box fits and is ready to write in", async () => {
    const { page } = await open(width, height, PHONE);
    const hint = page.getByText("Tap where your comment should go.");
    await button(page, "New comment").tap();
    await shows(hint);
    await page.getByRole("button", { name: "Cancel the new comment" }).tap();
    await gone(hint);
    await page.touchscreen.tap(width * 0.3, height * 0.7); // a tap adds nothing now
    await gone(newComment(page));

    const start = await middle(box(page));
    await button(page, "New comment").tap();
    await box(page).tap();
    await shows(newComment(page));
    await gone(hint);
    await fits(newComment(page), 0, width);
    await page.keyboard.type("Bigger?"); // without a tap on it
    await newComment(page).getByRole("button", { name: "Cancel" }).tap();
    await gone(newComment(page));
    await expect.poll(() => middle(box(page)), polling).toEqual(start);

    await button(page, "New comment").tap();
    await box(page).tap();
    await shows(newComment(page));
    await page.keyboard.type("Bigger?");
    await newComment(page).getByRole("button", { name: "Send" }).tap();
    await shows(page.getByText("Bigger?"));
  });

  it("threads are answered, moved with Move and resolved, and Undo is there for that", async () => {
    const { page, canvasId } = await open(width, height, PHONE);
    const bo = await app.server.person("Bo", canvasId);
    await bo.ask({ type: "thread.create", body: "Too small?", anchor: { x: 120, y: 620, objectId: null, zoom: 1 } });
    const close = () =>
      page
        .locator("#comments-panel")
        .getByRole("button", { name: /^Close/ })
        .or(button(page, "Hide comments"))
        .first()
        .tap();
    await button(page, /^Comments/).tap();
    await page.getByText("Too small?").tap();
    await page.getByPlaceholder(/^Add to thread/).fill("Yes, a little");
    await button(page, "Send").tap();
    await shows(page.getByText("Yes, a little"));
    await button(page, "Resolve").tap();
    await shows(button(page, "Reopen"));
    await close();
    await button(page, "Undo").tap();
    await button(page, /^Comments/).tap();
    await shows(button(page, "Resolve"));

    await button(page, "Move").tap();
    if (await page.locator("#comments-panel").isVisible()) await close();
    const pin = pinWith(page, "Too small");
    const before = (await pin.boundingBox())!;
    await page.touchscreen.tap(width * 0.3, height * 0.4);
    await gone(page.getByText("where the thread should go"));
    await expect.poll(async () => (await pin.boundingBox())!.y, polling).not.toBe(before.y);
  });
});

it("on a phone, a canvas its owner locked can't be commented on, and a tablet keeps the tools", async () => {
  const { page, olga, canvasId } = await open(390, 844, PHONE);
  await shows(button(page, "New comment"));
  await olga.ask({ type: "canvas.lock", canvasId, locked: true });
  await gone(button(page, "New comment"));
  const tablet = await open(820, 1180, PHONE);
  await shows(tablet.page.getByRole("toolbar", { name: "Canvas tools" }));
  await tablet.page.getByText("Box", { exact: true }).tap();
  await shows(tablet.page.getByRole("toolbar", { name: "Selected item" }));
});

describe.each([
  ["upright", 390, 844],
  ["small and upright", 360, 640],
  ["on its side", 844, 390],
])("in a small window, %s", (_, width, height) => {
  it("the canvas's menu and a shape's colours can be reached with the shape selected", async () => {
    const { page } = await open(width, height);
    await page.getByText("Box", { exact: true }).click();
    const bar = page.getByRole("toolbar", { name: "Selected item" });
    await shows(bar);
    await bar.getByRole("button", { name: "Colour" }).click();
    await fits(page.getByRole("dialog", { name: "Colour" }), 0, width);
    const chosen = page.getByRole("dialog", { name: "Colour" });
    const edges = (await chosen.boundingBox())!;
    for (const colour of await chosen.getByRole("radiogroup", { name: "Fill" }).getByRole("radio").all()) {
      const { x, width: wide } = (await colour.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(edges.x);
      expect(x + wide).toBeLessThanOrEqual(edges.x + edges.width);
    }
    await chosen.getByRole("radio", { name: "No fill" }).click();
    await gone(chosen);
    await shows(bar); // still selected

    await button(page, /^Actions for/).click();
    const menu = page.getByRole("menu");
    await fits(menu, 0, width);
    for (const item of await menu.getByRole("menuitem").all()) await item.click({ trial: true });
  });

  it("shows only what's used most, with the rest under More and ⋯", async () => {
    const { page } = await open(width, height);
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

    await button(page, "More tools").click();
    const more = page.getByRole("menu", { name: "More tools" });
    await fits(more, 0, width);
    expect(await more.getByRole("menuitem").count()).toBe(9);
    for (const item of await more.getByRole("menuitem").all()) expect(await free(item)).toBe(true);
    await more.getByRole("menuitem", { name: "Highlighter" }).click();
    await gone(more);
    await shows(button(page, "More tools: Highlighter"));
    await shows(page.getByRole("radiogroup", { name: "Highlighter colour" }));

    // What was in the top row is in the canvas's menu.
    await button(page, /^Actions for/).click();
    await page.getByRole("menuitem", { name: "Theme: System" }).click();
    await page.getByRole("menuitem", { name: "Theme: Light" }).click(); // the menu stays open for these
    await page.getByRole("menuitem", { name: "History" }).click();
    await shows(page.getByRole("dialog", { name: /History/ }));
  });

  it("a selected shape's other options are under ⋯, and Escape closes only those", async () => {
    const { page } = await open(width, height);
    await page.getByText("Box", { exact: true }).click();
    const bar = page.getByRole("toolbar", { name: "Selected item" });
    await bar.getByRole("button", { name: "More", exact: true }).click();
    const rest = page.getByRole("dialog", { name: "More", exact: true });
    const tools = (await page.getByRole("toolbar", { name: "Canvas tools" }).boundingBox())!;
    await fits(rest, tools.x + tools.width, width);
    await page.keyboard.press("Escape");
    await gone(rest);
    await shows(bar); // still selected
    await bar.getByRole("button", { name: "More", exact: true }).click();
    await rest.getByRole("button", { name: "Bold" }).click(); // and it stays open
    await rest.locator('[aria-label="Bold"][aria-pressed="true"]').waitFor();
    await page.keyboard.press("Escape");
    await gone(rest);
    await shows(bar);
    await bar.getByRole("button", { name: "More", exact: true }).click();
    await rest.getByRole("button", { name: "Edit shape" }).click();
    await gone(rest);
    await shows(page.getByRole("dialog", { name: "Edit rectangle" }));
  });
});

it("a new comment's box fits, is ready to write in beside the tools of a small tablet, and leaves the canvas where it was", async () => {
  const [width, height] = [700, 900];
  const { page } = await open(width, height, PHONE);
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

it("whatever is selected in a small window, its options are one row", async () => {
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
  const page = await app.open("Bo", `/c/${canvasId}`, { viewport: { width: 360, height: 640 } });
  await isLive(page);
  const bar = page.getByRole("toolbar", { name: "Selected item" });
  for (const [kind, all] of Object.entries(kinds)) {
    for (const make of all) {
      await olga.ask(make as Parameters<typeof olga.ask>[0]);
      const item = page.locator(`[data-${kind}]`);
      await shows(item);
      const { x, y, width, height } = (await item.boundingBox())!;
      await page.mouse.click(x + width / 2, y + (/shape|stroke|model|diagram/.test(kind) ? height * 0.6 : 8));
      await shows(bar);
      const points = bar.getByRole("button", { name: "Edit points" });
      if (await points.count()) {
        await points.click(); // which brings its own buttons
        await shows(bar.getByRole("button", { name: "Delete point" }));
      }
      const box = (await bar.boundingBox())!;
      expect([kind, box.height < 50, box.x > 64, box.x + box.width <= 345]).toEqual([kind, true, true, true]);
      await bar.getByRole("button", { name: /^Delete (?!point)/ }).click();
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
