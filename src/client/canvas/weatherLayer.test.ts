import { describe, expect, it } from "vitest";
import { WEATHER_LEVELS, cloudField, temperatureField, type WeatherGrid, standardTemperature } from "../../shared/weather.js";
import {
  HAZE,
  MOTES,
  hazeColor,
  layerShareAt,
  layerValueAt,
  scatterMotes,
  EDGE,
  LAYERS,
  STREAKS,
  VOLUME_STREAKS,
  WindStreaks,
  contours,
  layerColor,
  layerEdge,
  layerKey,
  layerShare,
  layerValue,
} from "./weatherLayer.js";

/** A grid with a 100 km/h westerly everywhere, at every level. */
const grid: WeatherGrid = {
  north: 52,
  south: 48,
  west: -2,
  east: 4,
  set: "winds",
  side: 2,
  time: "2026-12-18T15:00Z",
  fields: Object.fromEntries(
    WEATHER_LEVELS.flatMap(({ hPa }) => [
      [`wind_speed_${hPa}hPa`, [100, 100, 100, 100]],
      [`wind_direction_${hPa}hPa`, [270, 270, 270, 270]],
    ]),
  ),
};
const area = { lat: 50, lon: 1, radiusKm: 100 };

/** The same numbers every run. */
function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

describe("LAYERS", () => {
  it("has winds, turbulence, temperature and clouds at a level, precipitation and pressure at the surface", () => {
    expect(LAYERS.map((l) => [l.id, l.set, l.byLevel])).toEqual([
      ["winds", "winds", true],
      ["turbulence", "winds", true],
      ["temperature", "air", true],
      ["clouds", "air", true],
      ["precipitation", "surface", false],
      ["pressure", "surface", false],
    ]);
  });
});

describe("layerColor", () => {
  it("goes from the lightest, faint, for calm to the darkest, strongest, for the top speed and beyond", () => {
    expect(layerColor("winds", 0, 250, false)).toEqual({ r: 0xcc, g: 0xe3, b: 0xfd, a: 0.08 });
    expect(layerColor("winds", 500, 250, false)).toEqual({ r: 0x0e, g: 0x3d, b: 0x7e, a: 0.5 });
    expect(layerColor("winds", 0, 250, true)).toMatchObject({ r: 0x0e, g: 0x3d, b: 0x7e });
  });
  it("draws nothing where it's dry", () => {
    expect(layerColor("precipitation", 0, 0, false)).toBeNull();
    expect(layerColor("precipitation", 0.05, 0, false)).toBeNull();
    expect(layerColor("precipitation", 0.1, 0, false)).toMatchObject({ a: 0.3 });
    expect(layerColor("precipitation", 50, 0, false)).toMatchObject({ a: 0.5 });
  });
  it("is a faint grey for a temperature usual at its level, blue colder, red warmer", () => {
    const usual = standardTemperature(10_363);
    expect(layerColor("temperature", usual, 250, false)).toEqual({ r: 0xef, g: 0xef, b: 0xef, a: 0.08 });
    expect(layerColor("temperature", usual - 40, 250, false)).toMatchObject({ r: 0x17, g: 0x57, b: 0xac, a: 0.5 });
    expect(layerColor("temperature", usual + 40, 250, false)).toMatchObject({ r: 0xc4, g: 0x2e, b: 0x2f, a: 0.5 });
  });
  it("draws nothing for smooth air, the darkest orange for severe turbulence and beyond", () => {
    expect(layerColor("turbulence", 3.9, 250, false)).toBeNull();
    expect(layerColor("turbulence", 4, 250, false)).toMatchObject({ r: 0xf9, a: 0.15 });
    expect(layerColor("turbulence", 20, 250, false)).toEqual({ r: 0x74, g: 0x31, b: 0x08, a: 0.55 });
  });
  it("draws nothing for clear sky, the darkest grey, strongest, for overcast", () => {
    expect(layerColor("clouds", 5, 250, false)).toBeNull();
    expect(layerColor("clouds", 10, 250, false)).toMatchObject({ r: 0xc4, a: 0.2 });
    expect(layerColor("clouds", 100, 250, false)).toEqual({ r: 0x3d, g: 0x3d, b: 0x3d, a: 0.6 });
    expect(layerColor("clouds", 100, 250, true)).toMatchObject({ r: 0xe8 });
  });
  it("is grey at 1013 hPa, blue low, red high", () => {
    expect(layerShare("pressure", 1013, 0)).toBe(0.5);
    expect(layerShare("pressure", 970, 0)).toBe(0);
    expect(layerShare("pressure", 1050, 0)).toBe(1);
  });
});

