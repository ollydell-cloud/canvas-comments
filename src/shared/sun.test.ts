import { describe, expect, it } from "vitest";
import { sunPosition, sunVector } from "./sun.js";

const BERLIN = { lat: 52.52, lon: 13.4 };

describe("sunPosition", () => {
  it("is low in the south at noon in Berlin on the winter solstice", () => {
    // Solar noon in Berlin is about 11:06 UTC in late December.
    const sun = sunPosition(new Date("2026-12-21T11:06:00Z"), BERLIN.lat, BERLIN.lon);
    expect(sun.azimuth).toBeGreaterThan(178);
    expect(sun.azimuth).toBeLessThan(182);
    // 90 − 52.5 − 23.4
    expect(sun.elevation).toBeCloseTo(14.0, 0);
  });

  it("is high at noon in Berlin on the summer solstice", () => {
    const sun = sunPosition(new Date("2026-06-21T11:08:00Z"), BERLIN.lat, BERLIN.lon);
    expect(sun.elevation).toBeCloseTo(60.9, 0);
  });

  it("rises in the south-east and sets in the south-west in winter", () => {
    // Sunrise in Berlin on 21 December is about 07:15 UTC; sunset about 14:54 UTC.
    const rise = sunPosition(new Date("2026-12-21T07:15:00Z"), BERLIN.lat, BERLIN.lon);
    const set = sunPosition(new Date("2026-12-21T14:54:00Z"), BERLIN.lat, BERLIN.lon);
    expect(Math.abs(rise.elevation)).toBeLessThan(1.5);
    expect(Math.abs(set.elevation)).toBeLessThan(1.5);
    expect(rise.azimuth).toBeGreaterThan(120);
    expect(rise.azimuth).toBeLessThan(135);
    expect(set.azimuth).toBeGreaterThan(225);
    expect(set.azimuth).toBeLessThan(240);
  });

  it("is well below the horizon at midnight", () => {
    const sun = sunPosition(new Date("2026-12-21T23:06:00Z"), BERLIN.lat, BERLIN.lon);
    expect(sun.elevation).toBeLessThan(-55);
    // Due north: just either side of 0°.
    expect(Math.min(sun.azimuth, 360 - sun.azimuth)).toBeLessThan(5);
  });

  it("is overhead near the equator at an equinox noon", () => {
    const sun = sunPosition(new Date("2026-03-20T12:00:00Z"), 0, 0);
    expect(sun.elevation).toBeGreaterThan(88);
  });
});

describe("sunVector", () => {
  it("points south and up for a sun in the south", () => {
    const v = sunVector({ azimuth: 180, elevation: 30 });
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(0.5);
    expect(v.z).toBeGreaterThan(0.8);
  });

  it("points east for a sun rising in the east", () => {
    const v = sunVector({ azimuth: 90, elevation: 0 });
    expect(v.x).toBeCloseTo(1);
    expect(v.y).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(0);
  });
});
