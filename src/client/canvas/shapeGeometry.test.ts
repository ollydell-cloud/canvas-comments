import { describe, expect, it } from "vitest";
import { BOX_HANDLES, handleCursor, moveLineEnd, resizeBox } from "./shapeGeometry.js";

const box = { x: 100, y: 100, w: 200, h: 100 };

describe("resizeBox", () => {
  it("moves only the sides the handle holds", () => {
    expect(resizeBox(box, { dx: 1, dy: 1 }, 50, 20, 8)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
    expect(resizeBox(box, { dx: -1, dy: 0 }, -30, 99, 8)).toEqual({ x: 70, y: 100, w: 230, h: 100 });
    expect(resizeBox(box, { dx: 0, dy: -1 }, 99, 40, 8)).toEqual({ x: 100, y: 140, w: 200, h: 60 });
  });

  it("stops a side before the box gets smaller than the minimum", () => {
    expect(resizeBox(box, { dx: 1, dy: 0 }, -500, 0, 8)).toEqual({ x: 100, y: 100, w: 8, h: 100 });
    expect(resizeBox(box, { dx: -1, dy: -1 }, 500, 500, 8)).toEqual({ x: 292, y: 192, w: 8, h: 8 });
  });

  it("keeps the shape from a corner when asked, the larger change winning", () => {
    expect(resizeBox(box, { dx: 1, dy: 1 }, 200, 10, 8, true)).toEqual({ x: 100, y: 100, w: 400, h: 200 });
    expect(resizeBox(box, { dx: -1, dy: -1 }, -200, 0, 8, true)).toEqual({ x: -100, y: 0, w: 400, h: 200 });
    expect(resizeBox(box, { dx: 1, dy: 0 }, 100, 0, 8, true)).toEqual({ x: 100, y: 100, w: 300, h: 100 }); // a side: no
  });
});

describe("moveLineEnd", () => {
  it("moves one end, keeping the other where it was", () => {
    const line = { x: 0, y: 0, w: 100, h: 50 };
    expect(moveLineEnd(line, true, 30, -20)).toEqual({ x: 0, y: 0, w: 30, h: -20 });
    expect(moveLineEnd(line, false, 40, 10)).toEqual({ x: 40, y: 10, w: 60, h: 40 });
  });
});

describe("handles", () => {
  it("has eight, each with the right cursor", () => {
    expect(BOX_HANDLES).toHaveLength(8);
    expect(handleCursor({ dx: 1, dy: 1 })).toBe("nwse-resize");
    expect(handleCursor({ dx: 1, dy: -1 })).toBe("nesw-resize");
    expect(handleCursor({ dx: 0, dy: 1 })).toBe("ns-resize");
    expect(handleCursor({ dx: -1, dy: 0 })).toBe("ew-resize");
  });
});
