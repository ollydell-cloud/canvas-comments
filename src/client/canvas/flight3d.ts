// The maths behind an aircraft feed's 3D view (Flights3D.tsx): where each aircraft is in the scene,
// from its position and altitude, and where the camera looks from. No three.js here, so it can be tested.
import { AIRCRAFT_RADIUS_NM, type FeedInfo, type GeoPoint, airportByCode } from "../../shared/protocol.js";
import { TRAIL_STEP_MS, type TrailPoint } from "../../shared/feeds.js";
import { distanceKm as greatCircleKm, greatCircle, splitRoute } from "../../shared/geo.js";
import { worldX, worldY } from "./widgetDraw.js";
import { type UnitSystem, formatAltitude } from "../speedUnits.js";

/** Kilometres in a nautical mile, and in a degree of latitude. */
const KM_PER_NM = 1.852;
const KM_PER_DEGREE = 111.2;
export const M_TO_FEET = 1 / 0.3048;

/**
 * How many times taller than life heights are drawn in a scene reaching `radiusKm`: enough for the
 * altitude scale's top (SCALE_TOP_FT) to stand SCALE_SHARE of the radius high, never less than life.
 * Airliners cruise 10 to 12 km up, a tenth of the 111 km round an airport: too low to tell climbing
 * from cruising at true scale. Round an airport, 4 times; across Europe, more.
 */
export function heightScale(radiusKm: number): number {
  return Math.max(1, Math.round((radiusKm * SCALE_SHARE) / (SCALE_TOP_FT / M_TO_FEET / 1000)));
}
const SCALE_SHARE = 0.4;

/** The altitude scale's top and the step between its ticks, feet. */
export const SCALE_TOP_FT = 40_000;
export const SCALE_STEP_FT = 10_000;

/**
 * The area the scene shows: its centre, how far it reaches from it, km, and how many times taller than
 * life heights are drawn (heightScale()). `range`: the circle is the area the feed watches (an airport's
 * or a point's, AIRCRAFT_RADIUS_NM), tinted on the ground; not for a feed drawn around its aircraft.
 */
export interface SceneArea {
  lat: number;
  lon: number;
  radiusKm: number;
  exaggeration: number;
  range?: boolean;
}

/** The fewest kilometres a scene reaches, however close together its aircraft are. */
const MIN_RADIUS_KM = 40;

/**
 * The area a feed's scene shows: an airport's or a point's circle, AIRCRAFT_RADIUS_NM around it;
 * for a feed without one (the simulated aircraft), around the aircraft. That one is kept while the
 * aircraft stay inside it (`current`), so the scene doesn't shift with every update.
 */
export function sceneArea(info: FeedInfo | undefined, points: readonly Pick<GeoPoint, "lat" | "lon">[], current: SceneArea | null): SceneArea | null {
  const centre = info?.centre ?? (info?.airport ? airportByCode(info.airport) : undefined);
  if (centre) return withScale({ lat: centre.lat, lon: centre.lon, radiusKm: AIRCRAFT_RADIUS_NM * KM_PER_NM, range: true });
  if (points.length === 0) return current;
  if (current && points.every((p) => distanceKm(current, p) <= current.radiusKm)) return current;
  const lat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const lon = points.reduce((sum, p) => sum + p.lon, 0) / points.length;
  const far = Math.max(...points.map((p) => distanceKm({ lat, lon }, p)));
  // A little room around the farthest, rounded up to 10 km so small moves don't change it.
  return withScale({ lat, lon, radiusKm: Math.max(MIN_RADIUS_KM, Math.ceil((far * 1.15) / 10) * 10) });
}

const withScale = (area: Omit<SceneArea, "exaggeration">): SceneArea => ({ ...area, exaggeration: heightScale(area.radiusKm) });

/**
 * A position's place on the scene's ground, km from its centre: x east, z south (three.js's axes,
 * with y up). Flat, as a map is: fine over the hundred or so kilometres a scene covers.
 */
export function groundKm(centre: { lat: number; lon: number }, p: { lat: number; lon: number }): { x: number; z: number } {
  const x = (p.lon - centre.lon) * KM_PER_DEGREE * Math.cos((centre.lat * Math.PI) / 180);
  const z = -(p.lat - centre.lat) * KM_PER_DEGREE;
  return { x, z };
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const { x, z } = groundKm(a, b);
  return Math.hypot(x, z);
}

/** How high an altitude is drawn, in the scene's km, `exaggeration` times taller than life. Unknown or on the ground: 0. */
export function sceneHeight(altitudeM: number | null, exaggeration: number, ground = false): number {
  if (ground || altitudeM === null) return 0;
  return (Math.max(0, altitudeM) / 1000) * exaggeration;
}

