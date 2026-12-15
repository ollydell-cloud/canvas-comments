import { describe, expect, it } from "vitest";
import { DEFAULT_ORIENTATION, DEFAULT_SHAPE, MODEL_ASSETS, SHAPE_LIMITS } from "../shared/modelLibrary.js";
import { LIMITS, MODEL_DEFAULT_SIZE } from "../shared/protocol.js";
import {
  cleanAssetId,
  cleanFinish,
  cleanModelColor,
  cleanModelFields,
  cleanModelSize,
  cleanOrientation,
  cleanShape,
  createModel,
  modelSubject,
  publicModel,
  type StoredModel,
  updateModel,
  upgradeModel,
} from "./models.js";

describe("cleaning a model's fields", () => {
  it("accepts only library models", () => {
    expect(cleanAssetId("torus-knot")).toBe("torus-knot");
    expect(() => cleanAssetId("teapot")).toThrow(/library/);
    expect(() => cleanAssetId(3)).toThrow(/library/);
  });

  it("accepts #rrggbb colours, in lower case", () => {
    expect(cleanModelColor("#3366FF")).toBe("#3366ff");
    for (const bad of ["red", "#36f", "#3366ffaa", "3366ff", 0x3366ff]) expect(() => cleanModelColor(bad)).toThrow(/colour/);
  });

  it("accepts the finishes", () => {
    expect(cleanFinish("metal")).toBe("metal");
    expect(() => cleanFinish("shiny")).toThrow(/finish/);
  });

  it("needs every reshaping, within its limits, and rounds them", () => {
    expect(cleanShape({ ...DEFAULT_SHAPE, stretchX: 1.23456, twist: 44.6 })).toEqual({ ...DEFAULT_SHAPE, stretchX: 1.235, twist: 45 });
    expect(() => cleanShape({ stretchX: 2 })).toThrow(/stretchY/);
    expect(() => cleanShape({ ...DEFAULT_SHAPE, pinch: SHAPE_LIMITS.pinch.max + 0.1 })).toThrow(/pinch/);
    expect(() => cleanShape({ ...DEFAULT_SHAPE, stretchY: Number.NaN })).toThrow(/stretchY/);
    expect(() => cleanShape(null)).toThrow(/shape/);
    // Unknown fields are dropped.
    expect(cleanShape({ ...DEFAULT_SHAPE, melt: 3 })).toEqual(DEFAULT_SHAPE);
  });

  it("needs a whole orientation, within ±180 degrees, in whole degrees", () => {
    expect(cleanOrientation({ x: 10.4, y: -179.6, z: -0.2 })).toEqual({ x: 10, y: -180, z: 0 });
    expect(Object.is(cleanOrientation({ x: -0.2, y: 0, z: 0 }).x, 0)).toBe(true);
    expect(() => cleanOrientation({ x: 0, y: 0 })).toThrow(/z turn/);
    expect(() => cleanOrientation({ x: 181, y: 0, z: 0 })).toThrow(/x turn/);
    expect(() => cleanOrientation({ x: 0, y: Number.POSITIVE_INFINITY, z: 0 })).toThrow(/y turn/);
    expect(() => cleanOrientation("up")).toThrow(/orientation/);
    expect(cleanModelFields({ orientation: { x: 0, y: 90, z: 0 } })).toEqual({ orientation: { x: 0, y: 90, z: 0 } });
  });

  it("rounds sizes within the limits and refuses others", () => {
    expect(cleanModelSize(280.4)).toBe(280);
    expect(() => cleanModelSize(LIMITS.modelSizeMin - 1)).toThrow(/size/);
    expect(() => cleanModelSize(LIMITS.modelSizeMax + 1)).toThrow(/size/);
  });

  it("needs x with y and w with h", () => {
    expect(() => cleanModelFields({ x: 1 })).toThrow(/both x and y/);
    expect(() => cleanModelFields({ w: 200 })).toThrow(/both w and h/);
    expect(cleanModelFields({ x: 1.26, y: -3, assetId: "cube", color: "#AABBCC" })).toEqual({ x: 1.3, y: -3, assetId: "cube", color: "#aabbcc" });
    expect(cleanModelFields({})).toEqual({});
  });
});

describe("createModel and updateModel", () => {
  const make = () => createModel("c1", "Ann", { x: 10, y: 20, assetId: "trefoil" }, new Date("2026-12-01T00:00:00Z"));

  it("creates a model in the library's colour and finish, unchanged, at the default size", () => {
    const m = make();
    const asset = MODEL_ASSETS.find((a) => a.id === "trefoil")!;
    expect(m).toMatchObject({
      canvasId: "c1",
      x: 10,
      y: 20,
      w: MODEL_DEFAULT_SIZE,
      h: MODEL_DEFAULT_SIZE,
      color: asset.color,
      finish: asset.finish,
      shape: DEFAULT_SHAPE,
      orientation: DEFAULT_ORIENTATION,
    });
    expect(m.shape).not.toBe(DEFAULT_SHAPE);
    expect(m.orientation).not.toBe(DEFAULT_ORIENTATION);
    expect(() => createModel("c1", "Ann", { x: 1, y: 1 })).toThrow(/library/);
  });

  it("says what changed, and nothing for the same values", () => {
    const m = make();
    expect(updateModel(m, { assetId: m.assetId, color: m.color, shape: { ...DEFAULT_SHAPE }, x: 10, y: 20 }, "Bob")).toEqual([]);
    expect(m.updatedBy).toBe("Ann");
    const twisted = { ...DEFAULT_SHAPE, twist: 90 };
    expect(updateModel(m, { color: "#000000", shape: twisted, x: 5, y: 5, w: 400, h: 300, z: 9 }, "Bob", new Date("2026-12-02T00:00:00Z"))).toEqual([
      "look",
      "shape",
      "position",
      "size",
      "order",
    ]);
    expect(m).toMatchObject({ color: "#000000", shape: twisted, x: 5, y: 5, w: 400, h: 300, z: 9, updatedBy: "Bob", updatedAt: "2026-12-02T00:00:00.000Z" });
    expect(m.shape).not.toBe(twisted);
    expect(updateModel(m, { assetId: "gear" }, "Bob")).toEqual(["look"]);
    expect(updateModel(m, { finish: "glow" }, "Bob")).toEqual(["look"]);
    expect(updateModel(m, { orientation: { ...DEFAULT_ORIENTATION } }, "Bob")).toEqual([]);
    const turned = { x: 0, y: 90, z: 45 };
    expect(updateModel(m, { orientation: turned }, "Bob")).toEqual(["orientation"]);
    expect(m.orientation).toEqual(turned);
    expect(m.orientation).not.toBe(turned);
  });

  it("gives an older saved model the fields it lacks", () => {
    const old = { ...make(), shape: { stretchX: 2 }, finish: "plastic" } as unknown as StoredModel;
    expect(upgradeModel(old)).toBe(true);
    expect(old.shape).toEqual({ ...DEFAULT_SHAPE, stretchX: 2 });
    expect(old.finish).toBe("glossy");
    expect(old.orientation).toEqual(DEFAULT_ORIENTATION);
    expect(upgradeModel(old)).toBe(false);
  });

  it("names it by its library model, and leaves the deleted fields out of what clients see", () => {
    expect(modelSubject(make())).toBe("Trefoil knot");
    const shown = publicModel(make());
    expect(shown).not.toHaveProperty("deletedAt");
    expect(shown).not.toHaveProperty("deletedBy");
  });
});
