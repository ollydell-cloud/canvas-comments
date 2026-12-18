// The page's one WebGL renderer, shared by everything drawn in 3D (library models, the aircraft
// widgets' 3D view): browsers allow only about 16 WebGL contexts per page. Each drawing is rendered
// in the shared canvas's bottom-left corner, then copied into its own 2D canvas, which keeps the picture.
import * as THREE from "three";

/** The largest side anything is drawn at, in device pixels; beyond it, it softens rather than using more memory. */
export const MAX_DRAW_SIDE = 2048;

let shared: THREE.WebGLRenderer | null = null;

/** The shared renderer, made the first time it's needed. */
export function sharedRenderer(): THREE.WebGLRenderer {
  return (shared ??= new THREE.WebGLRenderer({ antialias: true, alpha: true }));
}

/** Renders `scene` from `camera` at `width` × `height` device pixels, and copies it into `ctx`'s canvas, from its top left. */
export function renderInto(ctx: CanvasRenderingContext2D, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number): void {
  const r = sharedRenderer();
  // The shared canvas grows to the largest drawing yet.
  const size = r.getSize(new THREE.Vector2());
  if (size.x < width || size.y < height) r.setSize(Math.max(size.x, width), Math.max(size.y, height), false);
  const full = r.getSize(new THREE.Vector2()).y;
  r.setViewport(0, 0, width, height);
  r.render(scene, camera);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(r.domElement, 0, full - height, width, height, 0, 0, width, height);
}
