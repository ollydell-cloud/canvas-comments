// Draws the library's 3D models (src/shared/modelLibrary.ts) placed on canvases. The page's one
// WebGL renderer (glRenderer.ts) draws every model, each into its own 2D canvas: browsers allow only
// about 16 WebGL contexts per page, and a canvas can hold up to LIMITS.modelsMax models. Loaded lazily, with three.js.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  type Finish,
  type ModelMaterial,
  type ModelOrientation,
  type ModelShape,
  hasOwnLook,
  isGenerated,
  isUploaded,
  modelMaterial,
  modelUrl,
  sameMaterials,
} from "../../shared/modelLibrary.js";
import { type Pieces, explodePositions, findFaces, findPieces } from "./explode.js";
import { FIT_RADIUS, fitted, joinSeams, reshapePositions } from "./reshape.js";
import { gltfLoader, meshesOf, tooDetailed } from "./gltfLoader.js";
import { MAX_DRAW_SIDE, renderInto, sharedRenderer } from "./glRenderer.js";
import type { PartPlace } from "./extractLayout.js";

/** How each finish looks, as in the .glb files (scripts/model-assets.mjs, FINISH_PBR). */
function materialFor(color: string, finish: Finish, doubleSided: boolean): THREE.MeshStandardMaterial {
  const base = { color, side: doubleSided ? THREE.DoubleSide : THREE.FrontSide };
  switch (finish) {
    case "glossy":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.25, metalness: 0.2 });
    case "matte":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.85, metalness: 0 });
    case "faceted":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.45, metalness: 0.05, flatShading: true });
    case "metal":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.3, metalness: 0.9 });
    case "glow":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 1, metalness: 0, emissive: color, emissiveIntensity: 0.9 });
  }
}

/** A part's material (oak, sage velvet, brass): leather, lacquer and polished wood or stone get a clear coat, which the library's .glb files leave out. */
function partMaterial(m: ModelMaterial, doubleSided: boolean): THREE.MeshStandardMaterial {
  // Deeper than the swatch, as in the library's .glb files and pictures (scripts/model-assets.mjs):
  // under the canvas's bright lights a material's own colour would look washed out.
  const color = new THREE.Color(m.color).convertSRGBToLinear();
  const base = { color, roughness: m.roughness, metalness: m.metalness, side: doubleSided ? THREE.DoubleSide : THREE.FrontSide };
  if (!m.clearcoat) return new THREE.MeshStandardMaterial(base);
  return new THREE.MeshPhysicalMaterial({ ...base, clearcoat: m.clearcoat, clearcoatRoughness: 0.2 });
}

/** How much darker the own colours of a model made to order or uploaded are drawn: under the canvas's bright lights, a texture made to be seen as it is would wash out (as in partMaterial()). */
const MADE_TO_ORDER_SHADE = 0.5;

// ---------- Loading ----------

interface Source {
  /** Every part's triangles in one geometry, each part a group, in `parts`' order: reshaped together, so the parts stay joined. */
  geometry: THREE.BufferGeometry;
  /** Each group's part id (its glTF material's name), for a model with parts; empty for one without. */
  parts: string[];
  doubleSided: boolean;
  /** An uploaded file that doesn't say how its surface curves (an STL): each triangle is drawn flat. */
  flat?: boolean;
  /** A model made to order or uploaded (hasOwnLook()): its file's own materials and textures, one for each group, which it's always drawn in; copies of them, never these. */
  own?: THREE.Material[];
  /** Its pieces, for pulling it apart: found the first time it's exploded (piecesOf()). */
  pieces?: Pieces;
}

/**
 * A model's pieces: its parts, and each part's pieces that don't touch; for a model made in one
 * piece, its faces instead (findFaces()). Found once per model, from its library geometry.
 */
function piecesOf(source: Source): Pieces {
  if (source.pieces) return source.pieces;
  const g = source.geometry;
  const positions = g.getAttribute("position").array;
  const index = g.index?.array ?? null;
  const pieces = findPieces(positions, index, g.groups);
  source.pieces = pieces.count > 1 ? pieces : findFaces(positions, index, g.groups, g.getAttribute("normal")?.array ?? null);
  return source.pieces;
}

