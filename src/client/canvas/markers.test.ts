import { describe, expect, it } from "vitest";
import { VEHICLE_KINDS, type GeoPoint } from "../../shared/protocol.js";
import { MARKERS, VEHICLE_NAMES, markerFor } from "./markers.js";

const at = (extra: Partial<GeoPoint>): GeoPoint => ({ lat: 0, lon: 0, ...extra }) as GeoPoint;

describe("markers", () => {
  it("has a path and a name for every vehicle kind", () => {
    for (const kind of VEHICLE_KINDS) {
      expect(MARKERS[kind]).toMatch(/^M/);
      expect(VEHICLE_NAMES[kind]).toBeTruthy();
    }
  });

  it("gives a vehicle the marker of its kind", () => {
    expect(markerFor(at({ vehicle: "truck" }))?.kind).toBe("truck");
    expect(markerFor(at({ vehicle: "tanker" }))?.kind).toBe("tanker");
  });

  it("draws bigger vehicles bigger", () => {
    const size = (vehicle: GeoPoint["vehicle"]) => markerFor(at({ vehicle }))!.size;
    expect(size("ship")).toBeGreaterThan(size("boat"));
    expect(size("truck")).toBeGreaterThan(size("car"));
  });

  it("gives an aircraft an aircraft marker, even of an unknown type", () => {
    const aircraft = { type: "ZZZZ", reg: null, category: null, altitude: null, ground: false, roll: null, climb: null };
    expect(["jet", "prop", "heli"]).toContain(markerFor(at({ aircraft }))?.kind);
  });

  it("gives a point with no kind no marker", () => {
    expect(markerFor(at({}))).toBeNull();
  });
});
