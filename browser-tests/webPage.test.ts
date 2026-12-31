import { expect, it } from "vitest";
import { App, type Colour, coloursAt, isLive, shows } from "./browserkit.js";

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
  await olga.ask({ type: "colour.put", colour: { id: "b", name: "House blue", value: "#1d4ed8" } });
  const frame = await olga.ask({ ...at, shapeType: "frame", w: 500, h: 300, text: "Hero", fill: "#1d4ed8", fillName: "b" });
  await olga.ask({ ...at, shapeType: "text", x: 40, y: 40, w: 300, h: 60, text: "Fresh <b>bread</b>", fontSize: 24, textColor: "#ffffff" });
  await olga.ask({ ...at, shapeType: "ellipse", x: 40, y: 150, w: 90, h: 60, fill: "#dcfce7", fillOpacity: 0.4, stroke: null });
  await olga.ask({ ...at, shapeType: "line", x: 200, y: 200, w: 90, h: -30, stroke: "#fef9c3", strokeWidth: 4, fillOpacity: 0.7 });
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
    items.slice(from, from + 4).map(({ type, w, h, fill, fillName, fillOpacity, stroke, text, fontSize, textColor }) => ({
      type,
      w,
      h,
      fill,
      fillName,
      fillOpacity,
      stroke,
      text,
      fontSize,
      textColor,
    }));
  expect(look(4)).toEqual(look(0));
});

/** Its colours by variables, in the ways style sheets write them. */
const NAMED = `<!doctype html><title>Shop</title><style>
:root{--ds-page-bg:#fef9c3;--ds-brand:18 93% 40%;--ds-button-bg:hsl(var(--ds-brand));--ds-rule:hsl(var(--ds-brand));--ds-ad:18 93% 40%;--ds-cd:18 93% 40%;--ds-faint:#0f766e;--ds-ink:23, 37, 84;--ds-line:oklch(0.7 0.1 200);--ds-unused:#123456;--ds-hint:#7c3aed;--ds-size:12px}
@media(max-width:1px){:root{--ds-page-bg:red}} .dark{--ds-ink:255, 255, 255}
body{margin:0;padding:20px;background:var(--ds-page-bg);color:rgb(var(--ds-ink))} button{background:var(--ds-button-bg);color:#fff;border:0;padding:10px;transition:all 5s}
input{border:2px solid var(--ds-line);background:#fff;color:#000} ::placeholder{color:var(--ds-hint);opacity:1} hr{border:0;border-top:3px solid var(--ds-rule)} .faint{color:var(--ds-faint)} i{opacity:.5;display:block}</style>
<h1>Fresh bread</h1><p>Every day</p><button>Order</button><hr><input placeholder="Your name"><p class="faint">Once</p><i class="faint">Pale</i><i class="faint">Paler</i><p style="color:#0f766e">Plain</p><p style="color:#0f766e">Plainer</p><p class="dark" style="background:#000;color:rgb(var(--ds-ink))">Night</p>`;

