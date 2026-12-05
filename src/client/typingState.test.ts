import { describe, expect, it } from "vitest";
import { othersTyping } from "./typingState.js";

describe("othersTyping", () => {
  it("leaves out my own name, and threads only I am typing in", () => {
    expect(othersTyping({}, { a: ["Ann", "Me"], b: ["Me"] }, "Me")).toEqual({ a: ["Ann"] });
  });

  it("returns the previous state when only my own typing changed", () => {
    const prev = othersTyping({}, { a: ["Ann"] }, "Me");
    expect(othersTyping(prev, { a: ["Ann"], b: ["Me"] }, "Me")).toBe(prev);
    expect(othersTyping(prev, { a: ["Ann", "Me"] }, "Me")).toBe(prev);
    const empty = othersTyping({}, {}, "Me");
    expect(othersTyping(empty, { b: ["Me"] }, "Me")).toBe(empty);
  });

  it("keeps the arrays of threads that didn't change", () => {
    const prev = othersTyping({}, { a: ["Ann"], b: ["Bo"] }, "Me");
    const next = othersTyping(prev, { a: ["Ann"], b: ["Bo", "Cy"] }, "Me");
    expect(next).not.toBe(prev);
    expect(next.a).toBe(prev.a);
    expect(next.b).toEqual(["Bo", "Cy"]);
  });

  it("notices someone stopping", () => {
    const prev = othersTyping({}, { a: ["Ann"] }, "Me");
    expect(othersTyping(prev, {}, "Me")).toEqual({});
  });
});
