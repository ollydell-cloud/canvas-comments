import { describe, expect, it } from "vitest";
import { duration } from "./time.js";

describe("duration", () => {
  it("counts minutes under an hour, then hours and minutes to the nearest 5", () => {
    expect(duration(0)).toBe("1 min");
    expect(duration(45)).toBe("45 min");
    expect(duration(60)).toBe("1 h");
    expect(duration(83)).toBe("1 h 25 min");
    expect(duration(718)).toBe("12 h");
  });
});
