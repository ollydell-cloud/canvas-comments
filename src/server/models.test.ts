import { describe, expect, it } from "vitest";
import {
  DEFAULT_ORIENTATION,
  DEFAULT_SHAPE,
  MODEL_ASSETS,
  PENDING_ASSET,
  SHAPE_LIMITS,
  generatedAssetId,
  keptFile,
  modelUrl,
  uploadedAssetId,
  hasOwnLook,
  isUploaded,
} from "../shared/modelLibrary.js";
import { LIMITS, MODEL_DEFAULT_SIZE } from "../shared/protocol.js";
import {
  cleanExtractParts,
  cleanModelIds,
  extractModel,
  cleanAssetId,
  cleanFinish,
  cleanMaterials,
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

  it("starts furniture with each part in the library's material, and other models with none", () => {
    expect(make().materials).toEqual({});
    const chair = createModel("c1", "Ann", { x: 0, y: 0, assetId: "dining-chair", materials: { seat: "navy" } });
    expect(chair.materials).toEqual({ frame: "oak", legs: "oak", seat: "navy" });
    expect(() => createModel("c1", "Ann", { x: 0, y: 0, assetId: "cube", materials: { seat: "navy" } })).toThrow(/no part called "seat"/);
  });

  it("accepts only known materials", () => {
    expect(cleanMaterials({ legs: "brass" })).toEqual({ legs: "brass" });
    expect(() => cleanMaterials({ legs: "gold" })).toThrow(/material/);
    expect(() => cleanMaterials(["brass"])).toThrow(/materials/);
    expect(() => cleanMaterials(null)).toThrow(/materials/);
    expect(cleanModelFields({ materials: { seat: "sage" } })).toEqual({ materials: { seat: "sage" } });
  });

  it("changes some parts' materials, keeping the others, and gives a swapped model its own", () => {
    const chair = createModel("c1", "Ann", { x: 0, y: 0, assetId: "dining-chair" });
    expect(updateModel(chair, { materials: { legs: "black-steel" } }, "Bob")).toEqual(["look"]);
    expect(chair.materials).toEqual({ frame: "oak", legs: "black-steel", seat: "mustard" });
    expect(updateModel(chair, { materials: { legs: "black-steel" } }, "Bob")).toEqual([]);
    expect(() => updateModel(chair, { materials: { shade: "linen" } }, "Bob")).toThrow(/no part/);
    expect(updateModel(chair, { assetId: "floor-lamp", materials: { shade: "navy" } }, "Bob")).toEqual(["look"]);
    expect(chair.materials).toEqual({ shade: "navy", stand: "brass", base: "marble" });
    expect(updateModel(chair, { assetId: "cube" }, "Bob")).toEqual(["look"]);
    expect(chair.materials).toEqual({});
  });

  it("starts solid, and turns to a wireframe and back", () => {
    const m = make();
    expect(m.wireframe).toBe(false);
    expect(createModel("c1", "Ann", { x: 0, y: 0, assetId: "cube", wireframe: true }).wireframe).toBe(true);
    expect(updateModel(m, { wireframe: true }, "Bob")).toEqual(["look"]);
    expect(m.wireframe).toBe(true);
    expect(updateModel(m, { wireframe: true }, "Bob")).toEqual([]);
    expect(updateModel(m, { wireframe: false }, "Bob")).toEqual(["look"]);
    expect(cleanModelFields({ wireframe: true })).toEqual({ wireframe: true });
    expect(() => cleanModelFields({ wireframe: "yes" })).toThrow(/wireframe/);
  });

  it("starts together, and pulls its pieces apart as far as asked, as a reshaping", () => {
    const m = make();
    expect(m.explode).toBe(0);
    expect(createModel("c1", "Ann", { x: 0, y: 0, assetId: "cube", explode: 0.5 }).explode).toBe(0.5);
    expect(updateModel(m, { explode: 0.4 }, "Bob")).toEqual(["shape"]);
    expect(m.explode).toBe(0.4);
    expect(updateModel(m, { explode: 0.4 }, "Bob")).toEqual([]);
    // A reshaping and an explosion together are one change.
    expect(updateModel(m, { explode: 0, shape: { ...DEFAULT_SHAPE, twist: 90 } }, "Bob")).toEqual(["shape"]);
    expect(cleanModelFields({ explode: 0.12345 })).toEqual({ explode: 0.12 });
    expect(cleanModelFields({ explode: 1 })).toEqual({ explode: 1 });
    expect(() => cleanModelFields({ explode: 1.5 })).toThrow(/explode/);
    expect(() => cleanModelFields({ explode: -0.1 })).toThrow(/explode/);
    expect(() => cleanModelFields({ explode: "far" })).toThrow(/explode/);
    expect(() => cleanModelFields({ explode: Number.NaN })).toThrow(/explode/);
  });

  it("gives an older saved model the fields it lacks", () => {
    const old = { ...make(), shape: { stretchX: 2 }, finish: "plastic", wireframe: undefined, explode: undefined } as unknown as StoredModel;
    expect(upgradeModel(old)).toBe(true);
    expect(old.shape).toEqual({ ...DEFAULT_SHAPE, stretchX: 2 });
    expect(old.finish).toBe("glossy");
    expect(old.orientation).toEqual(DEFAULT_ORIENTATION);
    expect(old.materials).toEqual({});
    expect(old.wireframe).toBe(false);
    expect(old.explode).toBe(0);
    expect(old.part).toBe(null);
    expect(upgradeModel(old)).toBe(false);
    const lostPart = { ...createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool" }), part: "cushion" } as StoredModel;
    expect(upgradeModel(lostPart)).toBe(true);
    expect(lostPart.part).toBe(null);
    const sofa = { ...createModel("c1", "Ann", { x: 0, y: 0, assetId: "sofa" }), materials: { legs: "brass", arms: "oak" } } as StoredModel;
    expect(upgradeModel(sofa)).toBe(true);
    expect(sofa.materials).toEqual({ frame: "charcoal", cushions: "charcoal", legs: "brass" });
  });

  it("names it by its library model, and leaves the deleted fields out of what clients see", () => {
    expect(modelSubject(make())).toBe("Trefoil knot");
    expect(modelSubject(createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "footrest" }))).toBe("Bar stool footrest");
    const shown = publicModel(make());
    expect(shown).not.toHaveProperty("deletedAt");
    expect(shown).not.toHaveProperty("deletedBy");
  });
});

