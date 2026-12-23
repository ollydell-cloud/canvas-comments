import { describe, expect, it } from "vitest";
import { LIMITS, type Shape } from "../../shared/protocol.js";
import { penTarget, pickedIn, withoutPoint, withPoint } from "./pen.js";

const triangle = [0, 0, 100, 0, 50, 80];

describe("penTarget", () => {
  it("adds a point anywhere but on the first or last", () => {
    expect(penTarget([], { x: 0, y: 0 }, 10)).toBe("add");
    expect(penTarget(triangle, { x: 100, y: 0 }, 10)).toBe("add"); // the second: lines can cross and meet
    expect(penTarget(triangle, { x: 0, y: 11 }, 10)).toBe("add");
  });
  it("closes the shape on its first point, once there are three", () => {
    expect(penTarget(triangle, { x: 6, y: 8 }, 10)).toBe("close");
    expect(penTarget([0, 0, 100, 0], { x: 0, y: 0 }, 10)).toBe("add");
  });
  it("ends the line on its last point, once there are two", () => {
    expect(penTarget([0, 0, 100, 0], { x: 97, y: 0 }, 10)).toBe("finish");
    expect(penTarget([0, 0], { x: 0, y: 0 }, 10)).toBe("add");
  });
});

describe("withPoint", () => {
  it("adds a point, but not on top of the last", () => {
    expect(withPoint([0, 0], { x: 5, y: 6 })).toEqual([0, 0, 5, 6]);
    expect(withPoint([0, 0, 5, 6], { x: 5, y: 6 })).toEqual([0, 0, 5, 6]);
  });
  it("stops at the most a shape can have", () => {
    const full = Array.from({ length: LIMITS.shapePointsMax * 2 }, (_, i) => i);
    expect(withPoint(full, { x: -5, y: -5 })).toHaveLength(full.length);
  });
});

describe("a freeform shape's picked point", () => {
  const shape = { id: "s", x: 10, y: 20, w: 100, h: 80, rotation: 0, points: triangle, closed: false } as Shape;
  it("is the one picked in that shape, while it's there", () => {
    expect(pickedIn(shape, { id: "s", index: 2 })).toEqual({ index: 2, canGo: true });
    for (const edit of [null, { id: "s", index: null }, { id: "s", index: 3 }, { id: "other", index: 1 }]) expect(pickedIn(shape, edit).index).toBeNull();
  });
  it("can't go when too few would be left", () => {
    expect(pickedIn({ ...shape, closed: true }, { id: "s", index: 2 }).canGo).toBe(false);
  });
  it("goes without moving the others", () => {
    expect(withoutPoint(shape, 2)).toMatchObject({ x: 10, y: 19.5, w: 100, h: 1, points: [0, 0, 100, 0] });
  });
});
