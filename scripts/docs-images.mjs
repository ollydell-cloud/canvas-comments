// Screenshots for the user guide, from the same made-up review as the README's pictures.
//
//   npm run build && npm run docs-images
//
// Uses readmeStage.mjs (its own server and data, four pretend people) and the system Chrome.
// Writes JPEGs to docs-site/docs/user-guide/img/, next to the user guide pages that show them. Never touches
// real data. Rerun after visible changes to the screens they show.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { priyaPage, stage, wait } from "./readmeStage.mjs";

const OUT = "docs-site/docs/user-guide/img";
const VIEWPORT = { width: 1280, height: 800 };
const QUALITY = 82;

const { base, review, people, threads, close } = await stage(3194);
const { Jonas: jonas, Leo: leo } = people;
const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(OUT, { recursive: true });
const written = [];

async function save(name, target, options = {}) {
  writeFileSync(join(OUT, `${name}.jpg`), await target.screenshot({ type: "jpeg", quality: QUALITY, ...options }));
  written.push(name);
}

/** Priya on the review canvas, every 3D model drawn, others' pointers on screen. */
async function onCanvas(view = "panel", viewport = VIEWPORT) {
  const page = await priyaPage(browser, "light", { viewport, deviceScaleFactor: 2 });
  if (view === "pinned") await page.addInitScript(() => localStorage.setItem("canvas-comments:view", "pinned"));
  await page.goto(`${base}/c/${review.id}`);
  await page.locator(`[data-pin="${threads.glaze.id}"]`).waitFor();
  await wait(4000);
  jonas.send({ type: "cursor", at: { x: -70, y: -60 } });
  leo.send({ type: "cursor", at: { x: 60, y: 230 } });
  await wait(300);
  return page;
}
const done = (page) => page.context().close(); // its pointer would show in the next shot
const openGlaze = (page) => page.locator(`[data-pin="${threads.glaze.id}"]`).click();
const dialog = (page) => page.locator("dialog[open]");

/** On a phone: what a canvas shows, and beside it a new comment being written. */
async function onPhone(canvasId) {
  const page = await priyaPage(browser, "light", { viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(`${base}/c/${canvasId}`);
  const box = page.getByText("Order now", { exact: true });
  await box.waitFor();
  await wait(800);
  const shots = [await page.screenshot()];
  await page.getByRole("button", { name: "New comment" }).tap();
  await box.tap();
  await page.getByRole("dialog", { name: "New comment" }).locator("textarea").fill("Could this be wider?");
  await wait(400);
  shots.push(await page.screenshot());
  await page.context().close();
  const both = await browser.newPage({ viewport: { width: 860, height: 740 }, deviceScaleFactor: 2 });
  const img = (shot) => `<img width="390" style="border-radius: 24px; box-shadow: 0 0 0 1px #d6d3d1" src="data:image/png;base64,${shot.toString("base64")}">`;
  await both.setContent(`<body style="margin: 0; padding: 20px; display: flex; gap: 40px; background: #fff">${shots.map(img).join("")}</body>`);
  await save("phone", both);
  await both.close();
}

// Getting started: choosing a name.
{
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, colorScheme: "light" });
  const page = await ctx.newPage();
  await page.goto(`${base}/c/${review.id}`);
  const name = page.getByRole("textbox").first();
  await name.waitFor();
  await name.fill("Priya");
  await page
    .getByRole("radio", { name: "Green" })
    .check()
    .catch(() => {});
  await wait(500);
  await save("pick-a-name", page.locator("form").first(), { omitBackground: false });
  await ctx.close();
}

// Getting started: the whole screen, a thread open.
{
  const page = await onCanvas();
  await openGlaze(page);
  await wait(500);
  await save("canvas-page", page);
  await done(page);
}

// Canvases: the dashboard, and the New canvas form.
{
  const page = await priyaPage(browser, "light", { viewport: VIEWPORT, deviceScaleFactor: 2 });
  await page.goto(`${base}/dashboard`);
  await page.getByText("Spring ceramics review").first().waitFor();
  await wait(1000);
  await save("dashboard", page);
  await page.getByRole("button", { name: "Create new" }).click();
  await dialog(page).waitFor();
  await wait(500);
  await save("new-canvas", dialog(page));
  await page.context().close();
}

