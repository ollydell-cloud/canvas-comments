import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { App, isLive, shows } from "./browserkit.js";

const app = App.forTests();

type Colour = [number, number, number];
/** The colours on screen at these places. */
async function coloursAt(page: Page, places: readonly { x: number; y: number }[]): Promise<Colour[]> {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate<Colour[]>(`(async () => {
    const img = new Image(); img.src = "data:image/png;base64,${png}"; await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d"); c.drawImage(img, 0, 0);
    return ${JSON.stringify(places)}.map(({ x, y }) => [...c.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
  })()`);
}
const near = (a: Colour[], b: Colour[], what: string) =>
  a.forEach((colour, i) => colour.forEach((v, k) => expect(Math.abs(v - b[i]![k]!), `${what}, place ${i}: ${colour} and ${b[i]}`).toBeLessThan(5)));

/** Places all over a box of 240 by 120, inside its outline. */
const INSIDE = [20, 80, 120, 160, 220].flatMap((x) => [20, 60, 100].map((y) => ({ x, y })));

it("a fade looks the same in a box, in a freeform shape, and in both as a web page that's added again", async () => {
  const { Cleo: token } = await app.server.tokens({ Cleo: "edit" }); // first: it starts the server again
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const fades = [
    { fill: "#ff0000", fade: "#0000ff", fadeAngle: 30, fadeFrom: 20, fadeTo: 90 },
    { fill: "#ff0000", fade: "#00aa00", fadeAngle: 250, fillOpacity: 0.8, fadeOpacity: 0 },
  ];
  const at = { type: "shape.create", w: 240, h: 120, text: "" } as const;
  const items = [
    { ...at, shapeType: "frame", x: -280, y: -160, w: 560, h: 320, fill: "#ffffff", text: "Fades" },
    ...fades.flatMap((fade, i) => [
      { ...at, shapeType: "rect", x: -260, y: -140 + i * 150, radius: 0, stroke: "#000000", strokeWidth: 6, ...fade },
      { ...at, shapeType: "path", x: 20, y: -140 + i * 150, points: [0, 0, 240, 0, 240, 120, 0, 120], closed: true, stroke: null, ...fade },
    ]),
  ];
  const made = await olga.ask({ type: "items.create", items } as never);
  const ids = (made as unknown as { items: { item: { id: string } }[] }).items.map((i) => i.item.id);
  const page = await app.open("Ada", `/c/${canvasId}`, { viewport: { width: 1300, height: 900 } });
  await isLive(page);
  const looks = async (on: Page, box: { x: number; y: number }) =>
    coloursAt(
      on,
      INSIDE.map((p) => ({ x: box.x + p.x, y: box.y + p.y })),
    );
  const boxOf = async (id: string) => (await page.locator(`[data-shape="${id}"]`).boundingBox())!;
  const canvas: Colour[][] = [];
  for (const id of ids.slice(1)) canvas.push(await looks(page, await boxOf(id)));
  near(canvas[0]!, canvas[1]!, "box and shape");
  near(canvas[2]!, canvas[3]!, "see-through box and shape");
  expect(canvas[0]![0]).not.toEqual(canvas[0]![14]);

  const html = await page.evaluate<string>(`fetch("/api/canvases/${canvasId}/file").then((r) => r.text())`);
  expect(JSON.parse(html)).toMatchObject({ version: 7 });
  // As a web page, by an assistant's tool: the same code as Download as HTML.
  const ada = await app.server.assistant(token!);
  const [, code] = await ada.texts("get_frame_html", { canvasId, frameId: ids[0] });
  const plain = await page.context().newPage();
  await plain.setViewportSize({ width: 1300, height: 900 });
  await plain.setContent(code!);
  const shown = await plain.evaluate<{ x: number; y: number }[]>(
    "[...document.querySelectorAll('main > *')].map((el) => { const { x, y } = el.getBoundingClientRect(); return { x, y }; })",
  );
  expect(shown).toHaveLength(4);
  for (const [i, box] of shown.entries()) near(await looks(plain, box), canvas[i]!, `web page, ${i}`);
  await plain.close();

  // And added again: the same fades.
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Add a web page…" }).click();
  await page.getByLabel("Or paste its HTML").fill(code!);
  await page.getByRole("button", { name: "Add page" }).click();
  await expect.poll(() => page.locator("[data-shape]").count()).toBe(10);
  const file = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: Record<string, unknown>[] };
  const fields = (i: Record<string, unknown>) => ["fill", "fillOpacity", "fade", "fadeOpacity", "fadeAngle", "fadeFrom", "fadeTo"].map((key) => i[key]);
  const [first, again] = [file.items.filter((i) => i.fade).slice(0, 4), file.items.filter((i) => i.fade).slice(4)];
  expect(again).toHaveLength(4);
  for (const [i, item] of again.entries())
    fields(item).forEach((v, k) => {
      const was = fields(first[i]!)[k];
      if (typeof v === "number") expect(Math.abs(v - (was as number)), `${i} ${k}`).toBeLessThan(1);
      else if (!(k === 2 && item.fadeOpacity === 0)) expect(v, `${i} ${k}`).toBe(was); // nothing of a colour is nothing
    });
});

