// Where the sun is in the sky, for the aircraft widgets' 3D view (its sky and its sunlight): the
// low-precision formulae from the Astronomical Almanac (about 0.01° from 1950 to 2050), plenty for a
// picture. Plain maths, no browser.

const RAD = Math.PI / 180;

/** The sun as seen from a place: degrees clockwise from north, and up from the horizon (negative below it). */
export interface SunPosition {
  azimuth: number;
  elevation: number;
}

/** Where the sun is at `date` from `lat`, `lon` (degrees, east positive), not allowing for refraction. */
export function sunPosition(date: Date | number, lat: number, lon: number): SunPosition {
  // Days since J2000.0 (2000-01-01 12:00 UTC).
  const d = (typeof date === "number" ? date : date.getTime()) / 86_400_000 - 10_957.5;
  const meanLongitude = 280.46 + 0.9856474 * d;
  const anomaly = (357.528 + 0.9856003 * d) * RAD;
  const ecliptic = (meanLongitude + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * d) * RAD;
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(ecliptic), Math.cos(ecliptic));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(ecliptic));
  // Greenwich mean sidereal time, then the hour angle at the place.
  const sidereal = (18.697374558 + 24.06570982441908 * d) * 15;
  const hourAngle = (sidereal + lon) * RAD - rightAscension;
  const phi = lat * RAD;
  const elevation = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle));
  const azimuth = Math.atan2(
    -Math.cos(declination) * Math.sin(hourAngle),
    Math.sin(declination) * Math.cos(phi) - Math.cos(declination) * Math.cos(hourAngle) * Math.sin(phi),
  );
  return { azimuth: (((azimuth / RAD) % 360) + 360) % 360, elevation: elevation / RAD };
}

/** A unit vector towards the sun in the 3D view's frame: x east, y up, z south (as groundKm()). */
export function sunVector(sun: SunPosition): { x: number; y: number; z: number } {
  const az = sun.azimuth * RAD;
  const el = sun.elevation * RAD;
  return { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: -Math.cos(az) * Math.cos(el) };
}
