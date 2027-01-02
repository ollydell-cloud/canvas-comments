// The website's screenshots, in light and dark, from the same made-up review as the README's pictures.
//
//   npm run build && npm run site-images
//
// Uses readmeStage.mjs (its own server and data, four pretend people), assistantStage.mjs for the poster that Claude changes,
// and the system Chrome.
// Each picture is cropped to the part of the screen it's about, in 4:3, so the app's text can still
// be read at the size of a tile. Writes JPEGs to site/src/assets/shots/<name>-<theme>.jpg; Astro
// makes the sizes and formats the pages use. Never touches real data. Rerun after visible changes to the screens they show.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ASK, assistantStage } from "./assistantStage.mjs";
import { priyaPage, stage, wait } from "./readmeStage.mjs";

const OUT = "site/src/assets/shots";
// Smaller than a laptop screen, so the app's text is still readable in a tile on the page.
const VIEWPORT = { width: 1200, height: 760 };
const QUALITY = 85;

const { base, review, people, threads, close } = await stage(3195);
const { Maya: maya, Jonas: jonas, Leo: leo } = people;

// Two notes and a diagram beside the vases, for the notes and diagrams shot. Made first: everyone
// sees them, and they don't get in the way of the other shots.
await maya
  .ask({ type: "note.create", x: 560, y: -260, color: "yellow" })
  .then(({ note }) => maya.ask({ type: "note.update", noteId: note.id, text: "Shortlist: the speckled bowl and the round vase." }));
await leo
  .ask({ type: "note.create", x: 560, y: -20, color: "blue" })
  .then(({ note }) => leo.ask({ type: "note.update", noteId: note.id, text: "New photos by Friday" }));
await maya.ask({ type: "diagram.create", x: 860, y: -300, source: readFileSync("samples/mermaid/03-decisions.mmd", "utf8"), w: 440, h: 560 });

const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(OUT, { recursive: true });
const written = [];

/** Priya on the review canvas, every 3D model drawn, others' pointers on screen. */
async function onCanvas(theme, view = "panel") {
  const page = await priyaPage(browser, theme, { viewport: VIEWPORT, deviceScaleFactor: 2 });
  if (view === "pinned") await page.addInitScript(() => localStorage.setItem("canvas-comments:view", "pinned"));
  await page.goto(`${base}/c/${review.id}`);
  await page.locator(`[data-pin="${threads.glaze.id}"]`).waitFor();
  await wait(4000);
  jonas.send({ type: "cursor", at: { x: -70, y: -60 } });
  leo.send({ type: "cursor", at: { x: 60, y: 230 } });
  await wait(300);
  return page;
}
const openGlaze = (page) => page.locator(`[data-pin="${threads.glaze.id}"]`).click();
const noFocusRing = (page) => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
async function hideComments(page) {
  await page.getByRole("button", { name: "Hide comments" }).click();
  await page.getByRole("button", { name: /^Comments \(/ }).waitFor(); // the panel closed: the canvas has the whole width
  await noFocusRing(page);
}

/**
 * The 4:3 part of the screen around some elements (locators or {x, y, width, height} boxes), with
 * a margin, kept inside the window.
 */
async function around(targets, margin = 32) {
  const boxes = await Promise.all(targets.map((t) => ("boundingBox" in t ? t.boundingBox() : t)));
  let left = Math.min(...boxes.map((b) => b.x)) - margin;
  let top = Math.min(...boxes.map((b) => b.y)) - margin;
  let width = Math.max(...boxes.map((b) => b.x + b.width)) + margin - left;
  let height = Math.max(...boxes.map((b) => b.y + b.height)) + margin - top;
  // Widen or heighten to 4:3, about the middle.
  if (width / height < 4 / 3) {
    left -= (height * (4 / 3) - width) / 2;
    width = height * (4 / 3);
  } else {
    top -= (width * (3 / 4) - height) / 2;
    height = width * (3 / 4);
  }
  // Too big for the window: shrink about the middle, still 4:3.
  const scale = Math.min(1, VIEWPORT.width / width, VIEWPORT.height / height);
  left += (width - width * scale) / 2;
  top += (height - height * scale) / 2;
  width *= scale;
  height *= scale;
  left = Math.max(0, Math.min(left, VIEWPORT.width - width));
  top = Math.max(0, Math.min(top, VIEWPORT.height - height));
  return { x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height) };
}

async function save(name, theme, page, clip) {
  writeFileSync(join(OUT, `${name}-${theme}.jpg`), await page.screenshot({ type: "jpeg", quality: QUALITY, clip }));
  written.push(`${name}-${theme}`);
  await page.context().close(); // its pointer would show in the next shot
}

