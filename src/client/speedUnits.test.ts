import { describe, expect, it } from "vitest";
import { formatSpeed, nextUnit, shownUnit, speedOfSound } from "./speedUnits.js";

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
});
