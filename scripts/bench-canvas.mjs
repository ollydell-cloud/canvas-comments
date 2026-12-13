// Canvas performance benchmark. See docs-site/docs/technical/canvas.md, "Performance".
//
//   npm run build && npm run bench:canvas            # median of 3 runs
//   npm run bench:canvas -- 5                        # median of 5 runs
//   npm run bench:canvas -- 3 workshop               # on another kind of canvas (default: demo)
//
// Starts its own server from dist/ on a temporary data folder seeded with 40 pinned threads,
// so it never touches real data. Drives the system Chrome with Playwright, at 2x pixel density
// with the CPU slowed 4x, and reads the Chrome trace for each scenario.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const RUNS = Number(process.argv[2] ?? 3);
// The kind of canvas to measure, from CANVAS_TEMPLATES: "workshop" has hundreds of items.
const TEMPLATE = process.argv[3] ?? "demo";
const PORT = 3199;
const URL = `http://localhost:${PORT}/`;
const PINS = 40;

// --- Server with seeded data ---------------------------------------------------------------

const dataDir = mkdtempSync(join(tmpdir(), "canvas-bench-"));
seed();
const server = spawn(process.execPath, ["dist/node/server/index.js"], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
  stdio: "ignore",
});
const cleanup = () => {
  server.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
};
process.on("exit", cleanup);

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${URL}healthz`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Server did not start. Run `npm run build` first.");
}

/**
 * Writes the pins as thread files before the server starts. (Creating them through the
 * WebSocket API would hit the rate limit of 5 new threads a minute.)
 */
function seed() {
  // The default canvas ("demo"), as the chosen kind; the server would otherwise make it a demo.
  mkdirSync(join(dataDir, "canvases"), { recursive: true });
  const canvas = {
    id: "demo",
    name: "Bench",
    template: TEMPLATE,
    createdAt: new Date().toISOString(),
    createdBy: null,
    locked: false,
    thumbnail: null,
    robots: 0,
  };
  writeFileSync(join(dataDir, "canvases", "demo.json"), JSON.stringify(canvas));
  const dir = join(dataDir, "threads");
  mkdirSync(dir, { recursive: true });
  // Deterministic spread over the placeholder items.
  let s = 1;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const at = new Date().toISOString();
  for (let i = 0; i < PINS; i++) {
    const anchor = { objectId: null, x: -460 + rand() * 1060, y: -260 + rand() * 520, zoom: 1 };
    const id = randomUUID();
    const comment = {
      id: randomUUID(),
      parentId: null,
      author: "Bench Seeder",
      body: `Benchmark pin ${i + 1}`,
      createdAt: at,
      editedAt: null,
      likes: [],
      deleted: false,
    };
    const thread = { id, createdAt: at, updatedAt: at, anchor, resolved: false, resolvedBy: null, resolvedAt: null, comments: [comment], events: [] };
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(thread));
  }
}

// --- Scenarios --------------------------------------------------------------------------------

const sleep = (p, ms) => p.waitForTimeout(ms);
const SCENARIOS = {
  async "Drag pan (3 drags with pauses)"(p, v) {
    for (let k = 0; k < 3; k++) {
      await p.mouse.move(v.x + 300, v.y + 750);
      await p.mouse.down();
      for (let i = 1; i <= 40; i++) {
        await p.mouse.move(v.x + 300 + i * 6, v.y + 750 - i * 3);
        await sleep(p, 8);
      }
      await p.mouse.up();
      await sleep(p, 300);
    }
  },
  async "Pinch zoom (Ctrl + wheel)"(p, v) {
    await p.mouse.move(v.x + 600, v.y + 400);
    await p.keyboard.down("Control");
    for (let i = 0; i < 60; i++) {
      await p.mouse.wheel(0, i < 30 ? -4 : 4);
      await sleep(p, 8);
    }
    await p.keyboard.up("Control");
    await sleep(p, 300);
  },
  async "Wheel pan"(p, v) {
    await p.mouse.move(v.x + 600, v.y + 400);
    for (let i = 0; i < 60; i++) {
      await p.mouse.wheel(0, i < 30 ? 12 : -12);
      await sleep(p, 8);
    }
    await sleep(p, 300);
  },
  async "Animated zoom (reset, then fit)"(p) {
    await p.keyboard.press("0");
    await sleep(p, 400);
    await p.keyboard.press("1");
    await sleep(p, 500);
  },
};

// --- Trace analysis ---------------------------------------------------------------------------

function analyse(events) {
  const mainIds = new Set(events.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid}:${e.tid}`));
  const onMain = (e) => mainIds.has(`${e.pid}:${e.tid}`);
  const complete = (name) => events.filter((e) => e.name === name && e.ph === "X");
  const ms = (list) => list.reduce((a, e) => a + (e.dur ?? 0) / 1000, 0);
  const layouts = complete("Layout").filter(onMain);
  const paints = complete("Paint").filter(onMain);
  return {
    mainThreadMs: ms(complete("RunTask").filter(onMain)),
    styleMs: ms(complete("UpdateLayoutTree").filter(onMain)),
    layouts: layouts.length,
    layoutMs: ms(layouts),
    paints: paints.length,
    paintMs: ms(paints),
    rasterMs: ms(complete("RasterTask")),
  };
}

// --- Run --------------------------------------------------------------------------------------

await waitForServer();
const loaded = (await (await fetch(`${URL}api/threads`)).json()).length;
if (loaded !== PINS) throw new Error(`Expected ${PINS} pins, the server has ${loaded}.`);
const browser = await chromium.launch({ channel: "chrome" });
const results = {};

for (let run = 0; run < RUNS; run++) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 2 });
  await page.goto(`${URL}c/demo`); // the default canvas, which holds the seeded threads
  await page.evaluate(() => localStorage.setItem("canvas-comments:author", "Bench"));
  await page.reload();
  await page.waitForSelector("text=Live");
  await page.waitForTimeout(1500); // 3D models load
  await page.click("button:text-is('Hide comments')");
  await page.waitForTimeout(300);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const view = await page.locator("[role=region][aria-label=Canvas]").boundingBox();

  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    await page.evaluate(() => {
      window.__frames = [];
      const loop = (t) => {
        window.__frames.push(t);
        window.__raf = requestAnimationFrame(loop);
      };
      window.__raf = requestAnimationFrame(loop);
    });
    await browser.startTracing(page, {
      categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "toplevel", "cc", "__metadata"],
    });
    await scenario(page, view);
    const trace = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const frames = await page.evaluate(() => {
      cancelAnimationFrame(window.__raf);
      return window.__frames;
    });
    const gaps = frames
      .slice(1)
      .map((t, i) => t - frames[i])
      .sort((a, b) => a - b);
    (results[name] ??= []).push({
      ...analyse(trace),
      p95FrameMs: gaps[Math.floor(gaps.length * 0.95)] ?? 0,
      longFrames: gaps.filter((g) => g > 25).length,
    });
    await page.keyboard.press("1"); // back to the fit view
    await page.waitForTimeout(600);
  }
  await page.close();
}
await browser.close();

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const table = {};
for (const [name, runs] of Object.entries(results)) {
  table[name] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, +median(runs.map((r) => r[k])).toFixed(1)]));
}
console.log(`Median of ${RUNS} run(s) on the ${TEMPLATE} canvas; 4x CPU slowdown, 2x pixel density, ${PINS} pins.`);
console.table(table);
process.exit(0);
