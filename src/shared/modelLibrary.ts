// The 3D model library: the shapes people can add to a canvas. Each is a glTF 2.0 binary file,
// public/models/<id>.glb, written by scripts/model-assets.mjs (npm run model-assets). This file
// has no imports, so that script can read it with Node's own TypeScript support.

/** How a model's surface looks. */
export const FINISHES = ["glossy", "matte", "faceted", "metal", "glow"] as const;
export type Finish = (typeof FINISHES)[number];

/** Each finish's name, for menus and History. */
export const FINISH_NAMES: Record<Finish, string> = { glossy: "Glossy", matte: "Matte", faceted: "Faceted", metal: "Metal", glow: "Glow" };

/** The library's sections, in the browser's order. */
export const MODEL_CATEGORIES = ["Basic shapes", "Polyhedra", "Knots and curves", "Objects", "Organic"] as const;
export type ModelCategory = (typeof MODEL_CATEGORIES)[number];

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
  asset("ringed-planet", "Ringed planet", "Objects", "A planet with a flat ring around it", "#d8b47a", "matte", ["saturn", "space"]),
  asset("seashell", "Seashell", "Organic", "A shell spiralling out from its tip", "#ffa8a8", "glossy", ["shell", "spiral", "snail"]),
  asset("mushroom", "Mushroom", "Organic", "A domed cap on a short stem", "#e8590c", "matte", ["fungus", "toadstool"]),
  asset("ripple", "Ripple", "Organic", "Rings spreading on water", "#339af0", "glossy", ["wave", "water", "surface"]),
  asset("blob", "Blob", "Organic", "A soft, lumpy shape", "#be4bdb", "glossy", ["organic", "lump", "jelly"]),
  asset("egg", "Egg", "Organic", "Narrower at one end", "#f1e3c8", "matte", ["oval"]),
];

/** A library model by its id, or undefined. */
export const modelAsset = (id: string): ModelAsset | undefined => MODEL_ASSETS.find((a) => a.id === id);

/** Where a model's glTF file is served. */
export const modelUrl = (id: string) => `/models/${encodeURIComponent(id)}.glb`;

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

/** Whether an orientation is a new model's. */
export const isDefaultOrientation = (o: ModelOrientation) => o.x === DEFAULT_ORIENTATION.x && o.y === DEFAULT_ORIENTATION.y && o.z === DEFAULT_ORIENTATION.z;

/** Whether a shape is the library's own, unchanged. */
export const isDefaultShape = (shape: ModelShape) => (Object.keys(DEFAULT_SHAPE) as (keyof ModelShape)[]).every((k) => shape[k] === DEFAULT_SHAPE[k]);
