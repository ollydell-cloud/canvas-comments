import { describe, expect, it, vi } from "vitest";
import { WIND_GRID_SIDE, WIND_LEVELS } from "../shared/winds.js";
import { WindBook, parseWinds } from "./winds.js";

const COUNT = WIND_GRID_SIDE ** 2;

/** Open-Meteo's answer: every point with the same wind at every level. */
function answer(speed: number | null = 120, direction = 280): unknown[] {
  const hourly: Record<string, unknown> = { time: ["2026-12-18T15:00"] };
  for (const { hPa } of WIND_LEVELS) {
    hourly[`wind_speed_${hPa}hPa`] = [speed];
    hourly[`wind_direction_${hPa}hPa`] = [direction];
  }
  return Array.from({ length: COUNT }, () => ({ hourly }));
}

const respond = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("parseWinds", () => {
  const bounds = { north: 1, south: 0, west: 0, east: 1 };
  it("reads each level's speed and direction, in the grid's order", () => {
    const grid = parseWinds(answer(), bounds, COUNT);
    expect(grid.side).toBe(WIND_GRID_SIDE);
    expect(grid.time).toBe("2026-12-18T15:00Z");
    expect(grid.levels).toHaveLength(WIND_LEVELS.length);
    expect(grid.levels[0]!.speed).toHaveLength(COUNT);
    expect(grid.levels[0]!.speed[0]).toBe(120);
    expect(grid.levels[0]!.direction[0]).toBe(280);
  });
  it("takes a missing value as calm", () => {
    expect(parseWinds(answer(null), bounds, COUNT).levels[0]!.speed[0]).toBe(0);
  });
  it("refuses an answer with the wrong number of points", () => {
    expect(() => parseWinds(answer().slice(1), bounds, COUNT)).toThrow();
    expect(() => parseWinds({ error: true }, bounds, COUNT)).toThrow();
  });
});

describe("WindBook", () => {
  const start = Date.parse("2026-12-18T15:10:00Z");

  it("makes up winds for the simulated aircraft without the network", async () => {
    const fetch = vi.fn();
    const book = new WindBook({ fetch, now: () => start });
    const grid = await book.get(50, 5, 1000, true);
    expect(grid).toMatchObject({ simulated: true, time: "2026-12-18T15:00Z" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks Open-Meteo once for every point and level, and keeps the answer for an hour", async () => {
    let now = start;
    const fetch = vi.fn(() => respond(answer()));
    const book = new WindBook({ fetch, now: () => now });
    const [a, b] = await Promise.all([book.get(51.47, -0.45, 140), book.get(51.47, -0.45, 140)]);
    expect(a).toBe(b);
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.searchParams.get("latitude")!.split(",")).toHaveLength(COUNT);
    expect(url.searchParams.get("hourly")!.split(",")).toHaveLength(WIND_LEVELS.length * 2);
    now += 30 * 60_000;
    await book.get(51.47, -0.45, 140);
    expect(fetch).toHaveBeenCalledTimes(1);
    now += 31 * 60_000;
    await book.get(51.47, -0.45, 140);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("wraps longitudes past 180° for Open-Meteo", async () => {
    const fetch = vi.fn(() => respond(answer()));
    await new WindBook({ fetch, now: () => start }).get(0, 179, 500);
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    for (const lon of url.searchParams.get("longitude")!.split(",").map(Number)) expect(Math.abs(lon)).toBeLessThanOrEqual(180);
  });

  it("keeps the last good winds when a later fetch fails, and gives null with none", async () => {
    let now = start;
    let ok = true;
    const fetch = vi.fn(() => (ok ? respond(answer()) : respond({ error: true }, 500)));
    const book = new WindBook({ fetch, now: () => now, log: () => {} });
    const first = await book.get(40, 0, 140);
    ok = false;
    now += 2 * 60 * 60_000;
    expect(await book.get(40, 0, 140)).toBe(first);
    expect(await book.get(10, 0, 140)).toBeNull();
  });

  it("refuses once the hour's budget is spent", async () => {
    const fetch = vi.fn(() => respond(answer()));
    const book = new WindBook({ fetch, now: () => start });
    const results = [];
    for (let i = 0; i < 90; i++) results.push(await book.get(i - 45, 0, 140));
    expect(results).toContain("busy");
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(Math.floor(4_000 / COUNT));
  });
});
