import { describe, expect, it } from "vitest";
import { LIMITS, type Stroke } from "../../shared/protocol.js";
import { itemAt } from "./items.js";
import { pathOf, simplifyStroke, strokeItems } from "./Strokes.js";

describe("pathOf", () => {
  it("draws a line through the points, moved by an offset", () => {
    expect(pathOf([0, 0, 10, 5, 20, 0])).toBe("M0 0L10 5L20 0");
    expect(pathOf([0, 0, 10, 5], 1, 2)).toBe("M1 2L11 7");
  });

  it("draws a dot for one point, and nothing for none", () => {
    expect(pathOf([3, 4])).toBe("M3 4l0 0");
    expect(pathOf([])).toBe("");
  });
});

describe("simplifyStroke", () => {
  it("drops points on a straight line and keeps corners", () => {
    const straight = [0, 0, 1, 0, 2, 0.01, 3, 0, 4, 0];
    expect(simplifyStroke(straight, 0.5)).toEqual([0, 0, 4, 0]);
    const corner = [0, 0, 5, 0, 10, 0, 10, 5, 10, 10];
    expect(simplifyStroke(corner, 0.5)).toEqual([0, 0, 10, 0, 10, 10]);
  });

  it("keeps a dot and a single segment as they are", () => {
    expect(simplifyStroke([1, 1], 0.5)).toEqual([1, 1]);
    expect(simplifyStroke([1, 1, 2, 2], 0.5)).toEqual([1, 1, 2, 2]);
  });

  it("gets a long scribble down to strokePointsMax points", () => {
    const scribble = Array.from({ length: 5000 }, (_, i) => [i, Math.sin(i) * 50]).flat();
    const out = simplifyStroke(scribble, 0.01);
    expect(out.length / 2).toBeLessThanOrEqual(LIMITS.strokePointsMax);
    expect(out.slice(0, 2)).toEqual([0, 0]);
    expect(out.slice(-2)).toEqual(scribble.slice(-2));
  });
});

describe("strokes as items", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const stroke: Stroke = {
    id: "s1",
    canvasId: "c1",
    x: 0,
    y: 0,
    w: 200,
    h: 200,
    points: [0, 0, 200, 200],
    color: "yellow",
    width: 10,
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
  };

  it("doesn't take comments: a comment inside a stroke's box isn't pinned to it", () => {
    const [item] = strokeItems([stroke]);
    expect(item).toMatchObject({ kind: "stroke", x: 0, y: 0, w: 200, h: 200, width: 10 });
    expect(itemAt([item!], 100, 100)).toBeUndefined();
  });
});

describe("itemAt a freeform shape", () => {
  const path = { points: [0, 0, 100, 100], closed: false, stroke: null, strokeWidth: 4, rotation: 0 };
  const under = { id: "n", kind: "note" as const, label: "", text: "", x: 0, y: 0, w: 100, h: 100 };
  const route = { id: "r", kind: "shape" as const, label: "Route", type: "path", fill: null, x: 0, y: 0, w: 100, h: 100, path };
  it("is on its line, not anywhere in its box", () => {
    expect(itemAt([under, route], 52, 50)?.id).toBe("r");
    expect(itemAt([under, route], 90, 10)?.id).toBe("n");
  });
  it("follows its turn", () => {
    const turned = { ...route, path: { ...path, rotation: 90 } };
    expect(itemAt([under, turned], 90, 10)?.id).toBe("r");
    expect(itemAt([under, turned], 90, 90)?.id).toBe("n");
  });
});
