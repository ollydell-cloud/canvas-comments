import { describe, expect, it } from "vitest";
import { LIMITS, type Shape } from "../../shared/protocol.js";
import { flatLines, joined, ringsOf, seenOutline, throughPoints } from "../../shared/path.js";
import { curved, curvingOf, NOTHING_DRAWN, penTarget, pickedIn, withHandle, withMiddle, withoutLast, withoutPoint, withPoint } from "./pen.js";

const triangle = [0, 0, 100, 0, 50, 80];

describe("penTarget", () => {
  it("adds a point anywhere but on the first or last", () => {
    expect(penTarget([], { x: 0, y: 0 }, 10)).toBe("add");
    expect(penTarget(triangle, { x: 100, y: 0 }, 10)).toBe("add"); // the second: lines can cross and meet
    expect(penTarget(triangle, { x: 0, y: 11 }, 10)).toBe("add");
  });
  it("closes the shape on its first point, once there are three", () => {
    expect(penTarget(triangle, { x: 6, y: 8 }, 10)).toBe("close");
    expect(penTarget([0, 0, 100, 0], { x: 0, y: 0 }, 10)).toBe("add");
  });
  it("ends the line on its last point, once there are two", () => {
    expect(penTarget([0, 0, 100, 0], { x: 97, y: 0 }, 10)).toBe("finish");
    expect(penTarget([0, 0], { x: 0, y: 0 }, 10)).toBe("add");
  });
});

describe("drawing", () => {
  const one = withPoint(NOTHING_DRAWN, { x: 0, y: 0 });
  it("adds a point, but not on top of the last", () => {
    const two = withPoint(one, { x: 5, y: 6 });
    expect(two).toEqual({ points: [0, 0, 5, 6], curves: [0, 0, 0, 0, 0, 0, 0, 0] });
    expect(withPoint(two, { x: 5, y: 6 })).toBe(two);
  });
  it("curves through a point that's dragged, the same both ways, and takes it back whole", () => {
    const two = withPoint(one, { x: 50, y: 0 }, { x: 10, y: -4 });
    expect(two.curves.slice(4)).toEqual([-10, 4, 10, -4]);
    expect(withoutLast(two)).toEqual(one);
  });
  it("stops at the most a shape can have", () => {
    const full = { points: Array.from({ length: LIMITS.shapePointsMax * 2 }, (_, i) => i), curves: [] };
    expect(withPoint(full, { x: -5, y: -5 })).toBe(full);
  });
});

describe("a freeform shape's picked point", () => {
  const shape = { id: "s", x: 10, y: 20, w: 100, h: 80, rotation: 0, points: triangle, closed: false } as Shape;
  it("is the one picked in that shape, while it's there", () => {
    expect(pickedIn(shape, { id: "s", index: 2 })).toEqual({ index: 2, canGo: true });
    for (const edit of [null, { id: "s", index: null }, { id: "s", index: 3 }, { id: "other", index: 1 }]) expect(pickedIn(shape, edit).index).toBeNull();
  });
  it("can't go when too few would be left", () => {
    expect(pickedIn({ ...shape, closed: true }, { id: "s", index: 2 }).canGo).toBe(false);
  });
  it("goes without moving the others", () => {
    expect(withoutPoint(shape, 2)).toMatchObject({ x: 10, y: 19.5, w: 100, h: 1, points: [0, 0, 100, 0] });
  });
});

