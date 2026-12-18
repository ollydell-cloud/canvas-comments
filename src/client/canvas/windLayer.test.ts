import { describe, expect, it } from "vitest";
import { WIND_LEVELS } from "../../shared/winds.js";
import { WIND_ALPHA, WIND_EDGE, WIND_STREAKS, WindStreaks, windColor, windEdge } from "./windLayer.js";

/** A grid with a 100 km/h westerly everywhere, at every level. */
const bounds = { north: 52, south: 48, west: -2, east: 4 };
const grid = {
  ...bounds,
  side: 2,
  time: "2026-12-18T15:00Z",
  levels: WIND_LEVELS.map(({ hPa }) => ({ hPa, speed: [100, 100, 100, 100], direction: [270, 270, 270, 270] })),
};
const area = { lat: 50, lon: 1, radiusKm: 100 };

/** The same numbers every run. */
function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

describe("windColor", () => {
  it("goes from the lightest blue, faint, for calm to the darkest, strongest, at the top speed and beyond", () => {
    expect(windColor(0, false)).toEqual({ r: 0xcc, g: 0xe3, b: 0xfd, a: WIND_ALPHA.calm });
    expect(windColor(500, false)).toEqual({ r: 0x0e, g: 0x3d, b: 0x7e, a: WIND_ALPHA.top });
  });
  it("runs the other way in the dark theme", () => {
    expect(windColor(0, true)).toMatchObject({ r: 0x0e, g: 0x3d, b: 0x7e });
    expect(windColor(200, true)).toMatchObject({ r: 0xcc, g: 0xe3, b: 0xfd });
  });
});

describe("windEdge", () => {
  it("shows all of it inside the circle's edge, fading out across it", () => {
    expect(windEdge(50, 100)).toBe(1);
    expect(windEdge(100 * WIND_EDGE.in, 100)).toBeCloseTo(1);
    expect(windEdge(95, 100)).toBeCloseTo(0.5);
    expect(windEdge(100 * WIND_EDGE.out, 100)).toBe(0);
    expect(windEdge(500, 100)).toBe(0);
  });
});

describe("WindStreaks", () => {
  const level = grid.levels.find((l) => l.hPa === 250)!;
  it("starts every streak inside the area", () => {
    const streaks = new WindStreaks(grid, level, area, seeded());
    for (let i = 0; i < WIND_STREAKS; i++) expect(Math.hypot(streaks.x[i]!, streaks.z[i]!)).toBeLessThanOrEqual(area.radiusKm);
  });
  it("blows them east with a westerly, a 100 km/h wind 5% of the radius a second", () => {
    const streaks = new WindStreaks(grid, level, area, seeded());
    streaks.step(0.05);
    for (let i = 0; i < WIND_STREAKS; i++) {
      expect(streaks.vx[i]).toBeCloseTo(0.05 * area.radiusKm);
      expect(streaks.vz[i]).toBeCloseTo(0);
    }
  });
  it("fades each in and out over its life, never past its brightest", () => {
    const streaks = new WindStreaks(grid, level, area, seeded());
    for (let n = 0; n < 50; n++) {
      streaks.step(0.1);
      for (let i = 0; i < WIND_STREAKS; i++) {
        expect(streaks.alpha[i]).toBeGreaterThanOrEqual(0);
        expect(streaks.alpha[i]).toBeLessThanOrEqual(0.85 + 1e-6);
      }
    }
  });
});
