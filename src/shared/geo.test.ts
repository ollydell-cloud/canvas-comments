import { describe, expect, it } from "vitest";
import {
  APPROACH_MIN,
  bankAngle,
  distanceKm,
  distanceToLegKm,
  greatCircle,
  headingDeg,
  minutesToArrival,
  pointAlong,
  routeFits,
  routeKm,
  routeNear,
  routeProgress,
  splitRoute,
} from "./geo.js";

const CASABLANCA = { lat: 33.3675, lon: -7.58997 };
const CAIRO = { lat: 30.1219, lon: 31.4056 };
const LONDON = { lat: 51.47, lon: -0.4543 };
const TOKYO = { lat: 35.5523, lon: 139.78 };
const LOS_ANGELES = { lat: 33.9425, lon: -118.408 };

describe("geo", () => {
  it("measures great-circle distances", () => {
    expect(distanceKm(CASABLANCA, CAIRO)).toBeCloseTo(3684, 0);
    expect(distanceKm(LONDON, LONDON)).toBe(0);
    expect(routeKm([LONDON, CASABLANCA, CAIRO])).toBeCloseTo(distanceKm(LONDON, CASABLANCA) + distanceKm(CASABLANCA, CAIRO));
  });

  it("measures how far a point is from a leg, alongside or past its ends", () => {
    // RAM270 seen over the Balearic Sea, on its way from Casablanca to Cairo: about 600 km north of
    // the direct path, as it flies round Algeria's airspace. Within a quarter of the leg, so it fits.
    const ram270 = { lat: 39.1653, lon: 2.3275 };
    expect(distanceToLegKm(ram270, CASABLANCA, CAIRO)).toBeCloseTo(605, -1);
    expect(distanceToLegKm(ram270, CASABLANCA, CAIRO)).toBeLessThan(distanceKm(CASABLANCA, CAIRO) / 4);
    // Behind Casablanca: as far as Casablanca.
    const atlantic = { lat: 33.3675, lon: -15 };
    expect(distanceToLegKm(atlantic, CASABLANCA, CAIRO)).toBeCloseTo(distanceKm(atlantic, CASABLANCA), 0);
  });

  it("says whether a route fits where an aircraft is", () => {
    expect(routeFits([CASABLANCA, CAIRO], { lat: 39.1653, lon: 2.3275 })).toBe(true);
    expect(routeFits([CASABLANCA, CAIRO], CASABLANCA)).toBe(true);
    // Over Tokyo, it isn't flying Casablanca to Cairo.
    expect(routeFits([CASABLANCA, CAIRO], TOKYO)).toBe(false);
    // A stop: near the second leg is enough.
    expect(routeFits([LONDON, CASABLANCA, CAIRO], { lat: 32, lon: 10 })).toBe(true);
  });

  it("leaves out a route the aircraft flies the other way, away from its airports", () => {
    const EXETER = { lat: 50.7344, lon: -3.4139 };
    const PAPHOS = { lat: 34.718, lon: 32.4857 };
    // TOM16V over Germany, from Vienna to Manchester (north-west), near enough Exeter to Paphos.
    const overGermany = { lat: 50.4, lon: 10 };
    expect(routeFits([EXETER, PAPHOS], overGermany)).toBe(true);
    expect(routeFits([EXETER, PAPHOS], overGermany, 295)).toBe(false);
    // Flying it, south-east, or a detour within 90° of the way to Paphos.
    expect(routeFits([EXETER, PAPHOS], overGermany, 135)).toBe(true);
    expect(routeFits([EXETER, PAPHOS], overGermany, 200)).toBe(true);
    // Near an airport any heading: turning after take-off or in a hold.
    expect(routeFits([EXETER, PAPHOS], { lat: 50.9, lon: -3.0 }, 300)).toBe(true);
    expect(routeFits([EXETER, PAPHOS], { lat: 34.9, lon: 32.0 }, 300)).toBe(true);
    // Across north (359°) and 0°.
    expect(routeFits([CAIRO, LONDON], { lat: 45, lon: 8 }, 330)).toBe(true);
  });

  it("draws a great circle that doesn't wrap round at 180°", () => {
    const path = greatCircle(TOKYO, LOS_ANGELES, 500);
    expect(path[0]).toEqual({ lat: expect.closeTo(TOKYO.lat, 6), lon: expect.closeTo(TOKYO.lon, 6) });
    expect(path.at(-1)!.lat).toBeCloseTo(LOS_ANGELES.lat, 6);
    // Across the Pacific, east of 180°: longitudes carry on past it.
    expect(path.at(-1)!.lon).toBeCloseTo(LOS_ANGELES.lon + 360, 6);
    for (let i = 1; i < path.length; i++) expect(Math.abs(path[i]!.lon - path[i - 1]!.lon)).toBeLessThan(20);
    // The northern route: it goes further north than either end.
    expect(Math.max(...path.map((p) => p.lat))).toBeGreaterThan(45);
  });

  it("splits a route where the aircraft is", () => {
    const over = { lat: 39.1653, lon: 2.3275 };
    expect(splitRoute([CASABLANCA, CAIRO], over)).toEqual({ behind: [CASABLANCA, over], ahead: [over, CAIRO] });
    // Past the stop: London and Casablanca behind it.
    const pastStop = { lat: 32, lon: 10 };
    expect(splitRoute([LONDON, CASABLANCA, CAIRO], pastStop)).toEqual({ behind: [LONDON, CASABLANCA, pastStop], ahead: [pastStop, CAIRO] });
  });

  it("runs a route's longitudes on from the aircraft, across ±180°", () => {
    const CINCINNATI = { lat: 39.05, lon: -84.66 };
    const SEOUL = { lat: 37.46, lon: 126.44 };
    const overAlaska = { lat: 64, lon: -150 };
    const [cvg, icn] = routeNear([CINCINNATI, SEOUL], overAlaska);
    expect(cvg!.lon).toBeCloseTo(-84.66);
    expect(icn!.lon).toBeCloseTo(126.44 - 360);
    // Over the Pacific past 180°: Cincinnati behind it, the other way.
    const [cvg2, icn2] = routeNear([CINCINNATI, SEOUL], { lat: 55, lon: 175 });
    expect(cvg2!.lon).toBeCloseTo(-84.66 + 360);
    expect(icn2!.lon).toBeCloseTo(126.44);
    // A route that doesn't cross stays as it is, and the input isn't changed.
    expect(routeNear([CASABLANCA, CAIRO], { lat: 39, lon: 2 })).toEqual([CASABLANCA, CAIRO]);
    expect(SEOUL.lon).toBe(126.44);
    // No route: nothing.
    expect(routeNear([], overAlaska)).toEqual([]);
  });

  it("says how far a flight has to go", () => {
    const halfway = greatCircle(CASABLANCA, CAIRO, 10)[Math.floor(greatCircle(CASABLANCA, CAIRO, 10).length / 2)]!;
    const { leftKm, flown } = routeProgress([CASABLANCA, CAIRO], halfway);
    expect(flown).toBeCloseTo(0.5, 1);
    expect(leftKm).toBeCloseTo(1820, -2);
    expect(routeProgress([CASABLANCA, CAIRO], CAIRO).flown).toBe(1);
    expect(routeProgress([LONDON, CASABLANCA, CAIRO], CASABLANCA).leftKm).toBeCloseTo(distanceKm(CASABLANCA, CAIRO), 0);
  });
});

