import { memo, use, useEffect, useRef, useState } from "react";
import type { Diagram } from "../../shared/protocol.js";
import { diagramTitle } from "../../shared/diagramTitle.js";
import { useDragCursor } from "../dragCursor.js";
import { type Theme, useTheme } from "../theme.js";
import type { CanvasItem } from "./items.js";
import { DIAGRAM_PADDING, type Drawn, drawDiagram } from "./mermaid.js";
import type { Tool } from "./Notes.js";
import { WorldContext } from "./world.js";

/** Diagrams as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function diagramItems(diagrams: readonly Diagram[]): CanvasItem[] {
  return diagrams.map((d) => ({ id: d.id, kind: "diagram", label: diagramLabel(d), source: d.source, x: d.x, y: d.y, w: d.w, h: d.h }));
}

/** "Diagram · Checkout flow": its title or first line, to name it above the frame and to screen readers. */
export function diagramLabel(diagram: { source: string }): string {
  const title = diagramTitle(diagram.source);
  return title ? `Diagram · ${title}` : "Diagram";
}

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;

/** The drawing for some text, drawn as it changes. Keeps showing the last drawing until the new one is ready. */
export function useDrawn(source: string, theme: Theme): Drawn | null {
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  useEffect(() => {
    let live = true;
    void drawDiagram(source, theme).then((result) => live && setDrawn(result));
    return () => {
      live = false;
    };
  }, [source, theme]);
  return drawn;
}

/** A drawing, or why there isn't one, filling its box. */
export function DrawnDiagram({ drawn, compact = false }: { drawn: Drawn | null; compact?: boolean }) {
  if (!drawn) {
    return (
      <div data-loading className="grid size-full place-items-center text-sm text-muted">
        Drawing…
      </div>
    );
  }
  if ("error" in drawn) {
    return (
      <div role="alert" className={`flex size-full flex-col gap-1 overflow-hidden text-sm ${compact ? "" : "p-1"}`}>
        <p className="font-medium text-danger">Can't draw this diagram</p>
        <p className="font-mono text-xs break-words whitespace-pre-wrap text-muted">{drawn.error}</p>
      </div>
    );
  }
  // Mermaid sanitises the drawing (securityLevel "strict"): no scripts, handlers or HTML.
  return <div className="size-full [&>svg]:size-full [&>svg]:!max-w-none" dangerouslySetInnerHTML={{ __html: drawn.svg }} />;
}

export interface DiagramHandlers {
  onSelect: (id: string | null) => void;
  /** Opens the diagram's editor. */
  onEdit: (id: string) => void;
  /** Moves a diagram; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  /** A click on a diagram with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends DiagramHandlers {
  diagrams: readonly Diagram[];
  tool: Tool;
  selectedId: string | null;
  /** Locked by someone else, or not connected: diagrams can't be changed. */
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here, and clicks go through them. */
  lockedIds: ReadonlySet<string>;
  /** Each note's and diagram's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's Mermaid diagrams, in world space, above the template's items and below the pins; stacked with the notes by `layers`. */
export function DiagramsLayer({ diagrams, selectedId, layers, lockedIds, ...rest }: LayerProps) {
  const theme = useTheme();
  return (
    <>
      {diagrams.map((diagram) => (
        <DiagramView
          key={diagram.id}
          diagram={diagram}
          layer={layers.get(diagram.id) ?? 0}
          selected={diagram.id === selectedId}
          theme={theme}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(diagram.id)}
          locked={lockedIds.has(diagram.id)}
        />
      ))}
    </>
  );
}

interface ViewProps extends DiagramHandlers {
  diagram: Diagram;
  layer: number;
  selected: boolean;
  theme: Theme;
  tool: Tool;
  readOnly: boolean;
  locked: boolean;
}

const DiagramView = memo(function DiagramView({ diagram, layer, selected, theme, tool, readOnly, locked, onSelect, onEdit, onMove, onComment }: ViewProps) {
  const world = use(WorldContext);
  const drawn = useDrawn(diagram.source, theme);
  /** Where the diagram is shown while it's dragged, and until the server has the move. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? diagram.x;
  const y = dragAt?.y ?? diagram.y;
  const label = diagramLabel(diagram);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - diagram.x, y: grab.y - diagram.y }, at: null };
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
      const sent = onMove(diagram.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null));
      onSelect(diagram.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") {
      const at = world.toWorld(e.clientX, e.clientY);
      onComment({ ...at, zoom: world.zoom() });
    } else {
      onSelect(diagram.id);
    }
  };

  return (
    <div
      data-no-pan
      data-diagram={diagram.id}
      data-locked={locked || undefined}
      role="group"
      aria-label={label}
      tabIndex={0}
      className={`absolute top-0 left-0 touch-none rounded-xl border border-line bg-card shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected ? "ring-2 ring-accent" : ""
      } ${dragAt ? "shadow-xl" : ""} ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{ width: diagram.w, height: diagram.h, padding: DIAGRAM_PADDING, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => onEdit(diagram.id)}
      // Keyboard: Tab selects a diagram (Enter then opens it, Delete deletes it).
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(diagram.id)}
    >
      <div className="pointer-events-none absolute -top-6 left-0 max-w-full truncate text-xs font-medium whitespace-nowrap text-(--on-canvas,var(--muted))">
        {label}
      </div>
      <div className="pointer-events-none size-full">
        <DrawnDiagram drawn={drawn} />
      </div>
    </div>
  );
});
