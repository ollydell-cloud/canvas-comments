import { describe, expect, it } from "vitest";
import { GRID_SIZE } from "../shared/protocol.js";
import { type Box, FIND_SPACE_MAX_BOXES, boundsOf, findSpace, findSpaceIn, overlaps } from "./layout.js";

describe("boundsOf", () => {
  it("is the box around every box, or null for none", () => {
    expect(boundsOf([])).toBeNull();
    expect(
      boundsOf([
        { x: 0, y: 0, w: 100, h: 50 },
        { x: -20, y: 200, w: 10, h: 10 },
      ]),
    ).toEqual({ x: -20, y: 0, w: 120, h: 210 });
  });
});

describe("overlaps", () => {
  it("counts boxes that share area, not ones that only touch", () => {
    const a = { x: 0, y: 0, w: 100, h: 100 };
    expect(overlaps(a, { x: 50, y: 50, w: 100, h: 100 })).toBe(true);
    expect(overlaps(a, { x: 100, y: 0, w: 100, h: 100 })).toBe(false);
    expect(overlaps(a, { x: 0, y: 101, w: 10, h: 10 })).toBe(false);
  });
});

describe("findSpace", () => {
  const free = (boxes: Box[], spot: { x: number; y: number }, w: number, h: number, gap = GRID_SIZE) =>
    !boxes.some((b) => overlaps({ x: b.x - gap, y: b.y - gap, w: b.w + 2 * gap, h: b.h + 2 * gap }, { ...spot, w, h }));

  it("takes the target itself, on the grid, when it's free", () => {
    expect(findSpace([], 200, 200, { x: 10, y: 30 })).toEqual({ x: 0, y: 24 });
    expect(findSpace([{ x: 1000, y: 1000, w: 100, h: 100 }], 200, 200, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it("moves off a box onto the nearest free spot beside it, a gap away", () => {
    const note = { x: 0, y: 0, w: 200, h: 200 };
    const spot = findSpace([note], 200, 200, { x: 48, y: 0 });
    expect(free([note], spot, 200, 200)).toBe(true);
    expect(spot.x % GRID_SIZE).toBe(0);
    expect(spot.y % GRID_SIZE).toBe(0);
    expect(spot).toEqual({ x: 240, y: 0 }); // just right of the note: 200 + a 24 gap, rounded up to the grid
  });

  it("finds a free spot in a crowded row, never overlapping", () => {
    const row = Array.from({ length: 10 }, (_, i) => ({ x: i * 224, y: 0, w: 200, h: 200 }));
    const spot = findSpace(row, 200, 200, { x: 900, y: 0 });
    expect(free(row, spot, 200, 200)).toBe(true);
    expect(Math.abs(spot.x - 900)).toBeLessThanOrEqual(24);
    expect(Math.abs(spot.y)).toBeGreaterThanOrEqual(224); // above or below the row
  });

  it("keeps the gap asked for", () => {
    const note = { x: 0, y: 0, w: 200, h: 200 };
    const spot = findSpace([note], 100, 100, { x: 0, y: 0 }, 96);
    expect(free([note], spot, 100, 100, 96)).toBe(true);
  });

  it("goes past everything when there are too many boxes to look around", () => {
    const many = Array.from({ length: FIND_SPACE_MAX_BOXES + 1 }, (_, i) => ({ x: 0, y: i * 10, w: 5, h: 5 }));
    const spot = findSpace(many, 50, 50, { x: 0, y: 0 });
    expect(free(many, spot, 50, 50)).toBe(true);
  });
});

describe("findSpaceIn", () => {
  const frame = { x: 0, y: 0, w: 480, h: 240 };
  it("finds a spot inside the frame, clear of what's in it", () => {
    expect(findSpaceIn(frame, [], 100, 100, { x: 24, y: 24 })).toEqual({ x: 24, y: 24 });
    const next = findSpaceIn(frame, [{ x: 24, y: 24, w: 100, h: 100 }], 100, 100, { x: 24, y: 24 })!;
    expect(next.x).toBeGreaterThanOrEqual(148);
    expect(next.x + 100).toBeLessThanOrEqual(456);
  });
  it("ignores what's outside, and says when there's no room", () => {
    expect(findSpaceIn(frame, [{ x: 600, y: 0, w: 50, h: 50 }], 100, 100, { x: 0, y: 0 })).toEqual({ x: 24, y: 24 });
    expect(findSpaceIn(frame, [], 470, 100, { x: 0, y: 0 })).toBeNull();
    expect(findSpaceIn(frame, [{ x: 24, y: 24, w: 420, h: 180 }], 100, 100, { x: 0, y: 0 })).toBeNull();
  });
});
