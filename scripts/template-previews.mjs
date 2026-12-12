// Pictures of each canvas type, for the "Start with" choices in the New canvas form.
//
//   npm run build && npm run template-previews
//
// Run it after changing a type's items (TEMPLATE_ITEMS in src/client/canvas/items.tsx), then
// build again, and commit what it writes to public/templates/: an image per type, and keys.json
// with each image's items fingerprint. The server also gives these to canvases without a
// thumbnail of their own (TemplatePreviews in src/server/thumbnails.ts).
//
// Starts its own server from dist/ on a temporary data folder with one canvas of each type,
// opens each in the system Chrome, and keeps the thumbnail the app captures (the same picture
// the list of canvases shows). Never touches real data.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const PORT = 3191;
const BASE = `http://localhost:${PORT}`;
const OUT = "public/templates";
// Every type except blank, which has no items: the form shows its dotted grid.
const TYPES = ["demo", "shapes", "planets", "ceramics", "workshop"];

const dataDir = mkdtempSync(join(tmpdir(), "canvas-previews-"));
const ids = Object.fromEntries(TYPES.map((t) => [t, randomUUID()]));
mkdirSync(join(dataDir, "canvases"), { recursive: true });
for (const [template, id] of Object.entries(ids)) {
  const canvas = { id, name: template, template, createdAt: new Date().toISOString(), createdBy: "Preview", locked: false, thumbnail: null };
  writeFileSync(join(dataDir, "canvases", `${id}.json`), JSON.stringify(canvas));
}

// A client dir without previews, so the server can't hand the canvases the old ones.
const clientDir = mkdtempSync(join(tmpdir(), "canvas-previews-client-"));
for (const entry of readdirSync("dist/client")) {
  if (entry !== "templates") symlinkSync(join(process.cwd(), "dist/client", entry), join(clientDir, entry));
}
const server = spawn(process.execPath, ["dist/node/server/index.js"], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, CLIENT_DIR: clientDir },
  stdio: "ignore",
});
process.on("exit", () => {
  server.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(clientDir, { recursive: true, force: true });
});

for (let i = 0; ; i++) {
  try {
    if ((await fetch(`${BASE}/healthz`)).ok) break;
  } catch {}
  if (i > 50) throw new Error("Server did not start. Run `npm run build` first.");
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
await context.addInitScript(() => localStorage.setItem("canvas-comments:author", "Preview"));
let failed = false;
const keys = {};
mkdirSync(OUT, { recursive: true });

for (const [template, id] of Object.entries(ids)) {
  const page = await context.newPage();
  await page.goto(`${BASE}/c/${id}`);
  // The app captures the items 5 s after they've loaded and settled.
  let thumbnail = null;
  for (let i = 0; i < 60 && !thumbnail; i++) {
    await page.waitForTimeout(500);
    const list = await (await fetch(`${BASE}/api/canvases`)).json();
    thumbnail = list.find((c) => c.id === id)?.thumbnail ?? null;
  }
  await page.close();
  const file = readdirSync(join(dataDir, "thumbnails")).find((f) => f.startsWith(id));
  if (!thumbnail || !file?.endsWith(".webp")) {
    console.error(`${template}: no WebP thumbnail was captured`);
    failed = true;
    continue;
  }
  copyFileSync(join(dataDir, "thumbnails", file), join(OUT, `${template}.webp`));
  keys[template] = thumbnail.key;
  console.log(`${template}: ${OUT}/${template}.webp`);
}

await browser.close();
if (!failed) writeFileSync(join(OUT, "keys.json"), JSON.stringify(keys, null, 2) + "\n");
process.exit(failed ? 1 : 0);
