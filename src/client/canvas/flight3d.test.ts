import { describe, expect, it } from "vitest";
import { feedInfo } from "../../shared/protocol.js";
import {
  DISTANCE_MAX,
  DISTANCE_MIN,
  frameOn,
  routePath,
  typicalCruise,
  headingChange,
  glideTurn,
  distanceMax,
  worldPicture,
  WORLD_VIEW_KM,
  WORLD_LAT,
  aheadOrbit,
  AHEAD_TILT,
  AHEAD_SIDE,
  CAMERA_FOV,
  HOME_ORBIT,
  TILT_MAX,
  TILT_MIN,
  altitudeLabel,
  cameraPosition,
  clampOrbit,
  panOrbit,
  PAN_REACH,
  LONG_TRAIL_MS,
  LONG_TRAIL_POINTS,
  distanceKm,
  extendLongTrail,
  groundKm,
  groundLatLon,
  groundPicture,
  groundReachKm,
  pictureUv,
  headingRotation,
  attitude,
  ATTITUDE_MAX,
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
    expect(area.range).toBe(true);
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
    expect(altitudeLabel(10_973, false, "metric")).toBe("10,970 m");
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
  it("starts low enough that the horizon and some sky show", () => {
    // The top of the frame is half the field of view above where the camera looks, tilt° below level.
    expect(CAMERA_FOV / 2 - HOME_ORBIT.tilt).toBeGreaterThanOrEqual(4);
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
  it("reaches three times the circle, but not far beyond a wide scene", () => {
    expect(groundReachKm(area)).toBeCloseTo(area.radiusKm * 3);
    expect(groundReachKm({ radiusKm: 1000 })).toBe(2500);
    expect(groundReachKm({ radiusKm: 3000 })).toBe(3600);
  });
  it("is at a zoom where its side spans the ground", () => {
    expect(picture.zoom).toBeGreaterThan(8);
    expect(picture.zoom).toBeLessThan(8.3);
  });
  it("puts the centre in the middle and the ground's corners just inside the picture", () => {
    expect(pictureUv(picture, area)).toEqual({ u: 0.5, v: 0.5 });
    const reach = groundReachKm(area);
    const northEast = pictureUv(picture, groundLatLon(area, reach, -reach));
    expect(Math.max(northEast.u, northEast.v)).toBeGreaterThan(0.97);
    expect(Math.max(northEast.u, northEast.v)).toBeLessThan(1);
    const east = pictureUv(picture, groundLatLon(area, area.radiusKm, 0));
    expect(east.u).toBeCloseTo(0.5 + 0.49 / 3, 1);
  });
  it("keeps a large area's stretched northern edge inside the picture", () => {
    const europe = { lat: 50, lon: 10, radiusKm: 1000, exaggeration: 33 };
    const big = groundPicture(europe);
    for (const [x, z] of [
      [-2500, -2500],
      [2500, -2500],
      [2500, 2500],
      [-2500, 2500],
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

describe("aheadOrbit", () => {
  it("puts the camera ahead of the aircraft, low, looking back", () => {
    const o = aheadOrbit(90, 0.5, HOME_ORBIT);
    expect(o).toEqual({ turn: 270 + AHEAD_SIDE, tilt: AHEAD_TILT, distance: 0.5 });
    // Flying east, the camera is east of what it looks at, and a little to the aircraft's right (south).
    const at = cameraPosition(o, 100, 0);
    expect(at.x).toBeGreaterThan(Math.abs(at.z));
    expect(at.z).toBeGreaterThan(0);
  });
  it("keeps the turn without a heading", () => {
    expect(aheadOrbit(null, 0.5, { ...HOME_ORBIT, turn: 40 }).turn).toBe(40);
  });
});

describe("frameOn", () => {
  it("orbits the middle of the places, far enough back to take them in", () => {
    const { centre, distance } = frameOn(
      [
        { x: -50, z: 0 },
        { x: 50, z: 20 },
      ],
      100,
    );
    expect(centre).toEqual({ x: 0, y: 0, z: 10 });
    expect(distance).toBeCloseTo((HOME_ORBIT.distance * Math.hypot(50, 10) * 1.25) / 100);
  });
  it("takes in heights", () => {
    const { centre, distance } = frameOn(
      [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 40, z: 0 },
      ],
      100,
    );
    expect(centre).toEqual({ x: 0, y: 20, z: 0 });
    expect(distance).toBeCloseTo((HOME_ORBIT.distance * 40 * 1.25) / 100);
  });
  it("comes close for a short track, within the limits", () => {
    expect(
      frameOn(
        [
          { x: 0, z: 0 },
          { x: 1, z: 0 },
        ],
        1000,
      ).distance,
    ).toBe(DISTANCE_MIN);
  });
});

describe("the world beyond the ground", () => {
  it("lets the camera go back far enough for a long-haul route in a small scene", () => {
    expect(distanceMax(111) * 111).toBeCloseTo(WORLD_VIEW_KM);
    expect(distanceMax(10_000)).toBe(DISTANCE_MAX);
    expect(clampOrbit({ ...HOME_ORBIT, distance: 1000 }, 111).distance).toBeCloseTo(WORLD_VIEW_KM / 111);
  });
  it("frames a transatlantic route from London within that", () => {
    const lhr = { lat: 51.47, lon: -0.45, radiusKm: 111, exaggeration: 4 };
    const { distance } = frameOn([groundKm(lhr, lhr), groundKm(lhr, { lat: 40.64, lon: -73.78 })], lhr.radiusKm);
    expect(distance).toBeGreaterThan(DISTANCE_MAX);
    expect(distance).toBeLessThan(distanceMax(lhr.radiusKm));
  });
  it("draws the whole world across its picture, centred on the scene's longitude", () => {
    const frame = worldPicture({ lon: -0.45 });
    expect(frame.zoom).toBe(3);
    expect(pictureUv(frame, { lat: 0, lon: -0.45 })).toEqual({ u: 0.5, v: 0.5 });
    expect(pictureUv(frame, { lat: 0, lon: 179.55 }).u).toBeCloseTo(1);
    const north = pictureUv(frame, { lat: WORLD_LAT, lon: -0.45 }).v;
    expect(north).toBeGreaterThan(0.85);
    expect(north).toBeLessThan(1);
  });
});

describe("following an aircraft's turns", () => {
  it("takes the short way round", () => {
    expect(headingChange(350, 10)).toBe(20);
    expect(headingChange(10, 350)).toBe(-20);
    expect(headingChange(90, 270)).toBe(-180);
    expect(headingChange(45, 45)).toBe(0);
  });
  it("eases the camera round, and settles exactly", () => {
    const step = glideTurn(350, 10, 0.25);
    expect(step.turn).toBeCloseTo(355);
    expect(step.moving).toBe(true);
    expect(glideTurn(9.97, 10, 0.25)).toEqual({ turn: 10, moving: false });
  });
});

describe("a route through the air", () => {
  const jfk = { lat: 40.64, lon: -73.78 };
  const lhr = { lat: 51.47, lon: -0.45 };
  const fra = { lat: 50.03, lon: 8.56 };
  it("cruises lower on a short hop than a long one", () => {
    expect(typicalCruise(300)).toBeCloseTo(6_100);
    expect(typicalCruise(5_000)).toBe(11_000);
  });
  it("leaves and reaches each airport on the ground, and passes through a cruising aircraft", () => {
    const mid = { lat: 53.5, lon: -40, altitude: 11_600 };
    const { behind, ahead } = routePath([jfk, lhr], mid);
    expect(behind[0]!.altitude).toBe(0);
    expect(ahead.at(-1)!.altitude).toBe(0);
    expect(behind.at(-1)!.altitude).toBe(11_600);
    expect(ahead[0]!.altitude).toBe(11_600);
    expect(Math.max(...behind.map((p) => p.altitude))).toBe(11_600);
  });
  it("descends to meet an aircraft coming in to land", () => {
    // About 100 km out of Heathrow at 3,000 m.
    const coming = { lat: 51.6, lon: -1.9, altitude: 3_000 };
    const { ahead } = routePath([jfk, lhr], coming, 20);
    expect(ahead[0]!.altitude).toBe(3_000);
    for (let i = 1; i < ahead.length; i++) expect(ahead[i]!.altitude).toBeLessThanOrEqual(ahead[i - 1]!.altitude + 1e-6);
    expect(ahead.at(-1)!.altitude).toBe(0);
  });
  it("lands at a stop and climbs again", () => {
    const at = { lat: 40.5, lon: -60, altitude: 11_000 };
    const { ahead } = routePath([jfk, lhr, fra], at, 50);
    const stop = ahead.findIndex((p) => Math.abs(p.lat - lhr.lat) < 1e-6 && Math.abs(p.lon - lhr.lon) < 1e-6);
    expect(stop).toBeGreaterThan(0);
    expect(ahead[stop]!.altitude).toBe(0);
    expect(Math.max(...ahead.slice(stop).map((p) => p.altitude))).toBeGreaterThan(5_000);
    expect(ahead.at(-1)!.altitude).toBe(0);
  });
  it("stays on the ground for an aircraft on the ground", () => {
    const { behind, ahead } = routePath([lhr, fra], { ...lhr, altitude: 0, ground: true });
    expect(behind.at(-1)!.altitude).toBe(0);
    expect(ahead[0]!.altitude).toBe(0);
  });
});

describe("attitude", () => {
  const rad = (d: number) => (d * Math.PI) / 180;
  it("pitches the nose to its flight path: climb over speed, at true angles", () => {
    // 10 m/s up at 360 km/h (100 m/s): atan(0.1), about 5.7°.
    expect(attitude({ climb: 10, speed: 360, roll: null, ground: false }).pitch).toBeCloseTo(Math.atan(0.1), 6);
    expect(attitude({ climb: -5, speed: 360, roll: null, ground: false }).pitch).toBeLessThan(0);
  });
  it("banks right wing down for a positive roll, which is three.js's negative z", () => {
    expect(attitude({ climb: null, speed: null, roll: 25, ground: false })).toEqual({ pitch: 0, roll: -rad(25) });
  });
  it("is level when unknown, stopped or on the ground, and never past ATTITUDE_MAX", () => {
    expect(attitude({ climb: null, speed: 400, roll: null, ground: false })).toEqual({ pitch: 0, roll: 0 });
    expect(attitude({ climb: 3, speed: 0, roll: null, ground: false }).pitch).toBe(0);
    expect(attitude({ climb: 3, speed: 200, roll: 10, ground: true })).toEqual({ pitch: 0, roll: 0 });
    expect(attitude({ climb: 90, speed: 10, roll: -85, ground: false })).toEqual({ pitch: rad(ATTITUDE_MAX), roll: rad(ATTITUDE_MAX) });
  });
});

describe("panOrbit", () => {
  const level = { turn: 0, tilt: 90, distance: 1 };
  it("moves what the camera looks at against the drag, along the ground as the camera faces it", () => {
    // Looking north: dragging right moves the view west; dragging down moves it north (−z).
    const right = panOrbit(level, 100, 0, 400, 400, 100).pan!;
    expect(right.x).toBeLessThan(0);
    expect(right.z).toBeCloseTo(0);
    const down = panOrbit(level, 0, 100, 400, 400, 100).pan!;
    expect(down.z).toBeLessThan(0);
    expect(down.x).toBeCloseTo(0);
    // Turned to look east (turn 90): dragging down moves the view east.
    const east = panOrbit({ ...level, turn: 90 }, 0, 100, 400, 400, 100).pan!;
    expect(east.x).toBeGreaterThan(0);
    expect(east.z).toBeCloseTo(0);
  });

  it("moves as far as the pointer on the ground, looking straight down", () => {
    // A wide frame 400 px high shows 2 · d · tan(20°) km at the target; a narrower one is seen from further back (NARROW_ASPECT).
    const kmPerPx = (2 * 100 * Math.tan((20 * Math.PI) / 180)) / 400;
    expect(panOrbit(level, -10, 0, 800, 400, 100).pan!.x).toBeCloseTo(10 * kmPerPx);
    expect(panOrbit(level, -10, 0, 400, 400, 100).pan!.x).toBeCloseTo(10 * kmPerPx * 1.4);
  });

  it("adds to an earlier pan and stays within reach", () => {
    const twice = panOrbit(panOrbit(level, -10, 0, 400, 400, 100), -10, 0, 400, 400, 100).pan!;
    expect(twice.x).toBeCloseTo(2 * panOrbit(level, -10, 0, 400, 400, 100).pan!.x);
    const far = panOrbit(level, -1e6, 0, 400, 400, 100).pan!;
    expect(Math.hypot(far.x, far.z)).toBeCloseTo(100 * PAN_REACH);
  });

  it("is kept by clampOrbit, and left out when there is none", () => {
    expect(clampOrbit({ ...level, pan: { x: 5, z: -3 } }, 100).pan).toEqual({ x: 5, z: -3 });
    expect(clampOrbit({ ...level, pan: { x: 0, z: 0 } }, 100)).not.toHaveProperty("pan");
  });
});
