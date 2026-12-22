import { describe, expect, it } from "vitest";
import { BOX_HANDLES, handleCursor, moveLineEnd, resizeBox, resizeTurned, turnedTo } from "./shapeGeometry.js";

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

describe("resizeTurned", () => {
  /** Where a corner of a turned box is on the canvas: -1 or 1 each way from its middle. */
  const corner = (b: typeof box, degrees: number, sx: number, sy: number) => {
    const a = (degrees * Math.PI) / 180;
    const [px, py] = [(sx * b.w) / 2, (sy * b.h) / 2];
    return [b.x + b.w / 2 + px * Math.cos(a) - py * Math.sin(a), b.y + b.h / 2 + px * Math.sin(a) + py * Math.cos(a)];
  };

  it("is resizeBox for a box that isn't turned", () => {
    expect(resizeTurned(box, 0, { dx: 1, dy: 1 }, 50, 20, 8)).toEqual(resizeBox(box, { dx: 1, dy: 1 }, 50, 20, 8));
  });

  it("follows the pointer in the box's own directions, and keeps the opposite corner where it is", () => {
    // A quarter turn clockwise: the right side faces down, so dragging it down widens the box.
    const down = resizeTurned(box, 90, { dx: 1, dy: 0 }, 0, 40, 8);
    expect(down).toMatchObject({ w: 240, h: 100 });
    for (const degrees of [30, 90, 200]) {
      const after = resizeTurned(box, degrees, { dx: 1, dy: 1 }, 37, 55, 8);
      const [was, is] = [corner(box, degrees, -1, -1), corner(after, degrees, -1, -1)];
      expect(is[0]).toBeCloseTo(was[0]!, 0);
      expect(is[1]).toBeCloseTo(was[1]!, 0);
    }
  });
});

describe("turnedTo", () => {
  const top = { x: 200, y: 50 }; // above the middle, 200, 150
  it("turns a box about its middle by the angle dragged, from 0 to 359", () => {
    expect(turnedTo(box, 0, top, { x: 300, y: 150 })).toBe(90);
    expect(turnedTo(box, 350, top, { x: 300, y: 150 })).toBe(80);
    expect(turnedTo(box, 0, top, { x: 100, y: 150 })).toBe(270);
  });
  it("goes in steps when asked", () => {
    expect(turnedTo(box, 0, top, { x: 235, y: 50 }, true)).toBe(15);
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
    expect(handleCursor({ dx: -1, dy: 0 }, 90)).toBe("ns-resize"); // as it points once turned
    expect(handleCursor({ dx: 1, dy: 1 }, 350)).toBe("nwse-resize");
  });
});
