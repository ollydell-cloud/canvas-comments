import { type RouteAirport, airportByCode } from "../../shared/protocol.js";
import { bankAngle, distanceKm, headingDeg, pointAlong } from "../../shared/geo.js";
import type { Clock, FeedSource } from "./hub.js";
import { realClock } from "./hub.js";
import type { RawEvent } from "./normalize.js";

/**
 * Made-up aircraft (geo_point) for `sim.aircraft`: flights between real European airports (AIRPORTS),
 * each with its route, so the aircraft views (markers by type and airline, the summary, the route and
 * its map, the table's Airline and route columns, searching by city or code) can be tried and tested
 * without adsb.lol, which is metered, or a network. Every flight starts at the same place each time,
 * so a test or a screenshot sees the same picture.
 *
 * Each one waits at its gate, flies its route's legs at an airliner's speeds (climbing out, cruising,
 * coming down), waits at each airport it lands at, and at the end flies the route back. Speeds are
 * real, so a summary's distance left and time to landing add up. The registrations are made up
 * ("SIM" in each), the airlines and airports real.
 */

/** A simulated flight: its callsign, ICAO type, made-up registration, ADS-B category and airports (IATA codes) in order. */
export interface SimFlight {
  callsign: string;
  type: string;
  reg: string;
  category: string;
  /** Its airports in order, at least two. */
  route: readonly string[];
  /** Its route isn't sent, as for a real flight the standing data doesn't know: it flies it all the same. */
  unknownRoute?: boolean;
  /** Where it starts: a fraction of its first leg (0 at the gate), so the picture has every phase. */
  start: number;
  /** Cruising speed over the ground, km/h, and altitude, metres. */
  cruise: number;
  altitude: number;
}

const JET = { cruise: 840, altitude: 11_000 };
const REGIONAL = { cruise: 760, altitude: 10_000 };
const PROP = { cruise: 500, altitude: 7_500 };
const LONG_HAUL = { cruise: 900, altitude: 11_600 };

/**
 * The flights. Between them they cover: an aircraft at its gate, climbing, cruising and descending;
 * a route with a stop (THY1A); a flight whose route isn't known (WZZ1QA); short and long legs, and a
 * long-haul one across the Atlantic (AAL100), whose route reaches far beyond the others;
 * more than eight airlines, so the map's airline colours have something to rank, and Other; jets,
 * regional jets and a turboprop.
 */
export const SIM_FLIGHTS: readonly SimFlight[] = [
  { callsign: "BAW432", type: "A320", reg: "G-SIMA", category: "A3", route: ["LHR", "AMS"], start: 0.45, ...JET },
  { callsign: "KLM1002", type: "B738", reg: "PH-SIM", category: "A3", route: ["AMS", "LHR"], start: 0.8, ...JET },
  { callsign: "DLH900", type: "A21N", reg: "D-ASIM", category: "A3", route: ["FRA", "LHR"], start: 0.2, ...JET },
  { callsign: "AFR1680", type: "A319", reg: "F-HSIM", category: "A3", route: ["CDG", "CPH"], start: 0.55, ...JET },
  { callsign: "EZY8231", type: "A20N", reg: "G-SIMB", category: "A3", route: ["LGW", "BCN"], start: 0.65, ...JET },
  { callsign: "RYR4QX", type: "B38M", reg: "EI-SIM", category: "A3", route: ["STN", "DUB"], start: 0.1, ...JET },
  { callsign: "SAS1502", type: "A20N", reg: "SE-SIM", category: "A3", route: ["CPH", "ARN"], start: 0, ...JET },
  { callsign: "SWR318", type: "BCS3", reg: "HB-SIM", category: "A3", route: ["ZRH", "LHR"], start: 0.92, ...JET },
  { callsign: "IBE3170", type: "A321", reg: "EC-SIM", category: "A3", route: ["MAD", "CDG"], start: 0.35, ...JET },
  { callsign: "THY1A", type: "A333", reg: "TC-SIM", category: "A5", route: ["IST", "VIE", "AMS"], start: 0.6, ...JET },
  { callsign: "KLC1365", type: "E190", reg: "PH-SIN", category: "A3", route: ["AMS", "HAM"], start: 0, ...REGIONAL },
  { callsign: "EIN154", type: "A320", reg: "EI-SIN", category: "A3", route: ["DUB", "LHR"], start: 0.5, ...JET },
  { callsign: "BEL7FX", type: "DH8D", reg: "OO-SIM", category: "A2", route: ["BRU", "MAN"], start: 0.3, ...PROP },
  { callsign: "TAP1366", type: "A20N", reg: "CS-SIM", category: "A3", route: ["LIS", "LHR"], start: 0.75, ...JET },
  { callsign: "AAL100", type: "B77W", reg: "N77SIM", category: "A5", route: ["JFK", "LHR"], start: 0.93, ...LONG_HAUL },
  { callsign: "WZZ1QA", type: "A21N", reg: "HA-SIM", category: "A3", route: ["BUD", "WAW"], start: 0.4, unknownRoute: true, ...JET },
];

