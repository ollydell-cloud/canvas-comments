import { describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { App, drag, gone, polling, shows } from "./browserkit.js";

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
  it("can be others in one frame, which what's moved into it takes", async () => {
    const { canvasId, pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    const maker = await app.server.person("Olga", canvasId);
    const base = { type: "shape.create", stroke: null } as const;
    const rect = (x: number, text: string) => ({ ...base, shapeType: "rect", x, y: -50, w: 100, h: 60, text, fill: "#ff0000" }) as const;
    await maker.ask({
      type: "items.create",
      items: [{ ...base, shapeType: "frame", x: 0, y: -100, w: 250, h: 200, text: "Calm" }, rect(-250, "One"), rect(20, "Two")],
    });
    await maker.ask({ type: "colour.put", colour: { id: "b", name: "Brand", value: "#ff0000" }, use: "everywhere" });
    await bo.locator("[data-frame-name]").first().click();
    await press(bo, "Colours in this frame");
    await bo.getByLabel("Change Brand in this frame").fill("#0000ff");
    for (const page of pages) await expect.poll(() => filled(page, "rgb(0, 0, 255)"), polling).toBe(1);
    expect(await filled(eve, "rgb(255, 0, 0)")).toBe(1);

    const at = (await eve.getByText("One", { exact: true }).boundingBox())!;
    const to = (await eve.getByText("Two", { exact: true }).boundingBox())!;
    await drag(eve, { x: at.x + 5, y: at.y + 5 }, { x: to.x + 105, y: to.y + 65 });
    await expect.poll(() => filled(bo, "rgb(0, 0, 255)"), polling).toBe(2);

    // From a shape in it, its colour is changed where it comes from: the frame.
    await eve.getByText("Two", { exact: true }).click();
    await press(eve, "Edit shape");
    await press(eve, "Change Brand…");
    await press(eve, "Reset Brand");
    await expect.poll(() => filled(bo, "rgb(255, 0, 0)"), polling).toBe(2);
    await eve.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => filled(bo, "rgb(0, 0, 255)"), polling).toBe(2);
  });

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

it("a shape's fill can be see-through, on everyone's screen, and is undone", async () => {
  const { canvasId, pages } = await app.together("Bo", "Eve");
  const [bo, eve] = pages;
  const maker = await app.server.person("Olga", canvasId);
  const at = { type: "shape.create", y: -100, w: 120, stroke: null } as const;
  await maker.ask({ type: "items.create", items: [{ ...at, shapeType: "rect", x: 0, h: 60, text: "Glass", fill: "#ff0000", textColor: "#000000" }] });
  await maker.ask({ type: "items.create", items: [{ ...at, shapeType: "line", x: 0, y: 40, h: 0, stroke: "#ff0000", strokeWidth: 20 }] });
  const box = (page: Page) =>
    page.evaluate(`(() => {
      const words = [...document.querySelectorAll("[data-shape] span")].find((el) => el.textContent === "Glass");
      return [getComputedStyle(words.parentElement).backgroundColor, getComputedStyle(words).color, getComputedStyle(words.closest("[data-shape]")).opacity];
    })()`);
  await bo.getByText("Glass", { exact: true }).click();
  await press(bo, "Edit shape");
  const clear = bo.getByRole("slider", { name: "See-through" });
  await clear.fill("60");
  // Only the fill: its words can still be read.
  for (const page of pages) await expect.poll(() => box(page), polling).toEqual(["rgba(255, 0, 0, 0.4)", "rgb(0, 0, 0)", "1"]);
  // Another colour is as see-through; without one there's nothing to see through.
  await bo.getByRole("dialog").getByRole("radiogroup", { name: "Fill" }).getByRole("radio", { name: "No fill" }).click();
  await gone(clear);
  await expect.poll(() => box(eve), polling).toEqual(["rgba(0, 0, 0, 0)", "rgb(0, 0, 0)", "1"]);
  await bo.keyboard.press("Escape");
  await bo.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => box(eve), polling).toEqual(["rgba(255, 0, 0, 0.4)", "rgb(0, 0, 0)", "1"]);
  await bo.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => box(eve), polling).toEqual(["rgb(255, 0, 0)", "rgb(0, 0, 0)", "1"]);

  await eve.getByRole("img", { name: /^Line/ }).click();
  await press(eve, "Edit shape");
  await eve.getByRole("slider", { name: "See-through" }).fill("50");
  await expect.poll(() => bo.locator('[data-shape] line[stroke="#ff0000"]').getAttribute("stroke-opacity"), polling).toBe("0.5");
});