it("a shape gets a fade in its editor, which everyone sees, and an SVG file's comes with it", async () => {
  const {
    canvasId,
    pages: [ada, bo],
  } = await app.together("Ada", "Bo");
  const logo =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><defs><linearGradient id="a"><stop stop-color="#ff0000"/><stop offset=".5" stop-color="#800080"/><stop offset="1" stop-color="#0000ff"/></linearGradient><linearGradient id="b" href="#a" gradientTransform="rotate(90)"/></defs><rect width="200" height="50" fill="url(#a)"/><path d="M0 50h100v50h-100z" fill="url(#b)"/></svg>';
  await ada.locator('input[type=file][accept="image/*"]').setInputFiles({ name: "Logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(logo) });
  await shows(bo.getByRole("img", { name: "Frame: Logo" }));
  const { items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: object[] };
  expect(items.slice(1)).toMatchObject([
    { type: "rect", fill: "#ff0000", fade: "#0000ff", fadeAngle: 90 },
    { type: "path", fill: "#ff0000", fade: "#0000ff" },
  ]);
  // Down, as the default is: so the file needn't say.
  expect(items[2]).not.toHaveProperty("fadeAngle");

  await ada.locator('[data-shape][aria-label="Rectangle"]').click();
  await ada.getByRole("button", { name: "Edit shape" }).click();
  const fade = ada.getByRole("group", { name: "Fade" });
  const looks = () => bo.evaluate<string>(`getComputedStyle(document.querySelector('[data-shape][aria-label="Rectangle"] > div')).backgroundImage`);
  await fade.getByRole("slider", { name: "Direction" }).fill("45");
  await expect.poll(looks).toBe("linear-gradient(45deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)");
  await fade.getByRole("slider", { name: "See-through" }).fill("100");
  await expect.poll(looks).toContain("rgba(0, 0, 255, 0)");
  await fade
    .getByRole("button", { name: "No fade" })
    .or(fade.getByRole("radio", { name: "No fade" }))
    .click();
  await expect.poll(looks).toBe("none");
  await expect.poll(() => fade.getByRole("slider").count()).toBe(0);
  await ada.keyboard.press("Escape");
  await ada.keyboard.press("ControlOrMeta+z");
  await expect.poll(looks).toContain("rgba(0, 0, 255, 0)");
});

it("a web page's fade that starts from nothing is the same fade from its other end", async () => {
  const canvasId = await app.server.canvas("Olga");
  const page = await app.open("Ada", `/c/${canvasId}`);
  await isLive(page);
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Add a web page…" }).click();
  const box = (background: string) => `<div style="width:300px;height:100px;margin:20px;background:${background}"></div>`;
  const some =
    box("linear-gradient(to right, transparent 20%, #102030)") + box("linear-gradient(red, transparent) blue") + box("linear-gradient(red, lime, blue)");
  await page.getByLabel("Or paste its HTML").fill(`<!doctype html><title>Fades</title>${some}`);
  await page.getByRole("button", { name: "Add page" }).click();
  await shows(page.getByRole("img", { name: "Frame: Fades" }));
  const { items } = (await (await fetch(`${app.server.url}/api/canvases/${canvasId}/file`)).json()) as { items: object[] };
  expect(items.slice(1)).toMatchObject([
    { fill: "#102030", fade: "#102030", fadeOpacity: 0, fadeAngle: 270, fadeTo: 80 },
    { fill: "#ff0000", fade: "#0000ff" }, // with what's under it mixed in
    { fill: "#ff0000" },
  ]);
  expect(items[2]).not.toHaveProperty("fadeOpacity");
  expect(items[3]).not.toHaveProperty("fade");
});
