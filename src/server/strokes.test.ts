import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { cleanStrokeColor, cleanStrokeFields, cleanStrokePoints, cleanStrokeWidth, createStroke, publicStroke, updateStroke } from "./strokes.js";
import { UserError } from "./threads.js";

const NOW = new Date("2026-12-17T12:00:00.000Z");

describe("cleaning stroke fields", () => {
  it("accepts only the highlighter's colours", () => {
    expect(cleanStrokeColor("green")).toBe("green");
    expect(() => cleanStrokeColor("red")).toThrow(UserError);
  });

  it("takes a thickness within the limits, rounded to 0.01", () => {
    expect(cleanStrokeWidth(12.3456)).toBe(12.35);
    expect(() => cleanStrokeWidth(0)).toThrow(UserError);
    expect(() => cleanStrokeWidth(LIMITS.strokeWidthMax + 1)).toThrow(UserError);
    expect(() => cleanStrokeWidth("12")).toThrow(UserError);
  });

  it("takes pairs of numbers on the canvas, at most strokePointsMax of them", () => {
    expect(cleanStrokePoints([1.234, 5.678])).toEqual([1.23, 5.68]);
    expect(() => cleanStrokePoints([])).toThrow(UserError);
    expect(() => cleanStrokePoints([1, 2, 3])).toThrow(UserError);
    expect(() => cleanStrokePoints([1, Number.NaN])).toThrow(UserError);
    expect(() => cleanStrokePoints([0, LIMITS.noteRange + 1])).toThrow(UserError);
    expect(() => cleanStrokePoints("1,2")).toThrow(UserError);
    expect(cleanStrokePoints(Array(LIMITS.strokePointsMax * 2).fill(0))).toHaveLength(LIMITS.strokePointsMax * 2);
    expect(() => cleanStrokePoints(Array(LIMITS.strokePointsMax * 2 + 2).fill(0))).toThrow(UserError);
  });

  it("takes only the fields given, and needs x and y together", () => {
    expect(cleanStrokeFields({ color: "blue" })).toEqual({ color: "blue" });
    expect(cleanStrokeFields({ x: 1.26, y: 2 })).toEqual({ x: 1.3, y: 2 });
    expect(() => cleanStrokeFields({ x: 1 })).toThrow(UserError);
    expect(() => cleanStrokeFields({ z: Number.POSITIVE_INFINITY })).toThrow(UserError);
  });
});

describe("strokes", () => {
  it("fits its box around the line and its thickness, with points relative to it", () => {
    const stroke = createStroke("c1", "Ann", [100, 200, 300, 250], "yellow", 10, NOW);
    expect(stroke).toMatchObject({ x: 95, y: 195, w: 210, h: 60, points: [5, 5, 205, 55], color: "yellow", width: 10, createdBy: "Ann" });
    expect(stroke.createdAt).toBe(NOW.toISOString());
  });

  it("makes a dot from one point", () => {
    expect(createStroke("c1", "Ann", [10, 10], "pink", 4, NOW)).toMatchObject({ x: 8, y: 8, w: 4, h: 4, points: [2, 2] });
  });

  it("says what an update changed, and nothing when it was already so", () => {
    const stroke = createStroke("c1", "Ann", [0, 0, 10, 10], "yellow", 2, NOW);
    const later = new Date(NOW.getTime() + 1000);
    expect(updateStroke(stroke, { color: "yellow", x: stroke.x, y: stroke.y }, "Bob", later)).toEqual([]);
    expect(stroke.updatedBy).toBe("Ann");
    expect(updateStroke(stroke, { color: "blue", x: 5, y: 5, z: 3 }, "Bob", later)).toEqual(["color", "position", "order"]);
    expect(stroke).toMatchObject({ color: "blue", x: 5, y: 5, z: 3, updatedBy: "Bob", updatedAt: later.toISOString() });
    expect(stroke.points).toEqual([1, 1, 11, 11]); // moving keeps its shape
  });

  it("hides the deleted fields from clients", () => {
    const stroke = createStroke("c1", "Ann", [0, 0], "green", 2, NOW);
    expect(publicStroke(stroke)).not.toHaveProperty("deletedAt");
    expect(publicStroke(stroke)).not.toHaveProperty("deletedBy");
  });
});
