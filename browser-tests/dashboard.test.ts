import { describe, expect, it } from "vitest";
import { addNote, App, gone, isLive, noteWith, polling, shows } from "./browserkit.js";

const app = App.forTests();

it("someone new who opens a link to a canvas sees which one, and goes there once they have a name", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  await olga.ask({ type: "canvas.rename", canvasId, name: "Plans & <ideas>" });
  const page = await app.open("Bo", "/healthz");
  await page.addInitScript("localStorage.clear()"); // without the name it was opened with
  const visit = async (address: string) => {
    await page.goto(`${app.server.url}${address}`);
    await shows(page.getByText("Choose a username"));
  };
  await visit("/dashboard");
  expect(await page.getByText("to open").count()).toBe(0);
  await visit(`/c/${canvasId}`);
  await shows(page.getByText("Choose a name to open Plans & <ideas>."));
  await page.getByRole("textbox", { name: "Choose a username" }).fill("Cleo");
  await page.getByRole("button", { name: "Continue" }).click();
  await isLive(page);
  expect(new URL(page.url()).pathname).toBe(`/c/${canvasId}`);
});

it("the dashboard has one row of live data widgets, and a link to them all", async () => {
  const page = await app.open("Bo", "/dashboard");
  await isLive(page);
  const widgets = page.getByRole("region", { name: /^Live data widgets/ });
  const tops = async () =>
    new Set(await widgets.getByRole("listitem").evaluateAll((all) => all.filter((c) => c.checkVisibility()).map((c) => c.getBoundingClientRect().top))).size;
  for (const width of [1280, 800]) {
    await page.setViewportSize({ width, height: 800 });
    expect([width, await tops()]).toEqual([width, 1]);
  }
  await widgets.getByRole("link", { name: "All widgets" }).click();
  await shows(page.getByRole("heading", { name: "Widgets", exact: true }));
});

describe("the dashboard", () => {
  it("keeps Create canvas in view on a phone, whose screen is shorter than the form", async () => {
    const bo = await app.open("Bo", "/dashboard", { viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true });
    await isLive(bo);
    await bo.getByRole("button", { name: "Create new" }).tap();
    const { y, height } = (await bo.getByRole("button", { name: "Create canvas" }).boundingBox())!;
    expect(y + height).toBeLessThan(700);
  });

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

  it("downloads a canvas as a file, and opens it as another canvas, which someone else sees too", async () => {
    const address = `/c/${await app.server.canvas("Olga")}`;
    const bo = await app.open("Bo", address);
    await isLive(bo);
    await addNote(bo, 300, 250, "Buy milk");
    await bo.getByRole("button", { name: "Actions for Test canvas" }).click();
    const [download] = await Promise.all([bo.waitForEvent("download"), bo.getByRole("menuitem", { name: "Download as a file" }).click()]);
    expect(download.suggestedFilename()).toBe("Test canvas.canvas.json");
    const file = await download.path();

    const eve = await app.open("Eve", "/dashboard");
    await isLive(eve);
    const picker = eve.getByLabel("Canvas file");
    await picker.setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from("[]") });
    await shows(eve.getByRole("alert").getByText("That isn't a canvas file."));
    await picker.setInputFiles(file);
    await eve.waitForURL((url) => url.pathname.startsWith("/c/") && url.pathname !== address);
    const made = new URL(eve.url()).pathname;
    app.server.owns(made.slice("/c/".length), "Eve");
    await shows(noteWith(eve, "Buy milk"));
    await bo.goto(`${app.server.url}${made}`);
    await shows(noteWith(bo, "Buy milk"));
  });
});

describe("a canvas's picture", () => {
  /** In the page: counts how often it gets a turn while the picture is being made, and does something as soon as that starts. */
  const watch = (then: "nothing" | "select" | "leave") => `(() => {
    window.turns = 0;
    let timer;
    new MutationObserver((changes) => {
      for (const { addedNodes, removedNodes } of changes) {
        const isIt = (n) => n.id?.startsWith("__SANDBOX__");
        if ([...addedNodes].some(isIt)) {
          window.made = "started";
          timer = setInterval(() => window.turns++, 1);
          const then = "${then}";
          if (then === "select") document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, metaKey: true, bubbles: true }));
          if (then === "leave") document.querySelector('a[href="/dashboard"]').click();
        }
        if ([...removedNodes].some(isIt)) {
          clearInterval(timer);
          window.made = "ended";
        }
      }
    }).observe(document.body, { childList: true });
  })()`;

  it("is made while the page goes on, stops when something's selected, and is finished when someone leaves", async () => {
    const canvasId = await app.server.canvas("Olga");
    const olga = await app.server.person("Olga", canvasId);
    const rect = (i: number) =>
      ({ type: "shape.create", shapeType: "rect", x: (i % 20) * 60, y: Math.floor(i / 20) * 60, w: 40, h: 40, text: `${i}` }) as const;
    await olga.ask({ type: "items.create", items: Array.from({ length: 300 }, (_, i) => rect(i)) });
    const picture = async () => {
      const eve = await app.server.person("Eve");
      const { canvases } = await eve.sees("canvases");
      eve.leave();
      return canvases.find((c) => c.id === canvasId)?.thumbnail?.key ?? null;
    };
    const bo = await app.open("Bo", `/c/${canvasId}`);
    await bo.evaluate(watch("nothing"));
    await isLive(bo);
    await expect.poll(picture, { ...polling, interval: 300 }).not.toBeNull();
    expect(await bo.evaluate("window.turns")).toBeGreaterThan(3); // in one go, there'd be none
    const first = await picture();

    await bo.reload();
    await isLive(bo);
    await bo.evaluate(watch("select"));
    await olga.ask({ type: "note.create", x: -300, y: 0, color: "yellow", text: "Another" });
    await expect.poll(() => bo.evaluate("window.made"), polling).toBe("ended");
    expect(await picture()).toBe(first);

    await bo.evaluate(watch("leave"));
    await bo.keyboard.press("Escape");
    await expect.poll(picture, { ...polling, interval: 300 }).not.toBe(first);
    await bo.waitForURL("**/dashboard");
  });
});
