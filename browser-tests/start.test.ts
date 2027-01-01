import { expect, it } from "vitest";
import { App, gone, isLive, shows } from "./browserkit.js";

const app = App.forTests();

it("an empty canvas shows three ways to begin, until there's something on it", async () => {
  const { pages } = await app.together("Bo", "Eve");
  const [bo, eve] = pages;
  const start = bo.getByRole("group", { name: "Start here" });
  await shows(start);

  await start.getByRole("button", { name: "Add a comment" }).click();
  const box = bo.getByRole("dialog", { name: "New comment" });
  await shows(box);
  await gone(start);
  await bo.keyboard.press("Escape");
  await shows(start); // nothing was added

  await start.getByRole("button", { name: "Ask an assistant" }).click();
  await bo
    .getByRole("region", { name: "AI assistant" })
    .getByRole("button", { name: /^Close/ })
    .click();
  await shows(start);

  await shows(eve.getByRole("group", { name: "Start here" }));
  await start.getByRole("button", { name: "Add a sticky note" }).click();
  await shows(bo.getByLabel("Sticky note text").and(bo.locator(":focus")));
  await bo.keyboard.type("Buy milk"); // ready to write in
  await shows(eve.getByText("Buy milk"));
  for (const page of pages) await gone(page.getByRole("group", { name: "Start here" }));
});

it("on a phone it offers only what can be done there, and on someone else's locked canvas nothing", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const bo = await app.open("Bo", `/c/${canvasId}`, { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  await isLive(bo);
  const start = bo.getByRole("group", { name: "Start here" });
  await shows(start);
  expect(await start.getByRole("button").allInnerTexts()).toEqual(["Add a comment", "Ask an assistant"]);
  await olga.ask({ type: "canvas.lock", canvasId, locked: true });
  await gone(start);
});

it("what's about the page is in the canvas's menu, which fits in a low window", async () => {
  const bo = await app.open("Bo", `/c/${await app.server.canvas("Bo")}`, { viewport: { width: 1280, height: 520 } });
  await isLive(bo);
  const menu = bo.getByRole("menu");
  const choose = async (name: string) => {
    await bo.getByRole("button", { name: /^Actions for/ }).click();
    const { y, height } = (await menu.boundingBox())!;
    expect(y + height).toBeLessThanOrEqual(520);
    await menu.getByRole("menuitem", { name }).click();
  };
  await choose("Keyboard shortcuts");
  await shows(bo.getByRole("dialog", { name: "Keyboard shortcuts" }));
  await bo.keyboard.press("Escape");
  await choose("Open threads by their pins");
  await gone(bo.getByRole("button", { name: "Hide comments" }));
  await choose("Change your name…");
  await shows(bo.getByText("Choose a username"));
});
