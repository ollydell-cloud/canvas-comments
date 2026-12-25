import { describe, expect, it } from "vitest";
import {
  boxOfPoints,
  canvasPoints,
  closedOutline,
  cornersOf,
  drawnOutline,
  flatLine,
  fromCorner,
  onPath,
  outlineOf,
  pathData,
  seenOutline,
  smoothCurves,
  throughPoints,
} from "./path.js";
import type { Shape } from "./protocol.js";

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
    expect(drawnOutline({ points: [0, 30, 20, 0, 40, 30], w: 80, h: 15 }).points).toEqual([0, 15, 40, 0, 80, 15]);
  });
  it("draw a level or upright line in the middle of its box", () => {
    const level = [10, 50, 90, 50];
    expect(boxOfPoints(level)).toEqual({ x: 10, y: 49.5, w: 80, h: 1 });
    expect(canvasPoints({ points: fromCorner(level), ...boxOfPoints(level) })).toEqual(level);
    expect(drawnOutline({ points: [0, 0, 0, 40], w: 20, h: 40 }).points).toEqual([10, 0, 10, 40]);
  });
  it("become an SVG path, closed or not", () => {
    expect(pathData({ points: [0, 0, 10, 5] }, false)).toBe("M0 0L10 5");
    expect(pathData({ points: [0, 0, 10, 5, 0, 5] }, true)).toBe("M0 0L10 5L0 5Z");
    expect(pathData({ points: [] }, true)).toBe("");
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
      const { points, ...box } = throughPoints(seenOutline({ ...shape, rotation }), rotation);
      close([box.x, box.y, box.w, box.h, ...points], [100, 200, 40, 30, ...shape.points]);
    }
  });
  it("moves one point and no other, though the middle it turns about moves", () => {
    const rotation = 40;
    const seen = seenOutline({ ...shape, rotation }).points;
    const wanted = [...seen.slice(0, 4), seen[4]! + 80, seen[5]! - 25];
    close(seenOutline({ ...throughPoints({ points: wanted }, rotation), rotation }).points, wanted);
  });
});

describe("curves", () => {
  /** A square on its corner, smooth all round: a near circle of radius 50 about (0, 0). */
  const round = [0, -50, 50, 0, 0, 50, -50, 0];
  const curves = smoothCurves(round, true)!;

  it("through a few points round a circle follow it", () => {
    const line = flatLine({ points: round, curves }, true);
    for (let i = 0; i < line.length; i += 2) expect(Math.abs(Math.hypot(line[i]!, line[i + 1]!) - 50)).toBeLessThan(0.5);
  });
  it("count for the box, which reaches beyond the points", () => {
    const square = [0, 0, 60, 0, 60, 60, 0, 60];
    const box = boxOfPoints(square, smoothCurves(square, true));
    expect(box.x).toBeLessThan(-10);
    expect(box.w).toBeCloseTo(box.h, 1);
    expect(box.w).toBeGreaterThan(80);
    expect(box.x + box.w / 2).toBeCloseTo(30, 0);
  });
  it("leave corners and a line's ends sharp", () => {
    const line = [0, 0, 50, 40, 100, 0, 150, 40];
    expect(cornersOf({ points: line, curves: smoothCurves(line, false, [2]), closed: false })).toEqual([2]);
    expect(smoothCurves(line, false)!.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(smoothCurves(line, false, [1, 2])).toBeNull();
    expect(smoothCurves([0, 0, 50, 0], false)).toBeNull(); // nothing to curve through
  });
  it("are finite for points on top of each other and lines that turn back", () => {
    for (const points of [
      [0, 0, 0, 0, 5, 5],
      [0, 0, 100, 0, 0, 0],
      [0, 0, 50, 0, 100, 0],
    ]) {
      expect((smoothCurves(points, false) ?? []).every(Number.isFinite)).toBe(true);
    }
  });
  it("are drawn as curves, and the way back too when closed", () => {
    const one = { points: [0, 0, 100, 0], curves: [0, 0, 0, 40, 0, 40, 0, 0] };
    expect(pathData(one, false)).toBe("M0 0C0 40 100 40 100 0");
    expect(pathData({ points: round, curves }, true).match(/C/g)).toHaveLength(4);
  });
  it("are where a click hits, not the straight side", () => {
    const { points, ...rest } = throughPoints({ points: [0, 0, 100, 0], curves: [0, 0, 0, 40, 0, 40, 0, 0] }, 0);
    const shape = { ...path(points, { closed: false }), ...rest };
    expect(shape.h).toBe(30);
    expect(onPath(shape, 50, 30, 4)).toBe(true);
    expect(onPath(shape, 50, 0, 4)).toBe(false);
  });
  it("stay where they're seen when the shape is stretched, turned and drawn again", () => {
    for (const rotation of [0, 35, 200]) {
      const shape = { ...throughPoints({ points: round, curves }, 0), w: 180, h: 70, rotation };
      const seen = seenOutline(shape);
      const again = seenOutline({ ...throughPoints(seen, rotation), rotation });
      again.points.forEach((n, i) => expect(Math.abs(n - seen.points[i]!)).toBeLessThan(0.15));
      again.curves!.forEach((n, i) => expect(Math.abs(n - seen.curves![i]!)).toBeLessThan(0.15));
    }
  });
  it("lose the closing side's when the shape is opened, and its box with it", () => {
    const shape = { ...throughPoints({ points: round, curves }, 0), rotation: 0, closed: true } as Shape;
    const opened = closedOutline(shape, false);
    expect(opened.curves!.slice(0, 2)).toEqual([0, 0]);
    expect(opened.curves!.slice(-2)).toEqual([0, 0]);
    expect(seenOutline({ ...shape, ...opened }).points[2]).toBeCloseTo(50, 0);
    expect(closedOutline({ ...shape, closed: false }, true)).toEqual({});
  });
});

describe("outlineOf", () => {
  const points = [0, 0, 100, 10, 60, 80];
  it("is the other way from pathData, open and closed, straight and curved", () => {
    const curves = [-5, 3, 20, -10, 0, 0, 0, 0, 12, 7, -8, 1.5];
    for (const closed of [true, false]) {
      expect(outlineOf(pathData({ points }, closed))).toEqual({ points, curves: null, closed });
      // An open one's first point has no way in, and its last no way out.
      const drawn = closed ? curves : curves.map((n, i) => (i < 2 || i > 9 ? 0 : n));
      expect(outlineOf(pathData({ points, curves }, closed))).toEqual({ points, curves: drawn, closed });
    }
  });
  it("is null for a path of any other kind", () => {
    for (const d of ["", "M0 0", "M0 0h10v10z", "M0 0A5 5 0 0 1 10 10", "m0 0l10 10", "M0 0L10 10M20 20L30 30", "M0 0L10 10 20 20"])
      expect(outlineOf(d)).toBeNull();
  });
});
