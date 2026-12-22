// The 3D model library: the shapes people can add to a canvas. Each is a glTF 2.0 binary file,
// public/models/<id>.glb, written by scripts/model-assets.mjs (npm run model-assets). This file
// has no imports, so that script can read it with Node's own TypeScript support.

/** How a model's surface looks. */
export const FINISHES = ["glossy", "matte", "faceted", "metal", "glow"] as const;
export type Finish = (typeof FINISHES)[number];

/** Each finish's name, for menus and History. */
export const FINISH_NAMES: Record<Finish, string> = { glossy: "Glossy", matte: "Matte", faceted: "Faceted", metal: "Metal", glow: "Glow" };

/** The library's sections, in the browser's order. */
export const MODEL_CATEGORIES = ["Basic shapes", "Polyhedra", "Knots and curves", "Objects", "Furniture", "Organic"] as const;
export type ModelCategory = (typeof MODEL_CATEGORIES)[number];

/** The materials' groups, in the editor's order. */
export const MATERIAL_GROUPS = ["Wood", "Metal", "Fabric", "Leather", "Stone and lacquer"] as const;
export type MaterialGroup = (typeof MATERIAL_GROUPS)[number];

/**
 * A material a part of a model can be made of (a chair's legs in oak, its cushion in green velvet):
 * a colour and how its surface takes the light, as glTF's metallic-roughness model has it. Leather,
 * lacquer and polished wood and stone have a clear coat too, when drawn on the canvas.
 */
export interface ModelMaterial {
  id: string;
  name: string;
  group: MaterialGroup;
  /** "#rrggbb". */
  color: string;
  /** 0 (mirror-smooth) to 1 (chalky). */
  roughness: number;
  /** 0 (anything else) to 1 (metal). */
  metalness: number;
  /** A clear, smooth layer on top, as on leather, lacquer or polished stone: 0 to 1. */
  clearcoat?: number;
}

const material = (
  id: string,
  name: string,
  group: MaterialGroup,
  color: string,
  roughness: number,
  metalness: number,
  extra: Partial<ModelMaterial> = {},
): ModelMaterial => ({
  id,
  name,
  group,
  color,
  roughness,
  metalness,
  ...extra,
});

/** Every material, by group. Its id is stored on models, so never rename or remove one. */
export const MODEL_MATERIALS: readonly ModelMaterial[] = [
  material("oak", "Oak", "Wood", "#c49a6c", 0.6, 0, { clearcoat: 0.15 }),
  material("ash", "Pale ash", "Wood", "#e2cfae", 0.65, 0, { clearcoat: 0.1 }),
  material("walnut", "Walnut", "Wood", "#6b4630", 0.55, 0, { clearcoat: 0.2 }),
  material("cherry", "Cherry", "Wood", "#9a4f35", 0.5, 0, { clearcoat: 0.25 }),
  material("ebony", "Ebonised wood", "Wood", "#2b2522", 0.5, 0, { clearcoat: 0.2 }),
  material("black-steel", "Black steel", "Metal", "#2a2c30", 0.45, 0.8),
  material("steel", "Brushed steel", "Metal", "#b4b8bd", 0.35, 1),
  material("chrome", "Chrome", "Metal", "#e4e6e9", 0.08, 1),
  material("brass", "Brass", "Metal", "#d4a64a", 0.28, 1),
  material("copper", "Copper", "Metal", "#c77b52", 0.3, 1),
  material("linen", "Natural linen", "Fabric", "#ddd2bf", 0.9, 0),
  material("charcoal", "Charcoal wool", "Fabric", "#4a4d52", 0.9, 0),
  material("navy", "Navy", "Fabric", "#2f3f63", 0.85, 0),
  material("sage", "Sage velvet", "Fabric", "#8ba68a", 0.75, 0),
  material("mustard", "Mustard velvet", "Fabric", "#d1a136", 0.75, 0),
  material("terracotta", "Terracotta", "Fabric", "#c3694a", 0.85, 0),
  material("blush", "Blush pink", "Fabric", "#e3aaa6", 0.85, 0),
  material("tan-leather", "Tan leather", "Leather", "#b5733f", 0.5, 0, { clearcoat: 0.3 }),
  material("cognac-leather", "Cognac leather", "Leather", "#7f3f22", 0.45, 0, { clearcoat: 0.35 }),
  material("black-leather", "Black leather", "Leather", "#1f1d1c", 0.45, 0, { clearcoat: 0.4 }),
  material("white-lacquer", "White lacquer", "Stone and lacquer", "#f1efea", 0.3, 0, { clearcoat: 1 }),
  material("black-lacquer", "Black lacquer", "Stone and lacquer", "#1b1b1d", 0.3, 0, { clearcoat: 1 }),
  material("marble", "White marble", "Stone and lacquer", "#e8e6e1", 0.2, 0, { clearcoat: 0.6 }),
  material("terrazzo", "Grey stone", "Stone and lacquer", "#9d9a94", 0.7, 0),
];

