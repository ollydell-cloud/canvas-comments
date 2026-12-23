import { describe, expect, it } from "vitest";
import { boxOfPoints, canvasPoints, drawnPoints, fromCorner, onPath, pathData, seenPoints, throughPoints } from "./path.js";

/** A triangle on the canvas, its box from (100, 200) to (140, 230). */
const triangle = [100, 230, 120, 200, 140, 230];
const path = (points: number[], extra = {}) => ({ points, closed: true, fill: "#dbeafe" as string | null, strokeWidth: 2, ...extra });

describe("a freeform shape's points", () => {
  it("are kept from its corner, and drawn where they were", () => {
    const points = fromCorner(triangle);
    expect(points).toEqual([0, 30, 20, 0, 40, 30]);
    expect(boxOfPoints(triangle)).toEqual({ x: 100, y: 200, w: 40, h: 30 });
    expect(canvasPoints({ points, ...boxOfPoints(triangle) })).toEqual(triangle);
  });
  it("are stretched to the shape's size", () => {
    expect(drawnPoints({ points: [0, 30, 20, 0, 40, 30], w: 80, h: 15 })).toEqual([0, 15, 40, 0, 80, 15]);
  });
  it("draw a level or upright line in the middle of its box", () => {
    const level = [10, 50, 90, 50];
    expect(boxOfPoints(level)).toEqual({ x: 10, y: 49.5, w: 80, h: 1 });
    expect(canvasPoints({ points: fromCorner(level), ...boxOfPoints(level) })).toEqual(level);
    expect(drawnPoints({ points: [0, 0, 0, 40], w: 20, h: 40 })).toEqual([10, 0, 10, 40]);
  });
  it("become an SVG path, closed or not", () => {
    expect(pathData([0, 0, 10, 5], false)).toBe("M0 0L10 5");
    expect(pathData([0, 0, 10, 5, 0, 5], true)).toBe("M0 0L10 5L0 5Z");
    expect(pathData([], true)).toBe("");
  });
});

describe("onPath", () => {
  const w = 40;
  const h = 30;
  const points = fromCorner(triangle);
  it("is inside a closed shape with a fill, not just its box", () => {
    expect(onPath({ ...path(points), w, h }, 20, 20, 1)).toBe(true);
    expect(onPath({ ...path(points), w, h }, 2, 2, 1)).toBe(false);
  });
  it("is only the outline without a fill, or when open", () => {
    expect(onPath({ ...path(points, { fill: null }), w, h }, 20, 20, 1)).toBe(false);
    expect(onPath({ ...path(points, { fill: null }), w, h }, 20, 30, 1)).toBe(true); // its bottom side
    expect(onPath({ ...path(points, { closed: false }), w, h }, 20, 30, 1)).toBe(false); // which an open one doesn't have
  });
  it("reaches a little beyond the line", () => {
    const line = { ...path([0, 0, 100, 0], { closed: false }), w: 100, h: 1 };
    expect(onPath(line, 50, 6, 8)).toBe(true);
    expect(onPath(line, 50, 12, 8)).toBe(false);
  });
});

describe("changing a path's points where they're seen", () => {
  const shape = { x: 100, y: 200, w: 40, h: 30, points: fromCorner(triangle) };
  const close = (a: number[], b: number[]) => a.forEach((n, i) => expect(Math.abs(n - b[i]!)).toBeLessThan(0.15));
  it("gives them back as they were, turned or not", () => {
    for (const rotation of [0, 30, 90, 215]) {
      const { points, ...box } = throughPoints(seenPoints({ ...shape, rotation }), rotation);
      close([box.x, box.y, box.w, box.h, ...points], [100, 200, 40, 30, ...shape.points]);
    }
  });
  it("moves one point and no other, though the middle it turns about moves", () => {
    const rotation = 40;
    const seen = seenPoints({ ...shape, rotation });
    const wanted = [...seen.slice(0, 4), seen[4]! + 80, seen[5]! - 25];
    close(seenPoints({ ...throughPoints(wanted, rotation), rotation }), wanted);
  });
});