describe("taking a model apart", () => {
  const stool = () => ({ ...createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", explode: 0.3, materials: { seat: "black-leather" } }), z: 5 });
  const frames = [
    { part: "legs", x: 0, y: 0, size: 280 },
    { part: "seat", x: 300, y: 10, size: 120 },
    { part: "footrest", x: 440, y: 80, size: 150 },
  ];

  it("makes a model of each part, in its frame, looking as the whole did, stacked in the order given", () => {
    const whole = stool();
    const parts = extractModel(whole, frames, "Bo", new Date("2026-12-18T10:00:00Z"));
    expect(parts.map((p) => [p.part, p.x, p.y, p.w, p.h])).toEqual([
      ["legs", 0, 0, 280, 280],
      ["seat", 300, 10, 120, 120],
      ["footrest", 440, 80, 150, 150],
    ]);
    for (const p of parts) {
      expect(p.assetId).toBe("bar-stool");
      expect(p.materials).toEqual(whole.materials);
      expect(p.materials).not.toBe(whole.materials);
      expect(p.explode).toBe(0.3);
      expect(p.orientation).toEqual(whole.orientation);
      expect(p.createdBy).toBe("Bo");
      expect(p.id).not.toBe(whole.id);
    }
    expect(parts.map((p) => p.z)).toEqual([5, 6, 7]);
    expect(whole.deletedAt).toBe(null); // deleting it is the caller's
  });

  it("needs every part, once each, of a whole model with parts", () => {
    expect(() => extractModel(stool(), frames.slice(0, 2), "Bo")).toThrow(/every part/);
    expect(() => extractModel(stool(), [...frames.slice(0, 2), { ...frames[0]!, x: 9 }], "Bo")).toThrow(/every part/);
    expect(() => extractModel(stool(), [...frames.slice(0, 2), { ...frames[2]!, part: "cushion" }], "Bo")).toThrow(/every part/);
    expect(() => extractModel(createModel("c1", "Ann", { x: 0, y: 0, assetId: "trefoil" }), [], "Bo")).toThrow(/no parts/);
    const seat = createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "seat" });
    expect(() => extractModel(seat, frames, "Bo")).toThrow(/one piece/);
  });

  it("cleans where each part goes", () => {
    expect(cleanExtractParts([{ part: "seat", x: 1.234, y: -5, size: 120.6 }])).toEqual([{ part: "seat", x: 1.2, y: -5, size: 121 }]);
    expect(() => cleanExtractParts("seat")).toThrow(/each part/);
    expect(() => cleanExtractParts([{ part: 3, x: 0, y: 0, size: 100 }])).toThrow(/part/);
    expect(() => cleanExtractParts([{ part: "seat", x: 0, y: 0, size: LIMITS.modelSizeMax + 1 }])).toThrow(/size/);
    expect(cleanModelIds(["a", "b", "a"])).toEqual(["a", "b"]);
    expect(() => cleanModelIds("a")).toThrow(/models/);
  });

  it("takes a part with several pieces apart into its pieces, every one once each", () => {
    const legs = { ...createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "legs", explode: 0.2 }), z: 9 };
    const frames = [0, 1, 2, 3, 4].map((piece) => ({ part: "legs", piece, x: piece * 100, y: 0, size: 80 }));
    const pieces = extractModel(legs, frames, "Bo");
    expect(pieces.map((p) => [p.part, p.piece, p.x])).toEqual([0, 1, 2, 3, 4].map((n) => ["legs", n, n * 100]));
    expect(pieces.every((p) => p.explode === 0.2)).toBe(true);
    expect(modelSubject(pieces[2]!)).toBe("Bar stool legs, piece 3");
    expect(() => extractModel(legs, frames.slice(1), "Bo")).toThrow(/every piece/);
    expect(() => extractModel(legs, [...frames.slice(1), { ...frames[1]! }], "Bo")).toThrow(/every piece/);
    expect(() => extractModel(legs, [...frames.slice(1), { ...frames[0]!, piece: 5 }], "Bo")).toThrow(/every piece/);
    expect(() => extractModel(legs, [...frames.slice(1), { ...frames[0]!, part: "seat" }], "Bo")).toThrow(/every piece/);
    // A whole model's parts carry no piece; one piece, or a part in one piece, has nothing to take out.
    expect(() => extractModel(stool(), [{ part: "legs", piece: 0, x: 0, y: 0, size: 99 }, ...frames.slice(1, 3)], "Bo")).toThrow(/every part/);
    expect(() => extractModel(pieces[0]!, frames, "Bo")).toThrow(/one piece/);
    expect(() => extractModel(createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "seat" }), frames, "Bo")).toThrow(/one piece/);
  });

  it("shows a piece only of a part that has it, and keeps it until the library model changes", () => {
    expect(cleanModelFields({ piece: 2 })).toEqual({ piece: 2 });
    expect(cleanModelFields({ piece: null })).toEqual({ piece: null });
    for (const bad of [-1, 1.5, "2", LIMITS.batchMax]) expect(() => cleanModelFields({ piece: bad })).toThrow(/piece/);
    expect(cleanExtractParts([{ part: "legs", piece: 3, x: 0, y: 0, size: 100 }])).toEqual([{ part: "legs", piece: 3, x: 0, y: 0, size: 100 }]);
    expect(() => createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "legs", piece: 5 })).toThrow(/no such piece/);
    expect(() => createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", piece: 1 })).toThrow(/no such piece/);
    const leg = createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "legs", piece: 1 });
    expect(leg.piece).toBe(1);
    updateModel(leg, { assetId: "sofa" }, "Bo");
    expect([leg.part, leg.piece]).toEqual([null, null]);
    const old = { ...createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "seat" }), piece: undefined } as unknown as StoredModel;
    expect(upgradeModel(old)).toBe(true);
    expect(old.piece).toBe(null);
    const lost = { ...createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "legs" }), piece: 7 } as StoredModel;
    expect(upgradeModel(lost)).toBe(true);
    expect(lost.piece).toBe(null);
  });

  it("shows a part only of a model that has it, and a swapped model whole", () => {
    expect(cleanModelFields({ part: "seat" })).toEqual({ part: "seat" });
    expect(cleanModelFields({ part: null })).toEqual({ part: null });
    expect(() => cleanModelFields({ part: 3 })).toThrow(/part/);
    expect(() => createModel("c1", "Ann", { x: 0, y: 0, assetId: "sofa", part: "seat" })).toThrow(/no part called "seat"/);
    expect(createModel("c1", "Ann", { x: 0, y: 0, assetId: "trefoil" }).part).toBe(null);
    const seat = createModel("c1", "Ann", { x: 0, y: 0, assetId: "bar-stool", part: "seat" });
    expect(updateModel(seat, { assetId: "sofa" }, "Bo")).toEqual(["look"]);
    expect(seat.part).toBe(null);
    // Undoing the replacement names the part; the whole model can replace one of its own parts.
    expect(updateModel(seat, { assetId: "bar-stool", part: "legs", piece: 2 }, "Bo")).toEqual(["look"]);
    expect(seat).toMatchObject({ assetId: "bar-stool", part: "legs", piece: 2 });
    expect(() => updateModel(seat, { part: "cushions" }, "Bo")).toThrow(/no part/);
    expect(() => updateModel(seat, { part: "seat", piece: 1 }, "Bo")).toThrow(/no such piece/);
    expect(updateModel(seat, { part: null }, "Bo")).toEqual(["look"]);
    expect(seat).toMatchObject({ assetId: "bar-stool", part: null, piece: null });
  });
});