/** A material by its id, or undefined. */
export const modelMaterial = (id: string): ModelMaterial | undefined => MODEL_MATERIALS.find((m) => m.id === id);

/** A part of a model that can be made of its own material: a chair's frame, legs or cushion. */
export interface ModelPart {
  /** Its id, stored with the model's materials, and its material's name in the glTF file. Never rename one. */
  id: string;
  name: string;
  /** A new model's material for it: an id in MODEL_MATERIALS. */
  material: string;
  /**
   * How many separate pieces it's made of (a stool's legs: four legs and the plate under the seat),
   * as findPieces() finds them in its glTF primitive, in that order; 1 for one piece. A part with more
   * than one can be taken apart into them (model.extract). modelLibrary.test.ts checks it against the file.
   */
  pieces: number;
}

export interface ModelAsset {
  /** Its id, and its file's name: public/models/<id>.glb. */
  id: string;
  name: string;
  category: ModelCategory;
  /** One line about it, for the browser. */
  about: string;
  /** Words it's found by, besides its name. */
  tags: string[];
  /** A new model's colour and finish. */
  color: string;
  finish: Finish;
  /**
   * Its parts, if it's made of several materials (furniture): each part is drawn in the material
   * chosen for it, and the model's colour and finish aren't used.
   */
  parts?: readonly ModelPart[];
}

const asset = (id: string, name: string, category: ModelCategory, about: string, color: string, finish: Finish, tags: string[] = []): ModelAsset => ({
  id,
  name,
  category,
  about,
  tags,
  color,
  finish,
});

const part = (id: string, name: string, material: string, pieces = 1): ModelPart => ({ id, name, material, pieces });

/** A piece of furniture: its parts in materials, the first part's colour shown where one colour is needed. */
const furniture = (id: string, name: string, about: string, tags: string[], parts: ModelPart[]): ModelAsset => ({
  ...asset(id, name, "Furniture", about, modelMaterial(parts[0]!.material)!.color, "matte", tags),
  parts,
});