/** An altitude for labels, in feet to the nearest 100 ("36,000 ft") or metres (formatAltitude()), "On the ground", or null when unknown. */
export function altitudeLabel(altitudeM: number | null, ground = false, system: UnitSystem = "imperial"): string | null {
  if (ground) return "On the ground";
  if (altitudeM === null) return null;
  return formatAltitude(altitudeM, system);
}

/** Feet as the scene's km. */
export const feetHeight = (feet: number, exaggeration: number): number => sceneHeight(feet / M_TO_FEET, exaggeration);

/**
 * Where the camera looks from, round the scene's centre: `turn` degrees clockwise from looking
 * north (0: from the south), `tilt` degrees above the ground, `distance` times the scene's radius away.
 */
export interface Orbit {
  turn: number;
  tilt: number;
  distance: number;
  /** How far what the camera orbits is moved over the ground, km (x east, z south): panned by a drag (panOrbit()). None: not moved. */
  pan?: { x: number; z: number };
}

/** The camera's vertical field of view, degrees (FlightScene's camera). */
export const CAMERA_FOV = 40;
/** A frame narrower than this (width over height) puts the camera further back, so the ground's width still fits. */
export const NARROW_ASPECT = 1.4;
/** How far the view can be panned from what it orbits, in scene radii. */
export const PAN_REACH = 3;

/** The camera's distance in scene radii as drawn in a frame `width` × `height`: further back in a narrow one. */
export const drawnDistance = (o: Orbit, width: number, height: number): number => o.distance * Math.max(1, NARROW_ASPECT / (width / height));

/**
 * The orbit panned by a drag of `dx`, `dy` screen pixels in a frame `width` × `height`, in a scene
 * reaching `radiusKm`: the ground follows the pointer, so what the camera looks at moves the other way,
 * along the ground as the camera faces it. Up and down move further the lower the camera looks (the ground is foreshortened).
 */
export function panOrbit(o: Orbit, dx: number, dy: number, width: number, height: number, radiusKm: number): Orbit {
  if (height <= 0 || width <= 0) return o;
  const kmPerPx = (2 * drawnDistance(o, width, height) * radiusKm * Math.tan((CAMERA_FOV * Math.PI) / 360)) / height;
  const turn = (o.turn * Math.PI) / 180;
  const tilt = (o.tilt * Math.PI) / 180;
  const across = -dx * kmPerPx;
  const ahead = (dy * kmPerPx) / Math.max(0.3, Math.sin(tilt));
  // Facing (sin t, −cos t) on the ground; its right is (cos t, sin t).
  const from = o.pan ?? { x: 0, z: 0 };
  const pan = {
    x: from.x + Math.cos(turn) * across + Math.sin(turn) * ahead,
    z: from.z + Math.sin(turn) * across - Math.cos(turn) * ahead,
  };
  return clampOrbit({ ...o, pan }, radiusKm);
}

/**
 * Where the view starts: from the south, tilted 15° (less than half CAMERA_FOV), so the horizon and a
 * band of sky (skyDome.ts) show along the top of the frame.
 */
export const HOME_ORBIT: Orbit = { turn: 0, tilt: 15, distance: 2.4 };
export const TILT_MIN = 5;
export const TILT_MAX = 89;
export const DISTANCE_MIN = 0.03;
export const DISTANCE_MAX = 5;
/** How far back the camera can go, km, however small the scene: far enough to see a long-haul route, or most of the world's map. */
export const WORLD_VIEW_KM = 20_000;

/** The farthest the camera goes in a scene reaching `radiusKm`, in scene radii: DISTANCE_MAX, or WORLD_VIEW_KM if that's further. */
export function distanceMax(radiusKm?: number): number {
  return radiusKm ? Math.max(DISTANCE_MAX, WORLD_VIEW_KM / radiusKm) : DISTANCE_MAX;
}

/**
 * An orbit kept within its limits (its distance within distanceMax() of a scene reaching `radiusKm`,
 * its pan within PAN_REACH radii), its turn between 0 and 360.
 */
export function clampOrbit(o: Orbit, radiusKm?: number): Orbit {
  const clamped: Orbit = {
    turn: ((o.turn % 360) + 360) % 360,
    tilt: Math.min(TILT_MAX, Math.max(TILT_MIN, o.tilt)),
    distance: Math.min(distanceMax(radiusKm), Math.max(DISTANCE_MIN, o.distance)),
  };
  if (o.pan && (o.pan.x !== 0 || o.pan.z !== 0)) {
    const length = Math.hypot(o.pan.x, o.pan.z);
    const most = radiusKm ? radiusKm * PAN_REACH : Infinity;
    const k = length > most ? most / length : 1;
    clamped.pan = { x: o.pan.x * k, z: o.pan.z * k };
  }
  return clamped;
}