/** How many pieces what a model shows (the whole library model, a part or a piece) comes apart into, and whether they're its faces (it's made in one piece): loads its file if it isn't yet. */
export async function pieceCount(look: { assetId: string; part: string | null; piece: number | null }): Promise<{ count: number; faces: boolean }> {
  const pieces = piecesOf(shownOf(await load(look.assetId), look));
  return { count: pieces.count, faces: pieces.split !== null };
}

/** A geometry with the vertices its faces share copied, one for each face (Pieces' `split`): it looks the same, but each face can move on its own. */
function splitGeometry(geometry: THREE.BufferGeometry, split: NonNullable<Pieces["split"]>): THREE.BufferGeometry {
  const copy = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv", "color"]) {
    if (!geometry.hasAttribute(name)) continue;
    const { array: from, itemSize: n } = geometry.getAttribute(name);
    const to = new Float32Array(split.from.length * n);
    split.from.forEach((v, i) => to.set(from.subarray(v * n, v * n + n) as Float32Array, i * n));
    copy.setAttribute(name, new THREE.BufferAttribute(to, n));
  }
  copy.setIndex(new THREE.BufferAttribute(split.index, 1));
  for (const g of geometry.groups) copy.addGroup(g.start, g.count, g.materialIndex);
  return copy;
}

/** A model's meshes (one per glTF primitive) as one geometry, a group for each, with each one's material name. */
function joined(meshes: THREE.Mesh[]): { geometry: THREE.BufferGeometry; parts: string[] } {
  if (meshes.length === 1) return { geometry: meshes[0]!.geometry, parts: [] };
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const geometry = new THREE.BufferGeometry();
  const parts: string[] = [];
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const offset = positions.length / 3;
    const start = indices.length;
    positions.push(...(g.getAttribute("position").array as Float32Array));
    normals.push(...(g.getAttribute("normal").array as Float32Array));
    for (const i of g.index!.array) indices.push(i + offset);
    geometry.addGroup(start, indices.length - start, parts.length);
    parts.push((mesh.material as THREE.Material).name);
    g.dispose();
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return { geometry, parts };
}

