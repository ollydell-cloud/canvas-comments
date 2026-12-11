// Counts which React components re-render during common interactions. See
// docs-site/docs/technical/client.md, "Re-rendering".
//
//   npm run build && npm run profile:renders
//
// Builds an unminified client (so component names are readable) into a temporary folder, seeds
// a temporary data folder with `npm run seed` content (100 threads), and starts its own server
// on port 3198, so it never touches real data. Drives the system Chrome with Playwright, as two
// users, and reads React's commits through the DevTools hook: no changes to the app needed.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const PORT = 3198;
const URL = `http://localhost:${PORT}/`;
/** The components reported, in this order. */
const COMPONENTS = ["Board", "InfiniteCanvas", "ItemsLayer", "Model3D", "Pin", "ThreadSummary", "ThreadCard", "CommentView", "Composer"];

// --- Build, data and server ---------------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), "canvas-renders-"));
const clientDir = join(work, "client");
const dataDir = join(work, "data");
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "ignore" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed`);
};
run("npx", ["vite", "build", "--minify", "false", "--outDir", clientDir, "--emptyOutDir", "--logLevel", "silent"]);
run("npx", ["tsx", "src/server/seed.ts", "--data-dir", dataDir]);

const server = spawn(process.execPath, ["dist/node/server/index.js"], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, CLIENT_DIR: clientDir },
  stdio: "ignore",
});
process.on("exit", () => {
  server.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
});
for (let i = 0; ; i++) {
  try {
    if ((await fetch(`${URL}healthz`)).ok) break;
  } catch {}
  if (i > 50) throw new Error("Server did not start. Run `npm run build` first.");
  await new Promise((r) => setTimeout(r, 100));
}

// --- Counting renders ---------------------------------------------------------------------

/**
 * Runs in the page before React: a minimal DevTools hook. On each commit it walks the fibers
 * that React worked on, as React DevTools does: a component rendered if it is new or has the
 * PerformedWork flag (1); a subtree whose children are unchanged was skipped, so isn't entered.
 */
function installHook() {
  const counts = {};
  window.__renders = counts;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot(_id, root) {
      const visit = (f) => {
        for (; f; f = f.sibling) {
          const type = f.type && (f.type.type ?? f.type.render ?? f.type); // memo, forwardRef
          const name = typeof type === "function" ? type.displayName || type.name : null;
          const prev = f.alternate;
          if (name && (!prev || (f.flags & 1) === 1)) counts[name] = (counts[name] ?? 0) + 1;
          if (!prev || f.child !== prev.child) visit(f.child);
        }
      };
      visit(root.current.child);
    },
  };
}

const browser = await chromium.launch({ channel: "chrome" });
async function user(name) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
  await page.addInitScript(installHook);
  await page.goto(`${URL}c/demo`); // the default canvas, which holds the seeded threads
  await page.evaluate((n) => {
    localStorage.setItem("canvas-comments:author", n);
    localStorage.setItem("canvas-comments:view", "panel");
  }, name);
  await page.reload();
  await page.waitForSelector("text=Live");
  await page.waitForTimeout(800);
  return page;
}
const me = await user("Profiler");
const other = await user("Someone Else");

const rows = {};
async function measure(label, act) {
  await me.evaluate(() => Object.keys(window.__renders).forEach((k) => delete window.__renders[k]));
  await act();
  await me.waitForTimeout(800);
  const counts = await me.evaluate(() => ({ ...window.__renders }));
  rows[label] = Object.fromEntries(COMPONENTS.map((c) => [c, counts[c] ?? 0]));
}
const typeSlowly = async (page, n) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.type("x");
    await page.waitForTimeout(150);
  }
};

// --- Scenarios ------------------------------------------------------------------------------

const view = await me.locator("[role=region][aria-label=Canvas]").boundingBox();
await me.mouse.move(view.x + 600, view.y + 400);
await measure("Pan: drag, 60 moves", async () => {
  await me.mouse.down();
  for (let i = 0; i < 60; i++) await me.mouse.move(view.x + 600 + i * 4, view.y + 400 + i * 2);
  await me.mouse.up();
});
await measure("Zoom: 30 Ctrl + wheel steps", async () => {
  await me.keyboard.down("Control");
  for (let i = 0; i < 30; i++) {
    await me.mouse.wheel(0, i < 15 ? -40 : 40);
    await me.waitForTimeout(16);
  }
  await me.keyboard.up("Control");
});

const entries = me.locator("[data-thread-entry]");
await entries.first().click();
await me.waitForTimeout(400);
await me.locator("aside textarea").last().click();
await measure("Type a reply: 40 keys, then stop", async () => {
  await typeSlowly(me, 40);
  await me.locator("aside textarea").last().fill("");
  await me.waitForTimeout(500);
});

const otherThread = await other.locator("[data-thread-entry]").nth(3).getAttribute("data-thread-entry");
await other.locator(`[data-thread-entry="${otherThread}"]`).click();
await other.waitForTimeout(400);
await measure("Someone else likes a comment", async () => {
  await other.locator("aside").getByRole("button", { name: /^Like/ }).first().click();
});
await measure("Someone else types, then stops", async () => {
  await other.locator("aside textarea").last().click();
  await typeSlowly(other, 20);
  await other.locator("aside textarea").last().fill("");
});

await me.getByRole("button", { name: /All comments/ }).click();
await me.keyboard.press("c");
await me.waitForTimeout(400);
await measure("Type a new comment: 40 keys", async () => typeSlowly(me, 40));

await browser.close();
const threads = (await (await fetch(`${URL}api/threads`)).json()).length;
console.log(`Component renders per interaction (${threads} threads, all pinned).`);
console.table(rows);
process.exit(0);
