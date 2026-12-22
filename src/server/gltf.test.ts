import { describe, expect, it } from "vitest";
import { glbProblem, triangleCount, wrapGltf } from "../shared/gltf.js";
import { LIMITS } from "../shared/protocol.js";

/** A model of `corners` corners, its mesh used by `nodes` nodes. */
const model = (corners: number, nodes = 1, primitive: object = {}) => ({
  asset: { version: "2.0" },
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, ...primitive }] }],
  accessors: [{ count: corners }, { count: 6 }],
  nodes: Array.from({ length: nodes }, () => ({ mesh: 0 })),
});

describe("a glTF file's triangles", () => {
  it("are counted from its corners or its indices, once for each node", () => {
    expect(triangleCount(model(30))).toBe(10);
    expect(triangleCount(model(30, 3))).toBe(30);
    expect(triangleCount(model(30, 1, { indices: 1 }))).toBe(2);
    expect(triangleCount(model(30, 1, { mode: 5 }))).toBe(28);
    expect(triangleCount(model(30, 1, { mode: 1 }))).toBe(0); // lines
    expect(triangleCount({ meshes: [null, { primitives: "no" }], accessors: 4, nodes: [null] })).toBe(0);
  });

  it("are limited", () => {
    const most = LIMITS.modelTrianglesMax * 3;
    expect(glbProblem(wrapGltf(model(most)))).toBeNull();
    expect(glbProblem(wrapGltf(model(most, 2)))).toMatch(/more than 500,000 triangles/);
  });
});

describe("wrapGltf", () => {
  it("makes a whole binary file, whatever the length of its description", () => {
    for (const name of ["", "a", "ab", "abc", "é"]) {
      const glb = wrapGltf({ ...model(3), extras: name });
      expect(glb.length % 4).toBe(0);
      expect(glbProblem(glb)).toBeNull();
    }
  });

  it("keeps what's wrong with it", () => {
    expect(glbProblem(wrapGltf({ ...model(3), buffers: [{ uri: "model.bin" }] }))).toMatch(/elsewhere/);
    expect(glbProblem(wrapGltf({ ...model(3), buffers: [{ uri: "data:application/octet-stream;base64,AAAA" }] }))).toBeNull();
    expect(glbProblem(wrapGltf(null))).toMatch(/nothing/);
  });
});
