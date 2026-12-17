import { describe, expect, it } from "vitest";
import { aircraftType, knownTypes } from "../aircraft.js";
import { markerKind, markerSize, sideView } from "./aircraftShapes.js";

describe("sideView", () => {
  it("draws every known type inside a box a little longer than the aircraft", () => {
    for (const code of knownTypes()) {
      const t = aircraftType(code)!;
      const { parts, box } = sideView(t.shape, t.length, 5);
      expect(parts.length, code).toBeGreaterThan(4);
      for (const part of parts) expect(part.d, code).not.toMatch(/NaN|Infinity/);
      expect(box.w, code).toBeGreaterThan(t.length);
      // Rotors and propellers stick out a little; nothing much further.
      expect(box.w, code).toBeLessThan(t.length * 1.4);
      expect(box.h, code).toBeGreaterThan(t.shape.body);
      expect(box.h, code).toBeLessThan(t.length);
    }
  });

  it("draws one fin for every known type, its leading edge rising backwards, for an airline's colours", () => {
    for (const code of knownTypes()) {
      const t = aircraftType(code)!;
      const { parts, fin } = sideView(t.shape, t.length, 5);
      expect(
        parts.filter((p) => p.kind === "fin"),
        code,
      ).toHaveLength(1);
      const [[ax, ay], [bx, by]] = fin!.lead;
      expect(bx, code).toBeGreaterThan(ax);
      expect(by, code).toBeLessThan(ay);
      expect(fin!.chord, code).toBeGreaterThan(0);
      expect(fin!.chord, code).toBeLessThan(t.length / 3);
    }
  });
});

describe("markers", () => {
  it("picks an outline and a size from the type", () => {
    expect(markerKind(aircraftType("B738")!.shape)).toBe("jet");
    expect(markerKind(aircraftType("DH8D")!.shape)).toBe("prop");
    expect(markerKind(aircraftType("C172")!.shape)).toBe("prop");
    expect(markerKind(aircraftType("EC35")!.shape)).toBe("heli");
    expect(markerSize(72.7)).toBeGreaterThan(markerSize(39.5));
    expect(markerSize(39.5)).toBeGreaterThan(markerSize(8.3));
    expect(markerSize(8.3)).toBeGreaterThanOrEqual(13);
  });
});
