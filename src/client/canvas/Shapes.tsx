import { memo, use, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Shape } from "../../shared/protocol.js";
import type { ShapeFields } from "../undo.js";
import { useDragCursor } from "../dragCursor.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { BOX_HANDLES, type Handle, handleCursor, moveLineEnd, type Box, resizeTurned, turnedTo } from "./shapeGeometry.js";
import { WorldContext } from "./world.js";

/**
 * Shapes and text boxes (rect, ellipse, line, text), in world space: drawn with the DOM like the
 * other items, moved by dragging, resized by eight handles (a line by its two ends), turned by one
 * above it, and written in by double-clicking. See docs-site/docs/technical/canvas.md, Shapes.
 */

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** The smallest a box can be resized to, in world units. */
const MIN_SIZE = 8;

/** What each type is called, for screen readers, History and the toolbar. */
export const SHAPE_NAMES: Record<Shape["type"], string> = { rect: "Rectangle", ellipse: "Ellipse", line: "Line", text: "Text" };

/** The box a shape covers, with positive width and height (a line's may point either way). */
export function shapeBox(s: Pick<Shape, "x" | "y" | "w" | "h">) {
  return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) };
}

/** Shapes as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function shapeItems(shapes: readonly Shape[]): CanvasItem[] {
  return shapes.map((s) => ({ id: s.id, kind: "shape", label: s.text || SHAPE_NAMES[s.type], type: s.type, fill: s.fill, ...shapeBox(s) }));
}

/** A change shown before it's sent, while its slider is dragged in the shape editor (ShapeEditor.tsx). */
export type ShapePreview = { id: string } & Omit<ShapeFields, "shapeType">;

