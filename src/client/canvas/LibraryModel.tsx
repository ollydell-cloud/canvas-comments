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
 * A library model (public/models/<id>.glb), or one of its parts, in its colour and finish (or its parts' materials), shape, explosion and orientation. It
 * stands still: it's drawn again only when one of those, or its size, changes. Loaded lazily, so three.js stays out of the main bundle.
 */
export default function LibraryModel({ assetId, part, piece, color, finish, materials, wireframe, explode, shape, orientation, size, zoom }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<ModelView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const canvas = canvasRef.current!;
    const created = new ModelView(canvas);
    created.onReady = (error) => setState(error ? "failed" : "ready");
    setView(created);
    // For thumbnails and frames' pictures: a 2D canvas keeps its picture, so it can be read at any time. Its parent is the model's frame.
    const unregister = registerSnapshot(canvas, (scale) => created.picture(scale ? canvas.parentElement!.clientWidth * scale : 0));
    return () => {
      unregister();
      created.dispose();
    };
  }, []);

  useEffect(
    () => view?.set({ assetId, part, piece, color, finish, materials, wireframe, explode, shape, orientation }),
    [view, assetId, part, piece, color, finish, materials, wireframe, explode, shape, orientation],
  );

  // Sharp when zoomed in: the drawing grows in steps of √2, so small zoom changes reuse it.
  useEffect(() => {
    const wanted = window.devicePixelRatio * zoom;
    const stepped = Math.SQRT2 ** Math.ceil(Math.log(wanted) / Math.log(Math.SQRT2));
    view?.resize(size * stepped);
  }, [view, size, zoom]);

  return (
    <>
      <canvas ref={canvasRef} className="pointer-events-none block size-full" />
      {state !== "ready" && (
        <div data-loading={state === "loading" ? "" : undefined} className="absolute inset-0 grid place-items-center text-sm text-muted">
          {state === "loading" ? "Loading 3D…" : "Couldn't load this model"}
        </div>
      )}
    </>
  );
}
