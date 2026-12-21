import { FLIGHT_FEED, type FeedEvent, type GeoPoint, isAircraftFeed } from "../../shared/protocol.js";
import { type TrailPoint, pausedAfterMs } from "../../shared/feeds.js";

/**
 * Aircraft between polls. An airport's feed brings new positions every 15 seconds; in between,
 * each aircraft is drawn where it should be by now (forecast(): on from its last position along its
 * track at its speed, turning as its bank says, climbing or descending at its rate), and when a new
 * position arrives the marker glides to it in a straight line over GLIDE_MS (Motion.at()), rather
 * than jumping. Nothing is fetched more often: the forecast is worked out in the browser, from what
 * the last position said.
 */

/** Metres. */
const EARTH_RADIUS = 6_371_000;
const G = 9.81;
const KMH = 1 / 3.6;
/** How long a marker takes to glide from where it was drawn to where a new position puts it. */
export const GLIDE_MS = 1000;
/** A new position farther than this from where the marker was drawn is jumped to, not glided to (a gap in the data). */
const GLIDE_MAX_M = 20_000;
/** A marker last drawn longer ago than this (a hidden tab, a closed view) jumps to its new position. */
const STALE_DRAWN_MS = 2000;
/** Slower than this (m/s), a bank is not turned into a turn: taxiing, or a helicopter hovering. */
const TURN_MIN_SPEED = 30;
/** The fastest turn forecast, radians a second (about 6° a second, twice a standard-rate turn). */
const TURN_MAX_RATE = 0.1;
/** Two trail points further apart in time than this don't give a speed and track. */
const VELOCITY_MAX_GAP_MS = 60_000;

/** Where something is drawn: a position, which way it points, and for an aircraft its altitude (metres). */
export interface Shown {
  lat: number;
  lon: number;
  heading: number | null;
  altitude: number | null;
}

/** What one position says, as forecast() reads it. Speed in km/h, as GeoPoint's; climb in m/s; roll in degrees, right wing down positive. */
export interface Fix extends Shown {
  speed: number | null;
  climb: number | null;
  roll: number | null;
  ground: boolean;
}

export const fixOf = (p: GeoPoint): Fix => ({
  lat: p.lat,
  lon: p.lon,
  heading: p.heading,
  speed: p.speed,
  altitude: p.aircraft ? (p.aircraft.ground ? 0 : p.aircraft.altitude) : null,
  climb: p.aircraft?.climb ?? null,
  roll: p.aircraft?.roll ?? null,
  ground: p.aircraft?.ground ?? false,
});

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const wrap360 = (d: number) => ((d % 360) + 360) % 360;
const wrap180 = (d: number) => wrap360(d + 180) - 180;

/**
 * Speed (m/s) and track (degrees) from an earlier trail point to the position, for a position that
 * doesn't say them itself; null without one close enough in time.
 */
export function velocityFrom(fix: Fix, ts: number, trail: readonly TrailPoint[] | undefined): { speed: number; track: number; climb: number | null } | null {
  if (!trail) return null;
  for (let i = trail.length - 1; i >= 0; i--) {
    const [lat, lon, at, altitude] = trail[i]!;
    const gap = ts - at;
    if (gap <= 0) continue;
    if (gap > VELOCITY_MAX_GAP_MS) return null;
    const north = rad(fix.lat - lat) * EARTH_RADIUS;
    const east = rad(wrap180(fix.lon - lon)) * EARTH_RADIUS * Math.cos(rad((fix.lat + lat) / 2));
    const seconds = gap / 1000;
    const climb = fix.altitude !== null && typeof altitude === "number" ? (fix.altitude - altitude) / seconds : null;
    return { speed: Math.hypot(north, east) / seconds, track: wrap360(deg(Math.atan2(east, north))), climb };
  }
  return null;
}

/**
 * Where a position will be `seconds` after it was reported: along its track (`heading`) at its
 * speed, on a steady turn when it's banked (rate g·tan(roll)/speed, at most TURN_MAX_RATE), its
 * altitude changing at its climb rate. Without a speed or track, those worked out from `trail`'s
 * last earlier point (velocityFrom()); without either, where it was. Flat-Earth steps, which over
 * the half a minute or so this is asked for are off by centimetres.
 */
export function forecast(fix: Fix, seconds: number, ts = 0, trail?: readonly TrailPoint[]): Shown {
  const same: Shown = { lat: fix.lat, lon: fix.lon, heading: fix.heading, altitude: fix.altitude };
  if (seconds <= 0) return same;
  let speed = fix.speed === null ? null : fix.speed * KMH;
  let track = fix.heading;
  let climb = fix.climb;
  if (speed === null || track === null) {
    const v = velocityFrom(fix, ts, trail);
    if (!v) return same;
    speed ??= v.speed;
    track ??= v.track;
    climb ??= v.climb;
  }
  if (speed <= 0) return same;
  const roll = fix.ground || fix.roll === null ? 0 : Math.max(-60, Math.min(60, fix.roll));
  const turning = speed >= TURN_MIN_SPEED && Math.abs(roll) >= 1;
  const rate = turning ? Math.max(-TURN_MAX_RATE, Math.min(TURN_MAX_RATE, (G * Math.tan(rad(roll))) / speed)) : 0;
  const h0 = rad(track);
  let north: number;
  let east: number;
  if (rate === 0) {
    north = speed * seconds * Math.cos(h0);
    east = speed * seconds * Math.sin(h0);
  } else {
    // An arc: heading h0 + rate·t, so north' = v·cos(h), east' = v·sin(h).
    const h1 = h0 + rate * seconds;
    north = (speed / rate) * (Math.sin(h1) - Math.sin(h0));
    east = (speed / rate) * (Math.cos(h0) - Math.cos(h1));
  }
  const lat = Math.max(-89.9, Math.min(89.9, fix.lat + deg(north / EARTH_RADIUS)));
  const lon = wrap180(fix.lon + deg(east / (EARTH_RADIUS * Math.cos(rad(fix.lat)))));
  const altitude = fix.altitude === null || fix.ground || climb === null ? fix.altitude : Math.max(0, fix.altitude + climb * seconds);
  return { lat, lon, heading: fix.heading === null ? null : wrap360(deg(h0 + rate * seconds)), altitude };
}

