import { describe, expect, it } from "vitest";
import { feedInfo } from "../../shared/protocol.js";
import {
  DISTANCE_MAX,
  HOME_ORBIT,
  TILT_MAX,
  TILT_MIN,
  altitudeLabel,
  cameraPosition,
  clampOrbit,
  LONG_TRAIL_MS,
  LONG_TRAIL_POINTS,
  distanceKm,
  extendLongTrail,
  groundKm,
  groundLatLon,
  groundPicture,
  pictureUv,
  headingRotation,
  heightScale,
  sceneArea,
  sceneHeight,
} from "./flight3d.js";
import { ringStepNm } from "./flightScene.js";

describe("sceneArea", () => {
  it("centres an airport's aircraft on the airport, 60 nautical miles round it", () => {
    const area = sceneArea(feedInfo("aircraft.ATH"), [], null)!;
    expect(area.lat).toBeCloseTo(37.94, 1);
    expect(area.lon).toBeCloseTo(23.94, 1);
    expect(area.radiusKm).toBeCloseTo(111.12, 1);
  });
  it("centres a feed without an airport on its aircraft, and keeps that while they stay inside", () => {
    const info = feedInfo("sim.aircraft");
    expect(sceneArea(info, [], null)).toBeNull();
    const first = sceneArea(
      info,
      [
        { lat: 50, lon: 10 },
        { lat: 51, lon: 10 },
      ],
      null,
    )!;
    expect(first.lat).toBeCloseTo(50.5);
    expect(first.radiusKm).toBeGreaterThanOrEqual(40);
    expect(sceneArea(info, [{ lat: 50.6, lon: 10 }], first)).toBe(first);
    expect(sceneArea(info, [{ lat: 55, lon: 10 }], first)).not.toBe(first);
  });
});

describe("groundKm", () => {
  it("puts east at +x and north at −z, in km", () => {
    const centre = { lat: 0, lon: 0 };
    expect(groundKm(centre, { lat: 0, lon: 1 }).x).toBeCloseTo(111.2);
    expect(groundKm(centre, { lat: 1, lon: 0 }).z).toBeCloseTo(-111.2);
    // A degree of longitude is shorter away from the equator.
    expect(groundKm({ lat: 60, lon: 0 }, { lat: 60, lon: 1 }).x).toBeCloseTo(55.6, 1);
    expect(distanceKm(centre, { lat: 0.3, lon: 0.4 })).toBeCloseTo(55.6, 1);
  });
});

describe("heights", () => {
  it("draws altitude exaggerated, and unknown or on the ground at 0", () => {
    expect(sceneHeight(10_000, 4)).toBe(40);
    expect(sceneHeight(10_000, 4, true)).toBe(0);
    expect(sceneHeight(null, 4)).toBe(0);
    expect(sceneHeight(-50, 4)).toBe(0);
  });
  it("exaggerates heights more in a larger scene, never less than life", () => {
    expect(heightScale(111.12)).toBe(4);
    expect(heightScale(1000)).toBe(33);
    expect(heightScale(5)).toBe(1);
    expect(sceneArea(feedInfo("aircraft.ATH"), [], null)!.exaggeration).toBe(4);
  });
  it("labels altitude in feet to the nearest hundred", () => {
    expect(altitudeLabel(10_973)).toBe("36,000 ft");
    expect(altitudeLabel(500, true)).toBe("On the ground");
    expect(altitudeLabel(null)).toBeNull();
  });
});

describe("the camera", () => {
  it("starts south of the centre, looking north, above the ground", () => {
    const at = cameraPosition(HOME_ORBIT, 100, 0);
    expect(at.x).toBeCloseTo(0);
    expect(at.z).toBeGreaterThan(0);
    expect(at.y).toBeGreaterThan(0);
  });
  it("turned 90°, looks from the west", () => {
    expect(cameraPosition({ ...HOME_ORBIT, turn: 90 }, 100, 0).x).toBeLessThan(0);
  });
  it("keeps the orbit within its limits", () => {
    expect(clampOrbit({ turn: -30, tilt: 120, distance: 99 })).toEqual({ turn: 330, tilt: TILT_MAX, distance: DISTANCE_MAX });
    expect(clampOrbit({ turn: 400, tilt: -5, distance: 1 }).tilt).toBe(TILT_MIN);
  });
  it("turns an aircraft heading east to face +x", () => {
    // three.js turns (0, 0, −1) by rotation.y = a to (−sin a, 0, −cos a).
    const a = headingRotation(90);
    expect(-Math.sin(a)).toBeCloseTo(1);
    expect(-Math.cos(a)).toBeCloseTo(0);
  });
});

describe("ringStepNm", () => {
  it("gives about four range rings across the scene", () => {
    expect(ringStepNm(111.12)).toBe(20);
    expect(ringStepNm(40)).toBe(10);
  });
});

describe("extendLongTrail", () => {
  it("starts from the feed's trail, then keeps 5 minutes of places, with their altitudes", () => {
    const seed: [number, number, number, number][] = [[0, 0, 0, 100]];
    let trail = extendLongTrail(undefined, [0.1, 0, 5000, 200], seed);
    expect(trail).toEqual([
      [0, 0, 0, 100],
      [0.1, 0, 5000, 200],
    ]);
    expect(seed).toHaveLength(1);
    trail = extendLongTrail(trail, [0.2, 0, 6000, 300]); // too soon
    expect(trail).toHaveLength(2);
    for (let i = 2; i < LONG_TRAIL_POINTS + 10; i++) trail = extendLongTrail(trail, [i, 0, i * 5000, i]);
    expect(trail).toHaveLength(LONG_TRAIL_POINTS);
    expect(trail.at(-1)![2] - trail[0]![2]).toBeLessThanOrEqual(LONG_TRAIL_MS);
  });
});

describe("the ground's basemap picture", () => {
  const area = sceneArea(feedInfo("aircraft.ATH"), [], null)!;
  const picture = groundPicture(area);
  it("is at a zoom where its side spans the disc", () => {
    expect(picture.zoom).toBeGreaterThan(9);
    expect(picture.zoom).toBeLessThan(9.3);
  });
  it("puts the centre in the middle and the disc's edges just inside the picture", () => {
    expect(pictureUv(picture, area)).toEqual({ u: 0.5, v: 0.5 });
    const east = pictureUv(picture, groundLatLon(area, area.radiusKm, 0));
    expect(east.u).toBeGreaterThan(0.97);
    expect(east.u).toBeLessThan(1);
    const north = pictureUv(picture, groundLatLon(area, 0, -area.radiusKm));
    expect(north.v).toBeGreaterThan(0.97);
    expect(north.v).toBeLessThan(1);
  });
  it("keeps a large area's stretched northern edge inside the picture", () => {
    const europe = { lat: 50, lon: 10, radiusKm: 1000, exaggeration: 33 };
    const big = groundPicture(europe);
    for (const [x, z] of [
      [0, -1000],
      [0, 1000],
      [1000, 0],
      [-1000, 0],
    ]) {
      const { u, v } = pictureUv(big, groundLatLon(europe, x!, z!));
      expect(Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5))).toBeLessThanOrEqual(0.4901);
    }
  });
  it("turns ground km back into the position they came from", () => {
    const p = groundLatLon(area, 30, -20);
    const back = groundKm(area, p);
    expect(back.x).toBeCloseTo(30);
    expect(back.z).toBeCloseTo(-20);
  });
});
