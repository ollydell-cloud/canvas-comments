import { describe, expect, it } from "vitest";
import { skyLook } from "./sky.js";

const brightness = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;

describe("skyLook", () => {
  it("is a bright blue day with no stars when the sun is high", () => {
    const look = skyLook(45);
    expect(look.day).toBe(1);
    expect(look.stars).toBe(0);
    expect(look.zenith[2]).toBeGreaterThan(look.zenith[0]);
  });

  it("is a dark, starry night when the sun is far below the horizon", () => {
    const look = skyLook(-40);
    expect(look.day).toBe(0);
    expect(look.stars).toBe(1);
    expect(brightness(look.zenith)).toBeLessThan(0.15);
  });

  it("warms the horizon at sunset", () => {
    const look = skyLook(0);
    expect(look.horizon[0]).toBeGreaterThan(look.horizon[2]);
    expect(look.stars).toBe(0);
  });

  it("darkens steadily as the sun goes down", () => {
    let last = Infinity;
    for (let el = 30; el >= -20; el -= 2) {
      const b = brightness(skyLook(el).zenith);
      expect(b).toBeLessThanOrEqual(last + 1e-9);
      last = b;
    }
  });

  it("deepens the day's sky in the dark theme, but not the night's", () => {
    expect(brightness(skyLook(40, true).zenith)).toBeLessThan(brightness(skyLook(40).zenith));
    expect(skyLook(-30, true).zenith).toEqual(skyLook(-30).zenith);
  });
});