export interface ShapeHandlers {
  onSelect: (id: string | null) => void;
  /** Changes a shape; resolves once the server has answered. `merge`: steps with the same key are one undo step. */
  onChange: (id: string, fields: ShapeFields, merge?: string) => Promise<unknown> | null;
  /** A click on a shape with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends ShapeHandlers {
  shapes: readonly Shape[];
  tool: Tool;
  selectedId: string | null;
  /** The shape whose text is being written in, if any. */
  editingId: string | null;
  onEdit: (id: string | null) => void;
  readOnly: boolean;
  /** A shape's change being made in the editor, shown before it's sent. */
  preview: ShapePreview | null;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

export function ShapesLayer({ shapes, selectedId, editingId, layers, preview, ...rest }: LayerProps) {
  return (
    <>
      {shapes.map((shape) => (
        <ShapeView
          key={shape.id}
          shape={shape}
          layer={layers.get(shape.id) ?? 0}
          selected={shape.id === selectedId}
          preview={preview?.id === shape.id ? preview : null}
          editing={shape.id === editingId}
          {...rest}
        />
      ))}
    </>
  );
}

interface ViewProps extends ShapeHandlers {
  shape: Shape;
  layer: number;
  selected: boolean;
  editing: boolean;
  preview: ShapePreview | null;
  onEdit: (id: string | null) => void;
  tool: Tool;
  readOnly: boolean;
}

/** While dragged, resized or turned: what's shown until the server has the change. */
type Pending = Pick<Shape, "x" | "y" | "w" | "h"> | Pick<Shape, "rotation">;
/** What a handle is: a box's side or corner, a line's end, or the one that turns a box. */
type Grip = Handle | "start" | "end" | "turn";

const ShapeView = memo(function ShapeView({ shape, layer, selected, editing, preview, onEdit, tool, readOnly, onSelect, onChange, onComment }: ViewProps) {
  const world = use(WorldContext);
  const [pending, setPending] = useState<Pending | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; moved: Box | null } | null>(null);
  const dragCursor = useDragCursor();
  const shown = { ...shape, ...preview, ...pending };
  const box = shapeBox(shown);
  const isLine = shape.type === "line";

  const send = (fields: ShapeFields) => {
    const sent = onChange(shape.id, fields);
    if (!sent) return setPending(null);
    void sent.finally(() => setPending(null));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || editing || (e.target as Element).closest("[data-handle]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - shape.x, y: grab.y - shape.y }, moved: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly || tool === "comment") return;
    if (!p.moved && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.moved) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    const to = world.place(at.x - p.grab.x, at.y - p.grab.y);
    p.moved = { x: to.x, y: to.y, w: shape.w, h: shape.h };
    setPending(p.moved);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.moved) {
      send({ x: p.moved.x, y: p.moved.y });
      onSelect(shape.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(shape.id);
  };

  // A handle: a box's side or corner (Shift keeps its shape), the one that turns it (Shift for steps), or one end of a line.
  const handle = useRef<{ start: { x: number; y: number }; which: Grip; result: Pending | null } | null>(null);
  const onHandleDown = (e: React.PointerEvent<HTMLDivElement>, which: Grip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    handle.current = { start: world.toWorld(e.clientX, e.clientY), which, result: null };
  };
  const onHandleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const h = handle.current;
    if (!h) return;
    const at = world.toWorld(e.clientX, e.clientY);
    h.result =
      h.which === "start" || h.which === "end"
        ? moveLineEnd(shape, h.which === "end", at.x, at.y)
        : h.which === "turn"
          ? { rotation: turnedTo(shape, shape.rotation, h.start, at, e.shiftKey) }
          : resizeTurned(shape, shape.rotation, h.which, at.x - h.start.x, at.y - h.start.y, MIN_SIZE, e.shiftKey);
    setPending(h.result);
  };
  const onHandleUp = () => {
    const h = handle.current;
    handle.current = null;
    if (!h?.result) return;
    if ("rotation" in h.result) return send(h.result);
    const { x, y, w, h: height } = h.result;
    send(x !== shape.x || y !== shape.y ? { x, y, w, h: height } : { w, h: height });
  };

  const fg = "var(--color-fg)";
  const textStyle: React.CSSProperties = {
    fontSize: shown.fontSize,
    fontWeight: shown.fontWeight,
    color: shown.textColor ?? fg,
    textAlign: shown.align,
    lineHeight: 1.25,
  };
  const justify = shown.align === "left" ? "flex-start" : shown.align === "right" ? "flex-end" : "center";

  return (
    <div
      data-no-pan
      data-shape={shape.id}
      role="img"
      aria-label={shape.text ? `${SHAPE_NAMES[shape.type]}: ${shape.text}` : SHAPE_NAMES[shape.type]}
      tabIndex={0}
      className={`absolute top-0 left-0 touch-none outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"
      }`}
      style={{
        width: Math.max(box.w, 1),
        height: Math.max(box.h, 1),
        transform: `translate(${box.x}px, ${box.y}px) rotate(${shown.rotation}deg)`,
        zIndex: layer,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => !readOnly && !isLine && onEdit(shape.id)}
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(shape.id)}
    >
      {isLine ? (
        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={Math.max(box.w, 1)} height={Math.max(box.h, 1)} aria-hidden="true">
          {/* A wide, invisible line under it, so a thin line is easy to grab. */}
          <line
            x1={shown.x - box.x}
            y1={shown.y - box.y}
            x2={shown.x + shown.w - box.x}
            y2={shown.y + shown.h - box.y}
            stroke="transparent"
            strokeWidth={Math.max(16, shown.strokeWidth)}
            className="pointer-events-auto"
          />
          <line
            x1={shown.x - box.x}
            y1={shown.y - box.y}
            x2={shown.x + shown.w - box.x}
            y2={shown.y + shown.h - box.y}
            stroke={shown.stroke ?? fg}
            strokeWidth={shown.strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <div
          className="flex size-full items-center overflow-hidden whitespace-pre-wrap break-words"
          style={{
            justifyContent: justify,
            backgroundColor: shown.fill ?? "transparent",
            border: shown.stroke && shown.strokeWidth > 0 ? `${shown.strokeWidth}px solid ${shown.stroke}` : undefined,
            borderRadius: shape.type === "ellipse" ? "50%" : shape.type === "rect" ? shown.radius : 0,
            padding: shape.type === "text" ? 0 : 8,
            ...textStyle,
          }}
        >
          {editing ? (
            <ShapeText shape={shape} style={textStyle} onDone={() => onEdit(null)} onChange={onChange} />
          ) : (
            <span className="w-full select-none">{shape.text}</span>
          )}
        </div>
      )}
      {selected && <div aria-hidden="true" className="pointer-events-none absolute -inset-1 rounded-sm ring-2 ring-accent" />}
      {selected && !readOnly && !editing && !isLine && (
        // Turns the shape about its middle: above its top side, wherever that points.
        <div
          data-handle
          data-turn
          aria-hidden="true"
          className="absolute bottom-full left-1/2 mb-1 flex h-8 w-5 -translate-x-1/2 cursor-grab flex-col items-center active:cursor-grabbing"
          onPointerDown={(e) => onHandleDown(e, "turn")}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
        >
          <span className="size-3.5 shrink-0 rounded-full border-2 border-accent bg-card" />
          <span className="w-0.5 flex-1 bg-accent" />
        </div>
      )}
      {selected &&
        !readOnly &&
        !editing &&
        (isLine
          ? (["start", "end"] as const).map((which) => (
              <div
                key={which}
                data-handle
                aria-hidden="true"
                className="absolute size-3 -translate-1/2 cursor-move rounded-full border-2 border-accent bg-card"
                style={{
                  left: (which === "start" ? shown.x : shown.x + shown.w) - box.x,
                  top: (which === "start" ? shown.y : shown.y + shown.h) - box.y,
                }}
                onPointerDown={(e) => onHandleDown(e, which)}
                onPointerMove={onHandleMove}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleUp}
              />
            ))
          : BOX_HANDLES.map((h) => (
              <div
                key={`${h.dx},${h.dy}`}
                data-handle
                aria-hidden="true"
                className="absolute size-3 -translate-1/2 rounded-sm border-2 border-accent bg-card"
                style={{ left: `${(h.dx + 1) * 50}%`, top: `${(h.dy + 1) * 50}%`, cursor: handleCursor(h, shown.rotation) }}
                onPointerDown={(e) => onHandleDown(e, h)}
                onPointerMove={onHandleMove}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleUp}
              />
            )))}
    </div>
  );
});

