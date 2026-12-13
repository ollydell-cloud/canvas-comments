// The README's pictures: a hero banner and screenshots of the app, in light and dark.
//
//   npm run build && npm run readme-images
//
// Photographs the review set up by readmeStage.mjs in the system Chrome, and writes JPEGs to
// assets/readme/. Rerun after visible changes to the canvas page or the dashboard.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { priyaPage, stage, wait } from "./readmeStage.mjs";

const OUT = "assets/readme";
const QUALITY = 88;

const { base: BASE, review, people, threads, close } = await stage(3192);
const { Jonas: jonas, Leo: leo } = people;
const glaze = threads.glaze;

// Live pointers, and Jonas typing in the open thread.
const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(OUT, { recursive: true });

const page = (theme, viewport) => priyaPage(browser, theme, { viewport, deviceScaleFactor: 2 });

const shots = {};
for (const theme of ["light", "dark"]) {
  // The canvas: the glaze thread open in the comments panel.
  const p = await page(theme, { width: 1440, height: 900 });
  await p.goto(`${BASE}/c/${review.id}`);
  await p.locator(`[data-pin="${glaze.id}"]`).waitFor();
  await wait(4000); // every 3D model drawn
  await p.locator(`[data-pin="${glaze.id}"]`).click();
  jonas.send({ type: "typing", threadId: glaze.id });
  await p.getByText("is typing").first().waitFor();
  jonas.send({ type: "cursor", at: { x: -70, y: -60 } });
  leo.send({ type: "cursor", at: { x: 60, y: 230 } });
  await wait(600);
  shots[`canvas-${theme}`] = await p.screenshot({ type: "jpeg", quality: QUALITY });
  writeFileSync(join(OUT, `canvas-${theme}.jpg`), shots[`canvas-${theme}`]);
  await p.context().close(); // its pointer would show in the next shot

  // The dashboard.
  const d = await page(theme, { width: 1440, height: 820 });
  await d.goto(`${BASE}/dashboard`);
  await d.getByText("Spring ceramics review").first().waitFor();
  await d
    .locator("footer[aria-label=Release] a")
    .waitFor({ timeout: 10_000 })
    .catch(() => {}); // the release, if tagged
  await wait(1000);
  writeFileSync(join(OUT, `dashboard-${theme}.jpg`), await d.screenshot({ type: "jpeg", quality: QUALITY }));
  await d.context().close();
}

// The hero: the name and what it does, over the canvas screenshot.
const icon = readFileSync("public/favicon.svg", "utf8");
for (const theme of ["light", "dark"]) {
  const dark = theme === "dark";
  const shot = `data:image/jpeg;base64,${shots[`canvas-${theme}`].toString("base64")}`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body {
      width: 1280px; height: 640px; overflow: hidden; position: relative;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      background: ${dark ? "#141517" : "#f5f5f3"};
      background-image: radial-gradient(${dark ? "#2c2e33" : "#d4d4d0"} 1.6px, transparent 1.6px);
      background-size: 24px 24px;
      color: ${dark ? "#f2f2f2" : "#1d1d1f"};
    }
    .text { position: absolute; left: 64px; top: 168px; width: 500px; }
    .brand { display: flex; align-items: center; gap: 16px; }
    .brand svg { width: 64px; height: 64px; border-radius: 16px; box-shadow: 0 6px 18px rgba(0,0,0,.18); }
    h1 { font-size: 44px; font-weight: 750; letter-spacing: -0.02em; }
    p.tag { margin-top: 26px; font-size: 27px; line-height: 1.3; font-weight: 500; color: ${dark ? "#c9cbd1" : "#3d3f45"}; }
    .chips { margin-top: 30px; display: flex; flex-wrap: wrap; gap: 10px; }
    .chip { font-size: 15px; font-weight: 600; padding: 7px 13px; border-radius: 999px;
      background: ${dark ? "#25272c" : "#ffffff"}; border: 1px solid ${dark ? "#3a3d44" : "#e1e1dc"}; color: ${dark ? "#d8dae0" : "#3d3f45"}; }
    .frame { position: absolute; left: 596px; top: 92px; width: 640px; height: 456px; border-radius: 14px; overflow: hidden;
      border: 1px solid ${dark ? "#3a3d44" : "#dcdcd6"};
      box-shadow: 0 30px 70px rgba(0,0,0,${dark ? ".55" : ".18"}), 0 6px 16px rgba(0,0,0,.08); background: ${dark ? "#1b1c1f" : "#fff"}; }
    .bar { height: 30px; display: flex; align-items: center; gap: 7px; padding: 0 12px; background: ${dark ? "#232428" : "#ecece8"}; border-bottom: 1px solid ${dark ? "#33353a" : "#dcdcd6"}; }
    .bar i { width: 11px; height: 11px; border-radius: 50%; background: ${dark ? "#4a4d55" : "#cfcfc9"}; }
    .frame img { display: block; width: 1002px; margin-left: -362px; }
  </style></head><body>
    <div class="text">
      <div class="brand">${icon}<h1>Canvas Comments</h1></div>
      <p class="tag">Realtime comment threads, pinned to any spot on an infinite canvas.</p>
      <div class="chips"><span class="chip">Live cursors</span><span class="chip">Threaded replies</span><span class="chip">Undo and redo</span></div>
    </div>
    <div class="frame"><div class="bar"><i></i><i></i><i></i></div><img src="${shot}"></div>
  </body></html>`);
  await wait(200);
  writeFileSync(join(OUT, `hero-${theme}.jpg`), await p.screenshot({ type: "jpeg", quality: QUALITY }));
  await ctx.close();
}

await browser.close();
close();
console.log(`Wrote ${OUT}/: hero, canvas and dashboard, light and dark`);
process.exit(0);
