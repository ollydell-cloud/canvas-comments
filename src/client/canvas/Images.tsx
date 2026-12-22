import { memo, use, useRef, useState } from "react";
import { type CanvasImage, LIMITS } from "../../shared/protocol.js";
import { useDragCursor } from "../dragCursor.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { WorldContext } from "./world.js";

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;

/** Where an uploaded image file is served. */
export const imageUrl = (file: string) => `/api/images/${file}`;

/** Pictures as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function imageItems(images: readonly CanvasImage[]): CanvasItem[] {
  return images.map((i) => ({ id: i.id, kind: "picture", label: i.name, file: i.file, x: i.x, y: i.y, w: i.w, h: i.h }));
}

/**
 * A new size for a picture whose corner was dragged to make it `w` wide and `h` high: its shape
 * kept (the larger change wins), within LIMITS.imageSizeMin and imageSizeMax on both sides.
 */
export function keepShape(image: { w: number; h: number }, w: number, h: number): { w: number; h: number } {
  const ratio = image.w / image.h;
  let scale = Math.max(w / image.w, h / image.h);
  const min = LIMITS.imageSizeMin / Math.min(image.w, image.h);
  const max = LIMITS.imageSizeMax / Math.max(image.w, image.h);
  scale = Math.min(max, Math.max(min, scale));
  const width = Math.round(image.w * scale);
  return { w: width, h: Math.max(LIMITS.imageSizeMin, Math.min(LIMITS.imageSizeMax, Math.round(width / ratio))) };
}

export interface ImageHandlers {
  onSelect: (id: string | null) => void;
  /** Moves or resizes a picture; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  onResize: (id: string, w: number, h: number) => Promise<unknown> | null;
  /** A click on a picture with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends ImageHandlers {
  images: readonly CanvasImage[];
  tool: Tool;
  selectedId: string | null;
  /** Locked by someone else, or not connected: pictures can't be changed. */
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here, and clicks go through them. */
  lockedIds: ReadonlySet<string>;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's pictures, in world space, stacked with the other items by `layers`. */
export function ImagesLayer({ images, selectedId, layers, lockedIds, ...rest }: LayerProps) {
  return (
    <>
      {images.map((image) => (
        <ImageFrame
          key={image.id}
          image={image}
          layer={layers.get(image.id) ?? 0}
          selected={image.id === selectedId}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(image.id)}
          locked={lockedIds.has(image.id)}
        />
      ))}
    </>
  );
}

interface FrameProps extends ImageHandlers {
  image: CanvasImage;
  layer: number;
  selected: boolean;
  tool: Tool;
  readOnly: boolean;
  locked: boolean;
}

const ImageFrame = memo(function ImageFrame({ image, layer, selected, tool, readOnly, locked, onSelect, onMove, onResize, onComment }: FrameProps) {
  const world = use(WorldContext);
  /** Where and how big it's shown while dragged or resized, and until the server has the change. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const [sizing, setSizing] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const resize = useRef<{ start: { x: number; y: number }; size: { w: number; h: number } | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? image.x;
  const y = dragAt?.y ?? image.y;
  const w = sizing?.w ?? image.w;
  const h = sizing?.h ?? image.h;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("[data-resize]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - image.x, y: grab.y - image.y }, at: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly) return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = world.place(at.x - p.grab.x, at.y - p.grab.y);
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.at) {
      const sent = onMove(image.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null));
      onSelect(image.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(image.id);
  };

  // The corner handle: drag to resize, keeping the picture's shape.
  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { start: world.toWorld(e.clientX, e.clientY), size: null };
  };
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resize.current;
    if (!r) return;
    const at = world.toWorld(e.clientX, e.clientY);
    r.size = keepShape(image, image.w + at.x - r.start.x, image.h + at.y - r.start.y);
    setSizing(r.size);
  };
  const onResizeUp = () => {
    const r = resize.current;
    resize.current = null;
    if (!r?.size) return;
    const sent = onResize(image.id, r.size.w, r.size.h);
    if (!sent) return setSizing(null);
    void sent.finally(() => setSizing(null));
  };

  return (
    <div
      data-no-pan
      data-image={image.id}
      data-locked={locked || undefined}
      role="img"
      aria-label={image.name}
      tabIndex={0}
      className={`absolute top-0 left-0 touch-none outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${selected ? "ring-2 ring-accent" : ""} ${
        dragAt ? "shadow-xl" : ""
      } ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{ width: w, height: h, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Keyboard: Tab selects a picture (Delete then deletes it).
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(image.id)}
    >
      {failed ? (
        <div className="grid size-full place-items-center rounded-sm border border-dashed border-line bg-card p-2 text-center text-xs text-muted">
          This picture couldn't be loaded.
        </div>
      ) : (
        <img
          src={imageUrl(image.file)}
          alt=""
          draggable={false}
          decoding="async"
          className="pointer-events-none size-full select-none"
          onError={() => setFailed(true)}
        />
      )}
      {selected && !readOnly && (
        <div
          data-resize
          aria-hidden="true"
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize rounded-tl-sm border-t-2 border-l-2 border-accent bg-card"
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
        />
      )}
    </div>
  );
});
