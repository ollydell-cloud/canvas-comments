import { describe, expect, it } from "vitest";
import { fitBounds, revealBounds } from "./camera.js";

describe("revealing a world rectangle", () => {
  const cam = { x: 0, y: 0, zoom: 1 };
  const view = [1000, 800] as const;

  it("stays put when it's already in view", () => {
    expect(revealBounds(cam, { x: 100, y: 100, w: 300, h: 300 }, ...view)).toBe(null);
  });

  it("pans just far enough at the same zoom when it fits", () => {
    // Its bottom at 1000 + 200 = 1200; brought up to 800 − 64.
    expect(revealBounds(cam, { x: 100, y: 1000, w: 300, h: 200 }, ...view)).toEqual({ x: 0, y: 736 - 1200, zoom: 1 });
    // Off the left: its left edge comes to 64.
    expect(revealBounds({ x: 0, y: 0, zoom: 2 }, { x: -100, y: 100, w: 100, h: 100 }, ...view)).toEqual({ x: 264, y: 0, zoom: 2 });
  });

  it("zooms out to fit it when it's too big at this zoom, as Fit does", () => {
    const big = { x: 0, y: 0, w: 3000, h: 500 };
    expect(revealBounds(cam, big, ...view)).toEqual(fitBounds(big, ...view));
  });

  it("never zooms in: zoomed out, a far rectangle that fits is panned to", () => {
    const far = { x: 10000, y: 0, w: 4000, h: 100 };
    const to = revealBounds({ x: 0, y: 0, zoom: 0.1 }, far, ...view)!;
    expect(to.zoom).toBe(0.1);
    // Its right edge (14000 × 0.1 = 1400) comes to 1000 − 64.
    expect(to.x).toBe(936 - 1400);
  });
});
