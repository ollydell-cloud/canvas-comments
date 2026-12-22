import { describe, expect, it } from "vitest";
import {
  GRID_SIDE,
  PRECIPITATION_FIELD,
  PRESSURE_FIELD,
  SET_VARIABLES,
  WEATHER_LEVELS,
  WEATHER_SETS,
  type WeatherGrid,
  gridBounds,
  gridPoints,
  reachKm,
  sampleField,
  sampleWind,
  sampleWindAt,
  simulatedWeather,
  standardTemperature,
  cloudField,
  temperatureField,
  windShear,
  windDirectionField,
  windSpeedField,
  windVector,
} from "./weather.js";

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

describe("reachKm", () => {
  it("reaches beyond the area, rounded up to 10 km, within its limits", () => {
    expect(reachKm(111.12)).toBe(140);
    expect(reachKm(10)).toBe(50);
    expect(reachKm(9_000)).toBe(2_500);
  });
});

describe("windShear", () => {
  // Calm at every level but FL340, where a 50 kt westerly blows.
  const fields: Record<string, number[]> = {};
  for (const { hPa } of WEATHER_LEVELS) {
    fields[windSpeedField(hPa)] = Array(4).fill(hPa === 250 ? 50 * 1.852 : 0);
    fields[windDirectionField(hPa)] = Array(4).fill(270);
  }
  const grid = { north: 1, south: 0, west: 0, east: 1, set: "winds" as const, side: 2, time: "", fields };
  it("is the change in wind to the nearer level above or below, whichever is more, in kt per 1,000 ft", () => {
    // 50 kt over the 1,199 m (3,934 ft) down to FL300, more than over the 1,421 m up to FL390.
    expect(windShear(grid, 250, { lat: 0.5, lon: 0.5 })).toBeCloseTo(50 / (1_199 / 0.3048 / 1000), 5);
    // FL100 has only FL180 to compare with, which is as calm.
    expect(windShear(grid, 700, { lat: 0.5, lon: 0.5 })).toBe(0);
  });
  it("is null outside the grid, or at a level it doesn't have", () => {
    expect(windShear(grid, 250, { lat: 2, lon: 0.5 })).toBeNull();
    expect(windShear(grid, 850, { lat: 0.5, lon: 0.5 })).toBeNull();
  });
});

describe("gridPoints", () => {
  it("goes row by row from the north-west corner", () => {
    const bounds = gridBounds(50, 10, 222.4);
    const points = gridPoints(bounds, 3);
    expect(points).toHaveLength(9);
    expect(points[0]).toEqual({ lat: bounds.north, lon: bounds.west });
    expect(points[8]).toEqual({ lat: bounds.south, lon: bounds.east });
    expect(points[4]!.lat).toBeCloseTo(50);
    expect(points[4]!.lon).toBeCloseTo(10);
    expect(bounds.north - bounds.south).toBeCloseTo(4);
  });
});

describe("SET_VARIABLES", () => {
  it("asks for at most ten variables a set, so each point is one Open-Meteo call", () => {
    for (const set of WEATHER_SETS) expect(SET_VARIABLES[set].length).toBeLessThanOrEqual(10);
  });
});

describe("sampling", () => {
  const grid: WeatherGrid = {
    north: 1,
    south: 0,
    west: 0,
    east: 1,
    set: "winds",
    side: 2,
    time: "2026-12-18T15:00Z",
    fields: { wind_speed_250hPa: [100, 100, 100, 100], wind_direction_250hPa: [270, 90, 270, 90], temperature_250hPa: [-60, -40, -60, -40] },
  };
  it("blends a wind's east and north parts, so opposite winds meet in a calm", () => {
    expect(sampleWind(grid, 250, { lat: 0.5, lon: 0.5 })!.east).toBeCloseTo(0);
    expect(sampleWind(grid, 250, { lat: 0.5, lon: 0 })!.east).toBeCloseTo(100);
  });
  it("blends a value between the points", () => {
    expect(sampleField(grid, temperatureField(250), { lat: 0.5, lon: 0.5 })).toBeCloseTo(-50);
    expect(sampleField(grid, temperatureField(250), { lat: 0.2, lon: 1 })).toBeCloseTo(-40);
  });
  it("is null outside the grid, or for a field it doesn't have", () => {
    expect(sampleWind(grid, 250, { lat: 2, lon: 0.5 })).toBeNull();
    expect(sampleField(grid, PRESSURE_FIELD, { lat: 0.5, lon: 0.5 })).toBeNull();
    expect(sampleWind(grid, 700, { lat: 0.5, lon: 0.5 })).toBeNull();
  });
});