// Canvases: history, someone's activity, and sharing.
{
  const page = await onCanvas();
  await page.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "History" }).click();
  await dialog(page).getByText("Maya").first().waitFor();
  await wait(500);
  await save("history", page);
  await page.keyboard.press("Escape");
  await openGlaze(page);
  await page.getByRole("button", { name: "Jonas", exact: true }).first().click();
  await dialog(page).getByText("Jonas").first().waitFor();
  await wait(800);
  await save("person", page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Share…" }).click();
  await dialog(page).waitFor();
  // Show the address people will see, not this temporary server's.
  await page.evaluate(
    ([from, to]) => {
      for (const field of document.querySelectorAll("dialog[open] input, dialog[open] textarea")) field.value = field.value.replaceAll(from, to);
    },
    [base, "https://canvas-comments-production.up.railway.app"],
  );
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await wait(400);
  await save("share", dialog(page));
  await page.keyboard.press("Escape");
  // The ⋯ menu, with Download as a file pointed at.
  await page.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Download as a file" }).hover();
  await wait(400);
  await save("download-canvas", page, { clip: { x: 0, y: 0, width: 720, height: 450 } });
  await page.keyboard.press("Escape");
  // Background and grid: a light colour and lines, shown on the canvas behind the dialog, then back as it was.
  const options = async () => {
    await page.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Background and grid…" }).click();
    await dialog(page).waitFor();
  };
  await options();
  await dialog(page).getByRole("radio", { name: "Sky" }).click();
  await dialog(page).getByRole("radio", { name: "Lines" }).click();
  await page.locator('[data-background="sky"]').waitFor();
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await wait(500);
  await save("background-and-grid", page);
  await dialog(page).getByRole("radio", { name: "Default" }).click();
  await dialog(page).getByRole("radio", { name: "Dots" }).click();
  await page.locator('[data-background="default"]').waitFor();
  // A background picture, behind the canvas's items, then none again.
  await dialog(page).getByRole("radio", { name: "Mountain dawn" }).click();
  await page.locator('[data-wallpaper="dawn"]').waitFor();
  await page.keyboard.press("Escape");
  await wait(800);
  await save("background-picture", page);
  await options();
  await dialog(page).getByRole("radio", { name: "No picture" }).click();
  await page.locator("[data-wallpaper]").waitFor({ state: "detached" });
  await done(page);
}

// Moving around: zoomed in, with the map and others' pointers.
{
  const page = await onCanvas();
  await page
    .getByRole("button", { name: "Hide comments" })
    .click()
    .catch(() => {});
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await wait(1500);
  jonas.send({ type: "cursor", at: { x: -40, y: -140 } });
  leo.send({ type: "cursor", at: { x: 130, y: -120 } });
  await wait(1200);
  await save("zoomed-in", page);
  await done(page);
}

// Adding comments: the new comment box on an item.
{
  const page = await onCanvas();
  const vase = await page.locator(`[data-pin="${threads.shape.id}"]`).boundingBox();
  // A canvas opens with Select: choose Comment, then click.
  await page.getByRole("button", { name: "Comment (C)" }).click();
  await page.mouse.click(vase.x + 70, vase.y + 60);
  const box = page.getByPlaceholder(/^Add a comment/);
  await box.waitFor();
  await box.pressSequentially("Could the bowl's glaze work on this one too?", { delay: 10 });
  await wait(400);
  await save("add-comment", page);
  await done(page);
}

// Conversations: replies, likes and someone typing, in the comments panel.
{
  const page = await onCanvas();
  await openGlaze(page);
  jonas.send({ type: "typing", threadId: threads.glaze.id });
  await page.getByText("is typing").first().waitFor();
  await wait(400);
  await save("conversation", page.getByRole("region", { name: "Comments" }).or(page.locator('[aria-label="Comments"]')).first());
  await done(page);
}

// Finding and resolving: the list of threads.
{
  const page = await onCanvas();
  await wait(400);
  await save("comments-list", page.locator('[aria-label="Comments"]').first());
  await done(page);
}

// Thread views: Pinned, a thread beside its pin.
{
  const page = await onCanvas("pinned");
  await openGlaze(page);
  await wait(800);
  await save("pinned-view", page);
  await done(page);
}

