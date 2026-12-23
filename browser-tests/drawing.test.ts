import { describe, expect, it } from "vitest";
import { App, drag, gone, polling, shows } from "./browserkit.js";

const app = App.forTests();

describe("the drawing tools", () => {
  it("draw a highlighter line, rub out part of it, and undo that", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    const hers = eve.locator("[data-stroke]");
    await bo.keyboard.press("h");
    await drag(bo, { x: 250, y: 300 }, { x: 650, y: 300 });
    await expect.poll(() => hers.count(), polling).toBe(1);
    await bo.keyboard.press("e");
    await drag(bo, { x: 450, y: 250 }, { x: 450, y: 350 });
    await expect.poll(() => hers.count(), polling).toBe(2);
    await bo.keyboard.press("Control+z");
    await expect.poll(() => hers.count(), polling).toBe(1);
  });

  it("draw a shape, change it for another, and write in it", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await bo.keyboard.press("s");
    await bo.mouse.click(350, 310);
    await shows(eve.getByRole("img", { name: "Rectangle" }));
    await bo.getByRole("button", { name: "Ellipse" }).click();
    await shows(eve.getByRole("img", { name: "Ellipse" }));
    await gone(eve.getByRole("img", { name: "Rectangle" }));
    await bo.mouse.dblclick(350, 310);
    await shows(bo.getByLabel("Ellipse text"));
    await bo.keyboard.type("Start");
    await shows(eve.getByRole("img", { name: "Ellipse: Start" }));
  });

  it("draw a freeform shape point by point", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await bo.keyboard.press("b");
    for (const [x, y] of [
      [250, 250],
      [450, 250],
      [350, 400],
      [250, 250],
    ] as const)
      await bo.mouse.click(x, y);
    await expect.poll(() => eve.locator("[data-shape]").count(), polling).toBe(1);
    await bo.keyboard.press("Escape");
    await bo.keyboard.press("Escape");
    await bo.keyboard.press("Control+z");
    await gone(eve.locator("[data-shape]"));
  });

  it("highlight in the colour and size chosen, as thick on the screen at any zoom", async () => {
    const { canvasId, pages } = await app.together("Bo");
    const [bo] = pages;
    const lines = async () => (await app.itemsOn(canvasId)).map(({ color, width }) => ({ color, width }));
    const draw = async (y: number, count: number) => {
      await drag(bo, { x: 300, y }, { x: 600, y });
      // On the page too: the server has a line a moment before it has saved it and sent it back.
      await expect.poll(() => bo.locator("[data-stroke]").count(), polling).toBe(count);
      expect(await lines()).toHaveLength(count);
    };
    await bo.keyboard.press("h");
    await draw(200, 1);
    await bo.keyboard.press("3");
    await bo.keyboard.press("]");
    await draw(300, 2);
    await bo.getByRole("button", { name: "Zoom out" }).click();
    const zoom =
      Number.parseInt(
        (await bo
          .getByText(/^\d+%$/)
          .first()
          .textContent())!,
      ) / 100;
    expect(zoom).toBeLessThan(1);
    await draw(400, 3);
    const [first, second, third] = await lines();
    expect(second!.color).not.toBe(first!.color);
    expect(second!.width).toBeGreaterThan(first!.width as number);
    expect(third!.color).toBe(second!.color);
    expect((third!.width as number) * zoom).toBeCloseTo(second!.width as number, 0);

    // With a line selected, a colour is for that line, and the next one keeps the colour chosen before.
    await bo.keyboard.press("v");
    await bo.mouse.click(450, 400);
    await bo.keyboard.press("5");
    await expect.poll(async () => (await lines())[2]!.color, polling).not.toBe(second!.color);
    await bo.keyboard.press("h");
    await draw(500, 4);
    expect((await lines())[3]!.color).toBe(second!.color);
  });

  it("rub out several lines at once, whole ones too, but never a locked one", async () => {
    const { canvasId, pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await bo.keyboard.press("h");
    for (const [i, [from, to]] of [
      [
        { x: 300, y: 200 },
        { x: 600, y: 200 },
      ],
      [
        { x: 440, y: 300 },
        { x: 460, y: 300 },
      ],
      [
        { x: 300, y: 400 },
        { x: 600, y: 400 },
      ],
    ].entries()) {
      await drag(bo, from!, to!);
      await expect.poll(() => eve.locator("[data-stroke]").count(), polling).toBe(i + 1);
    }
    const before = await app.itemsOn(canvasId);
    const olga = await app.server.person("Olga", canvasId);
    await olga.ask({ type: "items.flags", items: [{ id: before[2]!.id, locked: true }] });
    await expect.poll(() => bo.locator("[data-stroke][data-locked]").count(), polling).toBe(1);
    await bo.keyboard.press("e");
    await bo.keyboard.press("]"); // the largest
    await drag(bo, { x: 450, y: 150 }, { x: 450, y: 450 });
    // The first in two, the short one gone, the locked one whole.
    await expect.poll(async () => (await app.itemsOn(canvasId)).some((i) => i.id === before[0]!.id), polling).toBe(false);
    const after = await app.itemsOn(canvasId);
    expect(after).toHaveLength(3);
    expect(after.find((i) => i.id === before[2]!.id)).toEqual(before[2]);
    await expect.poll(() => eve.locator("[data-stroke]").count(), polling).toBe(3);
    await bo.keyboard.press("Control+z");
    await expect.poll(async () => (await app.itemsOn(canvasId)).map((i) => i.id).sort(), polling).toEqual(before.map((i) => i.id).sort());
  });

  it("draw a line with the pen, with a curve, taking back points, and keep it when another tool is chosen", async () => {
    const { canvasId, pages } = await app.together("Bo");
    const [bo] = pages;
    const shapes = () => app.itemsOn(canvasId);
    await bo.keyboard.press("b");
    await bo.mouse.click(300, 200);
    await drag(bo, { x: 500, y: 200 }, { x: 560, y: 260 }); // curves through this one
    await bo.mouse.click(700, 300);
    await bo.mouse.click(700, 500);
    await shows(bo.getByRole("button", { name: "Undo last point" }));
    await bo.keyboard.press("Control+z");
    await bo.mouse.click(600, 500);
    await bo.keyboard.press("Backspace");
    await bo.keyboard.press("n"); // another tool ends the line where it is
    await expect.poll(async () => (await shapes()).length, polling).toBe(1);
    const [line] = await shapes();
    expect(line).toMatchObject({ type: "path", closed: false });
    expect((line!.points as number[]).length / 2).toBe(3);
    expect((line!.curves as number[]).some((v) => v !== 0)).toBe(true);

    // One point is nothing yet.
    await bo.keyboard.press("b");
    await bo.mouse.click(300, 500);
    await shows(bo.getByRole("button", { name: "Undo last point" }));
    await bo.keyboard.press("v");
    await bo.keyboard.press("b");
    await gone(bo.getByRole("button", { name: "Undo last point" }));
    // Enter ends the line, and selects it.
    await bo.mouse.click(300, 500);
    await bo.mouse.click(500, 600);
    await bo.keyboard.press("Enter");
    await expect.poll(async () => (await shapes()).length, polling).toBe(2);
    await shows(bo.getByRole("button", { name: /^Delete / }));
    await bo.keyboard.press("Delete");
    await expect.poll(async () => (await shapes()).map((s) => s.id), polling).toEqual([line!.id]);
  });
});
