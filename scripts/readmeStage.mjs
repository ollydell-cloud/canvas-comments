// The stage for the README's pictures and demo (scripts/readme-images.mjs, scripts/readme-demo.mjs):
// its own server from dist/ on a temporary data folder, four canvases on the dashboard, and a short
// review on the ceramics canvas by four pretend people over raw WebSocket connections, so their
// names, pins and pointers are always the same. Never touches real data.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const PEOPLE = { Maya: "#3a5bd9", Jonas: "#e8590c", Priya: "#237032", Leo: "#7048e8" };

/**
 * Starts a server of its own on `port`, which must be free, with these canvases: `[name, type, owner, minutes ago]`.
 * `fill(dataDir)` can add more files first; `env` and `args` are for the server and its Node.
 */
export async function serve(port, rows, { env = {}, args = [], fill } = {}) {
  const base = `http://localhost:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), "canvas-readme-"));
  // Written before the server starts: creating them would meet the rate limit.
  mkdirSync(join(dataDir, "canvases"), { recursive: true });
  await fill?.(dataDir);
  const canvases = rows.map(([name, template, createdBy, minutesAgo]) => {
    const canvas = {
      id: randomUUID(),
      name,
      template,
      createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
      createdBy,
      locked: false,
      thumbnail: null,
      robots: 0,
    };
    writeFileSync(join(dataDir, "canvases", `${canvas.id}.json`), JSON.stringify(canvas));
    return canvas;
  });
  const server = spawn(process.execPath, [...args, "dist/node/server/index.js"], {
    // As if Railway deployed this commit, so the dashboard's footer shows its release (once tagged).
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      // Each pretend person comes from their own address (below), so the rate limits treat them as
      // separate visitors, as real people would be.
      TRUST_PROXY: "1",
      RAILWAY_GIT_REPO_OWNER: "ollydell-cloud",
      RAILWAY_GIT_REPO_NAME: "canvas-comments",
      RAILWAY_GIT_COMMIT_SHA: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      ...env,
    },
    stdio: "ignore",
  });
  process.on("exit", () => {
    server.kill("SIGTERM");
    rmSync(dataDir, { recursive: true, force: true });
  });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/healthz`)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 100) throw new Error("The server didn't start");
    await wait(100);
  }

  /** A pretend person on a canvas: a raw connection that waits for each request's answer. */
  async function person(author, canvasId) {
    const ws = new WebSocket(`ws://localhost:${port}/ws`, { headers: { "x-forwarded-for": `10.0.0.${Object.keys(PEOPLE).indexOf(author) + 1}` } });
    const waiting = new Map();
    const latest = new Map(); // every thread as last sent by the server
    let n = 0;
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "thread.upsert") latest.set(m.thread.id, m.thread);
      if (m.requestId && waiting.has(m.requestId)) {
        waiting.get(m.requestId)(m);
        waiting.delete(m.requestId);
      }
    });
    await new Promise((r) => ws.addEventListener("open", r));
    ws.send(JSON.stringify({ type: "hello", author, color: PEOPLE[author], canvasId }));
    await wait(150);
    const ask = (msg) =>
      new Promise((resolve, reject) => {
        const requestId = `r${++n}`;
        waiting.set(requestId, (m) => (m.type === "error" ? reject(new Error(m.message)) : resolve(m)));
        ws.send(JSON.stringify({ ...msg, requestId }));
      });
    return { ws, ask, latest, send: (msg) => ws.send(JSON.stringify(msg)) };
  }

  return { base, canvases, person };
}

/** The ceramics review: four canvases on the dashboard, and the last with four people and their threads. */
export async function stage(port) {
  const { base, canvases, person } = await serve(port, [
    ["Solar system poster", "planets", "Leo", 50],
    ["Ideas workshop", "workshop", "Priya", 40],
    ["Shape study", "shapes", "Jonas", 30],
    ["Spring ceramics review", "ceramics", "Maya", 20],
  ]);
  const review = canvases.at(-1);
  const people = {};
  for (const name of Object.keys(PEOPLE)) people[name] = await person(name, review.id);
  const { Maya: maya, Jonas: jonas, Priya: priya, Leo: leo } = people;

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

  return {
    base,
    review,
    people,
    threads: { glaze, neck, shape },
    reply,
    like,
    close: () => Object.values(people).forEach((p) => p.ws.close()),
  };
}

/** A browser page signed in as Priya, in Panel view. */
export async function priyaPage(browser, theme, options) {
  const ctx = await browser.newContext({ colorScheme: theme, ...options });
  await ctx.addInitScript(
    ([t, color]) => {
      localStorage.setItem("canvas-comments:author", "Priya");
      localStorage.setItem("canvas-comments:avatar-color", color);
      localStorage.setItem("canvas-comments:theme", t);
      localStorage.setItem("canvas-comments:view", "panel");
    },
    [theme, PEOPLE.Priya],
  );
  return ctx.newPage();
}
