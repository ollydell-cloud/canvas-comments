import { expect, it } from "vitest";
import { App, isLive } from "./browserkit.js";

const app = App.forTests();

it("the map is beside what's at the left of the canvas, in windows of any laptop's height", async () => {
  const page = await app.open("Bo", `/c/${await app.server.canvas("Olga")}`);
  await isLive(page);
  const map = page.getByRole("img", { name: /^Map of the canvas/ });
  const left = [page.getByRole("toolbar", { name: "Canvas tools" }), page.getByRole("group", { name: "Undo and redo" })];
  for (let height = 620; height <= 1080; height += 20) {
    await page.setViewportSize({ width: 1280, height });
    const m = (await map.boundingBox())!;
    for (const what of left) {
      const b = (await what.boundingBox())!;
      const apart = b.x + b.width <= m.x || b.y + b.height <= m.y;
      expect([height, apart]).toEqual([height, true]);
    }
  }
});
