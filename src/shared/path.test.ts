import { describe, expect, it } from "vitest";
import {
  boxOfPoints,
  canvasPoints,
  closedOutline,
  cornersOf,
  drawnOutline,
  flatLines,
  fromCorner,
  onPath,
  joined,
  ringsOf,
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
    const line = flatLines({ points: round, curves }, true)[0]!;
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

describe("a path with several outlines", () => {
  /** A square with a square hole, gone round the other way, and a third square apart from them. */
  const rings = [
    { points: [0, 0, 100, 0, 100, 100, 0, 100] },
    { points: [30, 30, 30, 70, 70, 70, 70, 30] },
    { points: [150, 0, 180, 0, 180, 30], curves: [0, 0, 5, -5, -5, -20, 0, 0, 0, 0, 0, 0] },
  ];
  const all = joined(rings);
  const shape = { ...throughPoints(all, 0), closed: true, fill: "#000000", strokeWidth: 0 };

  it("is its outlines one after the other, and they're found again", () => {
    expect(all.starts).toEqual([4, 8]);
    expect(all.curves).toHaveLength(all.points.length * 2);
    expect(ringsOf(all).map((r) => r.points)).toEqual(rings.map((r) => r.points));
    expect(joined([rings[0]!])).toEqual({ points: rings[0]!.points, curves: null, starts: null });
    expect(pathData({ points: all.points, starts: all.starts }, true).split("Z").slice(0, 3)).toEqual([
      "M0 0L100 0L100 100L0 100",
      "M30 30L30 70L70 70L70 30",
      "M150 0L180 0L180 30",
    ]);
  });
  it("covers all of them, their curves within each", () => {
    expect(shape).toMatchObject({ x: 0, y: -10.1, w: 180, h: 110.1, starts: [4, 8] });
    // No curve goes from one outline to the next.
    expect(boxOfPoints(all.points, all.curves, all.starts).w).toBe(180);
  });
  it("is not there in a hole, but is round it and in the others", () => {
    const at = (x: number, y: number) => onPath(shape, x - shape.x, y - shape.y, 2);
    expect([at(15, 15), at(50, 50), at(31, 50), at(125, 15), at(174, 8)]).toEqual([true, false, true, false, true]);
    // The same way round, it's no hole.
    const solid = { ...shape, ...throughPoints(joined([rings[0]!, { points: [30, 30, 70, 30, 70, 70, 30, 70] }]), 0) };
    expect(onPath(solid, 50, 50, 2)).toBe(true);
  });
  it("stays the same turned, and seen again", () => {
    const seen = seenOutline({ ...shape, rotation: 30 });
    const back = throughPoints(seen, 30);
    expect(back.starts).toEqual([4, 8]);
    back.points.forEach((n, i) => expect(n).toBeCloseTo(shape.points[i]!, 0));
  });
  it("is smoothed one outline at a time", () => {
    const curves = smoothCurves(all.points, true, [], all.starts)!;
    expect(curves.slice(0, 16)).toEqual(smoothCurves(rings[0]!.points, true));
    expect(curves.slice(16, 32)).toEqual(smoothCurves(rings[1]!.points, true));
  });
});

describe("a small path", () => {
  it("keeps its size under 1, and a level line is 1 high", () => {
    expect(boxOfPoints([10, 10, 10.4, 10, 10.4, 10.3])).toEqual({ x: 10, y: 10, w: 0.4, h: 0.3 });
    expect(boxOfPoints([10, 10, 30, 10])).toEqual({ x: 10, y: 9.5, w: 20, h: 1 });
  });
});
