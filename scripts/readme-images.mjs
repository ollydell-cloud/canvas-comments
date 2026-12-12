// The README's pictures: a hero banner and screenshots of the app, in light and dark.
//
//   npm run build && npm run readme-images
//
// Starts its own server from dist/ on a temporary data folder, fills a canvas with a short review
// by four pretend people (over raw WebSocket connections, so their names, pins and pointers are
// always the same), and photographs it in the system Chrome. Writes JPEGs to assets/readme/.
// Never touches real data. Rerun after visible changes to the canvas page or the dashboard.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const PORT = 3192;
const BASE = `http://localhost:${PORT}`;
const OUT = "assets/readme";
const QUALITY = 88;

const dataDir = mkdtempSync(join(tmpdir(), "canvas-readme-"));
// The canvases on the dashboard, written before the server starts (creating them would meet the
// rate limit). The last is the one in the screenshots.
mkdirSync(join(dataDir, "canvases"), { recursive: true });
const canvases = [
  ["Solar system poster", "planets", "Leo", 50],
  ["Ideas workshop", "workshop", "Priya", 40],
  ["Shape study", "shapes", "Jonas", 30],
  ["Spring ceramics review", "ceramics", "Maya", 20],
].map(([name, template, createdBy, minutesAgo]) => {
  const canvas = { id: randomUUID(), name, template, createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(), createdBy, locked: false, thumbnail: null, robots: 0 };
  writeFileSync(join(dataDir, "canvases", `${canvas.id}.json`), JSON.stringify(canvas));
  return canvas;
});
const review = canvases.at(-1);
const server = spawn(process.execPath, ["dist/node/server/index.js"], {
  // As if Railway deployed this commit, so the dashboard's footer shows its release (once tagged).
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR: dataDir,
    RAILWAY_GIT_REPO_OWNER: "ollydell-cloud",
    RAILWAY_GIT_REPO_NAME: "canvas-comments",
    RAILWAY_GIT_COMMIT_SHA: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  },
  stdio: "ignore",
});
process.on("exit", () => {
  server.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
});
for (let i = 0; ; i++) {
  try {
    if ((await fetch(`${BASE}/healthz`)).ok) break;
  } catch {
    // not up yet
  }
  if (i > 100) throw new Error("The server didn't start");
  await new Promise((r) => setTimeout(r, 100));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A pretend person: a raw connection that waits for each request's answer. */
async function person(author, color, canvasId) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const waiting = new Map();
  let n = 0;
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.requestId && waiting.has(m.requestId)) {
      waiting.get(m.requestId)(m);
      waiting.delete(m.requestId);
    }
  });
  await new Promise((r) => ws.addEventListener("open", r));
  ws.send(JSON.stringify({ type: "hello", author, color, canvasId }));
  await wait(150);
  const ask = (msg) =>
    new Promise((resolve, reject) => {
      const requestId = `r${++n}`;
      waiting.set(requestId, (m) => (m.type === "error" ? reject(new Error(m.message)) : resolve(m)));
      ws.send(JSON.stringify({ ...msg, requestId }));
    });
  return { ws, ask, send: (msg) => ws.send(JSON.stringify(msg)) };
}

const maya = await person("Maya", "#3a5bd9", review.id);
const jonas = await person("Jonas", "#e8590c", review.id);
const priya = await person("Priya", "#237032", review.id);
const leo = await person("Leo", "#7048e8", review.id);

const thread = async (who, objectId, x, y, body) => (await who.ask({ type: "thread.create", body, anchor: { objectId, x, y, zoom: 1 } })).thread;
const reply = async (who, t, parentId, body) => (await who.ask({ type: "comment.add", threadId: t.id, parentId, body })).thread;
const like = (who, t, commentId) => who.ask({ type: "comment.like", threadId: t.id, commentId });

const glaze = await thread(maya, "bowl", 300, -195, "Can we try the glaze a shade warmer? It reads grey under the studio lights.");
const g1 = await reply(jonas, glaze, glaze.comments[0].id, "Agreed. I'll fire two test tiles this week.");
await reply(priya, glaze, g1.comments[1].id, "Warmer, but keep the speckle. That's what makes it.");
await like(leo, glaze, glaze.comments[0].id);
await like(priya, glaze, glaze.comments[0].id);
const neck = await thread(priya, "tall-vase", -215, -185, "The neck feels a touch thick at this size.");
await reply(leo, neck, neck.comments[0].id, "Thinning it adds a day per batch. Worth it?");
const shape = await thread(jonas, "round-vase", -40, -105, "Love this silhouette. Keep it exactly as it is.");
await like(maya, shape, shape.comments[0].id);
await thread(leo, "sign-off", 315, 265, "Ready for sign-off once the new photos are in.");
await thread(maya, "brief", -122, 205, "Price point still open: see the brief.");

// Live pointers, and Jonas typing in the open thread.
const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(OUT, { recursive: true });

async function page(theme, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme });
  await ctx.addInitScript(
    ([t]) => {
      localStorage.setItem("canvas-comments:author", "Priya");
      localStorage.setItem("canvas-comments:avatar-color", "#237032");
      localStorage.setItem("canvas-comments:theme", t);
      localStorage.setItem("canvas-comments:view", "panel");
    },
    [theme],
  );
  return ctx.newPage();
}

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
  await d.locator("footer[aria-label=Release] a").waitFor({ timeout: 10_000 }).catch(() => {}); // the release, if tagged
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
for (const who of [maya, jonas, priya, leo]) who.ws.close();
console.log(`Wrote ${OUT}/: hero, canvas and dashboard, light and dark`);
process.exit(0);
