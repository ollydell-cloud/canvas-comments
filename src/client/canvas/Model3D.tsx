import { useEffect, useEffectEvent, useRef } from "react";
import * as THREE from "three";
import { registerSnapshot } from "./thumbnail.js";

export type ModelKind = "knot" | "crystal";

interface Props {
  kind: ModelKind;
  color: string;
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

function geometryFor(kind: ModelKind): THREE.BufferGeometry {
  return kind === "knot" ? new THREE.TorusKnotGeometry(0.9, 0.3, 200, 32) : new THREE.IcosahedronGeometry(1.3, 0);
}

/** A slowly rotating, lit 3D shape. Loaded lazily so three.js stays out of the main bundle. */
export default function Model3D({ kind, color, size, zoom }: Props) {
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
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: kind === "knot" ? 0.3 : 0.45,
      metalness: kind === "knot" ? 0.25 : 0.05,
      flatShading: kind === "crystal",
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.set(0.5, 0.3, 0);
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
      mesh.rotation.x += dt * 0.15;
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
      renderer.dispose();
      rendererRef.current = null;
      renderRef.current = () => {};
      appliedRatio.current = 0;
    };
  }, [kind, color]);

  // Match the drawing buffer to the on-screen size, so zooming in stays crisp. The ratio is
  // rounded up to steps of √2, so small zoom changes reuse the existing buffer instead of
  // reallocating it (each one can be up to 4096² pixels).
  // Also runs when the renderer is rebuilt (kind or colour changed), which resets its size.
  const fitBuffer = useEffectEvent((size: number, zoom: number, _kind: ModelKind, _color: string) => {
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
  useEffect(() => fitBuffer(size, zoom, kind, color), [size, zoom, kind, color]);

  return <canvas ref={canvasRef} className="block size-full" />;
}
