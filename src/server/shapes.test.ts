import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import {
  cleanShapeColor,
  cleanShapeFields,
  cleanShapePoints,
  cleanShapeText,
  createShape,
  publicShape,
  shapeBox,
  shapeSubject,
  updateShape,
} from "./shapes.js";
import { UserError } from "./threads.js";

const NOW = new Date("2026-12-20T10:00:00.000Z");

describe("cleanShapeFields", () => {
  it("keeps only the fields given, cleaned", () => {
    expect(cleanShapeFields({ x: 10.04, y: 20, w: 100.4, h: 50, fill: "#AABBCC", text: "Hi\r\nthere\u0007" }, "rect")).toEqual({
      x: 10,
      y: 20,
      w: 100.4,
      h: 50,
      fill: "#aabbcc",
      text: "Hi\nthere",
    });
    expect(cleanShapeFields({ rotation: -90, strokeWidth: 2.34, fontWeight: 700, align: "right", textColor: null }, "text")).toEqual({
      rotation: 270,
      strokeWidth: 2.3,
      fontWeight: 700,
      align: "right",
      textColor: null,
    });
    expect(cleanShapeFields({ shapeType: "ellipse" }, "rect")).toEqual({ type: "ellipse" });
  });

  it("lets a line's size point either way, but not a box's", () => {
    expect(cleanShapeFields({ w: -120, h: 0 }, "line")).toEqual({ w: -120, h: 0 });
    expect(() => cleanShapeFields({ w: -120 }, "rect")).toThrow(UserError);
    expect(() => cleanShapeFields({ w: 0 }, "text")).toThrow(UserError);
    expect(cleanShapeFields({ shapeType: "line", w: -5 }, "rect")).toEqual({ type: "line", w: -5 }); // the type it becomes decides
  });

  it("refuses what doesn't fit", () => {
    expect(() => cleanShapeFields({ x: 1 }, "rect")).toThrow("both x and y");
    expect(() => cleanShapeFields({ shapeType: "star" }, "rect")).toThrow(UserError);
    expect(() => cleanShapeFields({ fontSize: LIMITS.shapeFontMax + 1 }, "text")).toThrow(UserError);
    expect(() => cleanShapeFields({ strokeWidth: -1 }, "rect")).toThrow(UserError);
    expect(() => cleanShapeFields({ fontWeight: 500 }, "text")).toThrow(UserError);
    expect(() => cleanShapeFields({ align: "justify" }, "text")).toThrow(UserError);
    expect(() => cleanShapeColor("red", "fill")).toThrow(/colour/);
    expect(cleanShapeColor(null, "fill")).toBeNull();
    expect(() => cleanShapeText("x".repeat(LIMITS.shapeTextMax + 1))).toThrow(UserError);
  });
});

describe("createShape and updateShape", () => {
  it("makes a shape with its type's defaults, overridden by what's given", () => {
    const rect = createShape("c1", "Ada", "rect", { x: 0, y: 0, w: 200, h: 100, fill: "#ffffff" }, NOW);
    expect(rect).toMatchObject({ canvasId: "c1", type: "rect", fill: "#ffffff", stroke: "#3b82f6", radius: 8, rotation: 0, createdBy: "Ada", deletedAt: null });
    const text = createShape("c1", "Ada", "text", { x: 0, y: 0, w: 200, h: 40 }, NOW);
    expect(text).toMatchObject({ type: "text", text: "Text", fill: null, textColor: null, align: "left" });
    expect(() => createShape("c1", "Ada", "rect", { x: 0, y: 0 }, NOW)).toThrow(UserError);
    expect(Object.keys(publicShape(rect))).not.toContain("deletedAt");
  });

  it("says what changed: its look, its place, its size or its layer", () => {
    const shape = createShape("c1", "Ada", "rect", { x: 0, y: 0, w: 200, h: 100 }, NOW);
    expect(updateShape(shape, { fill: "#000000", text: "Go" }, "Bo", NOW)).toEqual(["edited"]);
    expect(updateShape(shape, { x: 10, y: 10 }, "Bo", NOW)).toEqual(["position"]);
    expect(updateShape(shape, { w: 300 }, "Bo", NOW)).toEqual(["size"]);
    expect(updateShape(shape, { z: 5 }, "Bo", NOW)).toEqual(["order"]);
    expect(updateShape(shape, { fill: "#000000", x: 10, y: 10 }, "Bo", NOW)).toEqual([]);
    expect(shape).toMatchObject({ fill: "#000000", text: "Go", x: 10, y: 10, w: 300, h: 100, z: 5, updatedBy: "Bo" });
  });

  it("turns a line pointing back into a box covering the same place", () => {
    const line = createShape("c1", "Ada", "line", { x: 100, y: 100, w: -60, h: 40 }, NOW);
    expect(shapeBox(line)).toEqual({ x: 40, y: 100, w: 60, h: 40 });
    updateShape(line, { type: "rect" }, "Ada", NOW);
    expect(line).toMatchObject({ type: "rect", x: 40, y: 100, w: 60, h: 40 });
  });
});

