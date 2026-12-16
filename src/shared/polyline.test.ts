import { describe, expect, it } from "vitest";
import { decodePolyline, encodePolyline } from "./polyline.js";

describe("polylines", () => {
  it("encodes Google's example, and decodes what it encodes", () => {
    const points = [
      { lat: 38.5, lon: -120.2 },
      { lat: 40.7, lon: -120.95 },
      { lat: 43.252, lon: -126.453 },
    ];
    expect(encodePolyline(points)).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(decodePolyline(encodePolyline(points))).toEqual(points);
    expect(encodePolyline([])).toBe("");
  });
});