/** An aircraft going round and round a circle, clockwise seen from above, with no callsign or route: known only by its registration. */
interface Circling {
  key: string;
  type: string;
  reg: string;
  category: string;
  centre: { lat: number; lon: number };
  radiusKm: number;
  /** km/h. */
  speed: number;
  altitude: number;
  /** Where it starts round the circle, radians from the top. */
  start: number;
}

/**
 * A helicopter going round London, gently banked; and a light aircraft circling over Reading, as a
 * survey or photo flight does, banked 30° (its circle's radius is what that bank gives at its speed),
 * so the 3D view has an aircraft clearly leaning into its turn.
 */
const CIRCLING: readonly Circling[] = [
  { key: "sim-heli", type: "EC35", reg: "G-SIMH", category: "A7", centre: { lat: 51.505, lon: -0.09 }, radiusKm: 6, speed: 200, altitude: 450, start: 0 },
  {
    key: "sim-orbit",
    type: "C208",
    reg: "G-SIMO",
    category: "A1",
    centre: { lat: 51.455, lon: -0.97 },
    radiusKm: (280 / 3.6) ** 2 / (9.81 * Math.tan(Math.PI / 6)) / 1000,
    speed: 280,
    altitude: 1500,
    start: 0,
  },
];

/** Seconds an aircraft waits at an airport before its next leg. */
export const TURNAROUND_S = 90;
/** Speeds at the ends of a leg, km/h: lifting off, and over the runway's threshold. */
const TAKEOFF_KMH = 290;
const LANDING_KMH = 260;
/** Km over which it speeds up after take-off and slows down before landing. */
const SPEED_UP_KM = 120;
const SLOW_DOWN_KM = 160;
/** Km over which it climbs to its cruising altitude, and comes down from it. */
const CLIMB_KM = 180;
const DESCENT_KM = 230;

/** The flight's airports as a route's airports (RouteAirport); its codes must be in AIRPORTS. */
export function simRoute(codes: readonly string[]): RouteAirport[] {
  return codes.map((code) => {
    const a = airportByCode(code);
    if (!a) throw new Error(`Not an airport in AIRPORTS: ${code}`);
    return { code: a.code, iata: a.code, name: a.name, city: a.city, country: a.country, lat: a.lat, lon: a.lon };
  });
}

/**
 * Its speed over the ground (km/h), altitude (m) and climb (m/s, negative coming down), `at` km into
 * a leg `total` km long. It climbs and comes down at a steady slope, so its climb is that slope times its speed.
 */
export function legProfile(flight: Pick<SimFlight, "cruise" | "altitude">, at: number, total: number): { speed: number; altitude: number; climb: number } {
  const left = Math.max(0, total - at);
  const speed = Math.min(
    flight.cruise,
    TAKEOFF_KMH + (flight.cruise - TAKEOFF_KMH) * Math.min(1, at / SPEED_UP_KM),
    LANDING_KMH + (flight.cruise - LANDING_KMH) * Math.min(1, left / SLOW_DOWN_KM),
  );
  const up = at / CLIMB_KM;
  const down = left / DESCENT_KM;
  const altitude = flight.altitude * Math.min(1, up, down);
  // Metres a km, times km a second.
  const slope = up < 1 && up <= down ? flight.altitude / CLIMB_KM : down < 1 ? -flight.altitude / DESCENT_KM : 0;
  return { speed, altitude, climb: (slope * speed) / 3600 };
}

export interface SimAircraftOptions {
  clock?: Clock;
}