for (const theme of ["light", "dark"]) {
  // Pinned threads: a conversation beside its pin.
  {
    const page = await onCanvas(theme, "pinned");
    await openGlaze(page);
    await wait(800);
    await save("threads", theme, page, await around([page.locator(`[data-pin="${threads.glaze.id}"]`), page.locator("[data-thread-card]")]));
  }

  // Together: Jonas typing a reply, everyone's pointers, who's online.
  {
    const page = await onCanvas(theme);
    await openGlaze(page);
    jonas.send({ type: "typing", threadId: threads.glaze.id });
    await page.getByText("is typing").first().waitFor();
    jonas.send({ type: "cursor", at: { x: 230, y: -110 } }); // by the bowl, so the picture can be close
    await wait(400);
    const panel = page.locator('[aria-label="Comments"]').first();
    const typing = page.getByText("is typing").first();
    await save("together", theme, page, await around([page.locator(`[data-pin="${threads.glaze.id}"]`), panel.getByText("Can we try the glaze"), typing], 24));
  }

  // Notes and diagrams: the whole canvas, fitted to the screen.
  {
    const page = await onCanvas(theme);
    await hideComments(page);
    await page.locator("[data-diagram] svg").waitFor();
    await page.keyboard.press("1"); // fit
    await wait(1200);
    await save(
      "notes-diagrams",
      theme,
      page,
      await around([page.locator("[data-note]").first(), page.locator("[data-diagram]"), page.locator(`[data-pin="${threads.glaze.id}"]`)], 24),
    );
  }

  // History: every change to the canvas.
  {
    const page = await onCanvas(theme);
    await page.getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "History" }).click();
    await page.locator("dialog[open]").getByText("Maya").first().waitFor();
    await wait(500);
    // The top of the panel, and the canvas beside it.
    const panel = await page.locator("dialog[open]").boundingBox();
    await save("history", theme, page, await around([{ x: panel.x - 360, y: 0, width: panel.width + 360, height: 10 }], 0));
  }

  // The canvas: zoomed in on the vases, with the map and others' pointers.
  {
    const page = await onCanvas(theme);
    await hideComments(page);
    // Pinch-zoom (Ctrl + wheel) at the round vase, as on a trackpad.
    const vase = await page.locator(`[data-pin="${threads.shape.id}"]`).boundingBox();
    await page.mouse.move(vase.x - 20, vase.y + 40);
    await page.keyboard.down("Control");
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, -30);
      await wait(30);
    }
    await page.keyboard.up("Control");
    await page.mouse.move(VIEWPORT.width - 5, VIEWPORT.height / 2); // Priya's pointer out of the way
    await wait(1500);
    jonas.send({ type: "cursor", at: { x: -40, y: -140 } });
    leo.send({ type: "cursor", at: { x: 130, y: -120 } });
    await wait(1200);
    await save("canvas", theme, page, await around([page.locator(`[data-pin="${threads.shape.id}"]`)], 300));
  }

  // Diagrams: the editor, the Mermaid text beside its drawing.
  {
    const page = await onCanvas(theme);
    const diagram = page.locator("[data-diagram]");
    await diagram.locator("svg").waitFor();
    await page.getByRole("button", { name: "Select (V)" }).click();
    await diagram.click();
    await page.getByRole("button", { name: "Edit diagram" }).click();
    const editor = page.locator("dialog[open]");
    await editor.getByRole("region", { name: "Preview" }).locator("svg").waitFor();
    await noFocusRing(page);
    await wait(800);
    await save("diagram-editor", theme, page, await around([editor], 16));
  }

  // Playback: the comments in the order they were written.
  {
    const page = await onCanvas(theme);
    await page.getByRole("button", { name: "Play comments" }).click();
    await page.getByRole("button", { name: "Stop playback" }).waitFor();
    await wait(2500);
    // The bar, and the first comment: the thread it's playing, on the canvas and in the panel.
    const stop = page.getByRole("button", { name: "Stop playback" });
    const comment = page.locator('[aria-label="Comments"]').first().getByText("Can we try the glaze");
    await save("playback", theme, page, await around([stop, comment, page.locator(`[data-pin="${threads.glaze.id}"]`)], 24));
  }

  // The dashboard: canvas types to start from, and every canvas.
  {
    const page = await priyaPage(browser, theme, { viewport: VIEWPORT, deviceScaleFactor: 2 });
    await page.goto(`${base}/dashboard`);
    await page.getByText("Spring ceramics review").first().waitFor();
    await wait(1000);
    await save("dashboard", theme, page, await around([{ x: 0, y: 0, width: VIEWPORT.height * (4 / 3), height: VIEWPORT.height }], 0));
  }

  // Keyboard: the shortcuts dialog.
  {
    const page = await onCanvas(theme);
    await page.keyboard.press("?");
    const dialog = page.locator("dialog[open]");
    await dialog.waitFor();
    await noFocusRing(page);
    await wait(400);
    const box = await dialog.boundingBox();
    await save("shortcuts", theme, page, await around([{ ...box, height: Math.min(box.height, 500) }], 16));
  }
}

// The poster, as Claude has just changed it: with the comment that asked for it, and with its title selected beside the layers.
const night = await assistantStage(3196);
for (const theme of ["light", "dark"]) {
  const page = await night.page(browser, theme, { view: "pinned", viewport: VIEWPORT, deviceScaleFactor: 2 });
  if (theme === "light") {
    await page.mouse.move(600, 430); // on the poster, where C puts the comment
    await page.keyboard.press("c");
    await page.getByPlaceholder(/^Add a comment/).fill(ASK);
    await page.keyboard.press("Enter");
  } else await page.locator("[data-pin]").click();
  await page.getByText("Undo changes", { exact: true }).waitFor();
  await wait(5000); // Claude's pointer has gone
  await noFocusRing(page);
  await save("assistant", theme, page, await around([page.locator(`[data-shape="${night.poster}"]`), page.locator("[data-thread-card]")], 16));

  const drawing = await night.page(browser, theme, { viewport: VIEWPORT, deviceScaleFactor: 2 });
  await hideComments(drawing);
  await drawing.keyboard.press("1"); // fit
  await wait(600);
  await drawing.mouse.move(700, 600);
  await drawing.mouse.wheel(-130, 0); // beside the layers
  await wait(600);
  await drawing.locator("[data-shape]").getByText("Autumn night market").click(); // before the layers, which can cover it
  await drawing.getByRole("button", { name: "Layers", exact: true }).click();
  await drawing.getByRole("toolbar", { name: "Selected item" }).waitFor();
  await wait(600);
  await save("design", theme, drawing, await around([{ x: 0, y: 55, width: 940, height: 705 }], 0));
}
night.close();

await browser.close();
close();
console.log(`Wrote ${written.length} pictures to ${OUT}/: ${written.join(", ")}`);
process.exit(0);
