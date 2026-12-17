import { describe, expect, it } from "vitest";
import { snapPoint, snapSize } from "./world.js";

describe("snapPoint", () => {
  it("puts a point on the nearest grid point when snapping, else rounds to a tenth", () => {
    expect(snapPoint(37, -13, true)).toEqual({ x: 48, y: -24 });
    expect(snapPoint(37.04, -13.06, false)).toEqual({ x: 37, y: -13.1 });
  });
});

describe("snapSize", () => {
  it("rounds to whole pixels within the limits without snapping", () => {
    expect(snapSize(250.6, 160, 2000, false)).toBe(251);
    expect(snapSize(10, 160, 2000, false)).toBe(160);
  });

  it("snaps to whole grid squares, staying within the limits", () => {
    expect(snapSize(250, 160, 2000, true)).toBe(240);
    expect(snapSize(10, 160, 2000, true)).toBe(168); // the smallest multiple of 24 allowed
    expect(snapSize(5000, 160, 2000, true)).toBe(1992);
    expect(snapSize(50, 60, 70, true)).toBe(60); // no multiple fits: the limit
  });
});
