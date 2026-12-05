import { useEffect, useRef } from "react";
import * as THREE from "three";

export type ModelKind = "knot" | "crystal";

interface Props {
  kind: ModelKind;
  color: string;
  /** Size in canvas (world) pixels; the model is square. */
  size: number;
  /** Current canvas zoom, so the model renders sharp when zoomed in. */
  zoom: number;
}

const MAX_PIXEL_RATIO = 3;

function geometryFor(kind: ModelKind): THREE.BufferGeometry {
  return kind === "knot" ? new THREE.TorusKnotGeometry(0.9, 0.3, 200, 32) : new THREE.IcosahedronGeometry(1.3, 0);
}

/** A slowly rotating, lit 3D shape. Loaded lazily so three.js stays out of the main bundle. */
export default function Model3D({ kind, color, size, zoom }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const renderRef = useRef<() => void>(() => {});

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
    else frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      rendererRef.current = null;
      renderRef.current = () => {};
    };
  }, [kind, color]);

  // Match the drawing buffer to the on-screen size, so zooming in stays crisp.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio * zoom));
    renderer.setSize(size, size, false);
    renderRef.current();
  }, [size, zoom, kind, color]);

  return <canvas ref={canvasRef} className="block size-full" />;
}
