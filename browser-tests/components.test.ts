import { describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { App, drag, gone, layer, polling, shows } from "./browserkit.js";

/** Components and their linked copies: made with the options bar, followed by everyone. */

const app = App.forTests();
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

describe("components", () => {
  it("are followed by their linked copies, on everyone's screen", async () => {
    const { canvasId, pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    const maker = await app.server.person("Olga", canvasId);
    await maker.ask({
      type: "items.create",
      items: [
        { type: "shape.create", shapeType: "frame", x: -200, y: -100, w: 300, h: 200, text: "Card" },
        { type: "shape.create", shapeType: "rect", x: -180, y: -80, w: 120, h: 50, text: "Title" },
      ],
    });
    const linked = (page: Page) => page.getByRole("img", { name: "Linked copy: Card" });
    await bo.locator("[data-frame-name]").first().click();
    await press(bo, "Make component");
    await press(bo, "Add a linked copy");
    await shows(linked(eve));
    await expect.poll(() => eve.getByText("Title", { exact: true }).count(), polling).toBe(2);

    // Words of a copy's own stay when the component's change.
    await eve.getByText("Title", { exact: true }).last().dblclick();
    await eve.keyboard.press("ControlOrMeta+a");
    await eve.keyboard.type("Eve's");
    await eve.keyboard.press("Escape");
    await shows(bo.getByText("Eve's", { exact: true }));
    await bo.getByText("Title", { exact: true }).dblclick();
    await bo.keyboard.press("ControlOrMeta+a");
    await bo.keyboard.type("News");
    await bo.keyboard.press("Escape");
    await shows(eve.getByText("News", { exact: true }));
    expect(await eve.getByText("Eve's", { exact: true }).count()).toBe(1);
    await eve.getByText("Eve's", { exact: true }).click();
    await press(eve, "Reset");
    await expect.poll(() => bo.getByText("News", { exact: true }).count(), polling).toBe(2);
    await eve.keyboard.press("ControlOrMeta+z");
    await shows(bo.getByText("Eve's", { exact: true }));

    // Dragged by what's in it, the copy moves as a whole.
    const at = (await linked(bo).boundingBox())!;
    const part = (await eve.getByText("Eve's", { exact: true }).boundingBox())!;
    await drag(eve, { x: part.x + 5, y: part.y + 5 }, { x: part.x + 5, y: part.y + 105 });
    await expect.poll(async () => Math.round((await linked(bo).boundingBox())!.y - at.y), polling).toBe(100);

    // Deleting the component says what happens to its copies; the layers panel says which is which.
    await bo.keyboard.press("p");
    await shows(layer(bo, "Card, linked copy"));
    await press(bo, "Add a linked copy of Card");
    await expect.poll(() => linked(eve).count(), polling).toBe(2);
    await bo.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => linked(eve).count(), polling).toBe(1);
    await layer(bo, "Card, component").click();
    await bo.keyboard.press("Delete");
    await shows(bo.getByText(/linked copy of it stays as it is/));
    await bo.keyboard.press("Escape"); // closes the question, and nothing else: the component is still selected
    await gone(bo.getByRole("dialog"));
    await bo.keyboard.press("Delete");
    await press(bo, "Delete all 2");
    await gone(eve.getByRole("img", { name: "Component: Card" }));
    expect(await linked(eve).count()).toBe(1);
  });
});
