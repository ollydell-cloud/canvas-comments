import { describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { App, drag, gone, isAt, layer, noteWith, placeOf, polling, shows, widthOf } from "./browserkit.js";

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

  it("have notes in them, and copies with a width of their own", async () => {
    const { canvasId, pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    const maker = await app.server.person("Olga", canvasId);
    const layout = { direction: "column", gap: 16, padding: 24, align: "stretch", justify: "start", length: "fit", wrap: false } as const;
    const added = await maker.ask({
      type: "items.create",
      items: [
        { type: "shape.create", shapeType: "frame", x: -300, y: -250, w: 260, h: 300, text: "Card", layout },
        { type: "shape.create", shapeType: "rect", x: -270, y: -230, w: 200, h: 40, text: "Title" },
        { type: "note.create", x: -270, y: -170, color: "yellow", text: "Sticky" },
      ],
    });
    if (added.type !== "items.added") throw new Error(JSON.stringify(added));
    const card = added.items[0]!.item.id;
    await maker.ask({ type: "component.make", shapeId: card });
    await maker.ask({ type: "component.copy", copies: [{ shapeId: card, x: 50, y: -250 }] });
    const linked = (page: Page) => page.getByRole("img", { name: "Linked copy: Card" });
    await shows(linked(bo));
    await expect.poll(() => noteWith(bo, "Sticky").count(), polling).toBe(2);
    await maker.settled();

    // Dragged by the note in it, the copy moves as a whole, and undo takes it back.
    const [was, sticky] = [await placeOf(linked(eve)), await placeOf(noteWith(bo, "Sticky").last())];
    await drag(bo, { x: sticky.x + 60, y: sticky.y - 60 }, { x: sticky.x + 60, y: sticky.y });
    await isAt(linked(eve), { x: was.x, y: was.y + 60 });
    await isAt(noteWith(eve, "Sticky").last(), { x: sticky.x, y: sticky.y + 60 });
    await bo.keyboard.press("ControlOrMeta+z");
    await isAt(noteWith(eve, "Sticky").last(), sticky);

    // The note's colour is the copy's own until it's reset; its size and place aren't.
    await noteWith(bo, "Sticky").last().click();
    await bo.getByRole("radio", { name: "Blue" }).click();
    await expect.poll(() => bo.getByRole("button", { name: "Reset", exact: true }).isEnabled(), polling).toBe(true);
    await press(bo, "Reset");
    await expect.poll(() => bo.getByRole("button", { name: "Reset", exact: true }).isDisabled(), polling).toBe(true);

    // Its one handle makes it wider, with what's in it.
    await linked(bo).locator("[data-frame-name]").click();
    const handle = linked(bo).locator("[data-handle]");
    expect(await handle.count()).toBe(1);
    const [wide, at] = [await widthOf(linked(bo)), (await handle.boundingBox())!];
    await drag(bo, { x: at.x + 6, y: at.y + 6 }, { x: at.x + 106, y: at.y + 6 });
    await expect.poll(async () => Math.round((await widthOf(linked(eve))) - wide), polling).toBe(100);
    const title = eve.getByRole("img", { name: "Rectangle: Title" }).last();
    await expect.poll(async () => Math.round(await widthOf(title)), polling).toBe(312);
    await bo.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => Math.round((await widthOf(linked(eve))) - wide), polling).toBe(0);
  });
});
