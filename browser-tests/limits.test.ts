import { expect, it } from "vitest";
import { WebSocket } from "ws";
import { App, gone, isLive, pinWith, polling, shows } from "./browserkit.js";

// What people see when the server refuses because of its limits. Its own file, for a server of its own.
const app = App.forTests();

it("a canvas is made with one press on its picture, and when the server refuses, the dashboard says why", async () => {
  const bo = await app.open("Bo", "/dashboard");
  const blank = bo.getByRole("button", { name: "Blank canvas" });
  for (let i = 0; i < 3; i++) {
    await isLive(bo);
    await blank.click();
    await bo.waitForURL(/\/c\/[\w-]+$/);
    app.server.owns(new URL(bo.url()).pathname.slice("/c/".length), "Bo");
    await isLive(bo);
    await bo.getByRole("link", { name: "Dashboard" }).click();
  }
  await isLive(bo);
  await blank.click();
  await shows(
    bo
      .getByRole("region", { name: "Start a new canvas" })
      .getByRole("alert")
      .filter({ hasText: /too|wait|slow/i }),
  );
  await shows(blank); // and it can be pressed again
});

it("a comment the server refuses is there when its box is opened again", async () => {
  const canvasId = await app.server.canvas("Olga");
  const bo = await app.open("Bo", `/c/${canvasId}`);
  await isLive(bo);
  const box = bo.getByRole("dialog", { name: "New comment" }).locator("textarea");
  for (const body of ["One", "Two", "Three", "Four", "Five"]) {
    await bo.keyboard.press("c");
    await shows(box);
    await bo.keyboard.type(body);
    await bo.keyboard.press("Enter");
    await shows(pinWith(bo, body));
    await bo.keyboard.press("Escape"); // closes its thread
  }
  await bo.keyboard.press("c");
  await shows(box);
  await bo.keyboard.type("Could this be bigger?");
  await bo.keyboard.press("Enter");
  await shows(bo.getByText(/too quickly/));
  await gone(box);
  await bo.keyboard.press("c");
  await expect.poll(() => box.inputValue(), polling).toBe("Could this be bigger?");
});

it("a page opened after too many others connects by itself, as soon as it may", async () => {
  const canvasId = await app.server.canvas("Olga");
  // From the same address as the browser, more than an address may do in a minute.
  const others = new WebSocket(`${app.server.url.replace("http", "ws")}/ws`);
  await new Promise((open) => others.once("open", open));
  const refused = new Promise<void>((done) => others.on("message", (m) => String(m).includes("too quickly") && done()));
  for (let i = 0; i < 40; i++) others.send(JSON.stringify({ type: "hello", author: "Cleo", color: "#3a5bd9" }));
  await refused;
  others.close();
  const bo = await app.open("Bo", `/c/${canvasId}`);
  await shows(bo.getByText("Loading canvas…"));
  await isLive(bo);
  await gone(bo.getByText(/too quickly/));
});
