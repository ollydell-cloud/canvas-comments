import { describe, expect, it } from "vitest";
import { boxOfPoints, flatLines, joined, onPath, pathData, throughPoints } from "./path.js";
import { asNonzero, ellipsePath, readPath, roundedRect, transformed } from "./svgPath.js";

const flat = (d: string) => readPath(d).map((r) => [...flatLines(r, r.closed)[0]!]);
const boxIn = (d: string) => {
  const { points, curves, starts } = joined(readPath(d));
  return boxOfPoints(points, curves, starts);
};

describe("readPath", () => {
  it("is the other way from pathData, open and closed, straight and curved", () => {
    const points = [0, 0, 100, 10, 60, 80];
    const curves = [-5, 3, 20, -10, 0, 0, 0, 0, 12, 7, -8, 1.5];
    for (const closed of [true, false]) {
      expect(readPath(pathData({ points }, closed))).toEqual([{ points, curves: null, closed }]);
      // An open one's first point has no way in, and its last no way out.
      const drawn = closed ? curves : curves.map((n, i) => (i < 2 || i > 9 ? 0 : n));
      expect(readPath(pathData({ points, curves }, closed))).toEqual([{ points, curves: drawn, closed }]);
    }
  });
  it("reads every way of writing lines", () => {
    const square = [[0, 0, 10, 0, 10, 10, 0, 10]];
    for (const d of [
      "M0 0H10V10H0Z",
      "m0,0h10v10h-10z",
      "M0 0 10 0 10 10 0 10z",
      "m0 0 10 0 0 10-10 0z",
      "M0 0L10 0L10 10L0 10L0 0Z",
      "M0-0L1e1 0 10 10,0 10z",
    ])
      expect(flat(d), d).toEqual(square);
    expect(readPath("M1.5.5-2-.25")[0]!.points).toEqual([1.5, 0.5, -2, -0.25]);
  });
  it("goes on from where an outline closed or began", () => {
    expect(flat("m10 10h5v5zm20 0h5v5z")).toEqual([
      [10, 10, 15, 10, 15, 15],
      [30, 10, 35, 10, 35, 15],
    ]);
    expect(flat("M10 10h5v5zh-5v-5")[1]).toEqual([10, 10, 5, 10, 5, 5]);
  });
  it("reads curves that go on smoothly, and quadratic ones as they are", () => {
    expect(readPath("M0 0C0 10 10 10 10 0S20-10 20 0")).toEqual(readPath("M0 0C0 10 10 10 10 0C10-10 20-10 20 0"));
    expect(readPath("M0 0c0 10 10 10 10 0s10-10 10 0")).toEqual(readPath("M0 0C0 10 10 10 10 0C10-10 20-10 20 0"));
    // With no curve of its kind before it, a smooth one starts at the point.
    expect(readPath("M0 0L5 5S10 10 20 0")).toEqual(readPath("M0 0L5 5C5 5 10 10 20 0"));
    expect(readPath("M0 0Q10 10 20 0T40 0")).toEqual(readPath("M0 0Q10 10 20 0Q30-10 40 0"));
    expect(boxIn("M0 0Q10 10 20 0")).toEqual({ x: 0, y: 0, w: 20, h: 5 });
  });
  it("reads arcs, large and small, either way round, turned, too short, and written tight", () => {
    const from = (d: string, cx: number, cy: number) => {
      const line = flat(d)[0]!;
      return Array.from({ length: line.length / 2 }, (_, i) => Math.hypot(line[i * 2]! - cx, line[i * 2 + 1]! - cy));
    };
    for (const [d, cx, cy] of [
      ["M10 0A10 10 0 0 1 0 10", 0, 0],
      ["M10 0A10 10 0 1 1 0-10", 0, 0],
      ["M10 0A10 10 0 0 0 0 10", 10, 10],
      ["M10 0A10 10 0 1 0 0 10", 0, 0],
      ["M10 0a10 10 0 01-10 10", 0, 0],
      ["M10 0a10 10 0 11-10-10", 0, 0],
      ["M-10 0A1 1 0 0 1 10 0", 0, 0],
    ] as const)
      for (const r of from(d, cx, cy)) expect(r, d).toBeCloseTo(10, 1);
    expect(boxIn("M10 0A10 10 0 0 1 0 10")).toEqual({ x: 0, y: 0, w: 10, h: 10 });
    expect(boxIn("M10 0A10 10 0 1 1 0-10")).toEqual({ x: -10, y: -10, w: 20, h: 20 });
    // An ellipse on its side.
    expect(boxIn("M0-20A20 5 90 0 1 0 20A20 5 90 0 1 0-20Z")).toEqual({ x: -5, y: -20, w: 10, h: 40 });
    expect(flat("M0 0A0 5 0 0 1 10 10")).toEqual([expect.arrayContaining([0, 0, 10, 10])]);
  });
  it("draws a broken path up to where it breaks, and nothing that isn't there", () => {
    expect(flat("M0 0L10 10L5 oops")).toEqual([[0, 0, 10, 10]]);
    for (const d of ["", "M0 0", "M0 0Z", "L10 10", "none"]) expect(readPath(d), d).toEqual([]);
  });
});

describe("rectangles and ellipses", () => {
  it("are as large as they are", () => {
    expect(boxIn(roundedRect(5, 6, 40, 30, 8, 4))).toEqual({ x: 5, y: 6, w: 40, h: 30 });
    expect(readPath(roundedRect(5, 6, 40, 30, 0, 0))[0]!.points).toEqual([5, 6, 45, 6, 45, 36, 5, 36]);
    expect(boxIn(ellipsePath(0, 0, 20, 10))).toEqual({ x: -20, y: -10, w: 40, h: 20 });
  });
});

describe("transformed", () => {
  it("moves points, and turns and stretches their handles", () => {
    const [ring] = readPath("M0 0C0 10 10 10 10 0");
    expect(transformed(ring!, { a: 0, b: 2, c: -1, d: 0, e: 100, f: 50 })).toEqual({
      points: [100, 50, 100, 70],
      curves: [0, 0, -10, 0, -10, 0, 0, 0],
      closed: false,
    });
  });
});

describe("asNonzero", () => {
  it("makes every other outline a hole, whichever way they went", () => {
    const square = (at: number, size: number, back = false) => (back ? `M${at} ${at}v${size}h${size}v${-size}z` : `M${at} ${at}h${size}v${size}h${-size}z`);
    for (const back of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const rings = readPath(square(0, 100, !!(back & 1)) + square(20, 60, !!(back & 2)) + square(40, 20, !!(back & 4)));
      const shape = { ...throughPoints(joined(asNonzero(rings)), 0), closed: true, fill: "#000000", strokeWidth: 0 };
      expect(
        [10, 30, 50].map((at) => onPath(shape, at, 50, 0)),
        `${back}`,
      ).toEqual([true, false, true]);
    }
  });
  it("keeps a turned outline's curves", () => {
    const [circle] = readPath(ellipsePath(0, 0, 10, 10));
    const inner = transformed(circle!, { a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 });
    const [, hole] = asNonzero([circle!, inner]);
    expect(hole!.points).not.toEqual(inner.points);
    const line = flatLines(hole!, true)[0]!;
    for (let i = 0; i < line.length; i += 2) expect(Math.hypot(line[i]!, line[i + 1]!)).toBeCloseTo(5, 1);
  });
});