describe("minutesToArrival", () => {
  it("is the distance left at the speed now, plus the approach", () => {
    expect(minutesToArrival(800, 800)).toBe(60 + APPROACH_MIN);
  });
  it("says nothing on the ground, too slow, or without a speed", () => {
    expect(minutesToArrival(800, 800, true)).toBeNull();
    expect(minutesToArrival(800, 120)).toBeNull();
    expect(minutesToArrival(800, null)).toBeNull();
  });
});

describe("pointAlong and headingDeg", () => {
  it("finds points along the great circle, and the heading to another", () => {
    const start = pointAlong(LONDON, TOKYO, 0);
    expect(start.lat).toBeCloseTo(LONDON.lat, 6);
    expect(start.lon).toBeCloseTo(LONDON.lon, 6);
    const end = pointAlong(LONDON, TOKYO, 1);
    expect(end.lat).toBeCloseTo(TOKYO.lat, 6);
    expect(end.lon).toBeCloseTo(TOKYO.lon, 6);
    const half = pointAlong(LONDON, TOKYO, 0.5);
    expect(distanceKm(LONDON, half)).toBeCloseTo(distanceKm(half, TOKYO), 3);
    // The great circle from London to Tokyo goes far north, over Siberia.
    expect(half.lat).toBeGreaterThan(60);
    expect(headingDeg(LONDON, { lat: 60, lon: LONDON.lon })).toBeCloseTo(0, 6);
    expect(headingDeg(LONDON, { lat: 40, lon: LONDON.lon })).toBeCloseTo(180, 6);
    expect(headingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: -10 })).toBeCloseTo(270, 6);
  });
});

describe("bankAngle", () => {
  it("is the bank of a coordinated turn: tan(bank) = turn rate × speed / g", () => {
    // A standard rate turn (3°/s) at 180 knots (333.36 km/h): about 26°.
    expect(bankAngle(3, 333.36)).toBeCloseTo(26.3, 1);
    expect(bankAngle(-3, 333.36)).toBeCloseTo(-26.3, 1);
    expect(bankAngle(0, 500)).toBe(0);
    expect(bankAngle(null, 500)).toBeNull();
    expect(bankAngle(3, null)).toBeNull();
  });
});