/** A skinned mesh (a character, posed by its bones) as a plain one in that pose, with its normals worked out again. */
function posed(mesh: THREE.SkinnedMesh): THREE.BufferGeometry {
  const g = mesh.geometry.clone();
  const { count } = g.getAttribute("position");
  const positions = new Float32Array(count * 3);
  const at = new THREE.Vector3();
  for (let i = 0; i < count; i++) mesh.getVertexPosition(i, at).toArray(positions, i * 3);
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A model made to order (src/server/modelMaker.ts) or uploaded as one geometry, a group for each of its meshes,
 * with their own materials. Unlike the library's files, it can be any size, anywhere, its meshes
 * placed by their nodes: each is put in place, turned by `turn` about its upright axis to face the
 * front, and the whole fitted to its frame.
 */
function withOwnLook(scene: THREE.Object3D, meshes: THREE.Mesh[], turn: number): Source {
  scene.rotation.y = turn;
  scene.updateMatrixWorld(true);
  const vertices = meshes.reduce((n, m) => n + m.geometry.getAttribute("position").count, 0);
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  // Colours painted on the vertices themselves, as scans have: white where a mesh has none.
  const colors = meshes.some((m) => m.geometry.hasAttribute("color")) ? new Float32Array(vertices * 3).fill(1) : null;
  const indices: number[] = [];
  const geometry = new THREE.BufferGeometry();
  const own: THREE.Material[] = [];
  const at = new THREE.Vector3();
  let offset = 0;
  for (const mesh of meshes) {
    const g = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? posed(mesh as THREE.SkinnedMesh) : mesh.geometry;
    if (!g.hasAttribute("normal")) g.computeVertexNormals();
    // Read through the attributes: they may be interleaved, or packed as small integers.
    const position = g.getAttribute("position");
    const normal = g.getAttribute("normal");
    const uv = g.hasAttribute("uv") ? g.getAttribute("uv") : null;
    const color = colors && g.hasAttribute("color") ? g.getAttribute("color") : null;
    const normalTurn = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i)
        .applyMatrix4(mesh.matrixWorld)
        .toArray(positions, (offset + i) * 3);
      at.fromBufferAttribute(normal, i)
        .applyMatrix3(normalTurn)
        .normalize()
        .toArray(normals, (offset + i) * 3);
      if (uv) uvs.set([uv.getX(i), uv.getY(i)], (offset + i) * 2);
      if (color) colors!.set([color.getX(i), color.getY(i), color.getZ(i)], (offset + i) * 3);
    }
    const start = indices.length;
    const count = g.index?.count ?? position.count;
    // A mirrored mesh's triangles would show their backs: their corners go the other way round.
    const mirrored = mesh.matrixWorld.determinant() < 0;
    for (let i = 0; i < count; i++) {
      const corner = mirrored && i % 3 > 0 ? i + (i % 3 === 1 ? 1 : -1) : i;
      indices.push(offset + (g.index ? g.index.getX(corner) : corner));
    }
    geometry.addGroup(start, count, own.length);
    own.push([mesh.material].flat()[0]!);
    offset += position.count;
    g.dispose();
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(fitted(positions), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  if (colors) geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return { geometry, parts: [], doubleSided: own.some((m) => m.side === THREE.DoubleSide), own };
}

const sources = new Map<string, Promise<Source>>();

/** Each library model's parts, and each part's pieces, on their own, by part id or piece number: made once, from its geometry (partOf(), pieceOf()). */
const subsets = new WeakMap<Source, Map<string, Source>>();

/**
 * Some of a source's triangles on their own (`corners`: their positions in its index, three for
 * each), as one part `part`: their vertices only, renumbered, centred and scaled to fit FIT_RADIUS,
 * as a whole model is, so they fill a frame. Made once for each `key`.
 */
function subsetOf(source: Source, key: string, corners: readonly number[], part: string): Source {
  let made = subsets.get(source);
  if (!made) subsets.set(source, (made = new Map()));
  const cached = made.get(key);
  if (cached) return cached;
  const fromIndex = source.geometry.index!.array;
  const fromPositions = source.geometry.getAttribute("position").array;
  const fromNormals = source.geometry.getAttribute("normal").array;
  // Only the vertices its triangles use, numbered in the order they're first used.
  const remap = new Map<number, number>();
  const index = new Uint32Array(corners.length);
  corners.forEach((c, i) => {
    const v = fromIndex[c]!;
    let n = remap.get(v);
    if (n === undefined) remap.set(v, (n = remap.size));
    index[i] = n;
  });
  const positions = new Float32Array(remap.size * 3);
  const normals = new Float32Array(remap.size * 3);
  for (const [v, n] of remap) {
    for (let a = 0; a < 3; a++) {
      positions[n * 3 + a] = fromPositions[v * 3 + a]!;
      normals[n * 3 + a] = fromNormals[v * 3 + a]!;
    }
  }
  const geometry = new THREE.BufferGeometry();
  // Moved and scaled evenly: the normals still point the same way.
  geometry.setAttribute("position", new THREE.BufferAttribute(fitted(positions), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.addGroup(0, corners.length, 0);
  const own: Source = { geometry, parts: [part], doubleSided: source.doubleSided };
  made.set(key, own);
  return own;
}

/** Index positions from `start`, `count` of them. */
const range = (start: number, count: number) => Array.from({ length: count }, (_, i) => start + i);

/**
 * One part of a model on its own (a bar stool's seat): that group's triangles only, fitted to its
 * frame (subsetOf()). The whole model for a null part, or a part it doesn't have.
 */
function partOf(source: Source, part: string | null): Source {
  const g = part === null ? -1 : source.parts.indexOf(part);
  if (g === -1) return source;
  const { start, count } = source.geometry.groups[g]!;
  return subsetOf(source, `part:${part}`, range(start, count), part!);
}

/**
 * Each piece's triangles in a part on its own (partOf()), as index positions: the pieces that don't
 * touch (findPieces()), in the order it finds them, which the library's `pieces` counts.
 */
function pieceCorners(part: Source): number[][] {
  const g = part.geometry;
  const index = g.index!.array;
  const pieces = findPieces(g.getAttribute("position").array, index);
  const corners: number[][] = Array.from({ length: pieces.count }, () => []);
  for (let i = 0; i + 2 < index.length; i += 3) corners[pieces.of[index[i]!]!]!.push(i, i + 1, i + 2);
  return corners;
}

/** One piece of a part on its own (a stool's third leg), fitted to its frame; the whole part for a null piece, or one it doesn't have. */
function pieceOf(part: Source, piece: number | null): Source {
  if (piece === null) return part;
  const corners = pieceCorners(part)[piece];
  return corners ? subsetOf(part, `piece:${piece}`, corners, part.parts[0]!) : part;
}

/** What a model shows: the whole library model, one part of it, or one piece of a part. */
const shownOf = (source: Source, look: { part: string | null; piece: number | null }) => pieceOf(partOf(source, look.part), look.part ? look.piece : null);

/** A model's geometry, from the library, made to order or uploaded, loaded once per page. */
function load(assetId: string): Promise<Source> {
  let source = sources.get(assetId);
  if (!source) {
    source = gltfLoader()
      .loadAsync(modelUrl(assetId))
      .then((gltf) => {
        const meshes = meshesOf(gltf.scene);
        if (meshes.length === 0) throw new Error(`No mesh in ${assetId}`);
        // Checked before it was uploaded, in that person's browser: nobody else's need trust that.
        if (tooDetailed(meshes)) throw new Error(`Too many triangles in ${assetId}`);
        // The making service's models face +x; glTF files face +z, where the canvas looks from.
        if (hasOwnLook(assetId)) return withOwnLook(gltf.scene, meshes, isGenerated(assetId) ? -Math.PI / 2 : 0);
        if (isUploaded(assetId)) {
          // Without colours of its own: put together the same way, then drawn in the colour and finish chosen.
          const { own, ...source } = withOwnLook(gltf.scene, meshes, 0);
          return { ...source, flat: own?.some((m) => (m as THREE.MeshStandardMaterial).flatShading) };
        }
        const doubleSided = (meshes[0]!.material as THREE.Material).side === THREE.DoubleSide;
        return { ...joined(meshes), doubleSided };
      });
    // A failed load can be tried again later.
    source.catch(() => sources.delete(assetId));
    sources.set(assetId, source);
  }
  return source;
}

/**
 * A geometry with its pieces pulled apart, and how many times further it reaches (explodePositions()): new positions, the same normals, triangles and groups
 * (moving pieces doesn't turn them), as copies: disposing a geometry frees its attributes' GPU
 * buffers, which other models of the same shape would still be drawing with. The same geometry if nothing moves.
 */
function exploded(geometry: THREE.BufferGeometry, pieces: Pieces, amount: number): { geometry: THREE.BufferGeometry; grow: number } {
  const positions = geometry.getAttribute("position").array as Float32Array;
  const { positions: moved, grow } = explodePositions(positions, pieces, amount);
  if (moved === positions) return { geometry, grow };
  const copy = new THREE.BufferGeometry();
  copy.setAttribute("position", new THREE.BufferAttribute(moved, 3));
  copy.setAttribute("normal", geometry.getAttribute("normal").clone());
  for (const name of ["uv", "color"]) if (geometry.hasAttribute(name)) copy.setAttribute(name, geometry.getAttribute(name).clone());
  if (geometry.index) copy.setIndex(geometry.index.clone());
  for (const g of geometry.groups) copy.addGroup(g.start, g.count, g.materialIndex);
  return { geometry: copy, grow };
}

/** The library model's geometry in a shape: its own (shared), or a reshaped copy. */
function shaped(geometry: THREE.BufferGeometry, shape: ModelShape): THREE.BufferGeometry {
  const positions = geometry.getAttribute("position").array as Float32Array;
  const moved = reshapePositions(positions, shape);
  if (moved === positions) return geometry;
  const copy = new THREE.BufferGeometry();
  copy.setAttribute("position", new THREE.BufferAttribute(moved, 3));
  if (geometry.index) copy.setIndex(geometry.index);
  for (const g of geometry.groups) copy.addGroup(g.start, g.count, g.materialIndex);
  copy.computeVertexNormals();
  if (geometry.hasAttribute("color")) copy.setAttribute("color", geometry.getAttribute("color").clone());
  if (geometry.hasAttribute("uv")) {
    copy.setAttribute("uv", geometry.getAttribute("uv").clone());
    // Where its texture is cut, vertices are doubled: they must still be lit as one.
    joinSeams(positions, geometry.getAttribute("normal").array as Float32Array, copy.getAttribute("normal").array as Float32Array);
  }
  return copy;
}

// ---------- The shared renderer ----------

let shared: { scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

/** The models' scene and camera, drawn by the shared renderer. */
function modelScene() {
  if (shared) return shared;
  const renderer = sharedRenderer();
  const scene = new THREE.Scene();
  // Reflections for glossy and metal surfaces, from a softly lit room.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 1;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 4, 5);
  scene.add(key);
  shared = { scene, camera: newCamera() };
  return shared;
}

/** The camera every model is drawn with: looking along −z at the centre, from CAMERA_DISTANCE away. */
const CAMERA_DISTANCE = 6;
function newCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_DISTANCE);
  camera.updateMatrixWorld();
  return camera;
}

/**
 * A model's geometry as drawn: reshaped as a whole, so its parts stay joined, then pulled apart, the
 * pieces keeping their reshaped forms; with how many times bigger than its frame it's drawn
 * (exploded()), and whether both sides of its triangles show.
 */
function geometryFor(source: Source, look: ModelLook): { geometry: THREE.BufferGeometry; grow: number; doubleSided: boolean } {
  const reshaped = shaped(source.geometry, look.shape);
  if (look.explode <= 0) return { geometry: reshaped, grow: 1, doubleSided: source.doubleSided };
  const pieces = piecesOf(source);
  // By faces: their shared vertices copied first, so they can part.
  const whole = pieces.split ? splitGeometry(reshaped, pieces.split) : reshaped;
  const { geometry, grow } = exploded(whole, pieces, look.explode);
  // In-between copies, never drawn, are let go.
  for (const g of new Set([reshaped, whole])) if (g !== geometry && g !== source.geometry) g.dispose();
  // Faces pulled apart are thin shells: their insides show through the gaps.
  return { geometry, grow, doubleSided: source.doubleSided || pieces.split !== null };
}

/**
 * Where each of what a model is made of is drawn in its frame, as it looks now (reshaped, pulled
 * apart and turned): each part of a whole model with parts, or each piece of a part model, for taking
 * it apart (model.extract), so each, drawn on its own in a frame `side` wide, is the size it was. On
 * its own it's fitted to its frame (subsetOf()), so its frame is as much smaller than the model's as
 * its reach is than the model's, and nearer or further as it's nearer the camera or further. Empty
 * when there's nothing to take apart.
 */
export async function partPlaces(look: ModelLook): Promise<PartPlace[]> {
  const library = await load(look.assetId);
  const source = shownOf(library, look);
  // What it's made of: its parts (groups), or, for a part, its pieces.
  const units: { part: string; piece?: number; corners: number[] }[] =
    look.part === null
      ? source.geometry.groups.map((g, i) => ({ part: source.parts[i]!, corners: range(g.start, g.count) }))
      : look.piece === null
        ? pieceCorners(source).map((corners, piece) => ({ part: look.part!, piece, corners }))
        : [];
  if (units.length < 2) return [];
  const { geometry, grow } = geometryFor(source, look);
  const positions = geometry.getAttribute("position").array;
  const index = geometry.index!.array;
  const o = look.orientation;
  const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.x * DEGREES, o.y * DEGREES, o.z * DEGREES));
  const camera = newCamera();
  // Reshaping and pulling apart move vertices but keep their numbers, so the corners still find them.
  const places = units.map(({ part, piece, corners }) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const i of corners) {
      const v = index[i]!;
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, positions[v * 3 + a]!);
        max[a] = Math.max(max[a]!, positions[v * 3 + a]!);
      }
    }
    const centre = new THREE.Vector3((min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2);
    // Its reach from its centre, as fitted() measures it.
    let reach = 0;
    for (const i of corners) {
      const v = index[i]!;
      reach = Math.max(reach, Math.hypot(positions[v * 3]! - centre.x, positions[v * 3 + 1]! - centre.y, positions[v * 3 + 2]! - centre.z));
    }
    const turned = centre.clone().applyMatrix4(turn);
    const depth = CAMERA_DISTANCE / (CAMERA_DISTANCE - turned.z);
    const at = turned.project(camera);
    // The drawing is `grow` times the frame, centred on it (ModelView.fit()).
    return {
      part,
      ...(piece !== undefined && { piece }),
      x: 0.5 + (at.x * grow) / 2,
      y: 0.5 - (at.y * grow) / 2,
      side: (reach / FIT_RADIUS) * grow * depth || 0,
    };
  });
  if (geometry !== source.geometry) geometry.dispose();
  return places;
}

