import { describe, expect, it } from "vitest";
import type { FeedEvent, GeoPoint } from "../../shared/protocol.js";
import { GLIDE_MS, Motion, type Fix, forecast, lerpShown, velocityFrom } from "./motion.js";

const fix = (over: Partial<Fix> = {}): Fix => ({ lat: 50, lon: 0, heading: 90, speed: 720, altitude: 10_000, climb: 0, roll: 0, ground: false, ...over });

/** Metres per degree of latitude. */
const M_PER_DEG = (6_371_000 * Math.PI) / 180;

describe("forecast", () => {
  it("goes along the track at the speed", () => {
    // 720 km/h is 200 m/s: 10 s north is 2 km.
    const p = forecast(fix({ heading: 0 }), 10);
    expect((p.lat - 50) * M_PER_DEG).toBeCloseTo(2000, 0);
    expect(p.lon).toBeCloseTo(0, 9);
    const east = forecast(fix({ heading: 90 }), 10);
    expect(east.lat).toBeCloseTo(50, 9);
    expect(east.lon * M_PER_DEG * Math.cos((50 * Math.PI) / 180)).toBeCloseTo(2000, 0);
  });

  it("climbs and descends at the rate, not below the ground", () => {
    expect(forecast(fix({ climb: 10 }), 10).altitude).toBeCloseTo(10_100);
    expect(forecast(fix({ altitude: 50, climb: -10 }), 10).altitude).toBe(0);
  });

  it("turns as the bank says", () => {
    // 25° right at 200 m/s: g·tan(25°)/200 ≈ 0.0229 rad/s, about 13° in 10 s.
    const p = forecast(fix({ heading: 0, roll: 25 }), 10);
    expect(p.heading).toBeCloseTo(13.1, 0);
    expect(p.lon).toBeGreaterThan(0);
    const left = forecast(fix({ heading: 0, roll: -25 }), 10);
    expect(left.heading).toBeCloseTo(360 - 13.1, 0);
    expect(left.lon).toBeLessThan(0);
  });

  it("stays put when stopped, unreported or asked for no time", () => {
    expect(forecast(fix({ speed: 0 }), 10)).toMatchObject({ lat: 50, lon: 0 });
    expect(forecast(fix({ speed: null }), 10)).toMatchObject({ lat: 50, lon: 0 });
    expect(forecast(fix(), 0)).toMatchObject({ lat: 50, lon: 0 });
  });

  it("works out speed and track from the trail when the position has none", () => {
    // 0.01° north in 5 s.
    const trail: [number, number, number, number][] = [[49.99, 0, 0, 9_950]];
    const v = velocityFrom(fix({ speed: null, heading: null }), 5000, trail)!;
    expect(v.track).toBeCloseTo(0, 5);
    expect(v.speed).toBeCloseTo((0.01 * M_PER_DEG) / 5, 0);
    expect(v.climb).toBeCloseTo(10);
    const p = forecast(fix({ speed: null, heading: null, climb: null }), 5, 5000, trail);
    expect(p.lat).toBeCloseTo(50.01, 5);
    expect(p.altitude).toBeCloseTo(10_050);
    // Too long ago to say.
    expect(velocityFrom(fix(), 120_000, trail)).toBeNull();
  });

  it("crosses the date line", () => {
    const p = forecast(fix({ lat: 0, lon: 179.999, heading: 90 }), 10);
    expect(p.lon).toBeLessThan(-179.9);
  });
});

describe("lerpShown", () => {
  it("goes in a straight line, the short way round", () => {
    const m = lerpShown({ lat: 0, lon: 179, heading: 350, altitude: 0 }, { lat: 2, lon: -179, heading: 10, altitude: 100 }, 0.5);
    expect(m.lat).toBeCloseTo(1);
    expect(Math.abs(m.lon)).toBeCloseTo(180);
    expect(m.heading! % 360).toBeCloseTo(0);
    expect(m.altitude).toBe(50);
  });
});

const point = (ts: number, payload: Partial<GeoPoint> = {}): FeedEvent<"geo_point"> => ({
  feedId: "sim.aircraft",
  kind: "geo_point",
  key: "a",
  ts,
  payload: {
    lat: 50,
    lon: 0,
    heading: 0,
    speed: 720,
    label: "TEST1",
    aircraft: { type: null, reg: null, category: null, altitude: 10_000, ground: false, roll: 0, climb: 0 },
    ...payload,
  },
});

describe("Motion", () => {
  it("moves a marker on between positions, and stops at the horizon", () => {
    const motion = new Motion(20_000, 15_000);
    const at = (now: number) => motion.at([point(0)], null, now)[0]!.payload.lat;
    expect(at(0)).toBe(50);
    expect((at(5000) - 50) * M_PER_DEG).toBeCloseTo(1000, 0);
    expect((at(20_000) - 50) * M_PER_DEG).toBeCloseTo(4000, 0);
    expect(at(60_000)).toBe(at(20_000));
  });

  it("counts a position's age when it arrives, up to the poll's interval", () => {
    const motion = new Motion(60_000, 15_000);
    // Reported 3 s before the page saw it: already 600 m on.
    expect((motion.at([point(0)], null, 3000)[0]!.payload.lat - 50) * M_PER_DEG).toBeCloseTo(600, 0);
    // A clock far ahead counts no more than 15 s.
    const ahead = new Motion(60_000, 15_000);
    expect((ahead.at([point(0)], null, 100_000)[0]!.payload.lat - 50) * M_PER_DEG).toBeCloseTo(3000, 0);
  });

  it("glides in a straight line from where the marker was to a new position", () => {
    const motion = new Motion(60_000, 0);
    // Drawn 15 s on (3 km north), then a new position says it's 2 km north and turned east.
    motion.at([point(0)], null, 0);
    const before = motion.at([point(0)], null, 15_000)[0]!.payload;
    const update = point(15_000, { lat: 50 + 2000 / M_PER_DEG, heading: 90 });
    const start = motion.at([update], null, 15_000)[0]!.payload;
    expect(start.lat).toBeCloseTo(before.lat, 9);
    const half = motion.at([update], null, 15_000 + GLIDE_MS / 2)[0]!.payload;
    // Halfway between where it was (3 km north) and where the new position puts it by then (2 km north, a little east).
    expect((half.lat - 50) * M_PER_DEG).toBeCloseTo(2500, 0);
    expect(half.heading).toBeCloseTo(45);
    const after = motion.at([update], null, 15_000 + GLIDE_MS)[0]!.payload;
    expect((after.lat - 50) * M_PER_DEG).toBeCloseTo(2000, 0);
    expect(after.lon).toBeGreaterThan(0);
  });

  it("jumps instead of gliding after a long gap in drawing", () => {
    const motion = new Motion(60_000, 0);
    motion.at([point(0)], null, 0);
    const update = point(30_000, { lat: 51 });
    expect(motion.at([update], null, 30_000)[0]!.payload.lat).toBe(51);
  });

  it("leaves stopped and ground positions where they are", () => {
    const motion = new Motion(60_000, 0);
    const parked = point(0, { speed: 0, aircraft: { type: null, reg: null, category: null, altitude: null, ground: true, roll: null, climb: null } });
    expect(motion.at([parked], null, 10_000)[0]).toBe(parked);
  });
});