describe("layerKey", () => {
  it("labels a temperature's colours round what's usual at the level", () => {
    expect(layerKey("temperature", 250).ticks.map((t) => t.label)).toEqual(["−72", "−52", "−32 °C"]);
  });
  it("labels turbulence light, moderate and severe", () => {
    expect(layerKey("turbulence", 250).ticks).toEqual([
      { at: 0, label: "Light" },
      { at: 0.4, label: "Moderate" },
      { at: 1, label: "Severe" },
    ]);
  });
  it("places precipitation's labels on its log scale", () => {
    const one = layerKey("precipitation", 0).ticks[1]!;
    expect(one.label).toBe("1");
    expect(one.at).toBeCloseTo(0.5);
  });
});

describe("layerValue", () => {
  it("is the wind's speed for winds", () => {
    expect(layerValue(grid, "winds", 250, { lat: 50, lon: 1 })).toBeCloseTo(100);
  });
  it("is null without the layer's field", () => {
    expect(layerValue(grid, "pressure", 0, { lat: 50, lon: 1 })).toBeNull();
  });
});

describe("layerEdge", () => {
  it("shows all of it inside the circle's edge, fading out across it", () => {
    expect(layerEdge(50, 100)).toBe(1);
    expect(layerEdge(100 * EDGE.in, 100)).toBeCloseTo(1);
    expect(layerEdge(95, 100)).toBeCloseTo(0.5);
    expect(layerEdge(100 * EDGE.out, 100)).toBe(0);
    expect(layerEdge(500, 100)).toBe(0);
  });
});

describe("contours", () => {
  it("draws a line where each step falls between the values, across the squares it passes", () => {
    // Rising from 1001 to 1011 west to east, the same down each column.
    const values = [1001, 1006, 1011, 1001, 1006, 1011];
    const segments = contours(values, 3, 2, 4);
    expect(segments.map((s) => s.level).sort()).toEqual([1004, 1008]);
    const at1004 = segments.find((s) => s.level === 1004)!;
    expect(at1004.x1).toBeCloseTo(0.6);
    expect(at1004.x2).toBeCloseTo(0.6);
    expect([at1004.y1, at1004.y2].sort()).toEqual([0, 1]);
  });
  it("leaves out squares with a missing value", () => {
    expect(contours([1000, 1012, Number.NaN, 1012], 2, 2, 4)).toEqual([]);
  });
});