export interface ModelLook {
  assetId: string;
  /** The one part it shows, on its own (partOf()), or null for the whole model. */
  part: string | null;
  /** The one piece of that part it shows (pieceOf()), or null for the whole part. */
  piece: number | null;
  color: string;
  finish: Finish;
  /** Each part's material, for a model with parts: then colour and finish aren't used. */
  materials: Readonly<Record<string, string>>;
  /** Only the edges of its triangles. */
  wireframe: boolean;
  /** How far its pieces are pulled apart, 0 to 1. */
  explode: number;
  shape: ModelShape;
  orientation: ModelOrientation;
}

const DEGREES = Math.PI / 180;
const sameShape = (a: ModelShape, b: ModelShape) => JSON.stringify(a) === JSON.stringify(b);

/**
 * One model drawn into a 2D canvas, standing still: redrawn only when its look, orientation or
 * size changes. A new orientation alone only turns the mesh; a new colour, finish, material, wireframe, explosion or shape rebuilds it.
 */
export class ModelView {
  private mesh: THREE.Mesh | null = null;
  private source: Source | null = null;
  private look: ModelLook | null = null;
  private side = 0;
  /** The frame's side, in device pixels; the drawing's is `grow` times it (fit()). */
  private frame = 0;
  /** How many times bigger than its frame the model is drawn: more than 1 when exploded. */
  private grow = 1;
  private disposed = false;
  /** Called once the model's file has loaded and it's been drawn (or failed: with the error). */
  onReady: (error?: unknown) => void = () => {};