describe("shapeSubject", () => {
  it("is the shape's text, or its type", () => {
    expect(shapeSubject({ type: "rect", closed: false, text: "  Launch\n plan " })).toBe("Launch plan");
    expect(shapeSubject({ type: "ellipse", closed: false, text: "" })).toBe("Ellipse");
  });
});

describe("frames", () => {
  const place = { x: 0, y: 0, w: 800, h: 600 };
  const frame = () => createShape("c", "Ann", "frame", { ...place, text: "Hero" }, NOW);

  it("are named boxes with the theme's fill", () => {
    expect(frame()).toMatchObject({ type: "frame", fill: null, text: "Hero", rotation: 0 });
    expect(shapeSubject(frame())).toBe("Hero");
    expect(shapeSubject({ type: "frame", closed: false, text: "" })).toBe("Frame");
  });

  it("can't be turned, become another shape, or be made of one", () => {
    expect(() => cleanShapeFields({ rotation: 30 }, "frame")).toThrow("can't be turned");
    expect(cleanShapeFields({ rotation: 0 }, "frame")).toEqual({ rotation: 0 });
    expect(() => updateShape(frame(), { type: "rect" }, "Ann", NOW)).toThrow("can't become another shape");
    expect(() => updateShape(createShape("c", "Ann", "rect", place, NOW), { type: "frame" }, "Ann", NOW)).toThrow("can't become a frame");
  });
});

describe("a frame's layout", () => {
  const frame = () => createShape("c", "Ann", "frame", { x: 0, y: 0, w: 400, h: 300 }, NOW);
  it("is none to begin with, and takes defaults for what's left out", () => {
    expect(frame().layout).toBeNull();
    const fields = cleanShapeFields({ layout: { direction: "row" } }, "frame");
    expect(fields).toEqual({ layout: { direction: "row", gap: 24, padding: 24, align: "start", length: "fit", justify: "start", wrap: false } });
    const f = frame();
    expect(updateShape(f, fields, "Bo", NOW)).toEqual(["edited"]);
    expect(updateShape(f, fields, "Bo", NOW)).toEqual([]);
    expect(updateShape(f, { layout: null }, "Bo", NOW)).toEqual(["edited"]);
  });
  it("is only for frames, and within bounds", () => {
    expect(() => cleanShapeFields({ layout: { direction: "row" } }, "rect")).toThrow("Only a frame");
    expect(cleanShapeFields({ layout: null }, "rect")).toEqual({ layout: null });
    expect(cleanShapeFields({ layout: { direction: "row", wrap: true } }, "frame").layout).toMatchObject({ length: "fixed", wrap: true });
    for (const layout of [
      { direction: "row", length: "long" },
      { direction: "row", justify: "around" },
      { direction: "row", wrap: "yes" },
      "row",
      {},
      { direction: "grid" },
      { direction: "row", gap: -1 },
      { direction: "row", padding: 1001 },
      { direction: "row", align: "left" },
    ])
      expect(() => cleanShapeFields({ layout }, "frame")).toThrow(UserError);
  });
});