/** Metres between two positions (flat, which is plenty for telling a glide from a jump). */
function distance(a: Shown, b: Shown): number {
  const north = rad(b.lat - a.lat) * EARTH_RADIUS;
  const east = rad(wrap180(b.lon - a.lon)) * EARTH_RADIUS * Math.cos(rad(a.lat));
  return Math.hypot(north, east);
}

/** `k` of the way from `a` to `b` in a straight line, the shorter way round for longitude and heading. */
export function lerpShown(a: Shown, b: Shown, k: number): Shown {
  const mix = (x: number, y: number) => x + (y - x) * k;
  return {
    lat: mix(a.lat, b.lat),
    lon: wrap180(a.lon + wrap180(b.lon - a.lon) * k),
    heading: a.heading === null || b.heading === null ? b.heading : wrap360(a.heading + wrap180(b.heading - a.heading) * k),
    altitude: a.altitude === null || b.altitude === null ? b.altitude : mix(a.altitude, b.altitude),
  };
}

interface Track {
  /** The position's own time (FeedEvent.ts): a different one is a new position. */
  ts: number;
  /** When, by the page's clock, the position was reported: forecasts count from here. */
  base: number;
  /** Where the marker was drawn when this position arrived, glided from over GLIDE_MS; null to start here. */
  from: Shown | null;
  arrived: number;
  /** Where it was last drawn, and when. */
  last: Shown;
  drawnAt: number;
}

/**
 * Forecast positions for one view's aircraft, kept between frames so a new position can be glided
 * to from where its marker was drawn. One per map or 3D view.
 */
export class Motion {
  private readonly tracks = new Map<string, Track>();

  /**
   * @param horizonMs How long after a position it's forecast: then the marker waits for the next.
   * @param maxAgeMs  A position is taken to be at most this old when it arrives (a poll's interval),
   *   so a page whose clock is ahead of the server's doesn't forecast too far.
   */
  constructor(
    private readonly horizonMs: number,
    private readonly maxAgeMs: number,
  ) {}

  /**
   * The points as they should be drawn at `now`: each moved to its forecast position, or on its way
   * there from where it was drawn when its latest position arrived. Positions, headings and
   * altitudes change; nothing else does.
   */
  at(points: readonly FeedEvent<"geo_point">[], trails: ReadonlyMap<string, readonly TrailPoint[]> | null, now = Date.now()): FeedEvent<"geo_point">[] {
    const out = points.map((e) => this.one(e, trails?.get(e.key), now));
    if (this.tracks.size > points.length * 2 + 16) {
      const keep = new Set(points.map((e) => e.key));
      for (const key of this.tracks.keys()) if (!keep.has(key)) this.tracks.delete(key);
    }
    return out;
  }

  /** Where `key` was last drawn, without working anything out: for pointing at a marker. */
  drawn(key: string): Shown | null {
    return this.tracks.get(key)?.last ?? null;
  }

  private one(e: FeedEvent<"geo_point">, trail: readonly TrailPoint[] | undefined, now: number): FeedEvent<"geo_point"> {
    const fix = fixOf(e.payload);
    let track = this.tracks.get(e.key);
    if (!track || track.ts !== e.ts) {
      const age = Math.max(0, Math.min(this.maxAgeMs, now - e.ts));
      const glide = track && now - track.drawnAt <= STALE_DRAWN_MS && distance(track.last, fix) <= GLIDE_MAX_M ? track.last : null;
      track = { ts: e.ts, base: now - age, from: glide, arrived: now, last: fix, drawnAt: now };
      this.tracks.set(e.key, track);
    }
    const ahead = forecast(fix, Math.min(now - track.base, this.horizonMs) / 1000, e.ts, trail);
    const k = (now - track.arrived) / GLIDE_MS;
    const shown = track.from && k < 1 ? lerpShown(track.from, ahead, Math.max(0, k)) : ahead;
    if (k >= 1) track.from = null;
    track.last = shown;
    track.drawnAt = now;
    if (shown.lat === e.payload.lat && shown.lon === e.payload.lon && shown.heading === e.payload.heading && shown.altitude === fix.altitude) return e;
    const aircraft = e.payload.aircraft && !e.payload.aircraft.ground ? { ...e.payload.aircraft, altitude: shown.altitude } : e.payload.aircraft;
    return { ...e, payload: { ...e.payload, lat: shown.lat, lon: shown.lon, heading: shown.heading, ...(aircraft ? { aircraft } : {}) } };
  }
}

/** Whether a feed's markers are forecast between positions: aircraft, an area's or one flight's. Buses and trains follow roads and rails a straight line would cut across. */
export const forecasts = (feedId: string): boolean => isAircraftFeed(feedId) || feedId.startsWith(FLIGHT_FEED);

/** A view's Motion for a feed sending every `everyMs`: forecast until the widget would say Paused (pausedAfterMs()). */
export const motionFor = (everyMs: number): Motion => new Motion(pausedAfterMs(everyMs), everyMs);

/** Forecast positions are drawn at most this often (about 30 a second), so many maps on a canvas stay light. */
export const MOTION_FRAME_MS = 33;