  constructor(readonly canvas: HTMLCanvasElement) {}

  /** Shows a model: loads its file if it isn't yet, then draws it. */
  set(look: ModelLook): void {
    const was = this.look;
    this.look = look;
    if (was?.assetId !== look.assetId || was.part !== look.part || was.piece !== look.piece) {
      this.source = null;
      load(look.assetId).then(
        (source) => {
          if (this.disposed || this.look?.assetId !== look.assetId || this.look.part !== look.part || this.look.piece !== look.piece) return;
          this.source = shownOf(source, look);
          this.build();
          this.onReady();
        },
        (error) => this.onReady(error),
      );
      return;
    }
    if (!this.source) return;
    if (
      this.mesh &&
      was &&
      was.color === look.color &&
      was.finish === look.finish &&
      sameMaterials(was.materials, look.materials) &&
      was.wireframe === look.wireframe &&
      was.explode === look.explode &&
      sameShape(was.shape, look.shape)
    ) {
      this.orient();
      this.draw();
    } else this.build();
  }

  /** Turns the mesh to the look's orientation. */
  private orient(): void {
    const o = this.look?.orientation;
    if (this.mesh && o) this.mesh.rotation.set(o.x * DEGREES, o.y * DEGREES, o.z * DEGREES);
  }

  /** The model's frame's side in device pixels. */
  resize(side: number): void {
    if (side === this.frame) return;
    this.frame = side;
    if (this.fit()) this.draw();
  }

