import { describe, expect, it } from "vitest";
import { GtfsDecodeError, decodeVehiclePositions } from "./gtfsRealtime.js";
import { encode, vehicleFeed } from "./testkit.js";

describe("decodeVehiclePositions", () => {
  it("reads each vehicle's position, route, label, status and time", () => {
    const feed = decodeVehiclePositions(
      vehicleFeed([
        {
          id: "y1",
          lat: 42.35,
          lon: -71.06,
          bearing: 90,
          speed: 5,
          routeId: "66",
          label: "1234",
          status: 2,
          timestamp: 1_765_720_010,
          directionId: 1,
          stopId: "1123",
        },
        { id: "y2", lat: 42.4, lon: -71.1, routeId: "Red", status: 1 },
      ]),
    );
    expect(feed.timestamp).toBe(1_765_720_000);
    expect(feed.vehicles).toHaveLength(2);
    const [a, b] = feed.vehicles;
    expect(a).toMatchObject({
      entityId: "y1",
      vehicleId: "y1",
      label: "1234",
      routeId: "66",
      bearing: 90,
      speed: 5,
      stopped: false,
      timestamp: 1_765_720_010,
      directionId: 1,
      stopId: "1123",
    });
    expect(a!.lat).toBeCloseTo(42.35, 4);
    expect(a!.lon).toBeCloseTo(-71.06, 4);
    expect(b).toMatchObject({ routeId: "Red", bearing: null, speed: null, stopped: true, timestamp: null, label: null, directionId: null, stopId: null });
  });

  it("skips fields it doesn't know, of every wire type", () => {
    const bytes = encode([
      { n: 9, varint: 7 },
      { n: 10, double: 1.5 },
      { n: 11, float: 2.5 },
      { n: 12, string: "extension" },
      {
        n: 2,
        message: [
          { n: 99, string: "unknown" },
          { n: 1, string: "e1" },
          {
            n: 4,
            message: [
              {
                n: 2,
                message: [
                  { n: 1, float: 1 },
                  { n: 2, float: 2 },
                  { n: 4, double: 12345 },
                ],
              },
              { n: 6, varint: 3 },
            ],
          },
        ],
      },
    ]);
    const feed = decodeVehiclePositions(bytes);
    expect(feed.vehicles).toHaveLength(1);
    expect(feed.vehicles[0]!.entityId).toBe("e1");
  });

  it("reads coordinates given as doubles", () => {
    const bytes = encode([
      {
        n: 2,
        message: [
          { n: 1, string: "e" },
          {
            n: 4,
            message: [
              {
                n: 2,
                message: [
                  { n: 1, double: 51.5 },
                  { n: 2, double: -0.12 },
                ],
              },
            ],
          },
        ],
      },
    ]);
    expect(decodeVehiclePositions(bytes).vehicles[0]).toMatchObject({ lat: 51.5, lon: -0.12 });
  });

  it("leaves out deleted entities, trip updates, alerts, and vehicles without a position", () => {
    const bytes = encode([
      {
        n: 2,
        message: [
          { n: 1, string: "gone" },
          { n: 2, varint: 1 },
          {
            n: 4,
            message: [
              {
                n: 2,
                message: [
                  { n: 1, float: 1 },
                  { n: 2, float: 2 },
                ],
              },
            ],
          },
        ],
      },
      {
        n: 2,
        message: [
          { n: 1, string: "trip" },
          { n: 3, message: [{ n: 1, message: [{ n: 1, string: "t" }] }] },
        ],
      },
      {
        n: 2,
        message: [
          { n: 1, string: "nopos" },
          { n: 4, message: [{ n: 8, message: [{ n: 1, string: "v" }] }] },
        ],
      },
      {
        n: 2,
        message: [
          { n: 1, string: "nolon" },
          { n: 4, message: [{ n: 2, message: [{ n: 1, float: 1 }] }] },
        ],
      },
    ]);
    expect(decodeVehiclePositions(bytes).vehicles).toEqual([]);
  });

  it("reads an empty feed", () => {
    expect(decodeVehiclePositions(new Uint8Array())).toEqual({ timestamp: null, vehicles: [] });
  });

  it("refuses truncated or broken bytes", () => {
    const good = vehicleFeed([{ id: "y1", lat: 1, lon: 2 }]);
    expect(() => decodeVehiclePositions(good.subarray(0, good.length - 3))).toThrow(GtfsDecodeError);
    expect(() => decodeVehiclePositions(new Uint8Array([0x80, 0x80]))).toThrow(GtfsDecodeError);
    expect(() => decodeVehiclePositions(new Uint8Array([0x0b]))).toThrow(GtfsDecodeError); // wire type 3 (groups)
    expect(() => decodeVehiclePositions(new Uint8Array([0x12, 0x7f, 0x00]))).toThrow(GtfsDecodeError); // length past the end
  });
});
