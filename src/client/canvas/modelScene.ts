// Draws the library's 3D models (src/shared/modelLibrary.ts) placed on canvases. One WebGL
// renderer draws every model, each into its own 2D canvas: browsers allow only about 16 WebGL
// contexts per page, and a canvas can hold up to LIMITS.modelsMax models. Loaded lazily, with three.js.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { type Finish, type ModelShape, modelUrl } from "../../shared/modelLibrary.js";
import { reshapePositions } from "./reshape.js";

/** The largest side a model is drawn at, in device pixels; beyond it, it softens rather than using more memory. */
export const MAX_DRAW_SIDE = 2048;
/** Turns per second about the upright axis. */
const SPIN = 0.5;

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

// ---------- Loading ----------

interface Source {
  geometry: THREE.BufferGeometry;
  doubleSided: boolean;
}
const sources = new Map<string, Promise<Source>>();
let loader: GLTFLoader | null = null;

/** A library model's geometry, loaded once per page. */
function load(assetId: string): Promise<Source> {
  let source = sources.get(assetId);
  if (!source) {
    loader ??= new GLTFLoader();
    source = loader.loadAsync(modelUrl(assetId)).then((gltf) => {
      let mesh: THREE.Mesh | null = null;
      gltf.scene.traverse((o) => {
        if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
      });
      if (!mesh) throw new Error(`No mesh in ${assetId}`);
      const found = mesh as THREE.Mesh;
      const material = found.material as THREE.Material;
      return { geometry: found.geometry, doubleSided: material.side === THREE.DoubleSide };
    });
    // A failed load can be tried again later.
    source.catch(() => sources.delete(assetId));
    sources.set(assetId, source);
  }
  return source;
}

/** The library model's geometry in a shape: its own (shared), or a reshaped copy. */
function shaped(geometry: THREE.BufferGeometry, shape: ModelShape): THREE.BufferGeometry {
  const positions = geometry.getAttribute("position").array as Float32Array;
  const moved = reshapePositions(positions, shape);
  if (moved === positions) return geometry;
  const copy = new THREE.BufferGeometry();
  copy.setAttribute("position", new THREE.BufferAttribute(moved, 3));
  if (geometry.index) copy.setIndex(geometry.index);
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
  shape: ModelShape;
}

/** One model drawn into a 2D canvas: shown, turning while on screen, and redrawn when its look or size changes. */
export class ModelView {
  private mesh: THREE.Mesh | null = null;
  private source: Source | null = null;
  private look: ModelLook | null = null;
  private side = 0;
  private disposed = false;
  private angle = -0.55;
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
    if (this.source) this.build();
  }

  /** The canvas's side in device pixels. */
  resize(side: number): void {
    const s = Math.max(1, Math.min(MAX_DRAW_SIDE, Math.round(side)));
    if (s === this.side) return;
    this.side = s;
    this.canvas.width = s;
    this.canvas.height = s;
    this.draw();
  }

  /** Turns while on screen (unless reduced motion is asked for). */
  show(visible: boolean): void {
    if (visible) views.add(this);
    else views.delete(this);
    loop();
  }

  private build(): void {
    const { source, look } = this;
    if (!source || !look) return;
    const geometry = shaped(source.geometry, look.shape);
    const material = materialFor(look.color, look.finish, source.doubleSided);
    this.release();
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.rotation.set(0.45, this.angle, 0);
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
    mesh.rotation.y = this.angle;
    scene.add(mesh);
    r.render(scene, camera);
    scene.remove(mesh);
    ctx.clearRect(0, 0, side, side);
    ctx.drawImage(r.domElement, 0, height - side, side, side, 0, 0, side, side);
  }

  /** Moves on by `dt` seconds. */
  step(dt: number): void {
    this.angle += dt * SPIN;
    this.draw();
  }

  private release(): void {
    if (!this.mesh) return;
    if (this.mesh.geometry !== this.source?.geometry) this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh = null;
  }

  dispose(): void {
    this.disposed = true;
    this.show(false);
    if (this.mesh && this.mesh.geometry !== this.source?.geometry) this.mesh.geometry.dispose();
    if (this.mesh) (this.mesh.material as THREE.Material).dispose();
    this.mesh = null;
  }
}

// ---------- Turning ----------

const views = new Set<ModelView>();
let frame = 0;
let last = 0;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One animation frame for every model on screen. */
function loop(): void {
  if (frame || views.size === 0 || reducedMotion()) return;
  last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const view of views) view.step(dt);
    frame = views.size ? requestAnimationFrame(tick) : 0;
  };
  frame = requestAnimationFrame(tick);
}