it("a web page's own names for its colours come with it, and go with one Undo", async () => {
  const {
    canvasId,
    pages: [ada],
  } = await app.together("Ada", "Bo");
  const olga = await app.server.person("Olga", canvasId);
  await ada.keyboard.press("f");
  await ada.getByRole("button", { name: "Add a web page…" }).click();
  await ada.getByLabel("Or paste its HTML").fill(NAMED);
  await ada.getByRole("button", { name: "Add page" }).click();
  await shows(ada.getByRole("img", { name: "Frame: Shop" }));
  const names = () => olga.messages.flatMap((m) => (m.type === "canvas.upsert" ? [m.canvas.colours.map((c) => c.name).sort()] : [])).at(-1);
  // Not Faint: that colour is mostly written as itself where it's seen as it is.
  const all = ["Brand", "Hint", "Ink", "Line", "Page background"];
  await expect.poll(names).toEqual(all);
  const { canvas, items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as {
    canvas: { colours: { id: string; name: string; value: string }[] };
    items: Record<string, string | null>[];
  };
  const nameOf = (id: string | null | undefined) => canvas.colours.find((c) => c.id === id)?.name ?? null;
  const item = (text: string) => items.find((i) => i.text === text)!;
  expect(canvas.colours.find((c) => c.name === "Ink")!.value).toBe("#172554");
  expect(nameOf(item("Shop").fillName)).toBe("Page background");
  expect([nameOf(item("Fresh bread").textColorName), nameOf(item("Night").textColorName)]).toEqual(["Ink", null]);
  expect([nameOf(item("Order").fillName), nameOf(item("Order").textColorName)]).toEqual(["Brand", null]);
  expect(nameOf(item("Your name").textColorName)).toBe("Hint");
  expect(items.filter((i) => nameOf(i.strokeName) === "Line").map((i) => i.fill)).toEqual(["#ffffff"]);

  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(names).toEqual([]);
  await expect.poll(() => ada.locator("[data-shape]").count()).toBe(0);
  await ada.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(names).toEqual(all);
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

it("a page's see-through colours stay see-through, with their names", async () => {
  const canvasId = await app.server.canvas("Olga");
  const page = await app.open("Bo", `/c/${canvasId}`);
  await isLive(page);
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Add a web page…" }).click();
  // As plain CSS has them, as Tailwind does, and one in an element that's see-through itself, which is mixed in as before.
  await page.getByLabel("Or paste its HTML").fill(`<!doctype html><title>Trip</title><style>:root{--night:15 23 42;--accent:#c2410c}
    body{margin:0;background:#fff} section{position:relative;width:600px;height:300px} img{position:absolute;width:600px;height:300px}
    .over{position:absolute;left:50px;top:50px;width:400px;height:200px;background:rgb(var(--night) / 60%);color:#fff}
    .tag{width:200px;height:40px;background:color-mix(in srgb, var(--accent) 30%, transparent)} .bar{width:200px;height:40px;background:var(--accent)}</style>
    <section><img src="${PIXEL}" alt="Bay"><div class="over"><h1>By the sea</h1><p>Two days</p></div></section>
    <div class="tag">New</div><div class="bar">Sale</div><div style="opacity:.5"><div class="bar">Old</div></div><div style="opacity:.5;background:rgb(0 0 255 / 50%);height:20px;width:90px"></div>`);
  await page.getByRole("button", { name: "Add page" }).click();
  await shows(page.getByText("By the sea"));
  const { canvas, items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as {
    canvas: { colours: { id: string; name: string }[] };
    items: Record<string, unknown>[];
  };
  const nameOf = (item: Record<string, unknown>) => canvas.colours.find((c) => c.id === item.fillName)?.name;
  const see = items.filter((i) => i.fillOpacity !== undefined);
  expect(see.map((i) => [i.type, i.fill, i.fillOpacity, nameOf(i)])).toEqual([
    ["rect", "#0f172a", 0.6, "Night"],
    ["frame", "#c2410c", 0.3, "Accent"],
  ]);
  expect(items.filter((i) => i.type === "frame").map((i) => i.fill)).toContain("#e1a086");
});

/** Pictures cut in all the ways pages do it: by their own corners, their box, a card, an outline, and as a background; a label over a corner. */
const CROPS = (photo: string) => `<!doctype html><title>Crops</title><style>html,body{height:100%}
body{margin:0;overflow-x:hidden;background:#fff}div,img{position:absolute;box-sizing:border-box}
.cut{overflow:hidden}.main{width:800px;height:1200px}</style><div class="main">
<img src="${photo}" style="left:20px;top:20px;width:120px;height:120px;border-radius:50%;object-fit:cover">
<div class="cut" style="left:160px;top:20px;width:120px;height:120px;border-radius:50%"><img src="${photo}" style="left:-120px;top:-20px;width:300px;height:200px"></div>
<div class="cut" style="left:300px;top:20px;width:200px;height:120px;border-radius:30px;background:#ff0"><img src="${photo}" style="left:0;top:0;width:200px;height:70px"></div>
<div class="cut" style="left:520px;top:20px;width:200px;height:120px;border-radius:30px;border:6px solid #00f"><img src="${photo}" style="left:0;top:0;width:240px;height:200px"></div>
<div style="left:20px;top:180px;width:300px;height:120px"><div class="cut" style="left:0;top:0;width:300px;height:120px;border-radius:30px;background:#ff0"><img src="${photo}" style="left:0;top:0;width:300px;height:70px"></div><div style="right:-10px;top:-10px;width:60px;height:30px;background:#0ff"></div></div>
<div style="left:360px;top:180px;width:300px;height:120px;background:url(${photo}) center/cover;border-radius:60px"></div>
<div style="left:20px;top:1100px;width:60px;height:60px;background:#0ff"></div></div>`;

it("pictures that a page cuts look the same when it's added", async () => {
  const canvasId = await app.server.canvas("Olga");
  const page = await app.open("Ada", `/c/${canvasId}`, { viewport: { width: 1300, height: 900 } });
  await isLive(page);
  const photo = await page.evaluate<string>(`(() => { const c = document.createElement("canvas"); c.width = 300; c.height = 200; const g = c.getContext("2d");
    g.fillStyle = "#f00"; g.fillRect(0, 0, 150, 200); g.fillStyle = "#0a0"; g.fillRect(150, 0, 150, 200); return c.toDataURL("image/jpeg", 1); })()`);
  const places = Array.from({ length: 47 }, (_, i) => 5.5 + i * 16).flatMap((x) => Array.from({ length: 20 }, (_, j) => ({ x, y: 2.5 + j * 16 })));
  const plain = await page.context().newPage();
  await plain.setViewportSize({ width: 1300, height: 900 });
  await plain.setContent(CROPS(photo));
  const page1 = await coloursAt(plain, places);
  await plain.close();

  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Add a web page…" }).click();
  await page.getByLabel("Or paste its HTML").fill(CROPS(photo));
  await page.getByRole("button", { name: "Add page" }).click();
  await expect.poll(() => page.locator("[data-image] img").count()).toBe(6);
  await expect.poll(() => page.evaluate("[...document.querySelectorAll('[data-image] img')].every((i) => i.complete && i.naturalWidth > 0)")).toBe(true);
  const { items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as {
    items: { type?: string; clips?: boolean; h: number }[];
  };
  // Two of the three cards cut it off themselves: over the third is a label.
  expect(items.filter((i) => i.clips)).toHaveLength(2);
  expect(items[0]!.h).toBe(1200);
  // As large as on the page.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Zoom \d+%/ }).click();
  const frame = page.getByRole("img", { name: "Frame: Crops" });
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(1280);
  // Its top left in view.
  const view = (await page.getByLabel("Canvas", { exact: true }).boundingBox())!;
  const at = (await frame.boundingBox())!;
  await page.mouse.move(view.x + 400, view.y + 400);
  await page.mouse.wheel(at.x - view.x - 100, at.y - view.y - 60);
  await expect.poll(async () => Math.round((await frame.boundingBox())!.y - view.y)).toBe(60);
  const { x, y } = (await frame.boundingBox())!;
  const canvas = await coloursAt(
    page,
    places.map((p) => ({ x: x + p.x, y: y + p.y })),
  );
  const far = (a: Colour, b: Colour) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!))) > 60;
  const off = places.filter((_, i) => far(page1[i]!, canvas[i]!));
  // One on an edge may be either.
  expect(off.length, off.map((p) => `${p.x},${p.y}`).join(" ")).toBeLessThan(3);
});
