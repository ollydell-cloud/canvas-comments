import { describe, expect, it } from "vitest";
import { App, drag, gone, polling, shows } from "./browserkit.js";

const app = App.forTests();

describe("the drawing tools", () => {
  it("draw a highlighter line, rub out part of it, and undo that", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    const hers = eve.locator("[data-stroke]");
    await bo.keyboard.press("h");
    await drag(bo, { x: 250, y: 300 }, { x: 650, y: 300 });
    await expect.poll(() => hers.count(), polling).toBe(1);
    await bo.keyboard.press("e");
    await drag(bo, { x: 450, y: 250 }, { x: 450, y: 350 });
    await expect.poll(() => hers.count(), polling).toBe(2);
    await bo.keyboard.press("Control+z");
    await expect.poll(() => hers.count(), polling).toBe(1);
  });

  it("draw a shape, change it for another, and write in it", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await bo.keyboard.press("s");
    await bo.mouse.click(350, 310);
    await shows(eve.getByRole("img", { name: "Rectangle" }));
    await bo.getByRole("button", { name: "Ellipse" }).click();
    await shows(eve.getByRole("img", { name: "Ellipse" }));
    await gone(eve.getByRole("img", { name: "Rectangle" }));
    await bo.mouse.dblclick(350, 310);
    await shows(bo.getByLabel("Ellipse text"));
    await bo.keyboard.type("Start");
    await shows(eve.getByRole("img", { name: "Ellipse: Start" }));
  });

  it("draw a freeform shape point by point", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await bo.keyboard.press("b");
    for (const [x, y] of [
      [250, 250],
      [450, 250],
      [350, 400],
      [250, 250],
    ] as const)
      await bo.mouse.click(x, y);
    await expect.poll(() => eve.locator("[data-shape]").count(), polling).toBe(1);
    await bo.keyboard.press("Escape");
    await bo.keyboard.press("Escape");
    await bo.keyboard.press("Control+z");
    await gone(eve.locator("[data-shape]"));
  });
});
