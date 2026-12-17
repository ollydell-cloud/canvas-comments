import type { FeedSource, Clock } from "./hub.js";
import { realClock } from "./hub.js";
import type { RawEvent } from "./normalize.js";
import { simulatedAircraft } from "./simulatedAircraft.js";

/**
 * Made-up feeds, at least one per kind of data, so widgets can be tried and tested without an outside
 * service or a key. They behave like real ones: each sends its current state when it starts, then
 * updates at its own rate, with its own shape of data that normalize() turns into FeedEvents.
 * The place, routes, symbols and messages are invented. The aircraft, in simulatedAircraft.ts, fly
 * between real airports.
 */

/** Where the made-up buses run: an invented town, at an arbitrary spot on the map. */
const TOWN = { lat: 52.0, lon: 5.0 };
/** Degrees of longitude per degree of latitude there, so routes look round rather than squashed. */
const LON_SCALE = 1 / Math.cos((TOWN.lat * Math.PI) / 180);

interface Route {
  name: string;
  /** A closed loop of points, in degrees. */
  points: { lat: number; lon: number }[];
}

/** Five loops through the town, of different shapes and sizes: some cross the centre, some go round it. */
function routes(): Route[] {
  const loop = (name: string, cx: number, cy: number, rx: number, ry: number, wobble: number, phase: number): Route => {
    const points = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = 1 + wobble * Math.sin(3 * a + phase);
      points.push({ lat: TOWN.lat + cy + ry * r * Math.sin(a), lon: TOWN.lon + (cx + rx * r * Math.cos(a)) * LON_SCALE });
    }
    return { name, points };
  };
  return [
    loop("1", 0, 0, 0.05, 0.03, 0.1, 0),
    loop("2", 0.02, 0.01, 0.025, 0.045, 0.15, 1),
    loop("3", -0.03, -0.01, 0.03, 0.02, 0.2, 2),
    loop("4", 0.01, -0.025, 0.06, 0.015, 0.05, 3),
    loop("5", -0.01, 0.02, 0.02, 0.02, 0.25, 4),
  ];
}

/** Distance between two points in km (flat-earth approximation: fine across a town). */
function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dy = (b.lat - a.lat) * 111.32;
  const dx = ((b.lon - a.lon) / LON_SCALE) * 111.32;
  return Math.hypot(dx, dy);
}

/** Degrees clockwise from north, from a to b. */
function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dy = b.lat - a.lat;
  const dx = (b.lon - a.lon) / LON_SCALE;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

export interface SimOptions {
  clock?: Clock;
  random?: () => number;
}

/** Buses (geo_point): six on each of five routes, moving at town speeds with stops, every second. */
export function simulatedVehicles({ clock = realClock, random = Math.random }: SimOptions = {}): FeedSource {
  return {
    start(emit) {
      const lines = routes().map((route) => {
        const lengths = route.points.map((p, i) => km(p, route.points[(i + 1) % route.points.length]!));
        return { route, lengths, total: lengths.reduce((a, b) => a + b, 0) };
      });
      const buses = lines.flatMap((line, r) =>
        Array.from({ length: 6 }, (_, n) => ({
          id: `bus-${line.route.name}-${n + 1}`,
          line: r,
          /** How far round the loop, in km. */
          at: (n / 6) * line.total + random() * 0.3,
          speed: 20 + random() * 15,
          /** Seconds left at a stop. */
          stopped: 0,
        })),
      );
      const where = (bus: (typeof buses)[number]): RawEvent => {
        const { route, lengths, total } = lines[bus.line]!;
        let d = ((bus.at % total) + total) % total;
        let i = 0;
        while (d > lengths[i]! && i < lengths.length - 1) d -= lengths[i++]!;
        const a = route.points[i]!;
        const b = route.points[(i + 1) % route.points.length]!;
        const t = lengths[i]! > 0 ? d / lengths[i]! : 0;
        return {
          key: bus.id,
          ts: clock.now(),
          payload: {
            lat: a.lat + (b.lat - a.lat) * t,
            lon: a.lon + (b.lon - a.lon) * t,
            heading: bearing(a, b),
            speed: bus.stopped > 0 ? 0 : bus.speed,
            label: `Route ${route.name}`,
            vehicle: "bus",
          },
        };
      };
      emit(buses.map(where));
      return clock.every(1000, () => {
        for (const bus of buses) {
          if (bus.stopped > 0) {
            bus.stopped--;
            continue;
          }
          if (random() < 0.04) bus.stopped = 2 + Math.floor(random() * 5); // a bus stop
          bus.speed = Math.min(45, Math.max(12, bus.speed + (random() - 0.5) * 6));
          bus.at += bus.speed / 3600; // km in one second
        }
        emit(buses.map(where));
      });
    },
  };
}