describe("models made to order", () => {
  const FILE = `${"b".repeat(64)}.glb`;
  const made = generatedAssetId(FILE);

  it("are named by their file, and drawn from it", () => {
    expect(keptFile(made)).toBe(FILE);
    expect(modelUrl(made)).toBe(`/api/models/${FILE}`);
    expect(keptFile("cube")).toBeNull();
    expect(cleanAssetId(made)).toBe(made);
    expect(() => cleanAssetId("generated-../secret")).toThrow(/library/);
    expect(() => cleanAssetId(PENDING_ASSET)).toThrow(/isn't ready/);
  });

  it("have the name they were given, tidied, until another model takes their place", () => {
    const m = createModel("c1", "Ann", cleanModelFields({ x: 0, y: 0, assetId: made, name: "  Elephant\n teapot " }));
    expect(modelSubject(m)).toBe("Elephant teapot");
    updateModel(m, { assetId: "cube" }, "Ann");
    expect(modelSubject(m)).toBe("Cube");
    expect(() => cleanModelFields({ name: 3 })).toThrow(/name/);
  });

  it("can be moved but not replaced while they're being made, and never show their task", () => {
    const m = createModel("c1", "Ann", { x: 0, y: 0, assetId: PENDING_ASSET, name: "Elephant teapot" });
    m.job = { taskId: "t1", accountId: "github:1", startedAt: m.createdAt };
    expect(updateModel(m, { x: 5, y: 6 }, "Bo")).toEqual(["position"]);
    expect(() => updateModel(m, { assetId: "cube" }, "Bo")).toThrow(/isn't made yet/);
    expect(publicModel(m)).not.toHaveProperty("job");
  });

  it("gives models saved before them no name, generation or task", () => {
    const { name: _n, generation: _g, job: _j, ...old } = createModel("c1", "Ann", { x: 0, y: 0, assetId: "cube" });
    expect(upgradeModel(old as StoredModel)).toBe(true);
    expect(old).toMatchObject({ name: null, generation: null, job: null });
  });
});

describe("uploaded models", () => {
  const FILE = `${"c".repeat(64)}.glb`;
  const uploaded = uploadedAssetId(FILE);

  it("are named by their file, and drawn from it", () => {
    expect(keptFile(uploaded)).toBe(FILE);
    expect(modelUrl(uploaded)).toBe(`/api/models/${FILE}`);
    expect(cleanAssetId(uploaded)).toBe(uploaded);
    expect(() => cleanAssetId("uploaded-../secret")).toThrow(/library/);
  });

  it("bring their name when they take another's place, and undoing it brings back the old one", () => {
    const m = createModel("c1", "Ann", { x: 0, y: 0, assetId: generatedAssetId(FILE), name: "Elephant teapot" });
    expect(updateModel(m, cleanModelFields({ assetId: uploaded, name: " Bracket\n v2 " }), "Bo")).toEqual(["look"]);
    expect(modelSubject(m)).toBe("Bracket v2");
    updateModel(m, cleanModelFields({ assetId: generatedAssetId(FILE), name: "Elephant teapot" }), "Bo");
    expect(modelSubject(m)).toBe("Elephant teapot");
  });

  it("take a colour and finish when their file has none, and keep their file's when it does", () => {
    const plain = uploadedAssetId(FILE, true);
    expect(plain).not.toBe(uploaded);
    expect(keptFile(plain)).toBe(FILE);
    expect(modelUrl(plain)).toBe(modelUrl(uploaded));
    expect(cleanAssetId(plain)).toBe(plain);
    expect([hasOwnLook(plain), hasOwnLook(uploaded)]).toEqual([false, true]);
    expect([isUploaded(plain), isUploaded(uploaded)]).toEqual([true, true]);
    const m = createModel("c1", "Ann", cleanModelFields({ x: 0, y: 0, assetId: plain, name: "Bracket" }));
    expect(updateModel(m, cleanModelFields({ color: "#ff0000", finish: "metal" }), "Bo")).toEqual(["look"]);
    expect(m).toMatchObject({ color: "#ff0000", finish: "metal" });
    expect(modelSubject(m)).toBe("Bracket");
  });

  it("are called an uploaded model without a name", () => {
    expect(modelSubject(createModel("c1", "Ann", { x: 0, y: 0, assetId: uploaded }))).toBe("Uploaded model");
  });
});