/**
 * The camera's place for an orbit round a point `height` km up the scene's centre, in a scene that
 * reaches `radiusKm`. At turn 0 it's south of the centre, looking north, so north is up the screen as on a map.
 */
export function cameraPosition(o: Orbit, radiusKm: number, height: number): { x: number; y: number; z: number } {
  const turn = (o.turn * Math.PI) / 180;
  const tilt = (o.tilt * Math.PI) / 180;
  const d = o.distance * radiusKm;
  return { x: -Math.sin(turn) * Math.cos(tilt) * d, y: height + Math.sin(tilt) * d, z: Math.cos(turn) * Math.cos(tilt) * d };
}

/** How an aircraft is turned about the vertical (radians, three.js's rotation.y) for its heading, degrees clockwise from north; its nose points along −z. */
export const headingRotation = (heading: number | null): number => (-(heading ?? 0) * Math.PI) / 180;

/** The steepest a model is pitched or banked, degrees: beyond it, a feed's figure is more likely wrong than the aircraft aerobatic. */
export const ATTITUDE_MAX = 60;

/**
 * How an aircraft model is tilted, radians, for three.js's rotation.x (pitch, nose up positive) and
 * rotation.z (roll; its right wing, +x before it's turned, goes down for a positive bank, so the sign
 * flips). Pitch is estimated from its climb (m/s) and speed over the ground (km/h): the angle of its
 * flight path, atan(climb / speed). The nose is a few degrees higher than that in flight (its angle
 * of attack), which no feed sends. Both at true angles, not stretched with the scene's heights. Level
 * when not known, and on the ground.
 */
export function attitude(p: { climb: number | null; speed: number | null; roll: number | null; ground: boolean }): { pitch: number; roll: number } {
  if (p.ground) return { pitch: 0, roll: 0 };
  const clamp = (d: number) => (Math.max(-ATTITUDE_MAX, Math.min(ATTITUDE_MAX, d)) * Math.PI) / 180;
  const pitch = p.climb !== null && p.speed !== null && p.speed > 0 ? clamp((Math.atan2(p.climb, p.speed / 3.6) * 180) / Math.PI) : 0;
  return { pitch, roll: p.roll === null ? 0 : -clamp(p.roll) };
}

/**
 * How long a trail the 3D view keeps, and its most points: longer than the feed's (TRAIL_POINTS, a
 * minute), which at the scene's scale would hide under the aircraft, and so climbs and descents show.
 */
export const LONG_TRAIL_MS = 5 * 60_000;
export const LONG_TRAIL_POINTS = LONG_TRAIL_MS / TRAIL_STEP_MS;

/**
 * An aircraft's long trail with its newest place: added at most every TRAIL_STEP_MS and only if it
 * moved, as extendTrail() does, keeping the last LONG_TRAIL_MS of them. A new trail starts from
 * `seed` (the feed's own). Changes `trail` in place.
 */
export function extendLongTrail(trail: TrailPoint[] | undefined, point: TrailPoint, seed: readonly TrailPoint[] = []): TrailPoint[] {
  const out = trail ?? seed.map((p): TrailPoint => [...p]);
  const last = out.at(-1);
  if (last && point[2] - last[2] < TRAIL_STEP_MS) return out;
  if (last && last[0] === point[0] && last[1] === point[1]) return out;
  out.push([...point]);
  const from = out.findIndex((p) => point[2] - p[2] <= LONG_TRAIL_MS);
  out.splice(0, Math.max(from, out.length - LONG_TRAIL_POINTS));
  return out;
}

/** A position from its place on the scene's ground, km from its centre (groundKm()'s inverse). */
export function groundLatLon(centre: { lat: number; lon: number }, x: number, z: number): { lat: number; lon: number } {
  return { lat: centre.lat - z / KM_PER_DEGREE, lon: centre.lon + x / (KM_PER_DEGREE * Math.cos((centre.lat * Math.PI) / 180)) };
}

/** The basemap picture under the ground: its centre, the app's map zoom (MapView's), and its side in CSS pixels. */
export interface GroundPicture {
  lat: number;
  lon: number;
  zoom: number;
  size: number;
}

/** The side of the ground's basemap picture, CSS pixels (drawn at twice that in device pixels). */
export const GROUND_PICTURE_SIZE = 1536;