/** The made-up symbols and where their prices start. */
export const SIM_SYMBOLS = [
  { key: "NORD", price: 42 },
  { key: "KITE", price: 118 },
  { key: "OPAL", price: 7.5 },
  { key: "VEGA", price: 260 },
];

/** Prices (price_tick): four symbols on random walks, each ticking about three times a second. */
export function simulatedPrices({ clock = realClock, random = Math.random }: SimOptions = {}): FeedSource {
  return {
    start(emit) {
      const prices = SIM_SYMBOLS.map((s) => ({ ...s, drift: 0 }));
      emit(prices.map((p) => ({ key: p.key, ts: clock.now(), payload: { price: p.price } })));
      return clock.every(200, () => {
        const ticks: RawEvent[] = [];
        for (const p of prices) {
          if (random() < 0.4) continue;
          // A random walk with a slowly wandering trend: moves of about 0.1%, so a minute shows a shape.
          p.drift = Math.max(-0.0004, Math.min(0.0004, p.drift + (random() - 0.5) * 0.0001));
          p.price *= 1 + p.drift + (random() - 0.5) * 0.002;
          ticks.push({ key: p.key, ts: clock.now(), payload: { price: p.price } });
        }
        if (ticks.length) emit(ticks);
      });
    },
  };
}

const ALERTS: { level: "info" | "warning" | "critical"; text: string }[] = [
  { level: "info", text: "Route {r}: running to timetable." },
  { level: "info", text: "Route {r}: extra bus added for the evening peak." },
  { level: "info", text: "Route {r}: stop at the market moved 50 m for works." },
  { level: "warning", text: "Route {r}: delays of up to 10 minutes after a breakdown." },
  { level: "warning", text: "Route {r}: diverted around a closed street." },
  { level: "warning", text: "Route {r}: busy, expect standing room only." },
  { level: "critical", text: "Route {r}: suspended between the station and the bridge." },
];

/** Service alerts (status_event): a made-up message every three to eight seconds, mostly routine. */
export function simulatedAlerts({ clock = realClock, random = Math.random }: SimOptions = {}): FeedSource {
  return {
    start(emit) {
      let n = 0;
      let stopped = false;
      let cancel = () => {};
      const pick = (): RawEvent => {
        const roll = random();
        const pool = ALERTS.filter((a) => a.level === (roll < 0.65 ? "info" : roll < 0.93 ? "warning" : "critical"));
        const alert = pool[Math.floor(random() * pool.length)]!;
        return { key: `alert-${++n}`, ts: clock.now(), payload: { level: alert.level, text: alert.text.replace("{r}", String(1 + Math.floor(random() * 5))) } };
      };
      emit([pick(), pick(), pick()]); // a few to start with, so the table isn't empty
      const next = () => {
        cancel = clock.after(3000 + random() * 5000, () => {
          if (stopped) return;
          emit([pick()]);
          next();
        });
      };
      next();
      return () => {
        stopped = true;
        cancel();
      };
    },
  };
}

/** Counters (counter): riders today, rising through the day, and buses in service, every second. */
export function simulatedRiders({ clock = realClock, random = Math.random }: SimOptions = {}): FeedSource {
  return {
    start(emit) {
      let riders = 8000 + Math.floor(random() * 4000);
      let inService = 30;
      const now = (): RawEvent[] => [
        { key: "riders", ts: clock.now(), payload: { value: riders, label: "Riders today" } },
        { key: "vehicles", ts: clock.now(), payload: { value: inService, label: "Buses in service" } },
      ];
      emit(now());
      return clock.every(1000, () => {
        riders += Math.floor(random() * 14);
        if (random() < 0.05) inService = Math.max(27, Math.min(30, inService + (random() < 0.5 ? -1 : 1)));
        emit(now());
      });
    },
  };
}

/** Every simulated feed, by feed id (FEEDS in shared/protocol.ts). */
export function simulatedSources(options: SimOptions = {}): Record<string, FeedSource> {
  return {
    "sim.vehicles": simulatedVehicles(options),
    "sim.prices": simulatedPrices(options),
    "sim.alerts": simulatedAlerts(options),
    "sim.riders": simulatedRiders(options),
    "sim.aircraft": simulatedAircraft(options),
  };
}