/** Aircraft (geo_point): SIM_FLIGHTS and the CIRCLING aircraft, every second. */
export function simulatedAircraft({ clock = realClock }: SimAircraftOptions = {}): FeedSource {
  return {
    start(emit) {
      const flights = SIM_FLIGHTS.map((flight, n) => {
        const route = simRoute(flight.route);
        return {
          flight,
          route,
          /** Its stand at each airport: a little apart, so aircraft waiting at one don't hide each other. */
          stand: { lat: Math.sin(n * 2.4) * 0.004, lon: Math.cos(n * 2.4) * 0.006 },
          leg: 0,
          /** Km into the leg. */
          at: flight.start * distanceKm(route[0]!, route[1]!),
          /** Seconds left at the gate; the leg starts when it's 0. */
          waiting: flight.start === 0 ? TURNAROUND_S : 0,
        };
      });
      const angles = CIRCLING.map((c) => c.start);

      const where = (f: (typeof flights)[number]): RawEvent => {
        const from = f.route[f.leg]!;
        const to = f.route[f.leg + 1]!;
        const total = distanceKm(from, to);
        const facts = { type: f.flight.type, reg: f.flight.reg, category: f.flight.category, ...(f.flight.unknownRoute ? {} : { route: f.route }) };
        if (f.waiting > 0) {
          return {
            key: f.flight.callsign,
            ts: clock.now(),
            payload: {
              lat: from.lat + f.stand.lat,
              lon: from.lon + f.stand.lon,
              heading: headingDeg(from, to),
              speed: 0,
              label: f.flight.callsign,
              aircraft: { ...facts, altitude: null, ground: true, roll: null, climb: null },
            },
          };
        }
        const p = pointAlong(from, to, total > 0 ? f.at / total : 1);
        const ahead = pointAlong(from, to, total > 0 ? Math.min(1, (f.at + 1) / total) : 1);
        const { speed, altitude, climb } = legProfile(f.flight, f.at, total);
        return {
          key: f.flight.callsign,
          ts: clock.now(),
          payload: {
            lat: p.lat,
            lon: p.lon,
            heading: distanceKm(p, ahead) > 0.01 ? headingDeg(p, ahead) : headingDeg(from, to),
            speed,
            label: f.flight.callsign,
            // Along a great circle its track hardly turns: wings level.
            aircraft: { ...facts, altitude, ground: false, roll: 0, climb },
          },
        };
      };

      const circling = (c: Circling, angle: number): RawEvent => {
        const { centre, radiusKm } = c;
        const kmPerLon = 111.32 * Math.cos((centre.lat * Math.PI) / 180);
        // Degrees a second round its circle, clockwise: a turn to the right.
        const turnRate = ((c.speed / 3600 / radiusKm) * 180) / Math.PI;
        return {
          key: c.key,
          ts: clock.now(),
          payload: {
            lat: centre.lat + (radiusKm * Math.cos(angle)) / 111.32,
            lon: centre.lon + (radiusKm * Math.sin(angle)) / kmPerLon,
            // Going round clockwise, seen from above: at the top of the circle it heads east.
            heading: ((angle * 180) / Math.PI + 90) % 360,
            speed: c.speed,
            label: c.reg,
            aircraft: {
              type: c.type,
              reg: c.reg,
              category: c.category,
              altitude: c.altitude,
              ground: false,
              roll: bankAngle(turnRate, c.speed),
              climb: 0,
            },
          },
        };
      };

      const all = () => [...flights.map(where), ...CIRCLING.map((c, i) => circling(c, angles[i]!))];
      emit(all());
      return clock.every(1000, () => {
        for (const f of flights) {
          if (f.waiting > 0) {
            f.waiting--;
            continue;
          }
          const total = distanceKm(f.route[f.leg]!, f.route[f.leg + 1]!);
          f.at += legProfile(f.flight, f.at, total).speed / 3600;
          if (f.at < total) continue;
          // Landed: wait, then fly the next leg, or the route back from the last airport.
          f.at = 0;
          f.waiting = TURNAROUND_S;
          if (++f.leg >= f.route.length - 1) {
            f.route = [...f.route].reverse();
            f.leg = 0;
          }
        }
        CIRCLING.forEach((c, i) => (angles[i] = (angles[i]! + c.speed / 3600 / c.radiusKm) % (Math.PI * 2)));
        emit(all());
      });
    },
  };
}
