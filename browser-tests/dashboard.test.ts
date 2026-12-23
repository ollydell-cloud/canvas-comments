import { describe, expect, it } from "vitest";
import { addNote, App, gone, isLive, noteWith, polling, shows } from "./browserkit.js";

const app = App.forTests();

describe("the dashboard", () => {
  it("makes, renames, locks, copies and deletes a canvas, while someone else has it open", async () => {
    const bo = await app.open("Bo", "/dashboard");
    await isLive(bo);
    await bo.getByRole("button", { name: "Create new" }).click();
    await bo.getByRole("radio", { name: /^Blank/ }).check({ force: true });
    await bo.getByRole("button", { name: "Create canvas" }).click();
    await bo.waitForURL(/\/c\/[\w-]+$/);
    const address = new URL(bo.url()).pathname;
    app.server.owns(address.slice("/c/".length), "Bo");
    await isLive(bo);
    await addNote(bo, 300, 250, "Buy milk");
    const eve = await app.open("Eve", address);
    await shows(noteWith(eve, "Buy milk"));

    await bo.goto(`${app.server.url}/dashboard`);
    const act = async (name: string, what: string) => {
      await bo.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
      await bo.getByRole("menuitem", { name: what }).click();
    };
    await act("Untitled", "Rename…");
    await bo.getByRole("dialog").getByRole("textbox").fill("Plans");
    await bo.keyboard.press("Enter");
    await shows(eve.getByText("Plans", { exact: true }));

    await act("Plans", "Lock");
    await eve.keyboard.press("n");
    await eve.mouse.click(600, 500);
    await shows(eve.getByText(/locked/i));
    expect(await eve.getByLabel("Sticky note text").count()).toBe(0);
    await act("Plans", "Unlock");

    await act("Plans", "Copy this canvas");
    await bo.waitForURL((url) => url.pathname.startsWith("/c/") && url.pathname !== address);
    app.server.owns(new URL(bo.url()).pathname.slice("/c/".length), "Bo");
    await shows(bo.getByText("Copy of Plans", { exact: true }));
    await shows(noteWith(bo, "Buy milk"));

    await bo.goto(`${app.server.url}/dashboard`);
    await act("Plans", "Delete…");
    await bo
      .getByRole("dialog")
      .getByRole("button", { name: /delete/i })
      .click();
    await shows(eve.getByText("Canvas deleted"));
    await gone(bo.getByRole("button", { name: "Actions for Plans", exact: true }));
    await expect.poll(() => bo.getByRole("button", { name: "Actions for Copy of Plans" }).count(), polling).toBe(1);
  });
});
