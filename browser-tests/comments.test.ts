import { describe, expect, it } from "vitest";
import { App, gone, isAt, pinWith, placeOf, polling, shows, startThread, widthOf } from "./browserkit.js";

const app = App.forTests();

describe("a comment", () => {
  it("is seen, answered, liked, resolved and deleted between two people, and undone", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await startThread(bo, 400, 300, "Is this right?");
    const pin = pinWith(eve, "Is this right");
    await isAt(pin, await placeOf(pinWith(bo, "Is this right")));

    // Eve opens it from its pin and writes: Bo sees her writing, then what she wrote.
    await pin.click();
    const box = eve.getByRole("complementary").or(eve.locator("body")).locator("textarea");
    await box.first().click();
    await eve.keyboard.type("Yes, it is");
    await shows(bo.getByText(/Eve is typing/));
    await eve.keyboard.press("Enter");
    await shows(bo.getByText("Yes, it is", { exact: true }));
    await gone(bo.getByText(/Eve is typing/));

    await bo.getByRole("button", { name: "Like", exact: true }).last().click();
    await shows(eve.getByRole("button", { name: "Like, 1 like: Bo" }));

    await eve.getByRole("button", { name: /Resolve$/ }).click();
    await shows(bo.getByRole("button", { name: /Reopen$/ }));
    await eve.getByRole("button", { name: /^Undo resolve/i }).click();
    await shows(bo.getByRole("button", { name: /Resolve$/ }));

    await eve.getByRole("button", { name: "Delete", exact: true }).click();
    await eve
      .getByRole("dialog")
      .getByRole("button", { name: /delete/i })
      .click();
    await gone(bo.getByText("Yes, it is", { exact: true }));
    await eve.getByRole("button", { name: /^Undo delete/i }).click();
    await shows(bo.getByText("Yes, it is", { exact: true }));
  });

  it("stays at its place on the canvas, and as large, when that's zoomed and moved about", async () => {
    const { pages } = await app.together("Bo");
    const [bo] = pages;
    await startThread(bo, 400, 300, "Here");
    const pin = pinWith(bo, "Here");
    const before = await placeOf(pin);
    await bo.mouse.move(700, 600); // a pin under the mouse is drawn larger
    const width = await widthOf(pin);
    // Zoomed about the middle of the view, its place goes away from there.
    await bo.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(async () => (await placeOf(pin)).x, polling).not.toBe(before.x);
    expect(await widthOf(pin)).toBeCloseTo(width, 0);
    await bo.keyboard.press("0");
    await isAt(pin, before);
    await bo.mouse.move(700, 600);
    await bo.mouse.wheel(50, 80);
    await isAt(pin, { x: before.x - 50, y: before.y - 80 });
  });
});