/**
 * Writing in a shape: a text box over its text. Saved as it's typed (about once a second, one undo
 * step for the session, like a note), and when it closes: Escape, or a click elsewhere.
 */
function ShapeText({ shape, style, onDone, onChange }: { shape: Shape; style: React.CSSProperties; onDone: () => void; onChange: ShapeHandlers["onChange"] }) {
  const [text, setText] = useState(shape.text);
  const box = useRef<HTMLTextAreaElement>(null);
  // One undo step for the whole time it's open (see useUndo's merge).
  const [session] = useState(() => `shape-text:${shape.id}:${crypto.randomUUID()}`);
  const saved = useRef(shape.text);
  const save = (value: string) => {
    if (value === saved.current) return;
    saved.current = value;
    void onChange(shape.id, { text: value }, session)?.catch(() => {});
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, []);
  const saveLater = useEffectEvent((value: string) => save(value));
  useEffect(() => {
    const timer = setTimeout(() => saveLater(text), 1000);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <textarea
      ref={box}
      data-no-pan
      aria-label={`${SHAPE_NAMES[shape.type]} text`}
      className="size-full resize-none bg-transparent outline-none"
      style={style}
      value={text}
      maxLength={5000}
      onChange={(e) => setText(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          save(text);
          onDone();
        }
      }}
      onBlur={() => {
        save(text);
        onDone();
      }}
    />
  );
}
