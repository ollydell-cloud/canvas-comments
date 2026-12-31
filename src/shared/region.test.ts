import { expect, it } from "vitest";
import { insideOf, SQUARE, sticksOut } from "./region.js";

it("tells what a round corner cuts off: not what's far enough in, or as round itself", () => {
  const region = insideOf({ x: 0, y: 0, w: 200, h: 100 }, [20, 20, 20, 20], 0);
  const cut = (x: number, y: number, w: number, h: number, own = SQUARE) => sticksOut(region, { x, y, w, h }, own, 2);
  expect(cut(0, 0, 200, 40)).toBe(true);
  expect(cut(0, 30, 200, 40)).toBe(false); // between the corners
  expect(cut(3, 3, 50, 50)).toBe(true);
  expect(cut(8, 8, 50, 50)).toBe(false);
  expect(cut(0, 0, 200, 100, [20, 20, 20, 20])).toBe(false);
  expect(cut(0, 0, 200, 100, [20, 20, 20, 8])).toBe(true);
  expect(cut(-2, 30, 50, 40)).toBe(false);
  expect(cut(-3, 30, 50, 40)).toBe(true);
  expect(cut(300, 0, 10, 10)).toBe(true);
});
