import { describe, expect, it } from "vitest";
import { formatAltitude, formatDistance, formatSpeed, nextUnit, shownUnit, speedIn, speedOfSound } from "./speedUnits.js";

describe("speed units", () => {
  it("converts km/h to whole mph and knots", () => {
    expect(formatSpeed(603.4, "kmh")).toBe("603");
    expect(formatSpeed(603, "mph")).toBe("375");
    expect(formatSpeed(603, "kn")).toBe("326");
  });

  it("gives Mach from the speed of sound at the altitude", () => {
    expect(speedOfSound(0)).toBeCloseTo(1225, 0);
    expect(speedOfSound(11_000)).toBeCloseTo(1062, 0);
    expect(speedOfSound(12_500)).toBe(speedOfSound(11_000));
    expect(formatSpeed(903, "mach", 11_000)).toBe("0.85");
    expect(formatSpeed(1225, "mach", null)).toBe("1.00");
  });

  it("steps through the units, Mach only for aircraft", () => {
    expect(nextUnit("kmh", true)).toBe("mph");
    expect(nextUnit("kn", true)).toBe("mach");
    expect(nextUnit("mach", true)).toBe("kmh");
    expect(nextUnit("kn", false)).toBe("kmh");
    expect(shownUnit("mach", false)).toBe("kmh");
    expect(shownUnit("mach", true)).toBe("mach");
  });

  it("shows distances and altitudes in metric or imperial units", () => {
    expect(formatDistance(2510.4, "metric")).toBe("2,510 km");
    expect(formatDistance(2510, "imperial")).toBe("1,560 mi");
    expect(formatDistance(2514, "metric", 10)).toBe("2,510 km");
    expect(formatAltitude(11_003, "imperial")).toBe("36,100 ft");
    expect(formatAltitude(11_003, "metric")).toBe("11,000 m");
    expect(formatAltitude(-20, "metric")).toBe("0 m");
    expect(speedIn(160.9344, "imperial")).toBeCloseTo(100);
    expect(speedIn(100, "metric")).toBe(100);
  });
});