export const MODEL_ASSETS: readonly ModelAsset[] = [
  asset("cube", "Cube", "Basic shapes", "Six square faces", "#f59f00", "matte", ["box", "block"]),
  asset("rounded-cube", "Rounded cube", "Basic shapes", "A cube with soft edges and corners", "#4dabf7", "glossy", ["box", "dice"]),
  asset("sphere", "Sphere", "Basic shapes", "A perfectly round ball", "#5b7cfa", "glossy", ["ball", "globe", "planet"]),
  asset("hemisphere", "Hemisphere", "Basic shapes", "Half a sphere, flat underneath", "#20c997", "matte", ["dome", "half"]),
  asset("cone", "Cone", "Basic shapes", "A circle narrowing to a point", "#f0708a", "matte", ["point", "funnel"]),
  asset("cylinder", "Cylinder", "Basic shapes", "A circle drawn upwards", "#845ef7", "glossy", ["can", "column", "tube"]),
  asset("capsule", "Capsule", "Basic shapes", "A cylinder with rounded ends", "#ff922b", "glossy", ["pill"]),
  asset("torus", "Torus", "Basic shapes", "A ring, like a doughnut", "#12b886", "glossy", ["donut", "doughnut", "ring"]),
  asset("pipe", "Pipe", "Basic shapes", "A hollow tube with thick walls", "#868e96", "metal", ["tube", "hollow"]),
  asset("pyramid", "Pyramid", "Basic shapes", "A square base rising to a point", "#e8a317", "matte", ["egypt"]),
  asset("triangular-prism", "Triangular prism", "Basic shapes", "A triangle drawn out into a bar", "#ff6b6b", "matte", ["wedge", "prism"]),
  asset("hexagonal-prism", "Hexagonal prism", "Basic shapes", "A hexagon drawn out, like a pencil", "#fab005", "matte", ["hexagon", "pencil", "prism"]),
  asset("tetrahedron", "Tetrahedron", "Polyhedra", "Four triangles: the simplest solid", "#ff8787", "faceted", ["platonic", "d4"]),
  asset("octahedron", "Octahedron", "Polyhedra", "Eight triangles, like two pyramids", "#ff922b", "faceted", ["platonic", "d8", "diamond"]),
  asset("dodecahedron", "Dodecahedron", "Polyhedra", "Twelve pentagons", "#9775fa", "faceted", ["platonic", "d12"]),
  asset("icosahedron", "Icosahedron", "Polyhedra", "Twenty triangles", "#3bc9db", "faceted", ["platonic", "d20"]),
  asset("geodesic", "Geodesic sphere", "Polyhedra", "A sphere made of triangles, like a dome", "#74b816", "faceted", ["dome", "buckminster"]),
  asset("gem", "Gem", "Polyhedra", "A cut stone with a flat top and pointed base", "#e64980", "faceted", ["diamond", "jewel", "crystal"]),
  asset("crystal-cluster", "Crystal cluster", "Polyhedra", "Pointed crystals growing from one base", "#b197fc", "faceted", ["quartz", "rock"]),
  asset("stellated", "Star solid", "Polyhedra", "A solid with a spike on every face", "#ffd43b", "metal", ["stellated", "spiky", "star"]),
  asset("torus-knot", "Torus knot", "Knots and curves", "A tube looping through itself", "#5b7cfa", "glossy", ["knot", "loop"]),
  asset("trefoil", "Trefoil knot", "Knots and curves", "The simplest true knot, three lobes", "#f76707", "glossy", ["knot", "three"]),
  asset("cinquefoil", "Cinquefoil knot", "Knots and curves", "A knot with five lobes", "#d6336c", "glossy", ["knot", "five", "star"]),
  asset("mobius", "Möbius strip", "Knots and curves", "A band with only one side", "#22b8cf", "glossy", ["mobius", "band", "loop"]),
  asset("spring", "Spring", "Knots and curves", "A coiled wire", "#adb5bd", "metal", ["coil", "helix"]),
  asset("double-helix", "Double helix", "Knots and curves", "Two twisted strands joined by rungs, like DNA", "#4c6ef5", "glossy", ["dna", "helix", "spiral"]),
  asset("twisted-column", "Twisted column", "Knots and curves", "A square column turned as it rises", "#f783ac", "matte", ["twist", "pillar"]),
  asset("klein-bottle", "Klein bottle", "Knots and curves", "A bottle whose inside is its outside", "#63e6be", "glossy", ["klein", "bottle", "topology"]),
  asset("gear", "Gear", "Objects", "A toothed wheel", "#868e96", "metal", ["cog", "wheel", "machine"]),
  asset("star", "Star", "Objects", "A five-pointed star with depth", "#fcc419", "glossy", ["award", "favourite"]),
  asset("heart", "Heart", "Objects", "A rounded heart", "#fa5252", "glossy", ["love", "like"]),
  asset("arrow", "Arrow", "Objects", "A thick arrow pointing up", "#228be6", "matte", ["direction", "pointer"]),
  asset("chess-pawn", "Chess pawn", "Objects", "A turned pawn", "#495057", "glossy", ["chess", "piece", "game"]),
  asset("tall-vase", "Tall vase", "Objects", "A slim turned vase", "#c96f4a", "glossy", ["pottery", "ceramics"]),
  asset("round-vase", "Round vase", "Objects", "A wide turned vase", "#8fae8b", "matte", ["pottery", "ceramics"]),
  asset("bowl", "Bowl", "Objects", "An open turned bowl", "#5c6f82", "glossy", ["pottery", "ceramics", "dish"]),
  furniture(
    "armchair",
    "Armchair",
    "A deep, upholstered armchair with wooden legs",
    ["chair", "seat", "sofa", "lounge"],
    [part("frame", "Frame", "sage", 2), part("cushions", "Cushions", "linen", 2), part("legs", "Legs", "walnut", 4)],
  ),
  furniture(
    "sofa",
    "Sofa",
    "A three-seater sofa with loose cushions",
    ["couch", "settee", "seat", "lounge"],
    [part("frame", "Frame", "charcoal", 2), part("cushions", "Cushions", "charcoal", 6), part("legs", "Legs", "black-steel", 6)],
  ),
  furniture(
    "dining-chair",
    "Dining chair",
    "A wooden chair with a padded seat",
    ["chair", "seat", "kitchen"],
    [part("frame", "Frame", "oak", 5), part("legs", "Legs", "oak", 4), part("seat", "Seat cushion", "mustard")],
  ),
  furniture(
    "bar-stool",
    "Bar stool",
    "A tall stool with a round seat and a footrest",
    ["stool", "seat", "kitchen", "counter"],
    [part("seat", "Seat", "tan-leather"), part("legs", "Legs", "black-steel", 5), part("footrest", "Footrest", "brass")],
  ),
  furniture(
    "dining-table",
    "Dining table",
    "A table for six",
    ["table", "desk", "kitchen"],
    [part("top", "Top", "walnut", 2), part("legs", "Legs", "black-steel", 4)],
  ),
  furniture(
    "coffee-table",
    "Coffee table",
    "A low, round table on a pedestal",
    ["table", "side table", "round"],
    [part("top", "Top", "marble"), part("base", "Base", "brass")],
  ),
  furniture(
    "floor-lamp",
    "Floor lamp",
    "A lamp with a fabric shade on a tall stand",
    ["lamp", "light", "standard lamp"],
    [part("shade", "Shade", "linen"), part("stand", "Stand", "brass", 2), part("base", "Base", "marble")],
  ),
  furniture(
    "bed",
    "Bed",
    "A double bed with a headboard, bedding and pillows",
    ["bed", "bedroom", "mattress", "sleep"],
    [part("frame", "Frame", "ash", 6), part("bedding", "Bedding", "linen", 2), part("pillows", "Pillows", "blush", 2)],
  ),
  asset("ringed-planet", "Ringed planet", "Objects", "A planet with a flat ring around it", "#d8b47a", "matte", ["saturn", "space"]),
  asset("seashell", "Seashell", "Organic", "A shell spiralling out from its tip", "#ffa8a8", "glossy", ["shell", "spiral", "snail"]),
  asset("mushroom", "Mushroom", "Organic", "A domed cap on a short stem", "#e8590c", "matte", ["fungus", "toadstool"]),
  asset("ripple", "Ripple", "Organic", "Rings spreading on water", "#339af0", "glossy", ["wave", "water", "surface"]),
  asset("blob", "Blob", "Organic", "A soft, lumpy shape", "#be4bdb", "glossy", ["organic", "lump", "jelly"]),
  asset("egg", "Egg", "Organic", "Narrower at one end", "#f1e3c8", "matte", ["oval"]),
];

