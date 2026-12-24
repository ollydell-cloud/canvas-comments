import { describe, expect, it } from "vitest";
import { frameFileName, imageScale } from "./frameImage.js";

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
    expect(frameFileName("Hero", "png")).toBe("Hero.png");
    expect(frameFileName("  Förstasida: på/svenska?  ", "png")).toBe("Förstasida på svenska.png");
    expect(frameFileName("價格 v1.2", "png")).toBe("價格 v1.2.png");
    expect(frameFileName("../../etc", "png")).toBe("etc.png");
    for (const name of ["", " ", "???", "..."]) expect(frameFileName(name, "png")).toBe("Frame.png");
    expect(frameFileName("Hero", "html")).toBe("Hero.html");
    expect(frameFileName("a".repeat(300), "png")).toHaveLength(84);
  });
});
