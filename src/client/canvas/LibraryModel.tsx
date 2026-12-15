import { useEffect, useRef, useState } from "react";
import { type ModelLook, ModelView } from "./modelScene.js";
import { registerSnapshot } from "./thumbnail.js";

interface Props extends ModelLook {
  /** Its side in canvas (world) pixels: models are square. */
  size: number;
  /** The canvas's settled zoom, so it's drawn sharp when zoomed in. */
  zoom: number;
}

/**
 * A library model (public/models/<id>.glb) in its colour, finish and shape, turning slowly while
 * on screen. Loaded lazily, so three.js stays out of the main bundle.
 */
export default function LibraryModel({ assetId, color, finish, shape, size, zoom }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<ModelView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const canvas = canvasRef.current!;
    const created = new ModelView(canvas);
    created.onReady = (error) => setState(error ? "failed" : "ready");
    setView(created);
    // For thumbnails: a 2D canvas keeps its picture, so it can be read at any time.
    const unregister = registerSnapshot(canvas, () => canvas.toDataURL("image/png"));
    const visibility = new IntersectionObserver(([entry]) => created.show(!!entry?.isIntersecting));
    visibility.observe(canvas);
    return () => {
      unregister();
      visibility.disconnect();
      created.dispose();
    };
  }, []);

  useEffect(() => view?.set({ assetId, color, finish, shape }), [view, assetId, color, finish, shape]);

  // Sharp when zoomed in: the drawing grows in steps of √2, so small zoom changes reuse it.
  useEffect(() => {
    const wanted = window.devicePixelRatio * zoom;
    const stepped = Math.SQRT2 ** Math.ceil(Math.log(wanted) / Math.log(Math.SQRT2));
    view?.resize(size * stepped);
  }, [view, size, zoom]);

  return (
    <>
      <canvas ref={canvasRef} className="block size-full" />
      {state !== "ready" && (
        <div data-loading={state === "loading" ? "" : undefined} className="absolute inset-0 grid place-items-center text-sm text-muted">
          {state === "loading" ? "Loading 3D…" : "Couldn't load this model"}
        </div>
      )}
    </>
  );
}
