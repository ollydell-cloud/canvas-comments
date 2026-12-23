import { describe, expect, it } from "vitest";
import type { Shape } from "./protocol.js";
import { closedFields, RETYPED_MIN_SIZE, SHAPE_DEFAULTS, retypedFields } from "./shapeLook.js";

const shape = (type: Shape["type"], extra: Partial<Shape> = {}) => ({ type, x: 100, y: 100, w: 200, h: 100, ...SHAPE_DEFAULTS[type], ...extra }) as Shape;

describe("retypedFields", () => {
  it("changes nothing else when what's there can be seen, or the type stays", () => {
    expect(retypedFields(shape("rect"), "ellipse")).toEqual({});
    expect(retypedFields(shape("rect"), "line")).toEqual({});
    expect(retypedFields(shape("rect"), "text")).toEqual({});
    expect(retypedFields(shape("line"), "line")).toEqual({});
  });

  it("gives a box in a line's place a size and a fill to be seen by", () => {
    const level = shape("line", { w: 200, h: 0 });
    expect(retypedFields(level, "rect")).toEqual({
      x: 100,
      y: 80,
      w: 200,
      h: RETYPED_MIN_SIZE,
      fill: "#dbeafe",
      stroke: "#3b82f6",
      strokeWidth: 2,
      textColor: "#1d1d1f",
    });
    // Drawn up and to the left, in a colour: the same place, outlined in it.
    expect(retypedFields(shape("line", { w: -60, h: -80, stroke: "#ef4444" }), "ellipse")).toEqual({ x: 40, y: 20, w: 60, h: 80 });
  });

  it("gives plain text a box when it becomes one, and keeps a look already chosen", () => {
    expect(retypedFields(shape("text"), "ellipse")).toMatchObject({ fill: "#dcfce7", stroke: "#22c55e", strokeWidth: 2 });
    expect(retypedFields(shape("text", { fill: "#ffffff" }), "rect")).toEqual({});
  });

  it("gives a line a thickness, its box's turn in its ends, and an empty text box a word", () => {
    expect(retypedFields(shape("rect", { strokeWidth: 0 }), "line")).toEqual({ strokeWidth: 3 });
    expect(retypedFields(shape("rect", { rotation: 90 }), "line")).toEqual({ x: 250, y: 50, w: -100, h: 200, rotation: 0 });
    expect(retypedFields(shape("line", { stroke: null }), "text")).toMatchObject({ text: "Text" });
  });
});

describe("closedFields", () => {
  it("gives a closed line a fill, and an opened shape an outline, if they have none", () => {
    expect(closedFields(shape("path"), true)).toEqual({ closed: true, fill: SHAPE_DEFAULTS.rect.fill });
    expect(closedFields(shape("path", { fill: "#ffffff" }), true)).toEqual({ closed: true });
    expect(closedFields(shape("path", { strokeWidth: 0 }), false)).toEqual({ closed: false, strokeWidth: 3 });
  });
});
