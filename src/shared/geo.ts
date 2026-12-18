/**
 * Distances and paths on the Earth, as a sphere: close enough for routes between airports, where
 * a few kilometres don't matter. Used by the server to check a route fits where an aircraft is,
 * and by the client to draw routes and say how far a flight has to go.
 */

/** The Earth's mean radius, km. */
export const EARTH_RADIUS_KM = 6371;

export interface LatLon {
  lat: number;
  lon: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** The angle between two points seen from the Earth's centre, radians (haversine). */
function angle(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The great-circle distance between two points, km. */
export const distanceKm = (a: LatLon, b: LatLon): number => angle(a, b) * EARTH_RADIUS_KM;

/** The initial bearing from `a` towards `b`, radians clockwise from north. */
function bearing(a: LatLon, b: LatLon): number {
  const dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return Math.atan2(y, x);
}

/** The initial bearing from `a` towards `b`, degrees clockwise from north, 0 to 360. */
export const headingDeg = (a: LatLon, b: LatLon): number => (deg(bearing(a, b)) + 360) % 360;

/** The point a fraction `f` (0 to 1) of the way from `a` to `b` along the great circle. */
export function pointAlong(a: LatLon, b: LatLon, f: number): LatLon {
  const d = angle(a, b);
  if (d === 0) return { lat: a.lat, lon: a.lon };
  const [lat1, lon1, lat2, lon2] = [rad(a.lat), rad(a.lon), rad(b.lat), rad(b.lon)];
  const k1 = Math.sin((1 - f) * d) / Math.sin(d);
  const k2 = Math.sin(f * d) / Math.sin(d);
  const x = k1 * Math.cos(lat1) * Math.cos(lon1) + k2 * Math.cos(lat2) * Math.cos(lon2);
  const y = k1 * Math.cos(lat1) * Math.sin(lon1) + k2 * Math.cos(lat2) * Math.sin(lon2);
  const z = k1 * Math.sin(lat1) + k2 * Math.sin(lat2);
  return { lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) };
}

/**
 * How far `p` is from the great-circle path between `a` and `b`, km: from the path itself when it's
 * alongside, else from the nearer end.
 */
export function distanceToLegKm(p: LatLon, a: LatLon, b: LatLon): number {
  const ap = angle(a, p);
  const ab = angle(a, b);
  if (ab === 0) return ap * EARTH_RADIUS_KM;
  const cross = Math.asin(Math.sin(ap) * Math.sin(bearing(a, p) - bearing(a, b)));
  const along = Math.acos(Math.max(-1, Math.min(1, Math.cos(ap) / Math.cos(cross))));
  // Behind the start or past the end: the nearer end is the closest point.
  if (Math.cos(bearing(a, p) - bearing(a, b)) < 0 || along > ab) return Math.min(ap, angle(b, p)) * EARTH_RADIUS_KM;
  return Math.abs(cross) * EARTH_RADIUS_KM;
}

/** A route's length, km: its legs between airports added up. */
export function routeKm(route: readonly LatLon[]): number {
  let km = 0;
  for (let i = 1; i < route.length; i++) km += distanceKm(route[i - 1]!, route[i]!);
  return km;
}

/** Within this many km of a leg's airports an aircraft's heading says little (departure turns, approaches, holding), so routeFits() doesn't check it. */
export const NEAR_AIRPORT_KM = 100;
/** The most an aircraft's heading can differ from the way to the end of its leg, degrees, for the leg to fit. */
const HEADING_SLACK_DEG = 90;

/**
 * Whether an aircraft at `p` could be flying `route`: near one of its legs, allowing for the detours
 * real flights make (around closed airspace, weather), a quarter of the leg's length or 150 km,
 * whichever is more; and, given its `heading` (degrees, its track; null on the ground or when not
 * known), going that leg's way: within HEADING_SLACK_DEG of the way to the leg's end, except near
 * either of its airports (NEAR_AIRPORT_KM). Routes come from crowd-sourced data, and a callsign is
 * often reused for another flight (charter airlines change theirs day to day), so a route that
 * doesn't fit is left out rather than shown wrong: TOM16V from Vienna to Manchester passes within
 * 360 km of its database route, Exeter to Paphos, but flies the other way.
 */
export function routeFits(route: readonly LatLon[], p: LatLon, heading: number | null = null): boolean {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    if (distanceToLegKm(p, a, b) > Math.max(150, distanceKm(a, b) / 4)) continue;
    if (heading === null || distanceKm(p, a) <= NEAR_AIRPORT_KM || distanceKm(p, b) <= NEAR_AIRPORT_KM) return true;
    const towards = (deg(bearing(p, b)) + 360) % 360;
    const off = Math.abs(((heading - towards + 540) % 360) - 180);
    if (off <= HEADING_SLACK_DEG) return true;
  }
  return false;
}

/**
 * Points along the great circle from `a` to `b`, both ends included, about every `stepKm`: to draw
 * it. Longitudes run on without jumping at ±180°, so a path across the Pacific stays one line.
 */