/**
 * How far the ground's map reaches from the centre, km: three times the scene's circle, so the map goes
 * on around it, but no more than 2,500 km beyond a wide scene, where flat ground and Web Mercator part.
 */
export function groundReachKm(area: Pick<SceneArea, "radiusKm">): number {
  return Math.min(area.radiusKm * 3, Math.max(area.radiusKm * 1.2, 2500));
}
/** The Earth's circumference at the equator, km: Web Mercator's world is this wide at the equator. */
const EQUATOR_KM = 40_075;

/**
 * The basemap picture that covers the scene's ground, a square groundReachKm() from the centre each way:
 * Web Mercator at the zoom where the ground's farthest edge is just inside it (the world is 256 × 2^zoom
 * pixels across, each pixel cos(latitude) shorter on the ground).
 */
export function groundPicture(area: SceneArea, size = GROUND_PICTURE_SIZE): GroundPicture {
  const kmPerPixelAtZoom0 = (EQUATOR_KM * Math.cos((area.lat * Math.PI) / 180)) / 256;
  const r = groundReachKm(area);
  const first = { lat: area.lat, lon: area.lon, zoom: Math.log2((kmPerPixelAtZoom0 * size) / (r * 2)), size };
  // Mercator stretches the poleward edge: zoomed out until the ground's farthest corner is inside, with a margin.
  const reach = Math.max(
    ...[groundLatLon(area, -r, -r), groundLatLon(area, r, -r), groundLatLon(area, r, r), groundLatLon(area, -r, r)].map((p) => {
      const { u, v } = pictureUv(first, p);
      return Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
    }),
  );
  return { ...first, zoom: first.zoom - Math.log2(reach / 0.49) };
}

/** How far north and south the world's map reaches, degrees: Web Mercator's own limit is about 85°. */
export const WORLD_LAT = 80;
/** The side of the world's map picture, CSS pixels, drawn at 1×: the whole world at zoom 3. */
export const WORLD_PICTURE_SIZE = 2048;

/**
 * The picture of the whole world laid under the ground's own (groundPicture()), for what's beyond it:
 * Web Mercator at the zoom where the world is the picture's width, centred on the equator at the
 * scene's longitude, so the scene's side of the world is in the middle.
 */
export function worldPicture(area: Pick<SceneArea, "lon">, size = WORLD_PICTURE_SIZE): GroundPicture {
  return { lat: 0, lon: area.lon, zoom: Math.log2(size / 256), size };
}

/** Where a position falls on the ground's picture, 0 to 1 across from its left and up from its bottom (a texture's u and v). */
export function pictureUv(picture: GroundPicture, p: { lat: number; lon: number }): { u: number; v: number } {
  const scale = 2 ** picture.zoom;
  const dx = (worldX(p.lon) - worldX(picture.lon)) * scale;
  const dy = (worldY(p.lat) - worldY(picture.lat)) * scale;
  return { u: 0.5 + dx / picture.size, v: 0.5 - dy / picture.size };
}

