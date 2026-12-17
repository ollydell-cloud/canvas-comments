import { describe, expect, it } from "vitest";
import { SWIPE_MIN, swipeDirection } from "./swipe.js";

describe("swipeDirection", () => {
  it("reads a long sideways movement as a swipe", () => {
    expect(swipeDirection(-80, 10)).toBe(-1);
    expect(swipeDirection(80, -10)).toBe(1);
  });

  it("ignores short movements and scrolls", () => {
    expect(swipeDirection(SWIPE_MIN - 1, 0)).toBe(0);
    expect(swipeDirection(-60, 50)).toBe(0);
    expect(swipeDirection(5, 200)).toBe(0);
  });
});
