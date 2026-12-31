import { describe, expect, it } from "vitest";
import type { AddedItem, Shape } from "./protocol.js";
import { type Linked, scaledFrame, scaleLimits } from "./scaleFrame.js";

const shape = (id: string, more: Partial<Shape> = {}) =>
  ({ id, type: "rect", x: 0, y: 0, w: 10, h: 10, strokeWidth: 0, radius: 0, text: "", fontSize: 20, layout: null, ...more }) as Shape;
const added = (kind: AddedItem["kind"], item: object) => ({ kind, item }) as AddedItem;
const none: Linked = new Map();
const frame = shape("f", { type: "frame", x: 100, y: 50, w: 200, h: 100 });

describe("scaledFrame", () => {
  it("makes everything as many times larger, and keeps it in its place in the frame", () => {
    const rect = shape("r", { x: 120, y: 60, w: 30, h: 15, strokeWidth: 2, radius: 5, fontSize: 12, text: "Hi" });
    const line = shape("l", { type: "line", x: 200, y: 100, w: -40, h: 0, strokeWidth: 1.5 });
    const picture = { id: "p", x: 100, y: 50, w: 80, h: 40 };
    expect(scaledFrame({ ...frame, radius: 8 }, [added("shape", rect), added("shape", line), added("image", picture)], none, 1.5, 0, 0)).toEqual([
      { id: "f", x: 0, y: 0, w: 300, h: 150, radius: 12 },
      { id: "r", x: 30, y: 15, w: 45, h: 22.5, strokeWidth: 3, radius: 7.5, fontSize: 18 },
      { id: "l", x: 150, y: 75, w: -60, h: 0, strokeWidth: 2.3, fontSize: 30 },
      { id: "p", x: 0, y: 0, w: 120, h: 60 },
    ]);
  });
  it("takes a layout's room along, in frames within it too", () => {
    const layout = { direction: "row", gap: 10, padding: 5, align: "start", length: "fit", justify: "start", wrap: false } as const;
    const [, inner] = scaledFrame(frame, [added("shape", shape("i", { type: "frame", x: 110, y: 60, layout }))], none, 2, 100, 50);
    expect(inner!.layout).toEqual({ ...layout, gap: 20, padding: 10 });
    expect(inner).not.toHaveProperty("fontSize"); // a frame's name isn't part of the drawing
  });
  it("moves what keeps its size by its middle, and a linked copy with all that's in it", () => {
    const note = { id: "n", x: 100, y: 0 }; // 200 square: its middle is at the frame's
    const copy = shape("c", { type: "frame", x: 100, y: 50, w: 20, h: 20 });
    const part = shape("cp", { x: 101, y: 52 });
    const linked: Linked = new Map([
      ["c", copy],
      ["cp", copy],
    ]);
    const items = scaledFrame(frame, [added("note", note), added("shape", copy), added("shape", part)], linked, 2, 100, 50);
    expect(items.slice(1)).toEqual([
      { id: "n", x: 200, y: 50 },
      { id: "c", x: 110, y: 60 },
      { id: "cp", x: 111, y: 62 },
    ]);
  });
});

describe("scaleLimits", () => {
  it("stops where something in it can't be smaller or larger", () => {
    expect(scaleLimits(frame, [], none)).toEqual({ min: 0.08, max: 100 });
    const words = added("shape", shape("t", { type: "text", text: "Hi", fontSize: 16 }));
    expect(scaleLimits(frame, [words], none)).toEqual({ min: 0.5, max: 25 });
    expect(scaleLimits(frame, [added("widget", { id: "w", w: 320, h: 200 })], none)).toEqual({ min: 0.8, max: 6.25 });
    // A name isn't words, and one that's too small already doesn't stop it staying as it is.
    expect(scaleLimits(frame, [added("shape", shape("p", { type: "path", text: "Name", fontSize: 8 }))], none).min).toBe(0.08);
    expect(scaleLimits(frame, [added("image", { id: "i", w: 4, h: 4 })], none).min).toBe(1);
  });
});