// Playback.
{
  const page = await onCanvas();
  await page.getByRole("button", { name: "Play comments" }).click();
  await page.getByRole("button", { name: "Stop playback" }).waitFor();
  await wait(2500);
  await save("playback", page);
  await done(page);
}

// Sticky notes: two notes beside the vases, one selected, with the toolbar.
{
  const { Maya: maya } = people;
  await maya
    .ask({ type: "note.create", x: 560, y: -260, color: "yellow" })
    .then(({ note }) => maya.ask({ type: "note.update", noteId: note.id, text: "Shortlist: the speckled bowl and the round vase." }));
  await leo
    .ask({ type: "note.create", x: 560, y: -20, color: "blue" })
    .then(({ note }) => leo.ask({ type: "note.update", noteId: note.id, text: "New photos by Friday" }));
  const page = await onCanvas();
  const note = page.locator("[data-note]").filter({ hasText: "New photos" });
  await note.waitFor();
  await page.getByRole("button", { name: "Select (V)" }).click();
  await note.click();
  await wait(400);
  await save("sticky-notes", page);
  await done(page);
}

// Highlighter: lines drawn over the notes with the Highlighter tool, its colours and sizes in the bar; then a gap rubbed out with the Eraser. Deleted afterwards.
{
  const { Maya: maya } = people;
  const page = await onCanvas();
  const shortlist = await page.locator("[data-note]").filter({ hasText: "Shortlist" }).boundingBox();
  const photos = await page.locator("[data-note]").filter({ hasText: "New photos" }).boundingBox();
  await page.getByRole("button", { name: "Highlighter (H)" }).click();
  /** Draws through points, as a person would: pressed, moved in small steps, let go. */
  const draw = async (points) => {
    await page.mouse.move(...points[0]);
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(...p, { steps: 6 });
    await page.mouse.up();
    await wait(300);
  };
  // Yellow, thick: across the shortlist's words.
  await page.keyboard.press("1");
  await page.keyboard.press("]");
  const y1 = shortlist.y + shortlist.height * 0.36;
  await draw([
    [shortlist.x + 14, y1],
    [shortlist.x + shortlist.width * 0.5, y1 + 2],
    [shortlist.x + shortlist.width - 14, y1 - 1],
  ]);
  // Pink, medium: a loop around the photos note.
  await page.keyboard.press("3");
  await page.keyboard.press("[");
  const cx = photos.x + photos.width / 2;
  const cy = photos.y + photos.height / 2;
  const loop = Array.from({ length: 28 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 26) * Math.PI * 2;
    return [cx + Math.cos(a) * (photos.width * 0.66), cy + Math.sin(a) * (photos.height * 0.62)];
  });
  await draw(loop);
  // Blue, fine: from the photos note to the vases.
  await page.keyboard.press("4");
  await page.keyboard.press("[");
  await draw([
    [photos.x - 40, cy + 10],
    [photos.x - 140, cy + 40],
    [photos.x - 260, cy + 20],
  ]);
  await page.mouse.move(5, VIEWPORT.height - 5);
  await wait(500);
  await save("highlighter", page);
  // The eraser: a gap rubbed through the yellow line, with the eraser's sizes in the bar.
  await page.getByRole("button", { name: "Eraser (E)" }).click();
  const gap = shortlist.x + shortlist.width * 0.5;
  await draw([
    [gap, y1 - 30],
    [gap + 4, y1 + 30],
  ]);
  await page.mouse.move(5, VIEWPORT.height - 5);
  await wait(500);
  await save("eraser", page);
  const ids = await page.locator("[data-stroke]").evaluateAll((els) => els.map((el) => el.getAttribute("data-stroke")));
  for (const strokeId of ids) await maya.ask({ type: "stroke.delete", strokeId });
  await done(page);
}

