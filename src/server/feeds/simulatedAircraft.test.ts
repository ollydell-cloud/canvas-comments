import { describe, expect, it } from "vitest";
import { AIRCRAFT_TOP_SPEED, type GeoPoint, feedInfo, isAircraftFeed } from "../../shared/protocol.js";
import { distanceKm, routeFits } from "../../shared/geo.js";
import type { Clock } from "./hub.js";
import { normalize, type RawEvent } from "./normalize.js";
import { SIM_FLIGHTS, TURNAROUND_S, legProfile, simRoute, simulatedAircraft } from "./simulatedAircraft.js";

/** A clock whose `every` timer is run by hand, one second at a time. */
function manualClock() {
  let now = 1_000_000;
  let tick: () => void = () => {};
  const clock: Clock = {
    now: () => now,
    every: (_ms, fn) => {
      tick = fn;
      return () => {};
    },
    after: () => () => {},
  };
  return {
    clock,
    seconds(n: number) {
      for (let i = 0; i < n; i++) {
        now += 1000;
        tick();
      }
    },
  };
}

/** The feed's events as normalize() leaves them, by key, the latest of each. */
function run(seconds: number) {
  const { clock, seconds: advance } = manualClock();
  const latest = new Map<string, GeoPoint>();
  const stop = simulatedAircraft({ clock }).start((events: RawEvent[]) => {
    for (const raw of events) {
      const e = normalize("sim.aircraft", "geo_point", raw, clock.now());
      expect(e, JSON.stringify(raw)).not.toBeNull();
      latest.set(e!.key, e!.payload as GeoPoint);
    }
  });
  advance(seconds);
  stop();
  return latest;
}

describe("simulated aircraft", () => {
  it("is listed as an aircraft feed", () => {
    const info = feedInfo("sim.aircraft");
    expect(info?.kind).toBe("geo_point");
    expect(info?.words?.one).toBe("aircraft");
    expect(isAircraftFeed("sim.aircraft")).toBe(true);
    expect(isAircraftFeed("aircraft.LHR")).toBe(true);
    expect(isAircraftFeed("flight.RAM270")).toBe(false);
    expect(isAircraftFeed("sim.vehicles")).toBe(false);
  });

  it("every flight's airports are in AIRPORTS, and its callsign is unique", () => {
    for (const f of SIM_FLIGHTS) expect(simRoute(f.route).length, f.callsign).toBeGreaterThanOrEqual(2);
    expect(new Set(SIM_FLIGHTS.map((f) => f.callsign)).size).toBe(SIM_FLIGHTS.length);
    expect(() => simRoute(["LHR", "XXX"])).toThrow();
  });

  it("starts with every flight and the circling aircraft, the same each time, each on or near its route", () => {
    const first = run(0);
    expect(first.size).toBe(SIM_FLIGHTS.length + 2);
    expect([...run(0).values()]).toEqual([...first.values()]);
    for (const f of SIM_FLIGHTS) {
      const p = first.get(f.callsign)!;
      expect(p.label).toBe(f.callsign);
      expect(p.aircraft?.type).toBe(f.type);
      if (f.unknownRoute) expect(p.aircraft?.route).toBeUndefined();
      else expect(p.aircraft?.route?.map((a) => a.iata)).toEqual(f.route);
      // Close enough to its route that a real feed would keep the route (routeFits()).
      expect(routeFits(simRoute(f.route), p, p.aircraft?.ground ? null : p.heading), f.callsign).toBe(true);
      expect(p.speed!).toBeLessThanOrEqual(AIRCRAFT_TOP_SPEED);
    }
    const heli = first.get("sim-heli")!;
    expect(heli.aircraft?.category).toBe("A7");
    expect(heli.aircraft?.route).toBeUndefined();
  });

  it("has aircraft at the gate, climbing, cruising and descending", () => {
    const states = [...run(0).values()].map((p) => p.aircraft!);
    expect(states.some((a) => a.ground)).toBe(true);
    const flying = states.filter((a) => !a.ground && a.category !== "A7");
    expect(flying.some((a) => a.altitude! < 8000)).toBe(true);
    expect(flying.some((a) => a.altitude! >= 10_000)).toBe(true);
  });

  it("an aircraft at its gate leaves after its turnaround and climbs away", () => {
    const sas = SIM_FLIGHTS.find((f) => f.start === 0)!;
    const before = run(TURNAROUND_S - 1).get(sas.callsign)!;
    expect(before.aircraft?.ground).toBe(true);
    expect(before.speed).toBe(0);
    const after = run(TURNAROUND_S + 60).get(sas.callsign)!;
    expect(after.aircraft?.ground).toBe(false);
    expect(after.speed!).toBeGreaterThan(250);
    expect(distanceKm(after, before)).toBeGreaterThan(3);
  });

  it("lands, turns round and flies the route back", () => {
    // BAW432 starts just under half way from Heathrow to Amsterdam: an hour is enough to land and leave again.
    const p = run(60 * 60).get("BAW432")!;
    expect(p.aircraft?.route?.map((a) => a.iata)).toEqual(["AMS", "LHR"]);
  });

  it("speeds up after take-off and slows down to land, never past its cruise", () => {
    const jet = { cruise: 840, altitude: 11_000 };
    expect(legProfile(jet, 0, 500)).toMatchObject({ speed: 290, altitude: 0 });
    expect(legProfile(jet, 250, 500)).toEqual({ speed: 840, altitude: 11_000, climb: 0 });
    expect(legProfile(jet, 500, 500)).toMatchObject({ speed: 260, altitude: 0 });
  });

  it("climbs and comes down at its slope times its speed", () => {
    const jet = { cruise: 840, altitude: 11_000 };
    // 11,000 m over 180 km at 290 km/h; then over 230 km at 260 km/h.
    expect(legProfile(jet, 0, 500).climb).toBeCloseTo((11_000 / 180) * (290 / 3600), 6);
    expect(legProfile(jet, 500, 500).climb).toBeCloseTo((-11_000 / 230) * (260 / 3600), 6);
    const flying = [...run(0).values()].filter((p) => !p.aircraft!.ground && p.aircraft!.category !== "A7" && p.aircraft!.category !== "A1");
    expect(flying.some((p) => p.aircraft!.climb! > 1)).toBe(true);
    expect(flying.some((p) => p.aircraft!.climb! < -1)).toBe(true);
    expect(flying.every((p) => p.aircraft!.roll === 0)).toBe(true);
    for (const p of run(0).values()) if (p.aircraft!.ground) expect(p.aircraft).toMatchObject({ roll: null, climb: null });
  });

  it("has a helicopter gently banked and a light aircraft circling at 30°, both turning right", () => {
    const first = run(0);
    expect(first.get("sim-heli")!.aircraft!.roll!).toBeGreaterThan(0);
    expect(first.get("sim-heli")!.aircraft!.roll!).toBeLessThan(10);
    const orbit = first.get("sim-orbit")!;
    expect(orbit.aircraft).toMatchObject({ type: "C208", category: "A1", roll: 30, climb: 0 });
    expect(orbit.aircraft?.route).toBeUndefined();
    // Round its circle clockwise: its heading grows.
    const later = run(5).get("sim-orbit")!;
    expect((later.heading! - orbit.heading! + 360) % 360).toBeGreaterThan(5);
  });
});
