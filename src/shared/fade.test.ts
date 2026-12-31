import { describe, expect, it } from "vitest";
import type { Shape } from "./protocol.js";
import { between, canFade, fadeCss, fadeLine, fades, fadeStops, FILL_DEFAULTS, readFade, turnedRound, wayThrough } from "./fade.js";

const shape = (more: Partial<Shape>) => ({ type: "rect", closed: false, fill: "#ff0000", ...FILL_DEFAULTS, ...more }) as Shape;

describe("what fades", () => {
  it("is anything with a fill, a colour to fade to and an inside", () => {
    const fade = "#0000ff";
    for (const type of ["rect", "ellipse", "text", "frame"] as const) expect(fades(shape({ type, fade }))).toBe(true);
    expect([
      fades(shape({})),
      fades(shape({ fade, fill: null })),
      fades(shape({ type: "line", fade })),
      canFade(shape({ type: "path" })),
      canFade(shape({ type: "path", closed: true })),
    ]).toEqual([false, false, false, false, true]);
  });
});

describe("a fade's way over a box", () => {
  it("goes as far as CSS has it: to the corners", () => {
    expect(fadeLine(200, 100, { angle: 180, from: 0, to: 100 })).toEqual({ x1: 100, y1: 0, x2: 100, y2: 100 });
    expect(fadeLine(200, 100, { angle: 90, from: 25, to: 50 })).toEqual({ x1: 50, y1: 50, x2: 100, y2: 50 });
    // At 45° on a square, from corner to corner; beyond that on a wider box.
    expect(fadeLine(100, 100, { angle: 45, from: 0, to: 100 })).toEqual({ x1: 0, y1: 100, x2: 100, y2: 0 });
    expect(fadeLine(200, 100, { angle: 45, from: 0, to: 100 })).toEqual({ x1: 25, y1: 125, x2: 175, y2: -25 });
  });
  it("is found again from where it starts and ends", () => {
    for (const angle of [0, 30, 90, 137, 180, 270, 359]) {
      const { x1, y1, x2, y2 } = fadeLine(320, 90, { angle, from: -20, to: 130 });
      const way = wayThrough(320, 90, x1, y1, x2, y2);
      expect(way.angle).toBeCloseTo(angle, 0);
      expect([way.from, way.to].map(Math.round)).toEqual([-20, 130]);
    }
  });
  it("is the same from its other end", () => {
    expect(turnedRound({ angle: 200, from: 10, to: 70 })).toEqual({ angle: 20, from: 30, to: 90 });
  });
});

describe("mixing", () => {
  it("counts the less solid colour for less, as CSS does", () => {
    expect(between("#ff0000", "#0000ff", 1, 1, 0.5)).toEqual({ colour: "#800080", solid: 1 });
    expect(between("#ff0000", "#0000ff", 1, 0, 0.5)).toEqual({ colour: "#ff0000", solid: 0.5 });
  });
  it("needs more stops in SVG only when both the colour and how solid it is change", () => {
    expect(fadeStops("#ff0000", "#0000ff", 0.5, 0.5)).toHaveLength(2);
    expect(fadeStops("#ff0000", "#ff0000", 1, 0)).toHaveLength(2);
    expect(fadeStops("var(--a)", "#0000ff", 1, 0)).toHaveLength(2);
    const stops = fadeStops("#ff0000", "#0000ff", 1, 0);
    expect(stops).toHaveLength(9);
    expect(stops.every((s) => s.colour === "#ff0000")).toBe(true);
  });
});

describe("readFade", () => {
  const css = (inner: string, w = 200, h = 100) => readFade(`linear-gradient(${inner})`, w, h);
  it("is the other way from fadeCss", () => {
    const way = { angle: 33.3, from: -10, to: 85.5 };
    expect(readFade(fadeCss("rgb(1, 2, 3)", "rgba(4, 5, 6, 0.5)", way), 10, 10)).toEqual({ ...way, colours: ["rgb(1, 2, 3)", "rgba(4, 5, 6, 0.5)"] });
  });
  it("reads sides, corners, lengths and what's left out", () => {
    expect(css("red, blue")).toEqual({ angle: 180, from: 0, to: 100, colours: ["red", "blue"] });
    expect(css("to left, red 20px, blue")).toMatchObject({ angle: 270, from: 10, to: 100 });
    expect(css("-90deg, red, blue 50%")).toMatchObject({ angle: 270, to: 50 });
    expect(css("to top right, red, blue", 100, 100)).toMatchObject({ angle: 45 });
    expect(css("to bottom left, red, blue", 100, 100)).toMatchObject({ angle: 225 });
    // Its middle goes through the two other corners.
    const { angle } = css("to top right, red, blue")!;
    expect(Math.tan((angle * Math.PI) / 180)).toBeCloseTo(100 / 200, 2);
    expect(css("red 80%, blue 20%")).toMatchObject({ from: 80, to: 80 }); // as CSS has it
  });
  it("is null for what one straight fade can't be", () => {
    for (const bad of ["red", "red, green, blue", "red 0% 50%, blue", "0.5turn, red, blue", "red, 30%, blue"]) expect(css(bad), bad).toBeNull();
    for (const bad of [
      "none",
      "radial-gradient(red, blue)",
      "repeating-linear-gradient(red, blue)",
      "linear-gradient(red, blue), linear-gradient(red, blue)",
      'url("a.png")',
    ])
      expect(readFade(bad, 10, 10), bad).toBeNull();
  });
});
