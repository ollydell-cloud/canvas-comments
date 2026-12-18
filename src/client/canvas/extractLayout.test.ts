import { describe, expect, it } from "vitest";
import { LIMITS } from "../../shared/protocol.js";
import { layoutParts } from "./extractLayout.js";

describe("laying out a model's parts", () => {
  const frame = { x: 1000, y: 500, w: 300 };

  it("keeps each part's size and height, side by side, the row centred on the model", () => {
    const parts = layoutParts(frame, [
      { part: "seat", x: 0.5, y: 0.2, side: 0.4 },
      { part: "legs", x: 0.5, y: 0.55, side: 0.9 },
      { part: "footrest", x: 0.5, y: 0.6, side: 0.5 },
    ]);
    // Level: in the library's order. Gap 8% of 300 = 24.
    expect(parts).toEqual([
      { part: "seat", x: 1000 + 150 - (120 + 270 + 150 + 48) / 2, y: 500 + 60 - 60, size: 120 },
      { part: "legs", x: 1000 + 150 - 294 + 144, y: 500 + 165 - 135, size: 270 },
      { part: "footrest", x: 1000 + 150 - 294 + 438, y: 500 + 180 - 75, size: 150 },
    ]);
  });

  it("keeps which piece each is, for a part taken apart", () => {
    const parts = layoutParts(frame, [
      { part: "legs", piece: 0, x: 0.3, y: 0.5, side: 0.4 },
      { part: "legs", piece: 1, x: 0.7, y: 0.5, side: 0.4 },
    ]);
    expect(parts.map((p) => [p.part, p.piece])).toEqual([
      ["legs", 0],
      ["legs", 1],
    ]);
    expect(layoutParts(frame, [{ part: "seat", x: 0.5, y: 0.5, side: 0.4 }])[0]).not.toHaveProperty("piece");
  });

  it("moves the row down, a row at a time, until it covers no other model", () => {
    const places = [
      { part: "legs", piece: 0, x: 0.3, y: 0.5, side: 0.5 },
      { part: "legs", piece: 1, x: 0.7, y: 0.5, side: 0.5 },
    ];
    const clear = layoutParts(frame, places);
    expect(layoutParts(frame, places, [{ x: 0, y: 0, w: 10, h: 10 }])).toEqual(clear);
    // A model beside it, where the row would go: one row down (150 high + 24 apart).
    const moved = layoutParts(frame, places, [{ x: clear[0]!.x - 50, y: clear[0]!.y, w: 60, h: 60 }]);
    expect(moved.map((p) => [p.x, p.y])).toEqual(clear.map((p) => [p.x, p.y + 174]));
  });

  it("goes from left to right as the parts were, and keeps sizes within the limits", () => {
    const parts = layoutParts({ x: 0, y: 0, w: 100 }, [
      { part: "b", x: 0.8, y: 0.5, side: 0.01 },
      { part: "a", x: 0.2, y: 0.5, side: 50 },
    ]);
    expect(parts.map((p) => [p.part, p.size])).toEqual([
      ["a", LIMITS.modelSizeMax],
      ["b", LIMITS.modelSizeMin],
    ]);
    // At least 16 apart.
    expect(parts[1]!.x - (parts[0]!.x + parts[0]!.size)).toBe(16);
  });
});
