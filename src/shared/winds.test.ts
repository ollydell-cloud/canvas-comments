import { describe, expect, it } from "vitest";
import { WIND_GRID_SIDE, WIND_LEVELS, sampleWind, simulatedWinds, windBounds, windGridPoints, windReachKm, windVector } from "./winds.js";

describe("windVector", () => {
  it("turns a westerly into a wind blowing east", () => {
    const v = windVector(100, 270);
    expect(v.east).toBeCloseTo(100);
    expect(v.north).toBeCloseTo(0);
  });
  it("turns a northerly into a wind blowing south", () => {
    const v = windVector(50, 0);
    expect(v.east).toBeCloseTo(0);
    expect(v.north).toBeCloseTo(-50);
  });
});

describe("windReachKm", () => {
  it("reaches beyond the scene, rounded up to 10 km, within its limits", () => {
    expect(windReachKm(111.12)).toBe(140);
    expect(windReachKm(10)).toBe(50);
    expect(windReachKm(9_000)).toBe(2_500);
  });
});

describe("windGridPoints", () => {
  it("goes row by row from the north-west corner", () => {
    const bounds = windBounds(50, 10, 222.4);
    const points = windGridPoints(bounds, 3);
    expect(points).toHaveLength(9);
    expect(points[0]).toEqual({ lat: bounds.north, lon: bounds.west });
    expect(points[8]).toEqual({ lat: bounds.south, lon: bounds.east });
    expect(points[4]!.lat).toBeCloseTo(50);
    expect(points[4]!.lon).toBeCloseTo(10);
    expect(bounds.north - bounds.south).toBeCloseTo(4);
  });
});

describe("sampleWind", () => {
  const bounds = { north: 1, south: 0, west: 0, east: 1 };
  const grid = { ...bounds, side: 2, time: "2026-12-18T15:00Z", levels: [{ hPa: 250, speed: [100, 100, 100, 100], direction: [270, 90, 270, 90] }] };
  it("blends the east and north parts, so opposite winds meet in a calm", () => {
    const middle = sampleWind(grid, grid.levels[0]!, { lat: 0.5, lon: 0.5 })!;
    expect(middle.east).toBeCloseTo(0);
    const west = sampleWind(grid, grid.levels[0]!, { lat: 0.5, lon: 0 })!;
    expect(west.east).toBeCloseTo(100);
  });
  it("is null outside the grid", () => {
    expect(sampleWind(grid, grid.levels[0]!, { lat: 2, lon: 0.5 })).toBeNull();
  });
});

describe("simulatedWinds", () => {
  it("is the same every time, every level, with a jet stream at cruise", () => {
    const a = simulatedWinds(50, 5, 1000, "2026-12-18T15:00Z");
    expect(a).toEqual(simulatedWinds(50, 5, 1000, "2026-12-18T15:00Z"));
    expect(a.levels.map((l) => l.hPa)).toEqual(WIND_LEVELS.map((l) => l.hPa));
    for (const level of a.levels) expect(level.speed).toHaveLength(WIND_GRID_SIDE ** 2);
    const cruise = a.levels.find((l) => l.hPa === 250)!;
    const low = a.levels.find((l) => l.hPa === 700)!;
    expect(Math.max(...cruise.speed)).toBeGreaterThan(180);
    expect(Math.max(...low.speed)).toBeLessThan(Math.max(...cruise.speed));
    expect(a.simulated).toBe(true);
  });
});
