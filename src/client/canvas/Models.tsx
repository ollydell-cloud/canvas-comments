import { lazy, memo, Suspense, use, useRef, useState } from "react";
import { LIMITS, type CanvasModel } from "../../shared/protocol.js";
import { PENDING_ASSET, modelAsset, modelMaterial, modelName } from "../../shared/modelLibrary.js";
import { useDragCursor } from "../dragCursor.js";
import { SparkIcon } from "../SparkIcon.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { SettledZoomContext, WorldContext } from "./world.js";

const LibraryModel = lazy(() => import("./LibraryModel.js"));

/** "3D model · Torus knot", "3D model · Bar stool seat": a model's name, above it and for screen readers. */
export const modelLabel = (model: Pick<CanvasModel, "assetId" | "part" | "piece" | "name">) => `3D model · ${modelName(model)}`;

/** Models as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function modelItems(models: readonly CanvasModel[]): CanvasItem[] {
  return models.map((m) => ({
    id: m.id,
    kind: "asset",
    label: modelLabel(m),
    assetId: m.assetId,
    color: modelColor(m),
    finish: m.finish,
    shape: m.shape,
    orientation: m.orientation,
    x: m.x,
    y: m.y,
    w: m.w,
    h: m.h,
  }));
}

/** A model's main colour, for the map: its colour, or its first part's material's (a sofa's frame), or the material of the one part it shows. */
export function modelColor(model: Pick<CanvasModel, "assetId" | "part" | "color" | "materials">): string {
  const first = model.part ?? modelAsset(model.assetId)?.parts?.[0]?.id;
  return (first && modelMaterial(model.materials[first] ?? "")?.color) ?? model.color;
}

/** A change being tried out in the model editor, shown before it's sent. */
export type ModelPreview = { id: string } & Partial<Pick<CanvasModel, "color" | "finish" | "materials" | "wireframe" | "explode" | "shape" | "orientation">>;

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;

export interface ModelHandlers {
  onSelect: (id: string | null) => void;
  /** Moves or resizes a model; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  onResize: (id: string, size: number) => Promise<unknown> | null;
  /** A double-click: open the editor. */
  onEdit: (id: string) => void;
  /** A click on a model with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends ModelHandlers {
  models: readonly CanvasModel[];
  tool: Tool;
  selectedId: string | null;
  preview: ModelPreview | null;
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here, and clicks go through them. */
  lockedIds: ReadonlySet<string>;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's 3D models, from the library and made to order, in world space, stacked with the notes, diagrams and widgets by `layers`. */
export function ModelsLayer({ models, selectedId, preview, layers, lockedIds, ...rest }: LayerProps) {
  return (
    <>
      {models.map((model) => (
        <ModelFrame
          key={model.id}
          model={model}
          preview={preview?.id === model.id ? preview : null}
          layer={layers.get(model.id) ?? 0}
          selected={model.id === selectedId}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(model.id)}
          locked={lockedIds.has(model.id)}
        />
      ))}
    </>
  );
}

interface FrameProps extends ModelHandlers {
  model: CanvasModel;
  preview: ModelPreview | null;
  layer: number;
  selected: boolean;
  tool: Tool;
  readOnly: boolean;
  locked: boolean;
}