/**
 * A model made to order by an AI service (src/server/modelMaker.ts) isn't in the library: its
 * `assetId` is GENERATED_PREFIX and its file's SHA-256, and its file is kept with the uploads. Until
 * it's made (or when it couldn't be), its `assetId` is PENDING_ASSET, which has no file.
 */
const GENERATED_PREFIX = "generated-";
export const PENDING_ASSET = "generating";
const GENERATED_ASSET = /^generated-([0-9a-f]{64})$/;

/** A model someone uploaded isn't in the library either: its `assetId` is this and its file's SHA-256, and its file is kept with the uploads too. */
const UPLOADED_PREFIX = "uploaded-";
const UPLOADED_ASSET = /^uploaded-([0-9a-f]{64})$/;

/** One whose file has no colours of its own (an STL): it takes a colour and finish, as a library model does. */
const PLAIN_PREFIX = "uploaded-plain-";
const PLAIN_ASSET = /^uploaded-plain-([0-9a-f]{64})$/;

/** What one starts in: darker than it looks on the canvas, whose bright lights would wash out the shape of a lighter grey. */
const UPLOADED_COLOR = "#5f6368";

/** Whether a model is one someone uploaded. */
export const isUploaded = (assetId: string) => UPLOADED_ASSET.test(assetId) || PLAIN_ASSET.test(assetId);
/** Whether a model is drawn in its file's own colours and materials, not ones chosen here: one made to order, or uploaded with some. */
export const hasOwnLook = (assetId: string) => isGenerated(assetId) || UPLOADED_ASSET.test(assetId);
/** Whether a model is one made to order, ready to draw. */
export const isGenerated = (assetId: string) => GENERATED_ASSET.test(assetId);
/** The file among the uploads (GLB_FILE in protocol.ts) of a model made to order or uploaded, or null for a library model. */
export const keptFile = (assetId: string): string | null => {
  const hash = (GENERATED_ASSET.exec(assetId) ?? UPLOADED_ASSET.exec(assetId) ?? PLAIN_ASSET.exec(assetId))?.[1];
  return hash ? `${hash}.glb` : null;
};
/** The `assetId` for a made model's file. */
export const generatedAssetId = (file: string) => `${GENERATED_PREFIX}${file.replace(/\.glb$/, "")}`;

