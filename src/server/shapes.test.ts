import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { cleanShapeColor, cleanShapeFields, cleanShapeText, createShape, publicShape, shapeBox, shapeSubject, updateShape } from "./shapes.js";
import { UserError } from "./threads.js";

const NOW = new Date("2026-12-20T10:00:00.000Z");

describe("cleanShapeFields", () => {
  it("keeps only the fields given, cleaned", () => {
    expect(cleanShapeFields({ x: 10.04, y: 20, w: 100.4, h: 50, fill: "#AABBCC", text: "Hi\r\nthere\u0007" }, "rect")).toEqual({
      x: 10,
      y: 20,
      w: 100,
      h: 50,
      fill: "#aabbcc",
      text: "Hi\nthere",
    });
    expect(cleanShapeFields({ rotation: -90, strokeWidth: 2.3, fontWeight: 700, align: "right", textColor: null }, "text")).toEqual({
      rotation: 270,
      strokeWidth: 2.5,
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
    expect(shapeSubject({ type: "rect", text: "  Launch\n plan " })).toBe("Launch plan");
    expect(shapeSubject({ type: "ellipse", text: "" })).toBe("Ellipse");
  });
});

describe("frames", () => {
  const place = { x: 0, y: 0, w: 800, h: 600 };
  const frame = () => createShape("c", "Ann", "frame", { ...place, text: "Hero" }, NOW);

  it("are named boxes with the theme's fill", () => {
    expect(frame()).toMatchObject({ type: "frame", fill: null, text: "Hero", rotation: 0 });
    expect(shapeSubject(frame())).toBe("Hero");
    expect(shapeSubject({ type: "frame", text: "" })).toBe("Frame");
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
    expect(fields).toEqual({ layout: { direction: "row", gap: 24, padding: 24, align: "start" } });
    const f = frame();
    expect(updateShape(f, fields, "Bo", NOW)).toEqual(["edited"]);
    expect(updateShape(f, fields, "Bo", NOW)).toEqual([]);
    expect(updateShape(f, { layout: null }, "Bo", NOW)).toEqual(["edited"]);
  });
  it("is only for frames, and within bounds", () => {
    expect(() => cleanShapeFields({ layout: { direction: "row" } }, "rect")).toThrow("Only a frame");
    expect(cleanShapeFields({ layout: null }, "rect")).toEqual({ layout: null });
    for (const layout of [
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
