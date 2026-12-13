// The website's screenshots, in light and dark, from the same made-up review as the README's pictures.
//
//   npm run build && npm run site-images
//
// Uses readmeStage.mjs (its own server and data, four pretend people) and the system Chrome.
// Each picture is cropped to the part of the screen it's about, in 4:3, so the app's text can still
// be read at the size of a tile. Writes JPEGs to site/src/assets/shots/<name>-<theme>.jpg; Astro
// makes the sizes and formats the pages use. Never touches real data. Rerun after visible changes to the screens they show.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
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
  width = Math.min(width, VIEWPORT.width);
  height = Math.min(height, VIEWPORT.height);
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
    await page.getByRole("button", { name: "Hide comments" }).click();
    await page.getByRole("button", { name: /^Comments \(/ }).waitFor(); // the panel closed: the canvas has the whole width
    await page.locator("[data-diagram] svg").waitFor();
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur()); // no focus ring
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
    await page.getByRole("button", { name: "History", exact: true }).click();
    await page.locator("dialog[open]").getByText("Maya").first().waitFor();
    await wait(500);
    // The top of the panel, and the canvas beside it.
    const panel = await page.locator("dialog[open]").boundingBox();
    await save("history", theme, page, await around([{ x: panel.x - 360, y: 0, width: panel.width + 360, height: 10 }], 0));
  }
}

await browser.close();
close();
console.log(`Wrote ${written.length} pictures to ${OUT}/: ${written.join(", ")}`);
process.exit(0);