describe("standardTemperature", () => {
  it("is 15 °C at sea level, 6.5 less a kilometre, and −56.5 above 11 km", () => {
    expect(standardTemperature(0)).toBe(15);
    expect(standardTemperature(10_000)).toBeCloseTo(-50);
    expect(standardTemperature(12_000)).toBe(-56.5);
  });
});

describe("simulatedWeather", () => {
  const at = (set: (typeof WEATHER_SETS)[number]) => simulatedWeather(set, 50, 0, 1750, "2026-12-18T15:00Z");
  it("is the same every time, with every set's fields, a value a point", () => {
    for (const set of WEATHER_SETS) {
      const grid = at(set);
      expect(grid).toEqual(at(set));
      expect(Object.keys(grid.fields).sort()).toEqual([...SET_VARIABLES[set]].sort());
      for (const values of Object.values(grid.fields)) expect(values).toHaveLength(GRID_SIDE ** 2);
      expect(grid).toMatchObject({ set, simulated: true });
    }
  });
  it("has a jet stream at cruise, weaker winds lower down", () => {
    const winds = at("winds").fields;
    expect(Math.max(...winds[windSpeedField(250)]!)).toBeGreaterThan(180);
    expect(Math.max(...winds[windSpeedField(700)]!)).toBeLessThan(Math.max(...winds[windSpeedField(250)]!));
  });
  it("has warmer and colder air than usual at each level", () => {
    const temperature = at("air").fields;
    for (const { hPa, altitudeM } of WEATHER_LEVELS) {
      const values = temperature[temperatureField(hPa)]!;
      expect(Math.min(...values)).toBeLessThan(standardTemperature(altitudeM) - 4);
      expect(Math.max(...values)).toBeGreaterThan(standardTemperature(altitudeM) + 4);
    }
  });
  it("has moderate shear just above the jet's core, and smooth air away from it", () => {
    const winds = at("winds");
    const shear = gridPoints(winds).map((p) => windShear(winds, 250, p)!);
    expect(Math.max(...shear)).toBeGreaterThan(6);
    expect(Math.min(...shear)).toBeLessThan(4);
  });
  it("has thick cloud somewhere, clear sky elsewhere, at each level", () => {
    const air = at("air").fields;
    for (const { hPa } of WEATHER_LEVELS) {
      const values = air[cloudField(hPa)]!;
      expect(Math.max(...values)).toBeGreaterThan(50);
      expect(values.filter((v) => v < 10).length).toBeGreaterThan(5);
      expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...values)).toBeLessThanOrEqual(100);
    }
  });
  it("has a low and a high, and rain somewhere but not everywhere", () => {
    const surface = at("surface").fields;
    expect(Math.min(...surface[PRESSURE_FIELD]!)).toBeLessThan(995);
    expect(Math.max(...surface[PRESSURE_FIELD]!)).toBeGreaterThan(1025);
    expect(Math.max(...surface[PRECIPITATION_FIELD]!)).toBeGreaterThan(2);
    expect(surface[PRECIPITATION_FIELD]!.filter((v) => v === 0).length).toBeGreaterThan(10);
  });
});

describe("sampleWindAt", () => {
  const p = { lat: 50, lon: 0 };
  // Each level its own wind: a westerly of its flight level in km/h, the lowest a southerly instead.
  const grid: WeatherGrid = {
    ...gridBounds(50, 0, 100),
    set: "winds",
    side: 2,
    time: "2026-12-18T15:00Z",
    fields: Object.fromEntries(
      WEATHER_LEVELS.flatMap(({ hPa, flightLevel }, i) => [
        [windSpeedField(hPa), Array(4).fill(flightLevel)],
        [windDirectionField(hPa), Array(4).fill(i === 0 ? 180 : 270)],
      ]),
    ),
  };

  it("is a level's own wind at its height, and beyond the lowest and highest", () => {
    for (const { hPa, altitudeM } of WEATHER_LEVELS) {
      const at = sampleWindAt(grid, altitudeM, p)!;
      const level = sampleWind(grid, hPa, p)!;
      expect(at.east).toBeCloseTo(level.east);
      expect(at.north).toBeCloseTo(level.north);
    }
    expect(sampleWindAt(grid, 0, p)).toEqual(sampleWind(grid, 700, p));
    expect(sampleWindAt(grid, 20_000, p)).toEqual(sampleWind(grid, 200, p));
  });
  it("turns from one level's to the next's in between", () => {
    const [low, high] = [WEATHER_LEVELS[0]!, WEATHER_LEVELS[1]!];
    const at = sampleWindAt(grid, (low.altitudeM + high.altitudeM) / 2, p)!;
    expect(at.east).toBeCloseTo(90);
    expect(at.north).toBeCloseTo(50);
  });
  it("is null outside the grid", () => {
    expect(sampleWindAt(grid, 7_000, { lat: 60, lon: 0 })).toBeNull();
  });
});
