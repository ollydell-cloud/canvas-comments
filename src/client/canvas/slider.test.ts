import { describe, expect, it } from "vitest";
import { COMMIT_SHARE, FLICK_MIN, FLICK_SPEED, slideOutcome } from "./slider.js";

describe("slideOutcome", () => {
  const width = 200;

  it("goes to the next when dragged left far enough, the previous when right", () => {
    expect(slideOutcome(-width * COMMIT_SHARE, 0, width)).toBe(1);
    expect(slideOutcome(width * COMMIT_SHARE, 0, width)).toBe(-1);
  });

  it("goes back after a short, slow drag", () => {
    expect(slideOutcome(-width * COMMIT_SHARE + 1, 0, width)).toBe(0);
    expect(slideOutcome(30, 0.1, width)).toBe(0);
  });

  it("goes on a quick flick, however short", () => {
    expect(slideOutcome(-FLICK_MIN, -FLICK_SPEED, width)).toBe(1);
    expect(slideOutcome(FLICK_MIN, FLICK_SPEED, width)).toBe(-1);
  });

  it("ignores a flick too short, or back the other way", () => {
    expect(slideOutcome(-FLICK_MIN + 1, -2, width)).toBe(0);
    expect(slideOutcome(-30, 1, width)).toBe(0);
  });
});
