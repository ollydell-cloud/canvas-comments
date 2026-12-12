import { describe, expect, it } from "vitest";
import { centredOn, contentBounds, layoutFor, mapFrame, nextFrame, toMap, toWorld, union, viewInWorld } from "./minimap.js";

describe("minimap maths", () => {
  it("finds the world on screen from the camera", () => {
    expect(viewInWorld({ x: 100, y: 50, zoom: 2 }, 800, 600)).toEqual({ x: -50, y: -25, w: 400, h: 300 });
    expect(viewInWorld({ x: 0, y: 0, zoom: 1 }, 800, 600)).toEqual({ x: 0, y: 0, w: 800, h: 600 });
  });

  it("unions rectangles", () => {
    expect(union({ x: 0, y: 0, w: 10, h: 10 }, { x: -5, y: 5, w: 30, h: 1 })).toEqual({ x: -5, y: 0, w: 30, h: 10 });
  });

  it("includes every pin in the content, even outside the items", () => {
    const items = { x: 0, y: 0, w: 100, h: 100 };
    expect(contentBounds(items, [])).toBe(items);
    expect(contentBounds(items, [{ x: 300, y: -50, color: "#000", resolved: false }])).toEqual({ x: 0, y: -50, w: 300, h: 150 });
  });

  it("frames the content and the view with a margin, so the view never leaves the map", () => {
    const content = { x: 0, y: 0, w: 100, h: 100 };
    const far = { x: 1000, y: 0, w: 50, h: 50 };
    const f = mapFrame(content, far);
    expect(f.x).toBeLessThan(0);
    expect(f.x + f.w).toBeGreaterThan(1050);
    // Margin: 6% of the larger side on each side.
    expect(f.w).toBeCloseTo(1050 * 1.12);
  });

  it("keeps the previous frame while the content and view still fit it", () => {
    const content = { x: 0, y: 0, w: 1000, h: 600 };
    const first = nextFrame(null, content, { x: 100, y: 100, w: 300, h: 200 });
    // Panning a little inside: the same object, so nothing needs redrawing but the view.
    expect(nextFrame(first, content, { x: 150, y: 120, w: 300, h: 200 })).toBe(first);
    // Panning far out: a new frame that holds the view.
    const out = nextFrame(first, content, { x: 3000, y: 0, w: 300, h: 200 });
    expect(out).not.toBe(first);
    expect(out.x + out.w).toBeGreaterThan(3300);
    // Coming back: the wide frame is now more than twice what's needed, so it shrinks again.
    expect(nextFrame(out, content, { x: 100, y: 100, w: 300, h: 200 })).not.toBe(out);
  });

  it("fits the frame into the box, centred, keeping its shape", () => {
    const l = layoutFor({ x: 0, y: 0, w: 200, h: 100 }, 100, 100);
    expect(l.scale).toBe(0.5);
    expect(l.ox).toBe(0);
    expect(l.oy).toBe(25);
    const tall = layoutFor({ x: 0, y: 0, w: 100, h: 400 }, 100, 100);
    expect(tall.scale).toBe(0.25);
    expect(tall.ox).toBe(37.5);
  });

  it("converts between the world and the map both ways", () => {
    const l = layoutFor({ x: -300, y: -200, w: 900, h: 500 }, 180, 120);
    for (const p of [
      { x: 0, y: 0 },
      { x: -300, y: -200 },
      { x: 600, y: 300 },
    ]) {
      const m = toMap(l, p.x, p.y);
      const back = toWorld(l, m.x, m.y);
      expect(back.x).toBeCloseTo(p.x);
      expect(back.y).toBeCloseTo(p.y);
    }
    // The frame's corners land inside the box.
    const a = toMap(l, -300, -200);
    const b = toMap(l, 600, 300);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(b.x).toBeLessThanOrEqual(180);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeLessThanOrEqual(120);
  });

  it("centres the camera on a world point at the same zoom", () => {
    const cam = centredOn({ x: 0, y: 0, zoom: 2 }, 100, 50, 800, 600);
    expect(cam).toEqual({ zoom: 2, x: 200, y: 200 });
    const v = viewInWorld(cam, 800, 600);
    expect(v.x + v.w / 2).toBe(100);
    expect(v.y + v.h / 2).toBe(50);
  });
});
