import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHAPE,
  MATERIAL_GROUPS,
  MODEL_ASSETS,
  MODEL_CATEGORIES,
  MODEL_MATERIALS,
  SHAPE_LIMITS,
  isDefaultShape,
  materialsFor,
  modelAsset,
} from "../shared/modelLibrary.js";

const dir = new URL("../../public/models/", import.meta.url);

describe("the 3D model library", () => {
  it("has a unique id for each model, in a known category", () => {
    const ids = MODEL_ASSETS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of MODEL_ASSETS) {
      expect(a.id).toMatch(/^[a-z0-9-]+$/);
      expect(MODEL_CATEGORIES).toContain(a.category);
      expect(a.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("has a glTF file and a picture for each model, and nothing else (npm run model-assets, npm run model-previews)", () => {
    const files = readdirSync(dir).sort();
    const expected = MODEL_ASSETS.flatMap((a) => [`${a.id}.glb`, `${a.id}.webp`]).sort();
    expect(files).toEqual(expected);
    for (const a of MODEL_ASSETS) {
      // A glTF 2.0 binary: "glTF", then version 2.
      const head = readFileSync(new URL(`${a.id}.glb`, dir)).subarray(0, 8);
      expect(head.subarray(0, 4).toString("latin1")).toBe("glTF");
      expect(head.readUInt32LE(4)).toBe(2);
    }
  });

  it("has unique materials, and parts in known materials", () => {
    const ids = MODEL_MATERIALS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MODEL_MATERIALS) {
      expect(m.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(MATERIAL_GROUPS).toContain(m.group);
    }
    for (const a of MODEL_ASSETS.filter((a) => a.parts)) {
      const parts = a.parts!.map((p) => p.id);
      expect(new Set(parts).size).toBe(parts.length);
      for (const p of a.parts!) expect(ids).toContain(p.material);
    }
  });

  it("names a material for every part in the glTF file, in the library's order", () => {
    for (const a of MODEL_ASSETS.filter((a) => a.parts)) {
      const glb = readFileSync(new URL(`${a.id}.glb`, dir));
      const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { materials: { name: string }[] };
      expect(json.materials.map((m) => m.name)).toEqual(a.parts!.map((p) => p.id));
    }
  });

  it("fills in each part's material, ignoring unknown ones", () => {
    expect(materialsFor("bar-stool", { seat: "navy", legs: "unobtainium" })).toEqual({ seat: "navy", legs: "black-steel", footrest: "brass" });
    expect(materialsFor("cube", { seat: "navy" })).toEqual({});
  });

  it("is listed in the AsyncAPI document", () => {
    const spec = readFileSync(new URL("../../public/asyncapi.yaml", import.meta.url), "utf8");
    const listed = /ModelAssetId:\n\s+type: string\n\s+enum: \[([^\]]+)\]/.exec(spec)?.[1]?.split(", ");
    expect(listed).toEqual(MODEL_ASSETS.map((a) => a.id));
  });

  it("finds models by id", () => {
    expect(modelAsset("torus-knot")?.name).toBe("Torus knot");
    expect(modelAsset("nope")).toBeUndefined();
    expect(existsSync(new URL("torus-knot.glb", dir))).toBe(true);
  });

  it("starts every model in the library's own shape, within the limits", () => {
    expect(isDefaultShape(DEFAULT_SHAPE)).toBe(true);
    expect(isDefaultShape({ ...DEFAULT_SHAPE, twist: 10 })).toBe(false);
    for (const [key, { min, max }] of Object.entries(SHAPE_LIMITS)) {
      const value = DEFAULT_SHAPE[key as keyof typeof DEFAULT_SHAPE];
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
    }
  });
});
