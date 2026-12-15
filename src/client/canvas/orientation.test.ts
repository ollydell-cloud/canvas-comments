import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { axesOf, dragged, wrapDegrees } from "./orientation.js";

describe("model orientation", () => {
  it("wraps angles into −180 to 180, in whole degrees", () => {
    expect(wrapDegrees(0)).toBe(0);
    expect(wrapDegrees(190)).toBe(-170);
    expect(wrapDegrees(-190)).toBe(170);
    expect(wrapDegrees(180)).toBe(-180);
    expect(wrapDegrees(720.4)).toBe(0);
  });

  it("turns about y across the pad and about x down it", () => {
    expect(dragged({ x: 0, y: 170, z: 5 }, 20, -10)).toEqual({ x: -10, y: -170, z: 5 });
  });

  it("finds the axes as three.js turns them", () => {
    for (const o of [
      { x: 25, y: -30, z: 0 },
      { x: 90, y: 45, z: -120 },
      { x: -170, y: 10, z: 60 },
    ]) {
      const euler = new THREE.Euler(o.x * (Math.PI / 180), o.y * (Math.PI / 180), o.z * (Math.PI / 180), "XYZ");
      const axes = axesOf(o);
      for (const [key, unit] of [
        ["x", new THREE.Vector3(1, 0, 0)],
        ["y", new THREE.Vector3(0, 1, 0)],
        ["z", new THREE.Vector3(0, 0, 1)],
      ] as const) {
        const v = unit.applyEuler(euler);
        expect(axes[key][0]).toBeCloseTo(v.x, 6);
        expect(axes[key][1]).toBeCloseTo(v.y, 6);
        expect(axes[key][2]).toBeCloseTo(v.z, 6);
      }
    }
  });
});