export function greatCircle(a: LatLon, b: LatLon, stepKm = 100): LatLon[] {
  const d = angle(a, b);
  const steps = Math.max(1, Math.ceil((d * EARTH_RADIUS_KM) / stepKm));
  const [lat1, lon1, lat2, lon2] = [rad(a.lat), rad(a.lon), rad(b.lat), rad(b.lon)];
  const points: LatLon[] = [];
  let lastLon = a.lon;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    let lat: number;
    let lon: number;
    if (d === 0) {
      lat = a.lat;
      lon = a.lon;
    } else {
      const s = Math.sin(d);
      const k1 = Math.sin((1 - f) * d) / s;
      const k2 = Math.sin(f * d) / s;
      const x = k1 * Math.cos(lat1) * Math.cos(lon1) + k2 * Math.cos(lat2) * Math.cos(lon2);
      const y = k1 * Math.cos(lat1) * Math.sin(lon1) + k2 * Math.cos(lat2) * Math.sin(lon2);
      const z = k1 * Math.sin(lat1) + k2 * Math.sin(lat2);
      lat = deg(Math.atan2(z, Math.hypot(x, y)));
      lon = deg(Math.atan2(y, x));
    }
    // Keep within 180° of the previous point, so the line doesn't wrap round the world.
    while (lon - lastLon > 180) lon -= 360;
    while (lon - lastLon < -180) lon += 360;
    lastLon = lon;
    points.push({ lat, lon });
  }
  return points;
}

/** The leg of `route` an aircraft at `p` is flying: the index of the airport it's flying to, the one ending the leg nearest it. */
function currentLeg(route: readonly LatLon[], p: LatLon): number {
  let leg = 1;
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const off = distanceToLegKm(p, route[i - 1]!, route[i]!);
    if (off < best) [best, leg] = [off, i];
  }
  return leg;
}

/** `lon` moved by whole turns to within 180° of `ref`. */
const lonNear = (lon: number, ref: number) => lon + 360 * Math.round((ref - lon) / 360);

/**
 * A route's airports with their longitudes running on from an aircraft at `p`, the way it flies:
 * those ahead each within 180° of the one before, starting from the aircraft, and those behind
 * likewise going back. So a flight across the Pacific, from Cincinnati over Alaska to Seoul, has
 * Seoul at −233° rather than 127°: a map fits and draws it across the Pacific, not the world's
 * width the other way. The same places; only the numbers go past ±180°.
 */
export function routeNear<T extends LatLon>(route: readonly T[], p: LatLon): T[] {
  if (route.length < 2) return [...route];
  const leg = currentLeg(route, p);
  const out = route.map((a) => ({ ...a }));
  for (let i = leg, ref = p.lon; i < out.length; i++) ref = out[i]!.lon = lonNear(out[i]!.lon, ref);
  for (let i = leg - 1, ref = p.lon; i >= 0; i--) ref = out[i]!.lon = lonNear(out[i]!.lon, ref);
  return out;
}

/**
 * A route split where an aircraft at `p` is: the airports behind it then its position, and its
 * position then the airports ahead, to draw the way it came and the way it's going through it.
 */
export function splitRoute<T extends LatLon>(route: readonly T[], p: LatLon): { behind: LatLon[]; ahead: LatLon[] } {
  const leg = currentLeg(route, p);
  return { behind: [...route.slice(0, leg), p], ahead: [p, ...route.slice(leg)] };
}

/**
 * How far along its route an aircraft at `p` is: the distance left, km, to the last airport through
 * any stops after the leg it's nearest, and the share of the route flown, 0 to 1.
 */
export function routeProgress(route: readonly LatLon[], p: LatLon): { leftKm: number; flown: number } {
  const leg = currentLeg(route, p);
  const leftKm = distanceKm(p, route[leg]!) + routeKm(route.slice(leg));
  const total = routeKm(route);
  return { leftKm, flown: total > 0 ? Math.max(0, Math.min(1, 1 - leftKm / total)) : 0 };
}

/** Minutes added to an estimated arrival for the descent and approach, slower than cruise. */
export const APPROACH_MIN = 10;
/** Below this ground speed, km/h, an aircraft isn't cruising (taxiing, climbing out, landing): no estimate. */
const CRUISE_MIN_KMH = 300;

/**
 * Roughly how long until an aircraft lands, in minutes: the distance left at its ground speed now,
 * plus APPROACH_MIN. Null on the ground or when too slow to say. Ignores the winds ahead and any
 * holding, so it's good to 10 or 20 minutes on a long flight, better near the end.
 */
export function minutesToArrival(leftKm: number, speedKmh: number | null, ground = false): number | null {
  if (ground || speedKmh == null || speedKmh < CRUISE_MIN_KMH) return null;
  return Math.round((leftKm / speedKmh) * 60 + APPROACH_MIN);
}

/** Gravity, m/s². */
const G = 9.81;

/**
 * The bank, degrees (positive turning right), of a coordinated turn at `turnRate` degrees a second
 * (positive clockwise) and `speedKmh` over the ground: tan(bank) = turn rate × speed / g. Null when
 * either is unknown. Ground speed stands in for airspeed, so in a strong wind it's a little off.
 */
export function bankAngle(turnRate: number | null, speedKmh: number | null): number | null {
  if (turnRate === null || speedKmh === null) return null;
  return deg(Math.atan((((turnRate * Math.PI) / 180) * (speedKmh / 3.6)) / G));
}
