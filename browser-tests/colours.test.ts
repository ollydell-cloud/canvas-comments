import { describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { App, polling, shows } from "./browserkit.js";

/** Named colours: named in the shape editor, changed in the layers panel, seen by everyone. */

const app = App.forTests();
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
/** How many of these two are on a shape filled with this colour. */
const filled = (page: Page, rgb: string) =>
  page.evaluate<number>(`["One", "Two"].filter((text) => {
    const words = [...document.querySelectorAll("[data-shape] *")].find((el) => el.childElementCount === 0 && el.textContent === text);
    const shape = words?.closest("[data-shape]");
    return shape && [shape, ...shape.querySelectorAll("*")].some((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).fill].includes("${rgb}"));
  }).length`);

describe("named colours", () => {
  it("change all that uses them, on everyone's screen, and are undone", async () => {
    const { canvasId, pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    const maker = await app.server.person("Olga", canvasId);
    const rect = (x: number, text: string) =>
      ({ type: "shape.create", shapeType: "rect", x, y: -100, w: 120, h: 60, text, fill: "#ff0000", stroke: null }) as const;
    await maker.ask({ type: "items.create", items: [rect(-150, "One"), rect(50, "Two")] });
    await bo.getByText("One", { exact: true }).click();
    await press(bo, "Edit shape");
    await bo.getByRole("button", { name: "Name this colour" }).first().click();
    await bo.keyboard.type("Brand");
    await shows(bo.getByText("Use it for all 2 shapes in this colour"));
    await bo.keyboard.press("Enter");

    await press(bo, "Change Brand…");
    const colours = bo.getByRole("region", { name: "Colours" });
    await shows(colours.getByText("2 uses"));
    await colours.getByLabel("Change Brand everywhere").fill("#0000ff");
    for (const page of pages) await expect.poll(() => filled(page, "rgb(0, 0, 255)"), polling).toBe(2);

    // Someone else picks it by its name, then deletes it: what used it keeps the colour.
    await bo.getByLabel("Name of Brand").fill("Sea");
    await bo.keyboard.press("Enter");
    await eve.keyboard.press("p");
    await shows(eve.getByLabel("Name of Sea"));
    await press(eve, "Delete Sea");
    await shows(eve.getByText("2 shapes use it, and keep the colour as it is now."));
    await press(eve, "Delete");
    await expect.poll(() => colours.count(), polling).toBe(0);
    expect(await filled(bo, "rgb(0, 0, 255)")).toBe(2);
    await eve.keyboard.press("ControlOrMeta+z");
    await shows(colours.getByText("2 uses"));

    // Bo's own changes, back to red without a name.
    await bo.locator("body").click({ position: { x: 640, y: 600 } });
    for (let i = 0; i < 3; i++) await bo.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => colours.count(), polling).toBe(0);
    await expect.poll(() => filled(eve, "rgb(255, 0, 0)"), polling).toBe(2);
  });
});