const ModelFrame = memo(function ModelFrame({
  model,
  preview,
  layer,
  selected,
  tool,
  readOnly,
  locked,
  onSelect,
  onMove,
  onResize,
  onEdit,
  onComment,
}: FrameProps) {
  const world = use(WorldContext);
  const zoom = use(SettledZoomContext);
  /** Where and how big it's shown while dragged or resized, and until the server has the change. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const [sizing, setSizing] = useState<number | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const resize = useRef<{ start: { x: number; y: number }; size: number | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? model.x;
  const y = dragAt?.y ?? model.y;
  const size = sizing ?? model.w;
  const label = modelLabel(model);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("[data-resize]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - model.x, y: grab.y - model.y }, at: null };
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
      const sent = onMove(model.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null));
      onSelect(model.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(model.id);
  };

  // The corner handle: drag to resize, keeping it square, within the limits.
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
    const grow = Math.max(at.x - r.start.x, at.y - r.start.y);
    r.size = world.size(model.w + grow, LIMITS.modelSizeMin, LIMITS.modelSizeMax);
    setSizing(r.size);
  };
  const onResizeUp = () => {
    const r = resize.current;
    resize.current = null;
    if (!r?.size) return;
    const sent = onResize(model.id, r.size);
    if (!sent) return setSizing(null);
    void sent.finally(() => setSizing(null));
  };

  return (
    <div
      data-no-pan
      data-model={model.id}
      data-locked={locked || undefined}
      role="group"
      aria-label={label}
      tabIndex={0}
      className={`group absolute top-0 left-0 touch-none rounded-xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected ? "ring-2 ring-accent" : "hover:not-in-data-capturing:ring-1 hover:ring-line"
      } ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{ width: size, height: size, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => !readOnly && model.assetId !== PENDING_ASSET && onEdit(model.id)}
      // Keyboard: Tab selects a model (Delete then deletes it, Enter edits it).
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(model.id)}
    >
      <div
        className={`pointer-events-none absolute -top-6 left-0 max-w-full truncate text-xs font-medium whitespace-nowrap text-(--on-canvas,var(--muted)) ${
          selected ? "" : "opacity-0 group-hover:not-in-data-capturing:opacity-100"
        }`}
      >
        {label}
      </div>
      {model.assetId === PENDING_ASSET ? (
        <BeingMade model={model} />
      ) : (
        <Suspense
          fallback={
            <div data-loading className="grid size-full place-items-center text-sm text-muted">
              Loading 3D…
            </div>
          }
        >
          <LibraryModel
            assetId={model.assetId}
            part={model.part}
            piece={model.piece}
            color={preview?.color ?? model.color}
            finish={preview?.finish ?? model.finish}
            materials={preview?.materials ?? model.materials}
            wireframe={preview?.wireframe ?? model.wireframe}
            explode={preview?.explode ?? model.explode}
            shape={preview?.shape ?? model.shape}
            orientation={preview?.orientation ?? model.orientation}
            size={size}
            zoom={zoom}
          />
        </Suspense>
      )}
      {selected && !readOnly && (
        <div
          data-resize
          aria-hidden="true"
          className="absolute -right-1.5 -bottom-1.5 size-4 cursor-nwse-resize rounded-sm border-2 border-accent bg-card"
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
        />
      )}
    </div>
  );
});

/**
 * What shows in a model's place while an AI service makes it (`generation`), or when it couldn't: the
 * model itself takes its place when it's ready. Not `data-loading`: a thumbnail doesn't wait minutes for it.
 */
function BeingMade({ model }: { model: CanvasModel }) {
  const { status, progress, error } = model.generation ?? { status: "failed", progress: 0, error: null };
  const failed = status === "failed";
  return (
    <div
      className={`flex size-full flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed bg-card/80 p-3 text-center text-fg ${
        failed ? "border-danger/60" : "border-line"
      }`}
    >
      <SparkIcon className={`size-7 shrink-0 ${failed ? "text-danger" : "text-accent motion-safe:animate-pulse"}`} />
      <div className="line-clamp-2 max-w-full text-sm font-medium">{modelName(model)}</div>
      {failed ? (
        <p className="line-clamp-4 max-w-full text-xs text-muted">{error ?? "It couldn't be made."}</p>
      ) : (
        <>
          <div
            role="progressbar"
            aria-label={`Making ${modelName(model)}`}
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 w-3/5 shrink-0 overflow-hidden rounded-full bg-fg/10"
          >
            <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="text-xs text-muted tabular-nums">Being made · {progress}%</p>
        </>
      )}
    </div>
  );
}
