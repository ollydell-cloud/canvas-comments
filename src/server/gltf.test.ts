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

describe("a compressed file", () => {
  const packed = (count: unknown, byteStride: unknown, name = "EXT_meshopt_compression") => ({
    ...model(3),
    bufferViews: [{ buffer: 0, extensions: { [name]: { buffer: 0, count, byteStride } } }],
    extensionsRequired: [name],
  });

  it("is taken, unless it unpacks to far more than a model needs", () => {
    expect(glbProblem(wrapGltf({ ...model(3), extensionsRequired: ["KHR_draco_mesh_compression", "KHR_texture_basisu"] }))).toBeNull();
    for (const name of ["EXT_meshopt_compression", "KHR_meshopt_compression"]) {
      expect(glbProblem(wrapGltf(packed(1000, 16, name)))).toBeNull();
      expect(glbProblem(wrapGltf(packed(4e9, 256, name)))).toMatch(/unpacked/);
    }
    expect(glbProblem(wrapGltf(packed("many", 16)))).toMatch(/unpacked/);
  });

  it("can't claim more corners than the most triangles have", () => {
    const claims = { ...model(3), accessors: [{ count: 3 }, { count: 2e9 }] };
    expect(glbProblem(wrapGltf(claims))).toMatch(/unpacked/);
  });
});
