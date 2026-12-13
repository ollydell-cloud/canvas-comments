import { useEffect, useEffectEvent, useRef } from "react";
import * as THREE from "three";
import { registerSnapshot } from "./thumbnail.js";

export type ModelKind = "knot" | "crystal" | "sphere" | "cube" | "torus" | "cone" | "cylinder" | "octahedron" | "ringed" | "tall-vase" | "round-vase" | "bowl";

/** How the surface looks. Without one, the model's own default (as the original demo models had). */
export type Finish = "glossy" | "matte" | "faceted" | "glow";

interface Props {
  kind: ModelKind;
  color: string;
  finish?: Finish;
  /** Size in canvas (world) pixels; the model is square. */
  size: number;
  /** Current canvas zoom, so the model renders sharp when zoomed in. */
  zoom: number;
}

/**
 * Largest drawing buffer side, in device pixels. Rendering sharpens with zoom
 * up to this size; beyond it the model softens rather than using more GPU memory
 * (4096² is 64 MB per model).
 */
const MAX_BUFFER_SIDE = 4096;

/**
 * A turned (lathe) shape from a profile of [radius, height] points, bottom to top, about 2.4
 * high. The profile is smoothed with a spline, so a few points make a smooth curve.
 */
function turned(profile: [number, number][]): THREE.BufferGeometry {
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const geometry = new THREE.LatheGeometry(curve.getPoints(80), 96);
  geometry.center();
  return geometry;
}

function geometryFor(kind: ModelKind): THREE.BufferGeometry {
  switch (kind) {
    case "knot":
      return new THREE.TorusKnotGeometry(0.9, 0.3, 200, 32);
    case "crystal":
      return new THREE.IcosahedronGeometry(1.3, 0);
    case "sphere":
    case "ringed":
      return new THREE.SphereGeometry(kind === "ringed" ? 0.72 : 1.25, 64, 32);
    case "cube":
      return new THREE.BoxGeometry(1.5, 1.5, 1.5);
    case "torus":
      return new THREE.TorusGeometry(0.95, 0.38, 48, 128);
    case "cone":
      return new THREE.ConeGeometry(1.05, 2, 64);
    case "cylinder":
      return new THREE.CylinderGeometry(0.85, 0.85, 1.9, 64);
    case "octahedron":
      return new THREE.OctahedronGeometry(1.35, 0);
    case "tall-vase":
      return turned([
        [0, 0],
        [0.55, 0],
        [0.62, 0.15],
        [0.75, 0.7],
        [0.6, 1.5],
        [0.32, 2.1],
        [0.36, 2.4],
        [0.3, 2.4],
      ]);
    case "round-vase":
      return turned([
        [0, 0],
        [0.5, 0],
        [0.95, 0.5],
        [1.05, 0.95],
        [0.8, 1.55],
        [0.38, 1.85],
        [0.42, 2.05],
        [0.36, 2.05],
      ]);
    case "bowl":
      return turned([
        [0, 0],
        [0.55, 0],
        [0.6, 0.08],
        [1.05, 0.5],
        [1.35, 1.05],
        [1.3, 1.05],
        [0.98, 0.55],
        [0, 0.2],
      ]);
  }
}

function materialFor(kind: ModelKind, color: string, finish: Finish | undefined): THREE.MeshStandardMaterial {
  const base = { color, side: kind === "bowl" ? THREE.DoubleSide : THREE.FrontSide };
  switch (finish) {
    case "glossy":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.25, metalness: 0.2 });
    case "matte":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.85, metalness: 0 });
    case "faceted":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.45, metalness: 0.05, flatShading: true });
    case "glow":
      return new THREE.MeshStandardMaterial({ ...base, roughness: 1, emissive: color, emissiveIntensity: 0.9 });
    default:
      // The original demo models.
      return new THREE.MeshStandardMaterial({
        ...base,
        roughness: kind === "knot" ? 0.3 : 0.45,
        metalness: kind === "knot" ? 0.25 : 0.05,
        flatShading: kind === "crystal",
      });
  }
}

/** Saturn's rings: a flat band around the planet, tilted with it. */
function ringsFor(color: string): THREE.Mesh {
  const geometry = new THREE.RingGeometry(0.95, 1.6, 96);
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const rings = new THREE.Mesh(geometry, material);
  rings.rotation.x = Math.PI / 2;
  return rings;
}

/** A slowly rotating, lit 3D shape. Loaded lazily so three.js stays out of the main bundle. */
export default function Model3D({ kind, color, finish, size, zoom }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const renderRef = useRef<() => void>(() => {});
  /** Pixel ratio the drawing buffer currently has. */
  const appliedRatio = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(0, 0, 6);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 4, 5);
    scene.add(key);

    const geometry = geometryFor(kind);
    const material = materialFor(kind, color, finish);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.set(0.5, 0.3, 0);
    const rings = kind === "ringed" ? ringsFor("#c9b38a") : null;
    if (rings) mesh.add(rings);
    // Turned shapes stand upright and only turn, like on a wheel.
    const upright = kind === "tall-vase" || kind === "round-vase" || kind === "bowl";
    if (upright) mesh.rotation.set(0.25, 0, 0);
    if (kind === "ringed") mesh.rotation.set(0.45, 0, 0.2);
    scene.add(mesh);

    const render = () => renderer.render(scene, camera);
    renderRef.current = render;
    // For thumbnails: draw a frame and read it at once, while the drawing buffer still holds it.
    const unregister = registerSnapshot(canvas, () => {
      render();
      return canvas.toDataURL("image/png");
    });

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      mesh.rotation.y += dt * 0.6;
      if (!upright && kind !== "ringed") mesh.rotation.x += dt * 0.15;
      render();
      frame = requestAnimationFrame(tick);
    };
    if (reducedMotion) render();

    // Animate only while the model is on screen: when zoomed in, its drawing buffer can be large.
    const visibility = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (entry?.isIntersecting && !reducedMotion) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    });
    visibility.observe(canvas);

    return () => {
      unregister();
      visibility.disconnect();
      cancelAnimationFrame(frame);
      geometry.dispose();
      material.dispose();
      if (rings) {
        rings.geometry.dispose();
        (rings.material as THREE.Material).dispose();
      }
      renderer.dispose();
      rendererRef.current = null;
      renderRef.current = () => {};
      appliedRatio.current = 0;
    };
  }, [kind, color, finish]);

  // Match the drawing buffer to the on-screen size, so zooming in stays crisp. The ratio is
  // rounded up to steps of √2, so small zoom changes reuse the existing buffer instead of
  // reallocating it (each one can be up to 4096² pixels).
  // Also runs when the renderer is rebuilt (kind, colour or finish changed), which resets its size.
  const fitBuffer = useEffectEvent((size: number, zoom: number, _kind: ModelKind, _color: string, _finish?: Finish) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const gl = renderer.getContext();
    const [maxW, maxH] = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const maxSide = Math.min(MAX_BUFFER_SIDE, maxW ?? MAX_BUFFER_SIDE, maxH ?? MAX_BUFFER_SIDE);
    const wanted = window.devicePixelRatio * zoom;
    const stepped = Math.SQRT2 ** Math.ceil(Math.log(wanted) / Math.log(Math.SQRT2));
    const ratio = Math.min(stepped, maxSide / size);
    if (Math.abs(ratio - appliedRatio.current) < 1e-6) return;
    appliedRatio.current = ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(size, size, false);
    renderRef.current();
  });
  useEffect(() => fitBuffer(size, zoom, kind, color, finish), [size, zoom, kind, color, finish]);

  return <canvas ref={canvasRef} className="block size-full" />;
}
