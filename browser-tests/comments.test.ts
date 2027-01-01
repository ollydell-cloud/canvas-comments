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

  it("isn't lost when its box is closed before it's sent, nor is an answer", async () => {
    const canvasId = await app.server.canvas("Olga");
    const olga = await app.server.person("Olga", canvasId);
    for (const body of ["Too dark?", "Too small?"])
      await olga.ask({ type: "thread.create", body, anchor: { x: body.length * 20, y: 0, objectId: null, zoom: 1 } });
    const bo = await app.open("Bo", `/c/${canvasId}`);
    const box = bo.getByRole("dialog", { name: "New comment" }).locator("textarea");
    const open = () => bo.keyboard.press("c");
    await shows(pinWith(bo, "Too dark"));
    await open();
    await shows(box);
    await bo.keyboard.type("Could this be");
    await bo.keyboard.press("Escape");
    await gone(box);
    await open();
    await expect.poll(() => box.inputValue(), polling).toBe("Could this be");
    await bo.keyboard.type(" bigger?");
    await bo.keyboard.press("Enter");
    await shows(pinWith(bo, "Could this be bigger"));
    await bo.keyboard.press("Escape");
    await open();
    await expect.poll(() => box.inputValue(), polling).toBe(""); // it was sent
    await bo.keyboard.press("Escape");

    const answer = bo.getByPlaceholder(/^Add to thread/);
    await pinWith(bo, "Too dark").click();
    await answer.fill("A little");
    await pinWith(bo, "Too small").click();
    await expect.poll(() => answer.inputValue(), polling).toBe(""); // another thread's box
    await pinWith(bo, "Too dark").click();
    await expect.poll(() => answer.inputValue(), polling).toBe("A little");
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