/** The smaller turn from heading `from` to `to`, degrees: −180 to 180, positive clockwise. */
export function headingChange(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/**
 * A turn `share` of the way from `shown` to `want`, degrees, the short way round, and whether it's still
 * on its way: how the camera eases round after the aircraft it follows (`want` exactly once within 0.05°).
 */
export function glideTurn(shown: number, want: number, share: number): { turn: number; moving: boolean } {
  const left = headingChange(shown, want);
  return Math.abs(left) < 0.05 ? { turn: want, moving: false } : { turn: shown + left * share, moving: true };
}

/** How far above the horizon the camera looks back along an aircraft's track (aheadOrbit()), degrees: low, as from a chase plane. */
export const AHEAD_TILT = 16;
/** How far to one side of straight ahead it is, degrees, so the track opens out behind the aircraft rather than hiding behind it. */
export const AHEAD_SIDE = 30;

/**
 * The orbit that puts the camera ahead of an aircraft flying `heading` (degrees clockwise from north),
 * a little to its right and low, looking back over it along its track, `distance` away; null heading
 * keeps the turn it has. cameraPosition() puts the camera towards turn + 180°, so ahead is the heading less 180°.
 */
export function aheadOrbit(heading: number | null, distance: number, current: Orbit, radiusKm?: number): Orbit {
  return clampOrbit({ turn: heading === null ? current.turn : heading - 180 + AHEAD_SIDE, tilt: AHEAD_TILT, distance }, radiusKm);
}

/**
 * The camera's target and distance (in scene radii) to take in `points` (km: groundKm() on the ground,
 * `y` the drawn height, 0 when left out): the middle of their bounds, and far enough back for the
 * farthest, as HOME_ORBIT takes in the whole scene. Heights count twice: they stand up the frame, which is
 * shorter than it is wide.
 */
export function frameOn(
  points: readonly { x: number; y?: number; z: number }[],
  radiusKm: number,
): { centre: { x: number; y: number; z: number }; distance: number } {
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const centre = { x: middle(points.map((p) => p.x)), y: middle(points.map((p) => p.y ?? 0)), z: middle(points.map((p) => p.z)) };
  const reach = Math.max(...points.map((p) => Math.hypot(p.x - centre.x, ((p.y ?? 0) - centre.y) * 2, p.z - centre.z)));
  const distance = Math.min(distanceMax(radiusKm), Math.max(DISTANCE_MIN, (HOME_ORBIT.distance * reach * 1.25) / radiusKm));
  return { centre, distance };
}

/** A point of a route as drawn in 3D: where, and how high, metres. */
export interface RoutePoint {
  lat: number;
  lon: number;
  altitude: number;
}

/** The height a flight of `legKm` typically cruises at, metres: lower for a short hop, about 11,000 m from 1,000 km. */
export function typicalCruise(legKm: number): number {
  return Math.min(11_000, 4_000 + legKm * 7);
}

/** How far a climb to `cruise` metres takes, and a descent from it, km: about 180 and 230 km from 11,000 m (the 3-to-1 rule of thumb). */
const climbKm = (cruise: number) => (cruise / 11_000) * 180;
const descentKm = (cruise: number) => (cruise / 11_000) * 230;

/**
 * An aircraft's route as a path through the air, split where it is (as splitRoute() splits it): each
 * leg from the ground at its airport, climbing to a cruise, then descending to the ground at the
 * next. The leg it's flying passes through it: cruising at its height if it's higher than a leg that
 * long usually is, and climbing to it, or descending from it, at the rate that meets it, on whichever
 * half of the leg it's in. Points about every `stepKm` along great circles, longitudes running on.
 */
export function routePath(
  route: readonly { lat: number; lon: number }[],
  at: { lat: number; lon: number; altitude: number | null; ground?: boolean },
  stepKm = 100,
): { behind: RoutePoint[]; ahead: RoutePoint[] } {
  const { behind: before } = splitRoute(route, at);
  const leg = before.length - 1; // the airport it's flying to
  const behind: RoutePoint[] = [];
  const ahead: RoutePoint[] = [];
  for (let i = 1; i < route.length; i++) {
    const from = route[i - 1]!;
    const to = route[i]!;
    const total = greatCircleKm(from, to);
    let cruise = typicalCruise(total);
    let climb = climbKm(cruise);
    let descent = descentKm(cruise);
    const here = i === leg;
    const flown = here ? Math.min(total, greatCircleKm(from, at)) : 0;
    const height = here && !at.ground ? Math.max(0, at.altitude ?? 0) : 0;
    if (here && height > 0) {
      if (height >= cruise) {
        cruise = height;
        climb = climbKm(cruise);
        descent = descentKm(cruise);
      } else if (flown <= total / 2) climb = (flown * cruise) / height;
      else descent = ((total - flown) * cruise) / height;
    }
    const profile = (x: number) => Math.max(0, Math.min(cruise, (cruise * x) / Math.max(climb, 1e-6), (cruise * (total - x)) / Math.max(descent, 1e-6)));
    const along = (a: { lat: number; lon: number }, b: { lat: number; lon: number }, startKm: number): RoutePoint[] => {
      const points = greatCircle(a, b, stepKm);
      const span = greatCircleKm(a, b);
      return points.map((p, n) => ({ ...p, altitude: profile(startKm + (span * n) / Math.max(1, points.length - 1)) }));
    };
    if (i < leg) behind.push(...along(from, to, 0).slice(behind.length > 0 ? 1 : 0));
    else if (i > leg) ahead.push(...along(from, to, 0).slice(1));
    else {
      const there = { lat: at.lat, lon: at.lon };
      behind.push(...along(from, there, 0).slice(behind.length > 0 ? 1 : 0));
      ahead.push(...along(there, to, flown));
    }
  }
  // The aircraft itself, at its own height, where the two halves meet.
  const own = at.ground ? 0 : Math.max(0, at.altitude ?? 0);
  if (behind.length > 0) behind[behind.length - 1]!.altitude = own;
  if (ahead.length > 0) ahead[0]!.altitude = own;
  return { behind, ahead };
}
