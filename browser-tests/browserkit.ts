import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { type Browser, type BrowserContextOptions, chromium, type Locator, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect } from "vitest";
import { TestServer } from "../src/server/testkit.js";

/**
 * Helpers for the browser tests: the built app (dist/client) in the system's Chrome, on a server of its
 * own with an empty data folder. Wait for what should be on the page (`shows()`, `expect.poll()`), never
 * for a time.
 */

/** Where a failed test's pages are pictured (ignored by git; CI keeps them with the run). */
const FAILURES = path.resolve("browser-tests/failures");
const WAIT_MS = 10_000;

export const polling = { timeout: WAIT_MS, interval: 50 };

/** An item of any kind, as the server has it. */
export type StoredItem = Record<string, unknown> & { id: string; x: number; y: number; z: number };

export class App {
  server!: TestServer;
  private chrome!: Browser;
  private readonly pages: { name: string; page: Page }[] = [];
  private readonly errors: string[] = [];

  /** Starts a server and Chrome before a file's tests and stops them after; after each test, everyone leaves and nothing may have gone wrong on a page. */
  static forTests(): App {
    const app = new App();
    beforeAll(async () => {
      if (!existsSync("dist/client/index.html")) throw new Error("There's no built app to test. Run `npm run build` first.");
      [app.server, app.chrome] = await Promise.all([
        TestServer.start(),
        chromium.launch({ channel: "chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }),
      ]);
    });
    afterEach(async ({ task }) => {
      if (task.result?.state === "fail") await app.picture(task.name);
      await app.clear();
    });
    afterAll(async () => {
      await app.chrome?.close();
      await app.server?.stop();
    });
    return app;
  }

  /** Someone's browser, with a name chosen already, on a page of the app. Each is a separate browser profile. */
  async open(name: string, address: string, options: BrowserContextOptions = {}): Promise<Page> {
    const context = await this.chrome.newContext({ viewport: { width: 1300, height: 850 }, reducedMotion: "reduce", ...options });
    context.setDefaultTimeout(WAIT_MS);
    await context.addInitScript((author) => {
      const { localStorage } = globalThis as unknown as { localStorage: { setItem(key: string, value: string): void } };
      localStorage.setItem("canvas-comments:author", author);
    }, name);
    const page = await context.newPage();
    this.pages.push({ name, page });
    page.on("pageerror", (err) => this.errors.push(`${name}'s page: ${err.message}`));
    await page.goto(`${this.server.url}${address}`);
    return page;
  }

  /** The same on a slow connection: everything takes `ms` each way, still in order. */
  async openSlowly(name: string, address: string, ms: number): Promise<Page> {
    const page = await this.open(name, "/healthz"); // no page of the app yet, so nothing's connected
    await page.context().routeWebSocket(/\/ws$/, (browser) => {
      const server = browser.connectToServer();
      browser.onMessage((msg) => void setTimeout(() => server.send(msg), ms));
      server.onMessage((msg) => void setTimeout(() => browser.send(msg), ms));
    });
    await page.goto(`${this.server.url}${address}`);
    await isLive(page);
    return page;
  }

  /** A blank canvas of Olga's with these people on it, each in their own browser. */
  async together<const Names extends readonly string[]>(...names: Names): Promise<{ canvasId: string; pages: { [K in keyof Names]: Page } }> {
    const canvasId = await this.server.canvas("Olga");
    const pages = await Promise.all(names.map((name) => this.open(name, `/c/${canvasId}`)));
    await Promise.all(pages.map((page) => isLive(page)));
    return { canvasId, pages: pages as { [K in keyof Names]: Page } };
  }

  /** Everything on a canvas now, as the server has it, the lowest first. */
  async itemsOn(canvasId: string): Promise<StoredItem[]> {
    const looking = await this.server.person("Someone", canvasId);
    const snapshot = (await looking.sees("snapshot")) as unknown as Record<string, StoredItem[]>;
    looking.leave();
    const lists = ["notes", "checklists", "diagrams", "shapes", "images", "videos", "widgets", "models", "strokes"];
    return lists.flatMap((list) => snapshot[list]!).sort((a, b) => a.z - b.z);
  }

  private async picture(test: string): Promise<void> {
    await mkdir(FAILURES, { recursive: true });
    const file = test.replace(/[^a-z0-9]+/gi, "-").slice(0, 80);
    for (const [i, { name, page }] of this.pages.entries()) {
      await page.screenshot({ path: path.join(FAILURES, `${file}-${i + 1}-${name}.png`) }).catch(() => {});
    }
  }

  private async clear(): Promise<void> {
    await Promise.all(this.pages.splice(0).map(({ page }) => page.context().close()));
    await this.server.clear();
    expect(this.errors.splice(0)).toEqual([]);
  }
}

/** Waits until a page is connected and has what's on the canvas. */
export const isLive = (page: Page) => shows(page.getByRole("status", { name: "Connection" }).filter({ hasText: "Live" }));

/** Waits until it's on the page. */
export const shows = (what: Locator) => what.first().waitFor({ state: "visible" });
/** Waits until it isn't. */
export const gone = (what: Locator) => expect.poll(() => what.count(), polling).toBe(0);

/** Where something's bottom left corner is on the screen, to the pixel: a pin's tip, which stays put when it's drawn larger. */
export async function placeOf(what: Locator): Promise<{ x: number; y: number }> {
  const box = await what.first().boundingBox();
  if (!box) throw new Error(`It isn't on the page: ${what.toString()}`);
  return { x: Math.round(box.x), y: Math.round(box.y + box.height) };
}
/** Waits until something is at a place, give or take a pixel. */
export async function isAt(what: Locator, { x, y }: { x: number; y: number }): Promise<void> {
  await expect
    .poll(async () => {
      const at = await placeOf(what);
      return Math.max(Math.abs(at.x - x), Math.abs(at.y - y)) <= 1 ? "there" : `at ${at.x}, ${at.y}, not ${x}, ${y}`;
    }, polling)
    .toBe("there");
}

/** How wide something is once it has stopped growing or shrinking. */
export async function widthOf(what: Locator): Promise<number> {
  let last = -1;
  await expect
    .poll(
      async () => {
        const width = (await what.first().boundingBox())?.width ?? -1;
        const still = width > 0 && width === last;
        last = width;
        return still;
      },
      { ...polling, interval: 100 },
    )
    .toBe(true);
  return last;
}

/** Presses at one place, moves to another in steps, as a hand does, and lets go. */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

/** Adds a sticky note where the mouse clicks, with text. */
export async function addNote(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press("n");
  await page.mouse.click(x, y);
  await shows(page.getByLabel("Sticky note text"));
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await shows(noteWith(page, text));
}
export const noteWith = (page: Page, text: string) => page.getByRole("group", { name: `Sticky note: ${text}`, exact: true });

/** Starts a thread where the mouse clicks. */
export async function startThread(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press("c");
  await page.mouse.click(x, y);
  await page.getByRole("dialog", { name: "New comment" }).locator("textarea").fill(text);
  await page.keyboard.press("Enter");
  await shows(pinWith(page, text));
}
export const pinWith = (page: Page, text: string) => page.getByRole("button", { name: new RegExp(`^Open thread.*${text}`) });

/** The layers panel (P), which says what's on the canvas and what's selected. */
export const layers = (page: Page) => page.getByRole("region", { name: "Layers" });
/** The items with a name in it: their buttons, which select them. */
export const layer = (page: Page, name: string) => layers(page).getByRole("button", { name: new RegExp(`^(?!Lock|Hide|Move|Fold|Show).*${name}`) });

export type Colour = [number, number, number];
/** The colours on screen at these places. */
export async function coloursAt(page: Page, places: readonly { x: number; y: number }[]): Promise<Colour[]> {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate<Colour[]>(`(async () => {
    const img = new Image(); img.src = "data:image/png;base64,${png}"; await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d"); c.drawImage(img, 0, 0);
    return ${JSON.stringify(places)}.map(({ x, y }) => [...c.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
  })()`);
}