// Checklists: one being written, five tasks, two ticked, beside the ceramics' own sign-off list.
{
  const { Maya: maya } = people;
  const tasks = ["Pick the glaze for the vases", "Order sample tiles", "Photograph the bowl", "Price the range", "Write the shop text"];
  const { checklist } = await maya.ask({
    type: "checklist.create",
    x: 400,
    y: 330,
    title: "Launch week",
    tasks: tasks.map((text, i) => ({ text, done: i < 2 })),
  });
  const page = await onCanvas();
  const list = page.locator(`[data-checklist="${checklist.id}"]`);
  await list.waitFor();
  await page.getByRole("button", { name: "Select (V)" }).click();
  await list.dblclick();
  await page.getByRole("button", { name: "Add a task" }).waitFor();
  await wait(400);
  const box = await list.boundingBox();
  const m = 48;
  await save("checklists", page, { clip: { x: box.x - m, y: box.y - m, width: box.width + 2 * m, height: box.height + 2 * m } });
  await done(page);
}

// Videos: a YouTube video (Big Buck Bunny, the Blender Foundation's open film) selected, and a video file, side by side.
{
  const { Maya: maya } = people;
  const { video } = await maya.ask({ type: "video.create", x: 380, y: 340, url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" });
  const { video: file } = await maya.ask({
    type: "video.create",
    x: 900,
    y: 340,
    w: 400,
    h: 257,
    url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
  });
  const page = await onCanvas();
  const frame = page.locator(`[data-video="${video.id}"]`);
  await frame.waitFor();
  await page.getByRole("button", { name: "Select (V)" }).click();
  await frame.click({ position: { x: 120, y: 12 } });
  await page.waitForFunction(() => [...document.querySelectorAll("[data-video] img")].every((img) => img.complete));
  await wait(400);
  const a = await frame.boundingBox();
  const b = await page.locator(`[data-video="${file.id}"]`).boundingBox();
  const m = 40;
  const x = Math.min(a.x, b.x) - m;
  const y = Math.min(a.y, b.y) - m - 60; // the bar above, with Change link
  await save("videos", page, {
    clip: { x, y, width: Math.max(a.x + a.width, b.x + b.width) + m - x, height: Math.max(a.y + a.height, b.y + b.height) + m - y },
  });
  for (const videoId of [video.id, file.id]) await maya.ask({ type: "video.delete", videoId });
  await done(page);
}

// Pictures: two of the 3D library's pictures, uploaded as anyone would, one selected, with its corner handle.
{
  const { Maya: maya } = people;
  const upload = async (file) => {
    const res = await fetch(`${base}/api/images`, {
      method: "POST",
      body: readFileSync(file),
      headers: { "content-type": "image/webp", origin: base },
    });
    return (await res.json()).file;
  };
  const { image } = await maya.ask({
    type: "image.create",
    x: 760,
    y: 340,
    w: 300,
    h: 300,
    file: await upload("public/models/armchair.webp"),
    name: "Armchair",
  });
  const { image: lamp } = await maya.ask({
    type: "image.create",
    x: 1100,
    y: 340,
    w: 300,
    h: 300,
    file: await upload("public/models/floor-lamp.webp"),
    name: "Floor lamp",
  });
  const page = await onCanvas();
  const frame = page.locator(`[data-image="${image.id}"]`);
  await frame.waitFor();
  await page.getByRole("button", { name: "Select (V)" }).click();
  await frame.click();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-image] img")].every((img) => img.complete));
  await wait(400);
  const a = await frame.boundingBox();
  const b = await page.locator(`[data-image="${lamp.id}"]`).boundingBox();
  const m = 40;
  const x = Math.min(a.x, b.x) - m;
  const y = Math.min(a.y, b.y) - m;
  await save("pictures", page, {
    clip: { x, y, width: Math.max(a.x + a.width, b.x + b.width) + m - x, height: Math.max(a.y + a.height, b.y + b.height) + m - y },
  });
  for (const imageId of [image.id, lamp.id]) await maya.ask({ type: "image.delete", imageId });
  await done(page);
}

// Diagrams: a flowchart with decision diamonds, open in the editor beside its drawing.
{
  const { Maya: maya } = people;
  const source = readFileSync("samples/mermaid/03-decisions.mmd", "utf8");
  await maya.ask({ type: "diagram.create", x: 860, y: -300, source, w: 440, h: 560 });
  const page = await onCanvas();
  const diagram = page.locator("[data-diagram]");
  await diagram.locator("svg").waitFor();
  await page.getByRole("button", { name: "Select (V)" }).click();
  await diagram.click();
  await page.getByRole("button", { name: "Edit diagram" }).click();
  await dialog(page).getByRole("region", { name: "Preview" }).locator("svg").waitFor();
  await wait(800);
  await save("diagrams", page);
  await done(page);
}

// Widgets: the four simulated feeds, each shown its own way, in place of the diagram; the chart selected.
{
  const { Maya: maya } = people;
  const diagramId = (await maya.ask({ type: "history.get" })).entries.find((e) => e.type === "diagram.added")?.diagramId;
  if (diagramId) await maya.ask({ type: "diagram.delete", diagramId });
  await maya.ask({ type: "widget.create", x: 700, y: -330, feedId: "sim.vehicles", view: "map", w: 440, h: 330 });
  await maya.ask({ type: "widget.create", x: 1160, y: -330, feedId: "sim.prices", view: "chart", w: 460, h: 330 });
  await maya.ask({ type: "widget.create", x: 700, y: 20, feedId: "sim.alerts", view: "table", w: 440, h: 250 });
  await maya.ask({ type: "widget.create", x: 1160, y: 20, feedId: "sim.riders", view: "kpi", w: 260, h: 180 });
  const page = await onCanvas();
  // Zoom in on the widgets: twice in, then pan (wheel) so their middle is in the middle of the canvas.
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await wait(600);
  const view = await page.locator('[role="region"][aria-label="Canvas"]').boundingBox();
  const boxes = await Promise.all((await page.locator("[data-widget]").all()).map((w) => w.boundingBox()));
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.wheel((left + right) / 2 - (view.x + view.width / 2), (top + bottom) / 2 - (view.y + view.height / 2));
  await wait(8000); // a few seconds of prices for the chart
  await page.getByRole("button", { name: "Select (V)" }).click();
  await page
    .locator("[data-widget]")
    .filter({ hasText: "Prices (simulated)" })
    .click({ position: { x: 40, y: 12 } });
  await wait(400);
  await save("widgets", page);
  await done(page);
}

// 3D models: four from the library in place of the widgets, one exploded by its faces, one twisted and stretched, its editor open.
{
  const { Maya: maya } = people;
  for (const e of (await maya.ask({ type: "history.get" })).entries.filter((e) => e.type === "widget.added")) {
    await maya.ask({ type: "widget.delete", widgetId: e.widgetId }).catch(() => {});
  }
  await maya.ask({ type: "model.create", x: 760, y: -320, assetId: "seashell", w: 300, h: 300 });
  await maya.ask({ type: "model.create", x: 1100, y: -320, assetId: "dodecahedron", explode: 0.4, w: 300, h: 300 }); // exploded by its faces
  await maya.ask({ type: "model.create", x: 760, y: 20, assetId: "mushroom", w: 300, h: 300 });
  const knot = await maya.ask({
    type: "model.create",
    x: 1100,
    y: 20,
    assetId: "torus-knot",
    color: "#12b886",
    finish: "metal",
    shape: { stretchX: 1, stretchY: 1.4, stretchZ: 1, pinch: 0.3, twist: 60, bulge: 0 },
    orientation: { x: 40, y: 20, z: -15 },
    w: 300,
    h: 300,
  });
  const page = await onCanvas();
  await page.keyboard.press("+");
  await wait(600);
  const view = await page.locator('[role="region"][aria-label="Canvas"]').boundingBox();
  const boxes = await Promise.all((await page.locator("[data-model]").all()).map((m) => m.boundingBox()));
  const middle = (a, b) => (Math.min(...a) + Math.max(...b)) / 2;
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.wheel(
    middle(
      boxes.map((b) => b.x),
      boxes.map((b) => b.x + b.width),
    ) -
      (view.x + view.width / 2) -
      120,
    middle(
      boxes.map((b) => b.y),
      boxes.map((b) => b.y + b.height),
    ) -
      (view.y + view.height / 2),
  );
  await wait(1500);
  await page.getByRole("button", { name: "Select (V)" }).click();
  await page.locator(`[data-model="${knot.model.id}"]`).dblclick();
  await page.getByRole("dialog", { name: /Edit torus knot/ }).waitFor();
  await page.mouse.move(view.x + 5, view.y + view.height - 5); // off the models, so no name shows on hover
  await wait(1500);
  await save("3d-models", page);
  await done(page);
}

// Furniture: the 3D models swapped for four pieces, the dining chair exploded, the armchair's editor open on its legs' materials.
{
  const { Maya: maya } = people;
  for (const e of (await maya.ask({ type: "history.get" })).entries.filter((e) => e.type === "model.added")) {
    await maya.ask({ type: "model.delete", modelId: e.modelId }).catch(() => {});
  }
  const piece = (x, y, assetId, materials, orientation = { x: 20, y: -35, z: 0 }, explode = 0) =>
    maya.ask({ type: "model.create", x, y, assetId, materials, orientation, explode, w: 300, h: 300 });
  const chair = await piece(1100, 20, "armchair", { frame: "cognac-leather", cushions: "cognac-leather", legs: "brass" });
  await piece(760, -320, "sofa", { frame: "sage", cushions: "sage", legs: "walnut" });
  await piece(1100, -320, "floor-lamp", { shade: "linen", stand: "black-steel", base: "marble" });
  await piece(760, 20, "dining-chair", { frame: "walnut", legs: "walnut", seat: "mustard" }, undefined, 0.4); // exploded
  const page = await onCanvas();
  await page.keyboard.press("+");
  await wait(600);
  const view = await page.locator('[role="region"][aria-label="Canvas"]').boundingBox();
  const boxes = await Promise.all((await page.locator("[data-model]").all()).map((m) => m.boundingBox()));
  const middle = (a, b) => (Math.min(...a) + Math.max(...b)) / 2;
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.wheel(
    middle(
      boxes.map((b) => b.x),
      boxes.map((b) => b.x + b.width),
    ) -
      (view.x + view.width / 2) -
      120,
    middle(
      boxes.map((b) => b.y),
      boxes.map((b) => b.y + b.height),
    ) -
      (view.y + view.height / 2),
  );
  await wait(1500);
  await page.getByRole("button", { name: "Select (V)" }).click();
  await page.locator(`[data-model="${chair.model.id}"]`).dblclick();
  const editor = page.getByRole("dialog", { name: /Edit armchair/ });
  await editor.getByRole("button", { name: /^Legs/ }).click();
  await page.mouse.move(view.x + 5, view.y + view.height - 5);
  await wait(1500);
  await save("3d-furniture", page);
  await done(page);
}

// 3D models: the library, with Upload.
{
  const page = await onCanvas();
  await page.getByRole("button", { name: "3D model (O)" }).click();
  await page.getByRole("button", { name: /^Model of new ones/ }).click();
  await dialog(page).getByRole("button", { name: "Upload" }).waitFor();
  await wait(1500);
  await save("3d-upload-library", dialog(page));
  await done(page);
}

// Keyboard: the shortcuts dialog, in a window tall enough to show all of it.
{
  const page = await onCanvas("panel", { width: 1280, height: 1500 });
  await page.keyboard.press("?");
  await dialog(page).waitFor();
  await wait(400);
  await save("shortcuts", dialog(page));
  await done(page);
}

// A web page added as items: a bakery's, from its code.
{
  const { Maya: maya } = people;
  const { canvas } = await maya.ask({ type: "canvas.create", name: "Bakery website", template: "blank" });
  const page = await priyaPage(browser, "light", { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/c/${canvas.id}`);
  await page.getByRole("button", { name: "Hide comments" }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click(); // it would cover the page
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Add a web page…" }).click();
  const card = (name, words, price) => `<article><h3>${name}</h3><p>${words}</p><b>${price}</b></article>`;
  await page.getByLabel("Or paste its HTML").fill(`<!doctype html><title>Corner Bakery</title><style>
    body { margin: 0; background: #fffbeb; color: #1c1917 } header { display: flex; justify-content: space-between; padding: 20px 48px; background: #fff }
    nav a { margin-left: 28px; color: #57534e } section { padding: 64px 20px; text-align: center; background: #7c2d12; color: #fff }
    h1 { margin: 0 0 12px; font-size: 52px } section a { display: inline-block; margin-top: 16px; padding: 12px 28px; border-radius: 99px; background: #fde68a; color: #7c2d12; font-weight: 700 }
    main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 40px 48px } article { padding: 24px; border: 1px solid #e7e5e4; border-radius: 16px; background: #fff } h3 { margin: 0 } article p { margin: 12px 0 }
    </style><header><b>Corner Bakery</b><nav><a>Menu</a><a>About</a><a>Find us</a></nav></header>
    <section><h1>Baked this morning</h1><div>Sourdough, rye and buns, from six o'clock.</div><a>Order now</a></section>
    <main>${card("Sourdough", "Slow and sour, with a thick crust.", "£4.50")}${card("Rye", "Dark, dense and good with butter.", "£5.00")}${card("Buns", "Six in a bag, still warm.", "£3.20")}</main>`);
  await page.getByRole("button", { name: "Add page" }).click();
  await page.locator("[data-frame-name]").first().waitFor();
  await wait(800);
  await save("web-page", page);
  await page.context().close();
}

// Named colours: the shape editor beside a page for a shop.
{
  const { Maya: maya } = people;
  const { canvas } = await maya.ask({ type: "canvas.create", name: "Mug shop", template: "blank" });
  const page = await priyaPage(browser, "light", { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/c/${canvas.id}`);
  await page.getByRole("button", { name: "Hide comments" }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  maya.send({ type: "hello", author: "Maya", canvasId: canvas.id });
  await wait(300);
  const [ink, light, brand] = ["#7c2d12", "#fed7aa", "#c2410c"];
  const shape = (shapeType, x, y, w, h, text, more) => ({ type: "shape.create", shapeType, x: x + 160, y, w, h, text, stroke: null, align: "left", ...more });
  const mug = (x, name) => shape("rect", x, -90, 180, 130, name, { fill: light, textColor: ink, align: "center", radius: 14 });
  await maya.ask({
    type: "items.create",
    items: [
      shape("frame", -190, -250, 640, 440, "Mug shop", { fill: "#fffbeb" }),
      shape("text", -160, -225, 400, 50, "New mugs this week", { fontSize: 36, fontWeight: 700, textColor: ink }),
      shape("text", -160, -165, 500, 28, "Thrown by hand, fired on Friday.", { fontSize: 18, textColor: ink }),
      ...[
        [-160, "Tall"],
        [40, "Wide"],
        [240, "Small"],
      ].map(([x, name]) => mug(x, name)),
      shape("rect", -160, 80, 180, 56, "Order now", { fill: brand, textColor: "#ffffff", align: "center", fontWeight: 700, radius: 28 }),
    ],
  });
  for (const [name, value] of Object.entries({ Brand: brand, Card: light, Ink: ink }))
    await maya.ask({ type: "colour.put", colour: { id: name.toLowerCase(), name, value }, use: "everywhere" });
  await page.getByText("Order now", { exact: true }).click();
  await page.getByRole("button", { name: "Edit shape" }).click();
  await page.getByRole("button", { name: "Change Brand…" }).waitFor();
  await page.mouse.move(1200, 200);
  await wait(500);
  await save("named-colours", page);
  await onPhone(canvas.id);
  await page.context().close();
}

// A frame's own colours: two versions of a page, the second one's colours open.
{
  const { Maya: maya } = people;
  const { canvas } = await maya.ask({ type: "canvas.create", name: "Mug shop, two ways", template: "blank" });
  const page = await priyaPage(browser, "light", { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/c/${canvas.id}`);
  await page.getByRole("button", { name: "Hide comments" }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  maya.send({ type: "hello", author: "Maya", canvasId: canvas.id });
  await wait(300);
  const [ink, light, brand] = ["#7c2d12", "#fed7aa", "#c2410c"];
  const version = (x, name, more) => {
    const shape = (shapeType, dx, y, w, h, text, look) => ({ type: "shape.create", shapeType, x: x + dx, y, w, h, text, stroke: null, ...look });
    return [
      shape("frame", 0, -210, 340, 400, name, { fill: "#ffffff", ...more }),
      shape("text", 24, -185, 300, 40, "New mugs", { fontSize: 32, fontWeight: 700, textColor: ink }),
      shape("rect", 24, -120, 138, 170, "Tall", { fill: light, textColor: ink, radius: 14 }),
      shape("rect", 178, -120, 138, 170, "Wide", { fill: light, textColor: ink, radius: 14 }),
      shape("rect", 24, 90, 160, 52, "Order now", { fill: brand, textColor: "#ffffff", fontWeight: 700, radius: 26 }),
    ];
  };
  await maya.ask({ type: "items.create", items: [...version(-90, "Shop"), ...version(280, "Shop, calm")] });
  for (const [name, value] of Object.entries({ Brand: brand, Card: light, Ink: ink }))
    await maya.ask({ type: "colour.put", colour: { id: name.toLowerCase(), name, value }, use: "everywhere" });
  await page.locator("[data-frame-name]").filter({ hasText: "calm" }).click();
  await page.getByRole("button", { name: "Colours in this frame" }).click();
  for (const [name, value] of Object.entries({ Brand: "#475569", Card: "#e2e8f0", Ink: "#0f172a" })) {
    await page.getByLabel(`Change ${name} in this frame`).fill(value);
    await page.getByRole("button", { name: `Reset ${name}` }).waitFor();
  }
  await page.mouse.move(1230, 200);
  await page.evaluate(() => document.activeElement?.blur());
  await wait(500);
  await save("frame-colours", page);
  await page.context().close();
}

// Components: a price card and two linked copies of it, one with its own words and one wider, on a canvas of its own. Last: Maya moves there.
{
  const { Maya: maya } = people;
  await wait(15_000); // the server lets one person make only so many canvases a minute
  const { canvas } = await maya.ask({ type: "canvas.create", name: "Workshop prices", template: "blank" });
  maya.send({ type: "hello", author: "Maya", canvasId: canvas.id });
  await wait(300);
  const text = { type: "shape.create", shapeType: "text", align: "left", textColor: "#1d1d1f", w: 200 };
  const copyOf = async (...copies) => (await maya.ask({ type: "component.copy", copies })).items;
  const button = await maya.ask({
    type: "items.create",
    items: [
      { type: "shape.create", shapeType: "frame", x: -444, y: -250, w: 224, h: 48, text: "Button", fill: "#1d4ed8", radius: 10 },
      { ...text, x: -432, y: -240, h: 28, text: "Book a place", fontSize: 16, fontWeight: 700, align: "center", textColor: "#ffffff" },
    ],
  });
  await maya.ask({ type: "component.make", shapeId: button.items[0].item.id });
  const { items } = await maya.ask({
    type: "items.create",
    items: [
      {
        type: "shape.create",
        shapeType: "frame",
        x: -444,
        y: -120,
        w: 264,
        h: 180,
        text: "Price card",
        fill: "#ffffff",
        layout: { direction: "column", gap: 24, padding: 20, align: "stretch" },
      },
      { ...text, x: -420, y: -110, h: 32, text: "First bowl", fontSize: 24, fontWeight: 700 },
      { ...text, x: -420, y: -70, h: 44, text: "One evening at the wheel, with clay and glaze", fontSize: 16 },
      { type: "checklist.create", x: -424, y: -10, w: 224, title: "To bring", tasks: [{ text: "Apron" }, { text: "Towel" }] },
    ],
  });
  await wait(300);
  await copyOf({ shapeId: button.items[0].item.id, x: -424, y: 60 });
  await wait(300);
  const card = items[0].item.id;
  await maya.ask({ type: "component.make", shapeId: card });
  const added = await copyOf({ shapeId: card, x: -132, y: -120 }, { shapeId: card, x: 180, y: -120 });
  const title = added.find(({ item }) => item.text === "First bowl").item.id;
  await maya.ask({ type: "shape.update", shapeId: title, text: "Six weeks" });
  const wide = added.findLast(({ item }) => item.copyOf === card).item.id;
  await maya.ask({ type: "shape.update", shapeId: wide, w: 380 });
  const list = added.findLast(({ kind }) => kind === "checklist").item;
  await maya.ask({ type: "checklist.tick", checklistId: list.id, taskId: list.tasks[0].id, done: true });
  const page = await priyaPage(browser, "light", { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/c/${canvas.id}`);
  await page.locator("[data-frame-name]").nth(3).waitFor();
  await page.getByRole("button", { name: "Hide comments" }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click(); // it would cover the first card
  await page.getByRole("button", { name: "Fit" }).click();
  await wait(600);
  await page.locator(`[data-shape="${card}"] [data-frame-name]`).click();
  await wait(600);
  await save("components", page);
  await page.context().close();
}

await browser.close();
close();
console.log(`Wrote ${written.length} pictures to ${OUT}/: ${written.join(", ")}`);
process.exit(0);