  /** What it shows, as a PNG, drawn at least `side` device pixels large (its frame's side). */
  picture(side: number): string {
    const shown = this.frame;
    this.resize(Math.max(shown, side));
    const url = this.canvas.toDataURL("image/png");
    this.resize(shown);
    return url;
  }

  /**
   * Sizes the canvas to the frame, or, exploded, to `grow` times it, centred on it and spilling out,
   * so the pieces stay the size they were together. The frame itself (selecting, resizing) stays as
   * it is, and the pointer passes through the canvas. True if the drawing's size changed.
   */
  private fit(): boolean {
    const style = this.canvas.style;
    const out = (this.grow - 1) * 50;
    style.width = style.height = `${this.grow * 100}%`;
    // A margin in % is of the frame's width, which is its height too.
    style.margin = this.grow === 1 ? "" : `${-out}% 0 0 ${-out}%`;
    const s = Math.max(1, Math.min(MAX_DRAW_SIDE, Math.round(this.frame * this.grow)));
    if (s === this.side) return false;
    this.side = s;
    this.canvas.width = s;
    this.canvas.height = s;
    return true;
  }

  private build(): void {
    const { source, look } = this;
    if (!source || !look) return;
    const { geometry, grow, doubleSided } = geometryFor(source, look);
    // A model with parts: a material for each group; a part without a known material is drawn in its colour and finish.
    // One made to order or uploaded: copies of its own materials, which share their textures.
    const material = source.own
      ? source.own.map((own) => {
          const m = own.clone() as THREE.MeshStandardMaterial;
          m.color.multiplyScalar(MADE_TO_ORDER_SHADE);
          if (doubleSided) m.side = THREE.DoubleSide;
          return m;
        })
      : source.parts.length > 0
        ? source.parts.map((part) => {
            const m = modelMaterial(look.materials[part] ?? "");
            return m ? partMaterial(m, doubleSided) : materialFor(look.color, look.finish, doubleSided);
          })
        : materialFor(look.color, look.finish, doubleSided);
    if (source.flat) for (const m of [material].flat()) m.flatShading = true;
    // A wireframe: the same materials, lit the same, drawing only the triangles' edges (one device pixel wide).
    for (const m of [material].flat()) m.wireframe = look.wireframe;
    this.release();
    this.mesh = new THREE.Mesh(geometry, material);
    this.orient();
    this.grow = grow;
    this.fit();
    this.draw();
  }

  /** Draws a frame into the canvas. */
  draw(): void {
    const mesh = this.mesh;
    const ctx = this.canvas.getContext("2d");
    if (!mesh || !ctx || this.side === 0) return;
    const { scene, camera } = modelScene();
    scene.add(mesh);
    renderInto(ctx, scene, camera, this.side, this.side);
    scene.remove(mesh);
  }

  private release(): void {
    if (!this.mesh) return;
    if (this.mesh.geometry !== this.source?.geometry) this.mesh.geometry.dispose();
    disposeMaterial(this.mesh);
    this.mesh = null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.mesh && this.mesh.geometry !== this.source?.geometry) this.mesh.geometry.dispose();
    if (this.mesh) disposeMaterial(this.mesh);
    this.mesh = null;
  }
}

/** A mesh's material, or each of its parts' materials. */
function disposeMaterial(mesh: THREE.Mesh): void {
  for (const m of [mesh.material].flat()) m.dispose();
}
