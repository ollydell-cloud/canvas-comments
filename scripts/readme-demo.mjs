// The README's demo: a short recording of people commenting together, as an animated GIF, and the
// same recording as a video for the website.
//
//   npm run build && npm run readme-demo
//
// Records the review set up by readmeStage.mjs in the system Chrome: Priya pins a new thread,
// Jonas types and replies, Leo likes it, while their pointers move. Converts the recording with
// ffmpeg (which must be installed) into assets/readme/demo.gif, and into site/public/demo.mp4 with
// its first frame as site/public/demo-poster.jpg. Never touches real data.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { priyaPage, stage, wait } from "./readmeStage.mjs";

const OUT = "assets/readme/demo.gif";
const VIDEO = "site/public/demo.mp4";
const POSTER = "site/public/demo-poster.jpg";
const SIZE = { width: 1280, height: 760 };

const { base, review, people, threads, reply, like, close } = await stage(3193);
const { Jonas: jonas, Leo: leo } = people;

const videoDir = mkdtempSync(join(tmpdir(), "canvas-demo-"));
process.on("exit", () => rmSync(videoDir, { recursive: true, force: true }));
const browser = await chromium.launch({ channel: "chrome" });
const page = await priyaPage(browser, "light", { viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
const started = Date.now();

// A visible pointer for Priya: recordings don't show the real one.
await page.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const arrow = document.createElement("div");
    arrow.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-8.1L21 10z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    Object.assign(arrow.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", transform: "translate(-100px,-100px)" });
    document.body.append(arrow);
    addEventListener("mousemove", (e) => (arrow.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`), true);
  });
});

await page.goto(`${base}/c/${review.id}`);
await page.locator(`[data-pin="${threads.glaze.id}"]`).waitFor();
await wait(4000); // every 3D model drawn

// Where a world point is on screen, from two pins whose anchors are known.
const centre = async (id) => {
  const b = await page.locator(`[data-pin="${id}"]`).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const [g, n] = [await centre(threads.glaze.id), await centre(threads.neck.id)];
const scale = (g.x - n.x) / (300 - -215);
const toScreen = (x, y) => ({ x: g.x + (x - 300) * scale, y: g.y + (y - -195) * scale });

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
await page.mouse.move(1150, 650);
const moves = [glide(jonas, { x: 480, y: 120 }, { x: 330, y: -120 }, 1800), glide(leo, { x: -520, y: 260 }, { x: -260, y: 120 }, 2200)];

// Priya pins a new thread on the round vase.
const spot = toScreen(20, -40);
await page.mouse.move(spot.x, spot.y, { steps: 30 });
await wait(300);
// A canvas opens with Select: choose Comment, then click.
await page.getByRole("button", { name: "Comment (C)" }).click();
await page.mouse.move(spot.x, spot.y, { steps: 10 });
await page.mouse.click(spot.x, spot.y);
await page.getByPlaceholder(/^Add a comment/).waitFor();
const IDEA = "Could the bowl's glaze work on this one too?";
await page.keyboard.type(IDEA, { delay: 45 });
await wait(300);
await page.keyboard.press("Enter");
await Promise.all(moves);
// The new thread, as the server sent it to Jonas.
let idea;
for (let i = 0; !(idea = [...jonas.latest.values()].find((t) => t.comments[0]?.body === IDEA)); i++) {
  if (i > 50) throw new Error("The new thread didn't arrive");
  await wait(100);
}
const ideaId = idea.id;
await wait(500);

// Jonas comes over, types and replies; Leo likes Priya's comment.
await glide(jonas, { x: 330, y: -120 }, { x: 60, y: -30 }, 1100);
jonas.send({ type: "typing", threadId: ideaId });
await wait(1900);
await reply(jonas, idea, idea.comments[0].id, "Good idea. I'll add a tile to Thursday's firing.");
await glide(leo, { x: -260, y: 120 }, { x: 40, y: -20 }, 1200);
await wait(300);
await like(leo, idea, idea.comments[0].id);
await wait(2200);
const length = (Date.now() - started) / 1000 - startAt;

const video = page.video();
await page.context().close();
await browser.close();
close();
const webm = await video.path();

// Trim to the scene, then a two-pass GIF with its own palette: 12 frames a second, 960 wide.
mkdirSync("assets/readme", { recursive: true });
const filters = "fps=12,scale=960:-1:flags=lanczos";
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
