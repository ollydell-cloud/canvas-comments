import { describe, expect, it } from "vitest";
import { imageFileName, imageScale } from "./frameImage.js";

describe("a frame's picture", () => {
  it("is twice the frame's size, or as large as browsers can make", () => {
    expect(imageScale(800, 600)).toBe(2);
    for (const [w, h] of [
      [5000, 4000],
      [20_000, 100],
      [100_000, 100_000],
    ] as const) {
      const s = imageScale(w, h);
      expect(s).toBeLessThan(2);
      expect(w * s * h * s).toBeLessThanOrEqual(4096 * 4096 * 1.0001);
      expect(Math.max(w, h) * s).toBeLessThanOrEqual(8192.001);
    }
  });
  it("is named after the frame", () => {
    expect(imageFileName("Hero")).toBe("Hero.png");
    expect(imageFileName("  Förstasida: på/svenska?  ")).toBe("Förstasida på svenska.png");
    expect(imageFileName("價格 v1.2")).toBe("價格 v1.2.png");
    expect(imageFileName("../../etc")).toBe("etc.png");
    for (const name of ["", " ", "???", "..."]) expect(imageFileName(name)).toBe("Frame.png");
    expect(imageFileName("a".repeat(300))).toHaveLength(84);
  });
});
