import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { NewItemMessage } from "../src/shared/protocol.js";
import { App, drag, gone, layer, layers, noteWith, polling, shows } from "./browserkit.js";

const app = App.forTests();

/** One of each kind but pictures, by the name it has in Layers, in two rows. */
const ITEMS = {
  Milk: { type: "note.create", x: 0, y: 0, color: "yellow", text: "Milk" },
  Checklist: { type: "checklist.create", x: 300, y: 0, title: "Trip", tasks: [{ text: "Pack" }] },
  Box: { type: "shape.create", shapeType: "rect", x: 700, y: 0, w: 200, h: 120, text: "Box" },
  Cube: { type: "model.create", x: 1000, y: 0, assetId: "cube" },
  Diagram: { type: "diagram.create", x: 0, y: 500, source: "flowchart LR\n  A --> B" },
  YouTube: { type: "video.create", x: 500, y: 500, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  Riders: { type: "widget.create", x: 1000, y: 500, feedId: "sim.riders", view: "kpi" },
  Highlight: { type: "stroke.create", points: [0, 1000, 200, 1010, 400, 1000], color: "yellow", width: 12 },
} as const satisfies Record<string, NewItemMessage>;
type Item = keyof typeof ITEMS;

/** Bo on a canvas with these items, all in view, with Layers open: it says what's selected. */
async function bosCanvas(...names: Item[]) {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const added = await olga.ask({ type: "items.create", items: names.map((n) => ITEMS[n]) });
  if (added.type !== "items.added") throw new Error(JSON.stringify(added));
  const ids = Object.fromEntries(names.map((n, i) => [n, added.items[i]!.item.id])) as Record<Item, string>;
  const bo = await app.open("Bo", `/c/${canvasId}`, { viewport: { width: 1800, height: 850 } });
  await shows(bo.locator("[data-note], [data-shape]"));
  await bo.keyboard.press("p");
  await shows(layers(bo));
  await bo.keyboard.press("1");
  await bo.mouse.move(1000, 800);
  await bo.mouse.wheel(-300, 0); // from under Layers
  return { bo, olga, ids, canvasId };
}
const selected = (page: Page) =>
  layers(page)
    .locator('button[aria-pressed="true"]')
    .evaluateAll((all) =>
      (all as unknown as { ariaLabel: string }[])
        .map((b) => b.ariaLabel)
        .filter((l) => !/^(Lock|Hide) /.test(l))
        .sort(),
    );
/** Waits until exactly these are selected. */
const selects = (page: Page, ...names: string[]) =>
  expect.poll(async () => (await selected(page)).map((l) => names.find((n) => l.includes(n)) ?? l), polling).toEqual(names.sort());

/** Clicks an item near its top left corner. */
async function click(page: Page, id: string, { shift = false } = {}): Promise<void> {
  const box = await boxOf(page, id);
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.click(box.x + 12, box.y + 12);
  if (shift) await page.keyboard.up("Shift");
}
async function boxOf(page: Page, id: string) {
  const kinds = ["note", "checklist", "shape", "model", "diagram", "video", "widget", "stroke"];
  const box = await page
    .locator(kinds.map((k) => `[data-${k}="${id}"]`).join(", "))
    .first()
    .boundingBox();
  if (!box) throw new Error(`Not on the page: ${id}`);
  return box;
}

describe("selecting", () => {
  it("one item of any kind leaves the one before it, and closes its editor", async () => {
    const names = Object.keys(ITEMS) as Item[];
    const { bo, ids } = await bosCanvas(...names);
    for (const name of names) {
      await layer(bo, name).click();
      await selects(bo, name);
      await expect.poll(() => bo.getByRole("button", { name: /^Delete / }).count(), polling).toBe(1);
    }
    await layer(bo, "Cube").click();
    await bo.getByRole("button", { name: "Edit model" }).click();
    const editor = bo.getByRole("dialog", { name: "Edit cube" });
    await shows(editor);
    await click(bo, ids.Box);
    await selects(bo, "Box");
    await layer(bo, "Cube").click();
    await selects(bo, "Cube");
    expect(await editor.count()).toBe(0);
    for (const name of ["Milk", "Box", "Checklist", "Riders"] as const) {
      await click(bo, ids[name]);
      await selects(bo, name);
    }
  });

  it("a new item leaves the one before it, so Delete is for the new one", async () => {
    const { bo } = await bosCanvas("Box");
    await layer(bo, "Box").click();
    await selects(bo, "Box");
    await bo.keyboard.press("n");
    await bo.keyboard.press("n"); // adds one in the centre
    await shows(bo.getByLabel("Sticky note text"));
    await bo.keyboard.type("New");
    await bo.keyboard.press("Escape");
    await shows(noteWith(bo, "New"));
    await selects(bo, "New");
    await bo.keyboard.press("Delete");
    await gone(noteWith(bo, "New"));
    await shows(layer(bo, "Box"));
  });

  it("a note's and a shape's text box has the keyboard as soon as it's there, so no letter is a shortcut", async () => {
    const { bo, ids } = await bosCanvas("Box");
    // Each text box as it comes, and whether it has the keyboard. (In the page, whose types the tests don't have.)
    await bo.evaluate(`
      seen = [];
      const known = new WeakSet();
      new MutationObserver(() => {
        for (const box of document.querySelectorAll("textarea[aria-label$=' text']")) {
          if (!known.has(box)) seen.push(box.getAttribute("aria-label") + ": " + (document.activeElement === box));
          known.add(box);
        }
      }).observe(document.body, { subtree: true, childList: true });
    `);
    const box = await boxOf(bo, ids.Box);
    await bo.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await shows(bo.getByLabel("Rectangle text"));
    await bo.keyboard.press("Escape");
    await bo.keyboard.press("n");
    await bo.keyboard.press("n");
    await shows(bo.getByLabel("Sticky note text"));
    expect(await bo.evaluate("seen")).toEqual(["Rectangle text: true", "Sticky note text: true"]);
  });

  it("several, by Shift, a rectangle or all of them, leaves out what's locked", async () => {
    const { bo, olga, ids } = await bosCanvas("Milk", "Checklist", "Box", "Riders");
    await click(bo, ids.Milk);
    await click(bo, ids.Checklist, { shift: true });
    await selects(bo, "Milk", "Checklist");
    await click(bo, ids.Milk, { shift: true });
    await selects(bo, "Checklist");

    // Round the box: what's selected already stays.
    const box = await boxOf(bo, ids.Box);
    await bo.keyboard.down("Shift");
    await drag(bo, { x: box.x + box.width + 10, y: box.y - 15 }, { x: box.x - 10, y: box.y + box.height + 10 });
    await bo.keyboard.up("Shift");
    await selects(bo, "Checklist", "Box");
    await bo.keyboard.press("Control+c");
    await bo.keyboard.press("Control+v");
    await expect.poll(() => layer(bo, "Box").count(), polling).toBe(2);
    await bo.keyboard.press("Delete"); // the copies, which are what's selected now
    await expect.poll(() => layer(bo, "Box").count(), polling).toBe(1);
    for (const id of [ids.Checklist, ids.Box]) await boxOf(bo, id);

    await bo.keyboard.press("Control+a");
    await selects(bo, "Milk", "Checklist", "Box", "Riders");
    await click(bo, ids.Box); // in the selection's box: that one alone
    await selects(bo, "Box");

    await olga.ask({ type: "items.flags", items: [{ id: ids.Milk, locked: true }] });
    await shows(layer(bo, "Milk, locked"));
    await bo.keyboard.press("Control+a");
    await selects(bo, "Checklist", "Box", "Riders");
    await bo.keyboard.press("Escape");
    await selects(bo);
  });

  it("is kept when the tab is hidden and the canvas has its picture taken", async () => {
    const { bo, canvasId } = await bosCanvas("Milk", "Box");
    await layer(bo, "Box").click();
    await selects(bo, "Box");
    const pictured = () =>
      app.server.person("Eve").then(async (eve) => (await eve.sees("canvases")).canvases.find((c) => c.id === canvasId)?.thumbnail ?? null);
    expect(await pictured()).toBeNull(); // not while something's selected
    await bo.evaluate(() => {
      const { document, Event } = globalThis as unknown as { document: object & { dispatchEvent(e: unknown): void }; Event: new (type: string) => unknown };
      Object.defineProperty(document, "visibilityState", { value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(pictured, { ...polling, interval: 300 }).not.toBeNull();
    await selects(bo, "Box");
  });
});
