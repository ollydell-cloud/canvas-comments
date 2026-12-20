import { describe, expect, it } from "vitest";
import { alignBoxes, boundsOf, distributeBoxes, groupZ, touches } from "./arrange.js";

const box = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });

describe("boundsOf and touches", () => {
  it("is the box around them all", () => {
    expect(boundsOf([box("a", 0, 10, 20, 20), box("b", 50, -5, 10, 10)])).toEqual({ x: 0, y: -5, w: 60, h: 35 });
    expect(boundsOf([])).toBeNull();
  });
  it("counts overlapping and touching boxes, not apart ones", () => {
    expect(touches({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
    expect(touches({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(true);
    expect(touches({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 10, h: 10 })).toBe(false);
  });
});

describe("alignBoxes", () => {
  const boxes = [box("a", 0, 0, 100, 50), box("b", 40, 100, 20, 20), box("c", 200, 30, 50, 100)];
  it("lines up left, centre and right edges across them all", () => {
    expect(Object.fromEntries(alignBoxes(boxes, "left"))).toEqual({ b: { dx: -40, dy: 0 }, c: { dx: -200, dy: 0 } });
    expect(Object.fromEntries(alignBoxes(boxes, "right"))).toEqual({ a: { dx: 150, dy: 0 }, b: { dx: 190, dy: 0 } });
    expect(Object.fromEntries(alignBoxes(boxes, "center"))).toEqual({ a: { dx: 75, dy: 0 }, b: { dx: 75, dy: 0 }, c: { dx: -100, dy: 0 } });
  });
  it("lines up top, middle and bottom edges", () => {
    expect(Object.fromEntries(alignBoxes(boxes, "top"))).toEqual({ b: { dx: 0, dy: -100 }, c: { dx: 0, dy: -30 } });
    expect(Object.fromEntries(alignBoxes(boxes, "bottom"))).toEqual({ a: { dx: 0, dy: 80 }, b: { dx: 0, dy: 10 } });
    expect(alignBoxes(boxes, "middle").get("a")).toEqual({ dx: 0, dy: 40 });
  });
  it("does nothing for one box", () => {
    expect(alignBoxes([box("a", 5, 5, 1, 1)], "left").size).toBe(0);
  });
});

describe("distributeBoxes", () => {
  it("spaces boxes out evenly between the first and last", () => {
    const moves = distributeBoxes([box("a", 0, 0, 10, 10), box("c", 100, 0, 20, 10), box("b", 20, 0, 30, 10)], "horizontal");
    // Span 120, widths 60: gaps of 30. b goes to 40.
    expect(Object.fromEntries(moves)).toEqual({ b: { dx: 20, dy: 0 } });
  });
  it("works down too, and needs three", () => {
    expect(Object.fromEntries(distributeBoxes([box("a", 0, 0, 5, 10), box("b", 0, 12, 5, 10), box("c", 0, 50, 5, 10)], "vertical"))).toEqual({
      b: { dx: 0, dy: 13 },
    });
    expect(distributeBoxes([box("a", 0, 0, 5, 5), box("b", 50, 0, 5, 5)], "horizontal").size).toBe(0);
  });
});

describe("groupZ", () => {
  const items = [
    { id: "a", z: 1, createdAt: "1" },
    { id: "b", z: 2, createdAt: "1" },
    { id: "c", z: 3, createdAt: "1" },
    { id: "d", z: 4, createdAt: "1" },
  ];
  it("brings them to the front in their own order", () => {
    expect(Object.fromEntries(groupZ(items, ["b", "a"], "front"))).toEqual({ a: 5, b: 6 });
  });
  it("sends them to the back in their own order", () => {
    expect(Object.fromEntries(groupZ(items, ["d", "c"], "back"))).toEqual({ c: -1, d: 0 });
  });
  it("leaves out ids it doesn't know", () => {
    expect(groupZ(items, ["x"], "front").size).toBe(0);
  });
});
