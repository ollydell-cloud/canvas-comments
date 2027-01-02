// The README's demo: a short recording of people and an assistant working together, as an animated GIF, and the
// same recording as a video for the website.
//
//   npm run build && npm run readme-demo
//
// Records the poster set up by assistantStage.mjs in the system Chrome: Priya asks @Claude in a comment on it, Claude
// changes it and replies, and Jonas answers, while their pointers move. Claude's part is scripted there. Converts the
// recording with ffmpeg (which must be installed) into assets/readme/demo.gif, and into site/public/demo.mp4 with
// its first frame as site/public/demo-poster.jpg. Never touches real data.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ASK, assistantStage } from "./assistantStage.mjs";
import { wait } from "./readmeStage.mjs";

const OUT = "assets/readme/demo.gif";
const VIDEO = "site/public/demo.mp4";
const POSTER = "site/public/demo-poster.jpg";
const SIZE = { width: 1280, height: 760 };

const stage = await assistantStage(3193);
const { jonas, maya } = stage;

const videoDir = mkdtempSync(join(tmpdir(), "canvas-demo-"));
process.on("exit", () => rmSync(videoDir, { recursive: true, force: true }));
const browser = await chromium.launch({ channel: "chrome" });
const started = Date.now();
const page = await stage.page(browser, "light", { viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });

// A visible pointer for Priya: recordings don't show the real one.
await page.evaluate(() => {
  const arrow = document.createElement("div");
  arrow.innerHTML =
    '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-8.1L21 10z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  Object.assign(arrow.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", transform: "translate(-100px,-100px)" });
  document.body.append(arrow);
  addEventListener("mousemove", (e) => (arrow.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`), true);
});
const poster = await page.locator(`[data-shape="${stage.poster}"]`).boundingBox();
await wait(1000);

/** Moves someone's pointer smoothly between world points. */
async function glide(who, from, to, ms) {
  const steps = Math.round(ms / 40);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    // A slight arc, as a hand moves.
    const lift = Math.sin(Math.PI * t) * 30;
    who.send({ type: "cursor", at: { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - lift } });
    await wait(40);
  }
}

const startAt = (Date.now() - started) / 1000;
await page.mouse.move(700, 620);
const moves = [glide(jonas, { x: 420, y: 250 }, { x: 330, y: 40 }, 1800), glide(maya, { x: 260, y: 120 }, { x: 380, y: -190 }, 2200)];

// Priya asks Claude, in a comment on the poster.
const comment = await page.getByRole("button", { name: "Comment (C)" }).boundingBox();
await page.mouse.move(comment.x + 16, comment.y + 16, { steps: 30 });
await page.mouse.click(comment.x + 16, comment.y + 16);
const spot = { x: poster.x + poster.width - 60, y: poster.y + 300 };
await page.mouse.move(spot.x, spot.y, { steps: 30 });
await page.mouse.click(spot.x, spot.y);
await page.getByPlaceholder(/^Add a comment/).waitFor();
await page.keyboard.type(ASK, { delay: 40 });
await wait(400);
await page.keyboard.press("Enter");
await page.mouse.move(700, 620, { steps: 20 });
await Promise.all(moves);

// Claude changes the poster and replies.
await page.getByText("Undo changes", { exact: true }).waitFor();
const thread = [...jonas.latest.values()][0];
await wait(1500);

// Jonas comes over and answers.
await glide(jonas, { x: 330, y: 40 }, { x: 240, y: 60 }, 1100);
jonas.send({ type: "typing", threadId: thread.id });
await wait(1700);
await jonas.ask({ type: "comment.add", threadId: thread.id, parentId: thread.comments.at(-1).id, body: "Now it looks like a night market. Keep it!" });
await wait(2600);
const length = (Date.now() - started) / 1000 - startAt;

const video = page.video();
await page.context().close();
await browser.close();
stage.close();
const webm = await video.path();

// Trim to the scene, then a two-pass GIF with its own palette: 10 frames a second, 860 wide.
mkdirSync("assets/readme", { recursive: true });
const filters = "fps=10,scale=860:-1:flags=lanczos";
execFileSync("ffmpeg", [
  "-y",
  "-loglevel",
  "error",
  "-ss",
  startAt.toFixed(2),
  "-t",
  length.toFixed(2),
  "-i",
  webm,
  "-filter_complex",
  `${filters},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
  OUT,
]);

// The website's video: H.264 at the recorded size and frame rate, no sound, playable as it downloads.
// A fraction of the GIF's size, and sharper. The poster shows until it plays.
mkdirSync("site/public", { recursive: true });
const trim = ["-ss", startAt.toFixed(2), "-t", length.toFixed(2), "-i", webm];
execFileSync("ffmpeg", [
  "-y",
  "-loglevel",
  "error",
  ...trim,
  "-an",
  "-c:v",
  "libx264",
  "-preset",
  "slow",
  "-crf",
  "28",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  VIDEO,
]);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...trim, "-frames:v", "1", "-q:v", "3", POSTER]);
console.log(`Wrote ${OUT}, ${VIDEO} and ${POSTER} (${length.toFixed(1)} s)`);
process.exit(0);
