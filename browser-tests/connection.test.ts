import { devices } from "playwright-core";
import { describe, it } from "vitest";
import { addNote, App, isLive, noteWith, pinWith, shows, startThread } from "./browserkit.js";

const app = App.forTests();

describe("a page", () => {
  it("catches up by itself when the server comes back, as after a deploy", async () => {
    const { pages, canvasId } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await addNote(bo, 300, 250, "Before");
    await shows(noteWith(eve, "Before"));
    await app.server.restart(undefined, { samePort: true });
    // Someone is back first, so the others have something to catch up on.
    const olga = await app.server.person("Olga", canvasId);
    await olga.ask({ type: "note.create", x: 0, y: 0, color: "pink", text: "Meanwhile" });
    for (const page of [bo, eve]) {
      await shows(noteWith(page, "Meanwhile"));
      await shows(noteWith(page, "Before"));
      await isLive(page);
    }
    await addNote(bo, 300, 500, "After");
    await shows(noteWith(eve, "After"));
  });

  it("on a phone shows the canvas or its comments, and sends with a button", async () => {
    const { pages, canvasId } = await app.together("Eve");
    const [eve] = pages;
    await startThread(eve, 450, 400, "Is this right?");
    const { defaultBrowserType: _type, ...iphone } = devices["iPhone 13"]!;
    const bo = await app.open("Bo", `/c/${canvasId}`, iphone);
    await isLive(bo);
    await pinWith(bo, "Is this right").tap();
    const box = bo.locator("textarea").last();
    await box.tap();
    await bo.keyboard.type("Yes");
    await bo.keyboard.press("Enter"); // a new line here: there's no Shift + Enter
    await bo.keyboard.type("it is");
    await bo.getByRole("button", { name: "Send" }).tap();
    await shows(eve.getByText(/Yes\s+it is/));
  });
});