/** The `assetId` for an uploaded model's file; `plain` for one without colours of its own. */
export const uploadedAssetId = (file: string, plain = false) => `${plain ? PLAIN_PREFIX : UPLOADED_PREFIX}${file.replace(/\.glb$/, "")}`;

/** A library model by its id, or what stands in for one made to order or uploaded; undefined if there's no such model. */
export const modelAsset = (id: string): ModelAsset | undefined =>
  MODEL_ASSETS.find((a) => a.id === id) ??
  (id === PENDING_ASSET || isGenerated(id) ? asset(id, "Generated model", "Objects", "Made by AI from a description", "#a8a29a", "matte") : undefined) ??
  (isUploaded(id) ? asset(id, "Uploaded model", "Objects", "Added from someone's own file", UPLOADED_COLOR, "matte") : undefined);

/** Library models matching a search: by name, category, description or tags. */
export function searchModels(query: string, category: ModelCategory | null = null): ModelAsset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return MODEL_ASSETS.filter(
    (a) =>
      (!category || a.category === category) && words.every((w) => [a.name, a.category, a.about, ...a.tags].some((text) => text.toLowerCase().includes(w))),
  );
}

/** One part of a library model, by its id, or undefined (no such part, or a model without parts). */
export const modelPart = (assetId: string, part: string): ModelPart | undefined => modelAsset(assetId)?.parts?.find((p) => p.id === part);

/**
 * A model's name: its library name ("Bar stool"), or, for a part taken out of one (extracted), the
 * library name and the part's ("Bar stool seat"), and for one of a part's pieces, its number from 1
 * ("Bar stool legs, piece 2"). One made to order or uploaded has the name it was given ("Elephant teapot").
 */