describe("WindStreaks", () => {
  it("starts every streak inside the area", () => {
    const streaks = new WindStreaks(grid, 250, area, seeded());
    for (let i = 0; i < STREAKS; i++) expect(Math.hypot(streaks.x[i]!, streaks.z[i]!)).toBeLessThanOrEqual(area.radiusKm);
  });
  it("blows them east with a westerly, a 100 km/h wind 5% of the radius a second", () => {
    const streaks = new WindStreaks(grid, 250, area, seeded());
    streaks.step(0.05);
    for (let i = 0; i < STREAKS; i++) {
      expect(streaks.vx[i]).toBeCloseTo(0.05 * area.radiusKm);
      expect(streaks.vz[i]).toBeCloseTo(0);
    }
  });
  it("fades each in and out over its life, never past its brightest", () => {
    const streaks = new WindStreaks(grid, 250, area, seeded());
    for (let n = 0; n < 50; n++) {
      streaks.step(0.1);
      for (let i = 0; i < STREAKS; i++) {
        expect(streaks.alpha[i]).toBeGreaterThanOrEqual(0);
        expect(streaks.alpha[i]).toBeLessThanOrEqual(0.85 + 1e-6);
      }
    }
  });
  it("fills the air between the levels at every height, each streak at the wind there", () => {
    const streaks = new WindStreaks(grid, null, area, seeded());
    streaks.step(0.05);
    expect(streaks.count).toBe(VOLUME_STREAKS);
    const heights = [...streaks.altitude];
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(WEATHER_LEVELS[0]!.altitudeM);
    expect(Math.max(...heights)).toBeLessThanOrEqual(WEATHER_LEVELS.at(-1)!.altitudeM);
    // Spread out, not gathered at the levels.
    expect(new Set(heights.map((m) => Math.floor(m / 1000))).size).toBeGreaterThanOrEqual(9);
    for (const speed of streaks.speed) expect(speed).toBeCloseTo(100);
  });
  it("puts every streak at its level's height when at one", () => {
    const streaks = new WindStreaks(grid, 250, area, seeded());
    expect(streaks.count).toBe(STREAKS);
    for (const altitude of streaks.altitude) expect(altitude).toBeCloseTo(10_363);
  });
});

describe("a layer at every height", () => {
  // Cloud only at FL180, and air 10 °C warmer than usual at every level.
  const air: WeatherGrid = {
    ...grid,
    set: "air",
    fields: Object.fromEntries(
      WEATHER_LEVELS.flatMap(({ hPa, altitudeM }) => [
        [temperatureField(hPa), Array(4).fill(standardTemperature(altitudeM) + 10)],
        [cloudField(hPa), Array(4).fill(hPa === 500 ? 100 : 0)],
      ]),
    ),
  };
  const p = { lat: 50, lon: 1 };

  it("reads a value between the levels, and each level's own at its height", () => {
    const [low, high] = [WEATHER_LEVELS[0]!.altitudeM, WEATHER_LEVELS[1]!.altitudeM];
    expect(layerValueAt(air, "clouds", low, p)).toBeCloseTo(0);
    expect(layerValueAt(air, "clouds", high, p)).toBeCloseTo(100);
    expect(layerValueAt(air, "clouds", (low + high) / 2, p)).toBeCloseTo(50);
    expect(layerValueAt(air, "clouds", 20_000, p)).toBeCloseTo(0);
    expect(layerValueAt(air, "clouds", high, { lat: 60, lon: 1 })).toBeNull();
    expect(layerValueAt(grid, "winds", 7_000, p)).toBeCloseTo(100);
  });
  it("colours temperature against what's usual at each height", () => {
    for (const { altitudeM } of WEATHER_LEVELS)
      expect(layerShareAt("temperature", layerValueAt(air, "temperature", altitudeM, p)!, altitudeM)).toBeCloseTo(0.75);
    expect(layerKey("temperature", null).ticks.map((t) => t.label)).toEqual(["−20", "Usual", "+20 °C"]);
  });
  it("has a haze only where there's something to see", () => {
    expect(hazeColor("clouds", 5, 5_000, false).a).toBe(0);
    expect(hazeColor("temperature", standardTemperature(5_000), 5_000, false).a).toBe(0);
    expect(hazeColor("clouds", 100, 5_000, false).a).toBeCloseTo(HAZE.clouds!.alpha);
  });
  it("scatters motes only where the layer is, the same each time", () => {
    const motes = scatterMotes(air, "clouds", area, false);
    expect(motes.length).toBeGreaterThan(100);
    expect(motes.length).toBeLessThanOrEqual(MOTES.clouds!.count);
    for (const m of motes) {
      expect(m.altitude).toBeLessThan(WEATHER_LEVELS[2]!.altitudeM);
      expect(Math.hypot(m.x, m.z)).toBeLessThanOrEqual(area.radiusKm);
    }
    expect(scatterMotes(air, "clouds", area, false)).toEqual(motes);
    expect(scatterMotes(grid, "winds", area, false)).toEqual([]);
  });
});
