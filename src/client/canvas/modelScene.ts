// Draws the library's 3D models (src/shared/modelLibrary.ts) placed on canvases. One WebGL
// renderer draws every model, each into its own 2D canvas: browsers allow only about 16 WebGL
// contexts per page, and a canvas can hold up to LIMITS.modelsMax models. Loaded lazily, with three.js.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { type Finish, type ModelMaterial, type ModelOrientation, type ModelShape, modelMaterial, modelUrl, sameMaterials } from "../../shared/modelLibrary.js";
import { type Pieces, explodePositions, findFaces, findPieces } from "./explode.js";
import { reshapePositions } from "./reshape.js";

/** The largest side a model is drawn at, in device pixels; beyond it, it softens rather than using more memory. */
export const MAX_DRAW_SIDE = 2048;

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

// ---------- Loading ----------

interface Source {
  /** Every part's triangles in one geometry, each part a group, in `parts`' order: reshaped together, so the parts stay joined. */
  geometry: THREE.BufferGeometry;
  /** Each group's part id (its glTF material's name), for a model with parts; empty for one without. */
  parts: string[];
  doubleSided: boolean;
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

/** How many pieces a library model comes apart into, and whether they're its faces (it's made in one piece): loads its file if it isn't yet. */
export async function pieceCount(assetId: string): Promise<{ count: number; faces: boolean }> {
  const pieces = piecesOf(await load(assetId));
  return { count: pieces.count, faces: pieces.split !== null };
}

/** A geometry with the vertices its faces share copied, one for each face (Pieces' `split`): it looks the same, but each face can move on its own. */
function splitGeometry(geometry: THREE.BufferGeometry, split: NonNullable<Pieces["split"]>): THREE.BufferGeometry {
  const copy = new THREE.BufferGeometry();
  for (const name of ["position", "normal"]) {
    const from = geometry.getAttribute(name).array;
    const to = new Float32Array(split.from.length * 3);
    split.from.forEach((v, i) => to.set(from.subarray(v * 3, v * 3 + 3) as Float32Array, i * 3));
    copy.setAttribute(name, new THREE.BufferAttribute(to, 3));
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
const sources = new Map<string, Promise<Source>>();
let loader: GLTFLoader | null = null;

/** A library model's geometry, loaded once per page. */
function load(assetId: string): Promise<Source> {
  let source = sources.get(assetId);
  if (!source) {
    loader ??= new GLTFLoader();
    source = loader.loadAsync(modelUrl(assetId)).then((gltf) => {
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      if (meshes.length === 0) throw new Error(`No mesh in ${assetId}`);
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
  return copy;
}

// ---------- The shared renderer ----------

let shared: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

function renderer() {
  if (shared) return shared;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 6);
  shared = { renderer, scene, camera };
  return shared;
}

export interface ModelLook {
  assetId: string;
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
    if (was?.assetId !== look.assetId) {
      this.source = null;
      load(look.assetId).then(
        (source) => {
          if (this.disposed || this.look?.assetId !== look.assetId) return;
          this.source = source;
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
    // Reshaped as a whole, so the parts stay joined, then pulled apart: the pieces keep their reshaped forms.
    const reshaped = shaped(source.geometry, look.shape);
    let geometry = reshaped;
    let doubleSided = source.doubleSided;
    let grow = 1;
    if (look.explode > 0) {
      const pieces = piecesOf(source);
      // By faces: their shared vertices copied first, so they can part.
      const whole = pieces.split ? splitGeometry(reshaped, pieces.split) : reshaped;
      ({ geometry, grow } = exploded(whole, pieces, look.explode));
      // In-between copies, never drawn, are let go.
      for (const g of new Set([reshaped, whole])) if (g !== geometry && g !== source.geometry) g.dispose();
      // Faces pulled apart are thin shells: their insides show through the gaps.
      if (pieces.split) doubleSided = true;
    }
    // A model with parts: a material for each group; a part without a known material is drawn in its colour and finish.
    const material =
      source.parts.length > 0
        ? source.parts.map((part) => {
            const m = modelMaterial(look.materials[part] ?? "");
            return m ? partMaterial(m, doubleSided) : materialFor(look.color, look.finish, doubleSided);
          })
        : materialFor(look.color, look.finish, doubleSided);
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
    const { renderer: r, scene, camera } = renderer();
    const side = this.side;
    // The shared canvas grows to the largest model drawn; each draws in its bottom-left corner.
    const size = r.getSize(new THREE.Vector2());
    if (size.x < side || size.y < side) r.setSize(Math.max(size.x, side), Math.max(size.y, side), false);
    const height = r.getSize(new THREE.Vector2()).y;
    r.setViewport(0, 0, side, side);
    scene.add(mesh);
    r.render(scene, camera);
    scene.remove(mesh);
    ctx.clearRect(0, 0, side, side);
    ctx.drawImage(r.domElement, 0, height - side, side, side, 0, 0, side, side);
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
