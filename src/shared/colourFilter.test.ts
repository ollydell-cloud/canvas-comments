import { describe, expect, it } from "vitest";
import { filterPixels, readFilter } from "./colourFilter.js";

/** A colour after a filter. */
const after = (css: string, ...from: [number, number, number, number]) => {
  const pixels = new Uint8ClampedArray(from);
  filterPixels(pixels, readFilter(css));
  return [...pixels];
};
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${a} and ${b}`).toBeLessThanOrEqual(1));

describe("colour filters", () => {
  it("make a logo white, whatever its colour, and leave what's see-through so", () => {
    expect(after("brightness(0) invert(1)", 20, 200, 90, 255)).toEqual([255, 255, 255, 255]);
    expect(after("brightness(0) invert(1)", 20, 200, 90, 128)).toEqual([255, 255, 255, 128]);
    expect(after("brightness(0) invert(1)", 0, 0, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  // What Chrome paints for the same filters.
  it.each([
    ["grayscale(1)", [54, 54, 54, 255]],
    ["grayscale(50%)", [155, 27, 27, 255]],
    ["invert(0.25)", [191, 64, 64, 255]],
    ["contrast(0.5)", [191, 64, 64, 255]],
    ["sepia(1)", [100, 89, 69, 255]],
    ["hue-rotate(120deg)", [0, 113, 0, 255]],
    ["opacity(0.5)", [255, 0, 0, 128]],
    ["saturate(0)", [54, 54, 54, 255]],
  ])("%s", (css, to) => near(after(css, 255, 0, 0, 255), to));

  it("go one after the other", () => {
    expect(after("invert(1) brightness(0)", 9, 9, 9, 255)).toEqual([0, 0, 0, 255]);
    expect(after("brightness(0) invert(1)", 9, 9, 9, 255)).toEqual([255, 255, 255, 255]);
  });

  it("are left out when they change no colours", () => {
    for (const css of ["none", "", "blur(4px)", "drop-shadow(rgba(0, 0, 0, 0.5) 0px 2px 4px)", "url(#wave)", "invert(0)", "brightness(1)", "opacity(1)"])
      expect(readFilter(css), css).toEqual([]);
    expect(readFilter("blur(2px) invert(1)")).toHaveLength(1);
  });
});