export function modelName(model: { assetId: string; part?: string | null; piece?: number | null; name?: string | null }): string {
  const asset = modelAsset(model.assetId);
  if (model.name && (model.assetId === PENDING_ASSET || keptFile(model.assetId))) return model.name;
  const part = model.part ? modelPart(model.assetId, model.part) : undefined;
  if (!asset) return "3D model";
  if (!part) return asset.name;
  const name = `${asset.name} ${part.name.toLowerCase()}`;
  return typeof model.piece === "number" ? `${name}, piece ${model.piece + 1}` : name;
}

/** A model's materials, part id to material id: what it's given, for its parts, else each part's default. Empty for a model without parts. */
export function materialsFor(assetId: string, given: Readonly<Record<string, string>> = {}): Record<string, string> {
  const parts = modelAsset(assetId)?.parts ?? [];
  return Object.fromEntries(parts.map((p) => [p.id, given[p.id] && modelMaterial(given[p.id]!) ? given[p.id]! : p.material]));
}

/** Whether two models' materials are the same. */
export const sameMaterials = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

/** Where a model's glTF file is served. */
export const modelUrl = (id: string) => {
  const file = keptFile(id);
  return file ? `/api/models/${file}` : `/models/${encodeURIComponent(id)}.glb`;
};

/**
 * How a model is reshaped, on top of its library shape. Each is applied in turn, then the model is
 * scaled to fit its frame again, so reshaping changes its proportions, not its size on the canvas.
 */
export interface ModelShape {
  /** Stretch along each axis (x across, y up, z towards you): 1 is unchanged. */
  stretchX: number;
  stretchY: number;
  stretchZ: number;
  /** Narrows the top and widens the base (positive), or the other way (negative): 0 is unchanged. */
  pinch: number;
  /** Turns the top against the base, in degrees: 0 is unchanged. */
  twist: number;
  /** Swells the middle out (positive) or draws it in (negative): 0 is unchanged. */
  bulge: number;
}

export const DEFAULT_SHAPE: ModelShape = { stretchX: 1, stretchY: 1, stretchZ: 1, pinch: 0, twist: 0, bulge: 0 };

/** Each reshaping's limits. */
export const SHAPE_LIMITS: Record<keyof ModelShape, { min: number; max: number }> = {
  stretchX: { min: 0.25, max: 4 },
  stretchY: { min: 0.25, max: 4 },
  stretchZ: { min: 0.25, max: 4 },
  pinch: { min: -1, max: 1 },
  twist: { min: -360, max: 360 },
  bulge: { min: -1, max: 1 },
};

/**
 * Which way a model faces: turns about the x (across), y (up) and z (towards you) axes, in
 * degrees, applied in that order (three.js's "XYZ" Euler order). Models don't turn by themselves.
 */
export interface ModelOrientation {
  x: number;
  y: number;
  z: number;
}

/** A new model's orientation: tipped towards you and turned a little, so three sides show. */
export const DEFAULT_ORIENTATION: ModelOrientation = { x: 25, y: -30, z: 0 };

/** Each turn is from −180 to 180 degrees, in whole degrees. */
export const ORIENTATION_LIMITS = { min: -180, max: 180 } as const;

/**
 * How far a model's pieces are pulled apart (an exploded view): 0 together, as made, to 1 the
 * furthest. Its pieces are its parts (each in its own material) and, within each, the pieces that
 * don't touch (a chair's four legs). Stored to 1/100.
 */
export const EXPLODE_LIMITS = { min: 0, max: 1 } as const;

/** Whether an orientation is a new model's. */
export const isDefaultOrientation = (o: ModelOrientation) => o.x === DEFAULT_ORIENTATION.x && o.y === DEFAULT_ORIENTATION.y && o.z === DEFAULT_ORIENTATION.z;

/** Whether a shape is the library's own, unchanged. */
export const isDefaultShape = (shape: ModelShape) => (Object.keys(DEFAULT_SHAPE) as (keyof ModelShape)[]).every((k) => shape[k] === DEFAULT_SHAPE[k]);
