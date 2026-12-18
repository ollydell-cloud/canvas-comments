import { describe, expect, it, vi } from "vitest";
import { GRID_SIDE, SET_VARIABLES, type WeatherSet } from "../shared/weather.js";
import { WeatherBook, parseWeather } from "./weather.js";

const COUNT = GRID_SIDE ** 2;

/** Open-Meteo's answer for a set: every point with `value` for every variable. */
function answer(set: WeatherSet, value: number | null = 120): unknown[] {
  const hourly: Record<string, unknown> = { time: ["2026-12-18T15:00"] };
  for (const name of SET_VARIABLES[set]) hourly[name] = [value];
  return Array.from({ length: COUNT }, () => ({ hourly }));
}

const respond = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const urlOf = (fetch: ReturnType<typeof vi.fn>, call = 0) => new URL(String((fetch.mock.calls[call] as unknown[])[0]));

describe("parseWeather", () => {
  const bounds = { north: 1, south: 0, west: 0, east: 1 };
  it("reads every variable of the set, in the grid's order", () => {
    const grid = parseWeather(answer("winds"), "winds", bounds, COUNT);
    expect(grid).toMatchObject({ set: "winds", side: GRID_SIDE, time: "2026-12-18T15:00Z" });
    expect(Object.keys(grid.fields)).toEqual(SET_VARIABLES.winds);
    expect(grid.fields.wind_speed_250hPa).toHaveLength(COUNT);
    expect(grid.fields.wind_speed_250hPa![0]).toBe(120);
  });
  it("takes a missing value as calm or dry, and a missing pressure as the standard one", () => {
    const grid = parseWeather(answer("surface", null), "surface", bounds, COUNT);
    expect(grid.fields.precipitation![0]).toBe(0);
    expect(grid.fields.pressure_msl![0]).toBe(1013.25);
  });
  it("keeps temperatures below zero", () => {
    expect(parseWeather(answer("air", -52), "air", bounds, COUNT).fields.temperature_250hPa![0]).toBe(-52);
  });
  it("never has less than no cloud", () => {
    expect(parseWeather(answer("air", -3), "air", bounds, COUNT).fields.cloud_cover_250hPa![0]).toBe(0);
  });
  it("refuses an answer with the wrong number of points", () => {
    expect(() => parseWeather(answer("winds").slice(1), "winds", bounds, COUNT)).toThrow();
    expect(() => parseWeather({ error: true }, "winds", bounds, COUNT)).toThrow();
  });
});

describe("WeatherBook", () => {
  const start = Date.parse("2026-12-18T15:10:00Z");

  it("makes up weather for the simulated aircraft without the network", async () => {
    const fetch = vi.fn();
    const book = new WeatherBook({ fetch, now: () => start });
    expect(await book.get("surface", 50, 5, 1000, true)).toMatchObject({ set: "surface", simulated: true, time: "2026-12-18T15:00Z" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks Open-Meteo once a set for every point, and keeps each answer for an hour", async () => {
    let now = start;
    const fetch = vi.fn((url: string | URL | Request) => respond(answer(String(url).includes("precipitation") ? "surface" : "winds")));
    const book = new WeatherBook({ fetch, now: () => now });
    const [a, b] = await Promise.all([book.get("winds", 51.47, -0.45, 140), book.get("winds", 51.47, -0.45, 140)]);
    expect(a).toBe(b);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(urlOf(fetch).searchParams.get("latitude")!.split(",")).toHaveLength(COUNT);
    expect(urlOf(fetch).searchParams.get("hourly")!.split(",")).toEqual(SET_VARIABLES.winds);
    // Another set is another request.
    expect(await book.get("surface", 51.47, -0.45, 140)).toMatchObject({ set: "surface" });
    expect(fetch).toHaveBeenCalledTimes(2);
    now += 30 * 60_000;
    await book.get("winds", 51.47, -0.45, 140);
    expect(fetch).toHaveBeenCalledTimes(2);
    now += 31 * 60_000;
    await book.get("winds", 51.47, -0.45, 140);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("wraps longitudes past 180° for Open-Meteo", async () => {
    const fetch = vi.fn(() => respond(answer("winds")));
    await new WeatherBook({ fetch, now: () => start }).get("winds", 0, 179, 500);
    for (const lon of urlOf(fetch).searchParams.get("longitude")!.split(",").map(Number)) expect(Math.abs(lon)).toBeLessThanOrEqual(180);
  });

  it("keeps the last good grid when a later fetch fails, and gives null with none", async () => {
    let now = start;
    let ok = true;
    const fetch = vi.fn(() => (ok ? respond(answer("air")) : respond({ error: true }, 500)));
    const book = new WeatherBook({ fetch, now: () => now, log: () => {} });
    const first = await book.get("air", 40, 0, 140);
    ok = false;
    now += 2 * 60 * 60_000;
    expect(await book.get("air", 40, 0, 140)).toBe(first);
    expect(await book.get("air", 10, 0, 140)).toBeNull();
  });

  it("refuses once the hour's budget is spent, whatever the set", async () => {
    const fetch = vi.fn((url: string | URL | Request) => respond(answer(String(url).includes("temperature") ? "air" : "winds")));
    const book = new WeatherBook({ fetch, now: () => start });
    const results = [];
    for (let i = 0; i < 45; i++) results.push(await book.get("winds", i - 45, 0, 140), await book.get("air", i - 45, 0, 140));
    expect(results).toContain("busy");
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(Math.floor(4_000 / COUNT));
  });
});
