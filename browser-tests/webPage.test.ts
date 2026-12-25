import { expect, it } from "vitest";
import { App, isLive, shows } from "./browserkit.js";

const app = App.forTests();

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
/** With what a page shouldn't be able to do: run scripts, or show what it hides. */
const PAGE = `<!doctype html><title>Bakery</title>
<style>body{margin:0;background:#fef9c3}main{display:flex;flex-direction:column;gap:20px;padding:20px;width:400px;margin-left:700px}nav a{margin-right:20px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden}.in{animation:in 1s both}@keyframes in{from{opacity:0}}</style>
<script>parent.document.title = "Taken"; document.write("From a script")</script>
<main onclick="parent.document.title = 'Taken'"><h1 class="in">Fresh bread</h1><nav><a href="#">Menu</a><a href="#">About</a></nav>
<img src="${PIXEL}" alt="Loaf" width="120" height="80" onload="parent.document.title = 'Taken'"><ol start="4"><li>Rye &lt;b&gt;</li></ol>
<div style="display:none">Hidden</div><span class="sr">For readers</span><button>Order now</button><iframe srcdoc="Framed"></iframe></main>`;

it("a web page's code becomes items that everyone sees, and that one Undo removes", async () => {
  const {
    pages: [ada, bo],
  } = await app.together("Ada", "Bo");
  await ada.keyboard.press("f");
  await ada.getByRole("button", { name: "Add a web page…" }).click();
  await ada.getByLabel("Or paste its HTML").fill(PAGE);
  await ada.getByRole("button", { name: "Add page" }).click();
  await shows(bo.getByRole("img", { name: "Frame: Bakery" }));
  // In the middle of what Ada sees, though it was at the page's right.
  const [frame, view] = [await ada.getByRole("img", { name: "Frame: Bakery" }).boundingBox(), await ada.getByLabel("Canvas", { exact: true }).boundingBox()];
  expect(Math.abs(frame!.x + frame!.width / 2 - view!.x - view!.width / 2)).toBeLessThan(5);
  for (const text of ["Fresh bread", "Menu", "About", "4.  Rye <b>", "Order now"]) await shows(bo.getByText(text, { exact: true }));
  await shows(bo.getByRole("img", { name: "Loaf" }));
  for (const text of ["From a script", "Hidden", "For readers", "Framed"]) expect(await bo.getByText(text).count()).toBe(0);
  expect(await ada.title()).not.toBe("Taken");
  expect(await ada.locator("iframe").count()).toBe(0);

  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => bo.locator("[data-shape]").count()).toBe(0);
});

it("a frame saved as a web page and pasted is the same frame again", async () => {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const at = { type: "shape.create", x: 0, y: 0 } as const;
  const frame = await olga.ask({ ...at, shapeType: "frame", w: 500, h: 300, text: "Hero", fill: "#1d4ed8" });
  await olga.ask({ ...at, shapeType: "text", x: 40, y: 40, w: 300, h: 60, text: "Fresh <b>bread</b>", fontSize: 24, textColor: "#ffffff" });
  await olga.ask({ ...at, shapeType: "ellipse", x: 40, y: 150, w: 90, h: 60, fill: "#dcfce7", stroke: null });
  await olga.ask({ ...at, shapeType: "line", x: 200, y: 200, w: 90, h: -30, stroke: "#fef9c3", strokeWidth: 4 });
  const id = (frame as { shape: { id: string } }).shape.id;
  const page = await app.open("Bo", `/c/${canvasId}`, { permissions: ["clipboard-read", "clipboard-write"] });
  await isLive(page);
  await page.locator(`[data-shape="${id}"]`).click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await page.getByRole("menuitem", { name: "Copy HTML" }).click();
  await shows(page.getByRole("menuitem", { name: "Copied" }));
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+v");
  await expect.poll(() => page.locator("[data-shape]").count()).toBe(8);

  const { items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: Record<string, unknown>[] };
  const look = (from: number) =>
    items.slice(from, from + 4).map(({ type, w, h, fill, stroke, text, fontSize, textColor }) => ({ type, w, h, fill, stroke, text, fontSize, textColor }));
  expect(look(4)).toEqual(look(0));
});

it("a page's address is enough, and its short addresses start from there", async () => {
  const canvasId = await app.server.canvas("Olga");
  const page = await app.open("Ada", `/c/${canvasId}`, { permissions: ["clipboard-read", "clipboard-write"] });
  await isLive(page);
  const asked: unknown[] = [];
  const kept = await fetch(`${app.server.url}/api/images`, {
    method: "POST",
    headers: { origin: app.server.url },
    body: Buffer.from(PIXEL.split(",")[1]!, "base64"),
  });
  const { file: picture } = (await kept.json()) as { file: string };
  // The website and the server's fetching are pretended: tests don't go on the internet.
  await page.route("**/api/pages/fetch", async (route) => {
    const { url } = route.request().postDataJSON() as { url: string };
    asked.push(url);
    if (url.includes("closed")) return route.fulfill({ status: 422, json: { error: "That website doesn't let this app read the page." } });
    await route.fulfill({
      json: {
        url: "https://bakery.test/shop/",
        html: '<title>Bakery</title><link rel=stylesheet href="look.css"><h1>Fresh bread</h1><img src="/loaf.png" alt="Loaf" width=90 height=60>',
      },
    });
  });
  await page.route("https://bakery.test/**", (route) => {
    asked.push(route.request().url());
    return route.request().url().endsWith(".css") ? route.fulfill({ contentType: "text/css", body: "h1 { color: #ff0000 }" }) : route.abort();
  });
  await page.route("**/api/images/fetch", (route) => {
    asked.push((route.request().postDataJSON() as { url: string }).url);
    return route.fulfill({ json: { file: picture } });
  });
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Add a web page…" }).click();
  const add = async (address: string) => {
    await page.getByLabel("Its address").fill(address);
    await page.keyboard.press("Enter");
  };
  await add("closed.test");
  await shows(page.getByText("That website doesn't let this app read the page."));
  await add("bakery.test");
  await shows(page.getByText("Fresh bread", { exact: true }));
  await shows(page.getByRole("img", { name: "Loaf" }));
  expect(asked[1]).toBe("bakery.test");
  expect(asked).toContain("https://bakery.test/shop/look.css");
  expect(asked.at(-1)).toBe("https://bakery.test/loaf.png");
  const { items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: { text?: string; textColor?: string }[] };
  expect(items.find((i) => i.text === "Fresh bread")?.textColor).toBe("#ff0000");

  // Pasted code often says where it's from.
  await page.evaluate(
    `navigator.clipboard.writeText('<!doctype html><link rel=canonical href="https://bakery.test/rye/"><h1>Rye</h1><img src="rye.png" width=90 height=60>')`,
  );
  await page.getByLabel("Canvas", { exact: true }).focus();
  await page.keyboard.press("ControlOrMeta+v");
  await shows(page.getByText("Rye", { exact: true }));
  expect(asked.at(-1)).toBe("https://bakery.test/rye/rye.png");
});