describe("freeform shapes", () => {
  const fields = (extra = {}) => cleanShapeFields({ x: 10, y: 20, w: 40, h: 30, points: [10, 50, 30, 20, 50, 50], ...extra }, "path");
  it("keep their points from the corner, and look like a line, or a box when closed", () => {
    expect(createShape("c1", "Ada", "path", fields(), NOW)).toMatchObject({ points: [0, 30, 20, 0, 40, 30], closed: false, fill: null, strokeWidth: 3 });
    expect(createShape("c1", "Ada", "path", fields({ closed: true }), NOW)).toMatchObject({ closed: true, fill: "#dbeafe", stroke: "#3b82f6" });
    expect(createShape("c1", "Ada", "path", fields({ closed: true, stroke: null }), NOW).stroke).toBeNull();
  });
  it("keep a size to a tenth", () => {
    expect(fields({ w: 40.26, h: 1 })).toMatchObject({ w: 40.3, h: 1 });
  });
  it("need 2 to shapePointsMax points, in pairs, on the canvas", () => {
    const many = (n: number) => Array.from({ length: n * 2 }, (_, i) => i);
    expect(cleanShapePoints(many(LIMITS.shapePointsMax)).points).toHaveLength(LIMITS.shapePointsMax * 2);
    for (const bad of ["M0 0", [], [1, 2], [1, 2, 3], [0, 0, 1, "2"], [0, 0, NaN, 1], [0, 0, 1e12, 1], many(LIMITS.shapePointsMax + 1)])
      expect(() => cleanShapePoints(bad)).toThrow(UserError);
    expect(() => createShape("c1", "Ada", "path", { x: 0, y: 0, w: 1, h: 1 }, NOW)).toThrow(/needs its points/);
  });
  it("have curves only with their points, 4 numbers for each, and none when they're all 0", () => {
    const curves = [0, 0, 0, 40, 0, 40, 0, 0];
    expect(cleanShapeFields({ points: [10, 0, 110, 0], curves }, "path")).toEqual({ points: [0, 0, 100, 0], curves, starts: null });
    expect(cleanShapeFields({ points: [0, 0, 1, 1], curves: Array(8).fill(0) }, "path").curves).toBeNull();
    expect(cleanShapeFields({ points: [0, 0, 1, 1] }, "path").curves).toBeNull();
    for (const bad of ["M0 0", [1, 2], [...curves, 0], [0, 0, 0, NaN, 0, 0, 0, 0], [0, 0, 0, 1e9, 0, 0, 0, 0]])
      expect(() => cleanShapeFields({ points: [0, 0, 1, 1], curves: bad }, "path")).toThrow(UserError);
    expect(() => cleanShapeFields({ curves }, "path")).toThrow("with its points");
  });
  it("have several outlines only closed, with their points, each of 2 or more", () => {
    const points = [0, 0, 9, 0, 9, 9, 0, 9, 3, 3, 3, 6, 6, 6];
    expect(cleanShapeFields({ points, starts: [4] }, "path").starts).toEqual([4]);
    expect(cleanShapeFields({ points, starts: [] }, "path").starts).toBeNull();
    expect(cleanShapeFields({ points }, "path").starts).toBeNull();
    for (const bad of [4, "4", [0], [1], [6], [7], [-2], [4.5], [4, 4], [4, 2], [null]])
      expect(() => cleanShapeFields({ points, starts: bad }, "path")).toThrow(UserError);
    expect(() => cleanShapeFields({ starts: [4] }, "path")).toThrow("with its points");
    const at = { ...cleanShapeFields({ points, starts: [4] }, "path"), x: 0, y: 0, w: 9, h: 9 };
    expect(() => createShape("c1", "Ada", "path", at, NOW)).toThrow("has to stay closed");
    const path = createShape("c1", "Ada", "path", { ...at, closed: true }, NOW);
    expect(() => updateShape(path, { closed: false }, "Ada", NOW)).toThrow("has to stay closed");
    expect(path.closed).toBe(true);
    // Drawn again as one outline it can be opened.
    expect(updateShape(path, { ...cleanShapeFields({ points: [0, 0, 5, 5] }, "path"), closed: false }, "Ada", NOW)).toEqual(["edited"]);
    expect(path.starts).toBeNull();
  });
  it("can be small, unlike others", () => {
    expect(cleanShapeFields({ w: 0.44, h: 0.1 }, "path")).toEqual({ w: 0.4, h: 0.1 });
    expect(() => cleanShapeFields({ w: 0.04 }, "path")).toThrow("from 0.1");
    expect(() => cleanShapeFields({ w: 0.4 }, "rect")).toThrow("from 1");
    const dot = createShape("c1", "Ada", "path", { x: 0, y: 0, w: 0.4, h: 0.4, points: [0, 0, 1, 1], curves: null, starts: null }, NOW);
    updateShape(dot, { x: 5, y: 5 }, "Ada", NOW);
    expect(dot).toMatchObject({ w: 0.4, h: 0.4 });
  });
  it("are the only ones with points, and stay what they are", () => {
    expect(() => cleanShapeFields({ points: [0, 0, 1, 1] }, "rect")).toThrow("Only a path has points.");
    expect(() => cleanShapeFields({ closed: true }, "line")).toThrow("Only a path is closed.");
    const path = createShape("c1", "Ada", "path", fields(), NOW);
    expect(() => updateShape(path, { type: "rect" }, "Ada", NOW)).toThrow(/can't become another shape/);
    const rect = createShape("c1", "Ada", "rect", { x: 0, y: 0, w: 10, h: 10 }, NOW);
    expect(() => updateShape(rect, { type: "path" }, "Ada", NOW)).toThrow(/can't become a path/);
  });
  it("say when their points change, and are named in the history", () => {
    const path = createShape("c1", "Ada", "path", fields(), NOW);
    expect(updateShape(path, { points: [0, 30, 20, 0, 40, 30] }, "Bo", NOW)).toEqual([]);
    expect(updateShape(path, { points: [0, 0, 5, 5], closed: true }, "Bo", NOW)).toEqual(["edited"]);
    expect(updateShape(path, { w: 90 }, "Bo", NOW)).toEqual(["size"]);
    expect(path.points).toEqual([0, 0, 5, 5]);
    expect(shapeSubject(path)).toBe("Freeform shape");
    expect(shapeSubject({ ...path, closed: false })).toBe("Freeform line");
    expect(shapeSubject({ ...path, text: "Långholmen" })).toBe("Långholmen");
  });
});
