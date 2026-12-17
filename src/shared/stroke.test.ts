import { describe, expect, it } from "vitest";
import { LIMITS } from "./protocol.js";
import { boundsOfPoints, eraseStroke, simplifyStroke } from "./stroke.js";

/** A straight line along y = 0 from x = 0 to x = 100. */
const LINE = [0, 0, 100, 0];

describe("erasing part of a stroke", () => {
  it("cuts a line in two where the eraser crosses it", () => {
    const pieces = eraseStroke(LINE, 2, [50, -20, 50, 20], 5)!;
    expect(pieces).toHaveLength(2);
    const [left, right] = pieces.map(boundsOfPoints);
    // Rubbed out within the eraser's radius plus half the line's thickness (6) of x = 50.
    expect(left![0]).toBeCloseTo(0);
    expect(left![2]).toBeGreaterThan(42);
    expect(left![2]).toBeLessThanOrEqual(44);
    expect(right![0]).toBeGreaterThanOrEqual(56);
    expect(right![0]).toBeLessThan(58);
    expect(right![2]).toBeCloseTo(100);
  });

  it("leaves a line it doesn't touch alone", () => {
    expect(eraseStroke(LINE, 2, [50, 20, 60, 20], 5)).toBeNull();
    // Far away, and the box test skips it.
    expect(eraseStroke(LINE, 2, [500, 500], 5)).toBeNull();
  });

  it("shortens a line from its end", () => {
    const pieces = eraseStroke(LINE, 2, [100, 0], 10)!;
    expect(pieces).toHaveLength(1);
    expect(boundsOfPoints(pieces[0]!)[2]).toBeLessThanOrEqual(89);
  });

  it("rubs out all of a line along it, and a dot it touches", () => {
    expect(eraseStroke(LINE, 2, [-10, 0, 110, 0], 5)).toEqual([]);
    expect(eraseStroke([10, 10], 4, [12, 10], 1)).toEqual([]);
    expect(eraseStroke([10, 10], 4, [20, 10], 1)).toBeNull();
  });

  it("follows a curve, keeping few points", () => {
    const arc: number[] = [];
    for (let i = 0; i <= 200; i++) arc.push(Math.cos((i / 200) * Math.PI) * 100, Math.sin((i / 200) * Math.PI) * 100);
    const pieces = eraseStroke(arc, 4, [0, 80, 0, 120], 5)!;
    expect(pieces).toHaveLength(2);
    for (const piece of pieces) {
      expect(piece.length / 2).toBeLessThanOrEqual(LIMITS.strokePointsMax);
      for (let i = 0; i < piece.length; i += 2) expect(Math.hypot(piece[i]!, piece[i + 1]!)).toBeCloseTo(100, 0);
    }
  });
});

describe("simplifying a stroke", () => {
  it("drops points on a straight line, and keeps at most strokePointsMax", () => {
    expect(simplifyStroke([0, 0, 5, 0, 10, 0], 0.5)).toEqual([0, 0, 10, 0]);
    const zigzag = Array.from({ length: 6000 }, (_, i) => (i % 2 === 0 ? i : (i % 4) * 3));
    expect(simplifyStroke(zigzag, 0.01).length / 2).toBeLessThanOrEqual(LIMITS.strokePointsMax);
  });
});
