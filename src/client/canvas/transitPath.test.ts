import { describe, expect, it } from "vitest";
import type { TransitRoute } from "../../shared/protocol.js";
import { decodePolyline, nearestSegment, transitLine } from "./transitPath.js";

/** Encodes points as Google's polyline format, to build test shapes. */
function encode(points: [number, number][]): string {
  let out = "";
  let last = [0, 0];
  for (const p of points) {
    for (const i of [0, 1]) {
      let v = Math.round(p[i]! * 1e5) - Math.round(last[i]! * 1e5);
      v = v < 0 ? ~(v << 1) : v << 1;
      while (v >= 0x20) {
        out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
        v >>= 5;
      }
      out += String.fromCharCode(v + 63);
    }
    last = p;
  }
  return out;
}

describe("decodePolyline", () => {
  it("reads Google's example, and stops at a broken end", () => {
    const points = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(points).toEqual([
      { lat: 38.5, lon: -120.2 },
      { lat: 40.7, lon: -120.95 },
      { lat: 43.252, lon: -126.453 },
    ]);
    expect(decodePolyline("_p~iF~ps|U_ulL")).toHaveLength(1);
    expect(decodePolyline("")).toEqual([]);
  });
});

describe("nearestSegment", () => {
  it("finds the segment a point is beside", () => {
    const path = [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 1 },
      { lat: 1, lon: 1 },
    ];
    expect(nearestSegment(path, { lat: 0.1, lon: 0.5 }).index).toBe(0);
    expect(nearestSegment(path, { lat: 0.6, lon: 1.1 }).index).toBe(1);
  });
});

describe("transitLine", () => {
  // A line north to south (direction 0) and back (1), and a short pattern that turns at the middle.
  const south = encode([
    [42.44, -71.07],
    [42.4, -71.07],
    [42.36, -71.07],
  ]);
  const north = encode([
    [42.36, -71.07],
    [42.4, -71.07],
    [42.44, -71.07],
  ]);
  const short = encode([
    [42.44, -71.07],
    [42.4, -71.07],
  ]);
  const route: TransitRoute = {
    id: "Orange",
    name: "Orange Line",
    color: "#ED8B00",
    destinations: ["Forest Hills", "Oak Grove"],
    patterns: [
      { direction: 0, name: "Short", typicality: 3, shape: short, stops: ["n0", "m0"] },
      { direction: 0, name: "South", typicality: 1, shape: south, stops: ["n0", "m0", "s0"] },
      { direction: 1, name: "North", typicality: 1, shape: north, stops: ["s1", "m1", "n1"] },
    ],
    stops: {
      n0: { name: "Oak Grove", lat: 42.44, lon: -71.07 },
      m0: { name: "Malden", lat: 42.4, lon: -71.07 },
      s0: { name: "Forest Hills", lat: 42.36, lon: -71.07 },
      s1: { name: "Forest Hills", lat: 42.36, lon: -71.07 },
      m1: { name: "Malden", lat: 42.4, lon: -71.07 },
      n1: { name: "Oak Grove", lat: 42.44, lon: -71.07 },
    },
  };
  const at = { lat: 42.42, lon: -71.07 };

  it("takes the usual pattern in the vehicle's direction, split where it is, with its next stop", () => {
    const line = transitLine(route, { route: "Orange", direction: 0, stop: "m0", at: false }, at)!;
    expect(line.stops.map((s) => s.id)).toEqual(["n0", "m0", "s0"]);
    expect(line.next).toBe(1);
    expect(line.towards).toBe("Forest Hills");
    expect(line.behind.at(-1)).toEqual(at);
    expect(line.ahead[0]).toEqual(at);
    expect(line.ahead).toHaveLength(3);
    expect(transitLine(route, { route: "Orange", direction: 1, stop: "n1", at: false }, at)!.towards).toBe("Oak Grove");
  });

  it("prefers the patterns that call at its stop, and copes without a direction or stop", () => {
    const only = { ...route, patterns: route.patterns.slice(0, 1).concat({ ...route.patterns[1]!, stops: ["s0"] }) };
    expect(transitLine(only, { route: "Orange", direction: 0, stop: "m0", at: true }, at)!.stops.map((s) => s.id)).toEqual(["n0", "m0"]);
    const line = transitLine(route, { route: "Orange", direction: null, stop: null, at: false }, at)!;
    expect(line.next).toBe(-1);
    expect(transitLine({ ...route, patterns: [] }, { route: "Orange", direction: 0, stop: null, at: false }, at)).toBeNull();
  });

  it("takes the stop from the route's timetable when the vehicle doesn't say", () => {
    const line = transitLine({ ...route, next: "s0", at: true }, { route: "Orange", direction: 0, stop: null, at: false }, at)!;
    expect([line.next, line.at]).toEqual([2, true]);
    expect(transitLine({ ...route, next: "s0", at: true }, { route: "Orange", direction: 0, stop: "m0", at: false }, at)!.next).toBe(1);
  });
});