describe("a freeform shape's curves", () => {
  const drawn = [0, 0, 100, 0, 100, 100, 0, 100];
  const square = { id: "s", closed: true, rotation: 0, ...throughPoints({ points: drawn }, 0) } as Shape;
  const round = { ...square, ...curved(square, null) };

  it("are added to all its points and taken away again, leaving them where they are", () => {
    expect(curvingOf(square, null)).toEqual({ straightens: false, can: true });
    expect(curvingOf(round, null).straightens).toBe(true);
    seenOutline(round).points.forEach((n, i) => expect(n).toBeCloseTo(drawn[i]!, 0));
    const straight = curved(round, null);
    expect(straight.curves).toBeNull();
    expect(straight.w).toBeCloseTo(100, 0);
  });
  it("are added to one point, but not to a line's ends", () => {
    const one = { ...square, ...curved(square, 1) };
    expect([0, 1, 2, 3].map((i) => curvingOf(one, i).straightens)).toEqual([false, true, false, false]);
    expect(curved(one, 1).curves).toBeNull();
    expect(curvingOf({ ...square, closed: false }, 0).can).toBe(false);
    expect(curvingOf({ ...square, closed: false }, 1).can).toBe(true);
  });
  it("don't change when a point is added on one, the last side too", () => {
    const seen = seenOutline(round);
    const before = flatLines(seen, true)[0]!;
    for (const index of [1, 4]) {
      const after = flatLines(withMiddle(seen, index), true)[0]!;
      for (let i = 0; i < before.length; i += 2) {
        let nearest = Infinity;
        for (let k = 0; k < after.length; k += 2) nearest = Math.min(nearest, Math.hypot(after[k]! - before[i]!, after[k + 1]! - before[i + 1]!));
        expect(nearest).toBeLessThan(0.5);
      }
    }
  });
  it("turn on both sides of a point as one, unless a side is changed alone", () => {
    const outline = { points: [0, 0, 50, 0, 100, 0], curves: [0, 0, 0, 0, -10, 0, 20, 0, 0, 0, 0, 0] };
    expect(
      withHandle(outline, 1, "out", { x: 50, y: 30 }, false)
        .curves!.slice(4, 8)
        .map((n) => Math.round(n) || 0),
    ).toEqual([0, -10, 0, 30]);
    const alone = withHandle(outline, 1, "out", { x: 50, y: 30 }, true);
    expect(alone.curves!.slice(4, 8)).toEqual([-10, 0, 0, 30]);
    // At an angle now, they stay apart.
    expect(withHandle(alone, 1, "out", { x: 60, y: 30 }, false).curves!.slice(4, 6)).toEqual([-10, 0]);
  });
  it("reach across when a point between them goes", () => {
    const { curves } = withoutPoint(round, 0);
    expect(curves).toHaveLength(12);
    expect(Math.hypot(curves![8]!, curves![9]!)).toBeGreaterThan(0);
  });
});

describe("a shape with a hole", () => {
  const outer = [0, 0, 100, 0, 100, 100, 0, 100];
  const hole = [30, 30, 30, 70, 70, 70];
  const shape = { id: "s", closed: true, rotation: 0, ...throughPoints(joined([{ points: outer }, { points: hole }]), 0) } as Shape;
  const rings = (fields: Parameters<typeof ringsOf>[0]) => ringsOf(fields).map((r) => [...r.points]);

  it("gets a point on a side of either, the last sides too", () => {
    const seen = seenOutline(shape);
    expect(rings(withMiddle(seen, 4))).toEqual([[...outer, 0, 50], hole]);
    expect(rings(withMiddle(seen, 1))).toEqual([[0, 0, 50, 0, ...outer.slice(2)], hole]);
    expect(rings(withMiddle(seen, 7))).toEqual([outer, [...hole, 50, 50]]);
  });
  it("loses a point of one, and the other stays", () => {
    expect(rings(withoutPoint(shape, 1))).toEqual([[0, 0, 100, 100, 0, 100], hole]);
    expect(withoutPoint(shape, 1).starts).toEqual([3]);
  });
  it("loses the hole with any of its last three points", () => {
    for (const index of [4, 5, 6]) {
      expect(pickedIn(shape, { id: "s", index }).canGo).toBe(true);
      expect(withoutPoint(shape, index)).toMatchObject({ points: outer, starts: null });
    }
  });
  it("is curved within each outline, whole or a point at a time", () => {
    const round = { ...shape, ...curved(shape, null) };
    expect(round.starts).toEqual([4]);
    const alone = curved({ ...shape, ...throughPoints({ points: hole }, 0) } as Shape, 2).curves!.slice(8);
    const one = curved(shape, 6);
    expect(one.starts).toEqual([4]);
    expect(one.curves!.slice(24)).toEqual(alone);
    // Reaching across a point that goes, only its own neighbours are stretched.
    const less = withoutPoint(round, 3);
    expect(less.curves!.slice(12)).toEqual(round.curves!.slice(16));
  });
});
