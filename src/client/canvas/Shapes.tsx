import { flushSync } from "react-dom";
import { memo, use, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ScaledItem, Shape } from "../../shared/protocol.js";
import type { ShapeFields } from "../undo.js";
import { useDragCursor } from "../dragCursor.js";
import type { CanvasItem, DrawnPath } from "./items.js";
import { seeThrough } from "../../shared/colours.js";
import { between, fadeCss, fadeLine, fades, fadeStops, wayOf } from "../../shared/fade.js";
import { drawnOutline, pathData } from "../../shared/path.js";
import type { Tool } from "./Notes.js";
import { BOX_HANDLES, type Handle, handleCursor, moveLineEnd, type Box, resizeTurned, scaledTo, turnedTo } from "./shapeGeometry.js";
import { elementsOf, scaleElements, type ScalingElement, scalingElements, shiftElements } from "./Selection.js";
import { showResizing } from "./Cuts.js";
import { WorldContext } from "./world.js";
import { ComponentMark } from "../ComponentButtons.js";

/**
 * Shapes, text boxes and frames (rect, ellipse, line, text, frame, path), in world space: drawn with the DOM like the
 * other items, moved by dragging, resized by eight handles (a line by its two ends), turned by one
 * above it, and written in by double-clicking. See docs-site/docs/technical/canvas.md, Shapes.
 */

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** The smallest a box can be resized to, in world units. */
const MIN_SIZE = 8;

/** What each type is called, for screen readers, History and the toolbar. */
export const SHAPE_NAMES: Record<Shape["type"], string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  text: "Text",
  frame: "Frame",
  path: "Freeform shape",
};

/** What a shape is called: a path that isn't closed is a line. */
export const shapeName = (s: Pick<Shape, "type" | "closed">): string => (s.type === "path" && !s.closed ? "Freeform line" : SHAPE_NAMES[s.type]);

/** The box a shape covers, with positive width and height (a line's may point either way). */
export function shapeBox(s: Pick<Shape, "x" | "y" | "w" | "h">) {
  return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) };
}

// Curves only when it has some: the canvas's thumbnail is taken again when what's here changes.
const pathItem = ({ points, curves, starts, closed, stroke, strokeWidth, rotation, fillOpacity }: Shape): DrawnPath => ({
  points,
  ...(curves && { curves }),
  ...(starts && { starts }),
  closed,
  stroke: stroke && !closed ? seeThrough(stroke, fillOpacity) : stroke,
  strokeWidth,
  rotation,
});

/** Shapes as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function shapeItems(shapes: readonly Shape[]): CanvasItem[] {
  return shapes.map((s) => ({
    id: s.id,
    kind: "shape",
    label: s.text || shapeName(s),
    type: s.type,
    // Small, a fade is the colour in its middle.
    fill: s.fill && (fades(s) ? middleOf(s) : seeThrough(s.fill, s.fillOpacity)),
    ...(s.type === "path" && { path: pathItem(s) }),
    ...shapeBox(s),
  }));
}

/** Whether an item is a frame. */
export const isFrameItem = (item: CanvasItem): boolean => item.kind === "shape" && item.type === "frame";

/** A change shown before it's sent, while its slider is dragged in the shape editor (ShapeEditor.tsx). */
export type ShapePreview = { id: string } & Omit<ShapeFields, "shapeType" | "ownColours">;

export interface ShapeHandlers {
  onSelect: (id: string | null) => void;
  /** Changes a shape; resolves once the server has answered. `merge`: steps with the same key are one undo step. */
  onChange: (id: string, fields: ShapeFields, merge?: string) => Promise<unknown> | null;
  /** A click on a shape with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

const EMPTY: readonly string[] = [];
/** A frame's name grows with it, so a wide one can still be read zoomed out. */
const frameNameSize = (s: Pick<Shape, "w" | "fontSize">) => Math.max(s.fontSize, Math.round(s.w / 50));

interface LayerProps extends ShapeHandlers {
  shapes: readonly Shape[];
  tool: Tool;
  selectedId: string | null;
  /** The shape whose text is being written in, if any. */
  editingId: string | null;
  /** The freeform shape whose points are being changed (PointEditor), if any: it isn't moved or resized meanwhile. */
  pointsId: string | null;
  /** Starts writing in a shape, or changing a freeform one's points. */
  onEdit: (id: string | null) => void;
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here, and clicks go through them. */
  lockedIds: ReadonlySet<string>;
  /** A shape's change being made in the editor, shown before it's sent. */
  preview: ShapePreview | null;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
  /** What each frame holds, which moves with it (frameContents()). */
  contents: ReadonlyMap<string, readonly string[]>;
  /** Moves a frame, and what it holds with it. */
  onMoveFrame: MoveFrame;
  onScaleFrame: ScaleFrame;
  /** The linked copies that follow a component, by the ids of their items and frames (useComponents.ts). */
  parts: ReadonlyMap<string, Shape>;
  /** The linked copies that can have a width of their own (useLinks()). */
  widths: ReadonlySet<string>;
}

/** Resizing a frame with what's in it: how large it can get, and what a size makes of everything; null when it's gone. */
export type ScaleFrame = (id: string) => {
  limits: { min: number; max: number };
  /** The items this many times as large, with the frame's top left at (x, y), and how far those go that keep their size. */
  at: (by: number, x: number, y: number) => { items: ScaledItem[]; moves: ReadonlyMap<string, { dx: number; dy: number }> };
  send: (items: ScaledItem[]) => Promise<unknown> | null;
} | null;
type MoveFrame = (id: string, x: number, y: number) => Promise<unknown> | null;

export function ShapesLayer({
  shapes,
  selectedId,
  editingId,
  pointsId,
  layers,
  contents,
  onMoveFrame,
  onScaleFrame,
  preview,
  lockedIds,
  parts,
  widths,
  ...rest
}: LayerProps) {
  const inFrames = useMemo(() => new Set([...contents.values()].flat()), [contents]);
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
          reshaping={shape.id === pointsId}
          holds={contents.get(shape.id) ?? EMPTY}
          onMoveFrame={shape.type === "frame" ? onMoveFrame : undefined} // only frames: it changes with every item
          onScaleFrame={shape.scales ? onScaleFrame : undefined}
          {...rest}
          unnamed={shape.type === "frame" && !shape.text && inFrames.has(shape.id)}
          sizing={!parts.has(shape.id) ? "all" : widths.has(shape.id) ? "width" : "none"}
          readOnly={rest.readOnly || lockedIds.has(shape.id)}
          locked={lockedIds.has(shape.id)}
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
  /** Its points are being changed. */
  reshaping: boolean;
  /** A frame's contents, by id. */
  holds: readonly string[];
  onMoveFrame?: MoveFrame;
  /** Only for a frame that resizes what's in it. */
  onScaleFrame?: ScaleFrame;
  /** A frame without a name, in another: only says it's a frame while it's selected, or it would cover what's above it. */
  unnamed: boolean;
  preview: ShapePreview | null;
  onEdit: (id: string | null) => void;
  tool: Tool;
  readOnly: boolean;
  locked: boolean;
  /** What its handles change: in a linked copy its size comes from the component, but some copies have a width of their own. */
  sizing: "all" | "width" | "none";
}

/** The right side's: a linked copy with a width of its own stays where it is. */
const WIDTH_HANDLES = BOX_HANDLES.filter((h) => h.dx === 1 && h.dy === 0);

/** A frame that resizes what's in it keeps its shape. */
const CORNERS = BOX_HANDLES.filter((h) => h.dx !== 0 && h.dy !== 0);

/** While dragged, resized or turned: what's shown until the server has the change. */
type Pending = Pick<Shape, "x" | "y" | "w" | "h"> | Pick<Shape, "rotation">;
/** What a handle is: a box's side or corner, a line's end, or the one that turns a box. */
type Grip = Handle | "start" | "end" | "turn";

const ShapeView = memo(function ShapeView({
  unnamed,
  shape,
  layer,
  selected,
  editing,
  reshaping,
  holds,
  onMoveFrame,
  onScaleFrame,
  preview,
  onEdit,
  tool,
  readOnly,
  locked,
  sizing,
  onSelect,
  onChange,
  onComment,
}: ViewProps) {
  const world = use(WorldContext);
  const [pending, setPending] = useState<Pending | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; moved: Box | null; carried: HTMLElement[] } | null>(null);
  const dragCursor = useDragCursor();
  const shown = { ...shape, ...preview, ...pending };
  const box = shapeBox(shown);
  const isLine = shape.type === "line";
  const isFrame = shape.type === "frame";
  const isPath = shape.type === "path";

  /** Sends a change, showing it until the server has answered; `carried`: what was moved along with a frame. */
  const send = (fields: ShapeFields, carried: readonly HTMLElement[] = []) => {
    const settle = () => {
      if (shape.clips) showResizing(null);
      if (carried.length === 0) return setPending(null);
      flushSync(() => setPending(null)); // their new places are drawn first, so nothing jumps back
      shiftElements(carried, null);
    };
    const sent = fields.x !== undefined && fields.w === undefined && onMoveFrame ? onMoveFrame(shape.id, fields.x, fields.y!) : onChange(shape.id, fields);
    if (!sent) return settle();
    void sent.then(settle, settle);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || editing || (e.target as Element).closest("[data-handle]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - shape.x, y: grab.y - shape.y }, moved: null, carried: [] };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly || reshaping || tool === "comment") return;
    if (!p.moved && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.moved) {
      dragCursor("grabbing");
      p.carried = elementsOf(holds);
    }
    const at = world.toWorld(e.clientX, e.clientY);
    const to = world.place(at.x - p.grab.x, at.y - p.grab.y);
    p.moved = { x: to.x, y: to.y, w: shape.w, h: shape.h };
    setPending(p.moved);
    shiftElements(p.carried, { dx: to.x - shape.x, dy: to.y - shape.y });
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.moved) {
      send({ x: p.moved.x, y: p.moved.y }, p.carried);
      onSelect(shape.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(shape.id);
  };

  // A handle: a box's side or corner (Shift keeps its shape), the one that turns it (Shift for steps), or one end of a line.
  const handle = useRef<{ start: { x: number; y: number }; which: Grip; result: Pending | null } | null>(null);
  /** The same for a corner of a frame that resizes what's in it. */
  const scaling = useRef<{ frame: NonNullable<ReturnType<ScaleFrame>>; elements: ScalingElement[]; items: ScaledItem[] | null } | null>(null);
  const onHandleDown = (e: React.PointerEvent<HTMLDivElement>, which: Grip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    handle.current = { start: world.toWorld(e.clientX, e.clientY), which, result: null };
    const frame = onScaleFrame?.(shape.id);
    scaling.current = frame ? { frame, elements: scalingElements(holds), items: null } : null;
  };
  const onHandleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const h = handle.current;
    if (!h) return;
    const at = world.toWorld(e.clientX, e.clientY);
    const s = scaling.current;
    if (s && typeof h.which === "object") {
      const { by, ...to } = scaledTo(shape, h.which, at.x - h.start.x, at.y - h.start.y, s.frame.limits);
      const { items, moves } = s.frame.at(by, to.x, to.y);
      s.items = by === 1 ? null : items;
      setPending(to);
      scaleElements(s.elements, { by, x: h.which.dx < 0 ? shape.x + shape.w : shape.x, y: h.which.dy < 0 ? shape.y + shape.h : shape.y, moves });
      return;
    }
    h.result =
      h.which === "start" || h.which === "end"
        ? moveLineEnd(shape, h.which === "end", at.x, at.y)
        : h.which === "turn"
          ? { rotation: turnedTo(shape, shape.rotation, h.start, at, e.shiftKey) }
          : resizeTurned(shape, shape.rotation, h.which, at.x - h.start.x, at.y - h.start.y, MIN_SIZE, e.shiftKey && sizing === "all");
    setPending(h.result);
    if (shape.clips && !("rotation" in h.result)) showResizing({ id: shape.id, ...h.result });
  };
  const onHandleUp = () => {
    const h = handle.current;
    handle.current = null;
    const s = scaling.current;
    scaling.current = null;
    if (s) {
      const settle = () => {
        flushSync(() => setPending(null)); // the new sizes are drawn first, so nothing jumps back
        scaleElements(s.elements, null);
      };
      const sent = s.items && s.frame.send(s.items);
      if (!sent) return settle();
      return void sent.then(settle, settle);
    }
    if (!h?.result) return;
    if ("rotation" in h.result) return send(h.result);
    const { x, y, w, h: height } = h.result;
    if (sizing === "width") return send({ w });
    send(x !== shape.x || y !== shape.y ? { x, y, w, h: height } : { w, h: height });
  };

  const mark = shape.component ? "component" : shape.copyOf !== null ? "copy" : null;
  const kindName = mark === "component" ? "Component" : mark ? "Linked copy" : shapeName(shape);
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
      data-locked={locked || undefined}
      data-frame={isFrame || undefined}
      role="img"
      aria-label={shape.text ? `${kindName}: ${shape.text}` : kindName}
      tabIndex={0}
      className={`absolute top-0 left-0 touch-none outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"
      }`}
      style={{
        width: Math.max(box.w, 1),
        height: Math.max(box.h, 1),
        transform: `translate(${box.x}px, ${box.y}px) rotate(${shown.rotation}deg)`,
        zIndex: layer,
        // The other tools work inside a frame as on the canvas.
        // A freeform shape is only where it's drawn: its box can cover half the canvas.
        pointerEvents: isPath || (isFrame && tool !== "select" && tool !== "comment") ? "none" : undefined,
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
            strokeOpacity={shown.fillOpacity}
            strokeWidth={shown.strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      ) : isPath ? (
        <PathDrawing shape={shown} fallback={fg} />
      ) : isFrame ? (
        <>
          <div
            data-frame-box={shape.id}
            className="size-full"
            style={{
              ...(shown.fill ? painted(shown) : { backgroundColor: "var(--color-card)" }),
              // Without an outline, a thin line shows where it is; not round one that's all see-through, such as a logo's.
              border: `${shown.stroke ? shown.strokeWidth : 1}px solid ${shown.stroke ?? (shown.fill && shown.fillOpacity === 0 && !fades(shown) ? "transparent" : "var(--color-line)")}`,
              borderRadius: shown.radius,
            }}
          />
          {/* Its name, above it: also what to drag it by when it's full. */}
          <div
            data-frame-name
            className={`absolute bottom-full left-0 max-w-full pb-1 ${editing ? "w-full" : "truncate"} ${selected ? "text-accent" : "text-muted"}`}
            style={{ fontSize: frameNameSize(shown), fontWeight: 600, lineHeight: 1.25 }}
          >
            {editing ? (
              <ShapeText shape={shape} style={{ height: "1.25em", overflow: "hidden", whiteSpace: "nowrap" }} onDone={() => onEdit(null)} onChange={onChange} />
            ) : (
              <span className="select-none">
                {mark && <ComponentMark of={mark} className="mr-[0.25em] inline size-[1em] align-[-0.12em]" />}
                {shape.text || (unnamed && !selected && !mark ? "" : SHAPE_NAMES.frame)}
              </span>
            )}
          </div>
        </>
      ) : (
        <div
          className="flex size-full items-center overflow-hidden whitespace-pre-wrap break-words"
          style={{
            justifyContent: justify,
            ...(shown.fill ? painted(shown) : { backgroundColor: "transparent" }),
            border: shown.stroke && shown.strokeWidth > 0 ? `${shown.strokeWidth}px solid ${shown.stroke}` : undefined,
            borderRadius: shape.type === "ellipse" ? "50%" : shape.type === "rect" ? shown.radius : 0,
            padding: shape.type === "text" || (!shape.text && !editing) ? 0 : 8, // without text, a box can be thinner than its padding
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
      {selected && !reshaping && <div data-ring aria-hidden="true" className="pointer-events-none absolute -inset-1 rounded-sm ring-2 ring-accent" />}
      {selected && !readOnly && !editing && !reshaping && !isLine && !isFrame && sizing === "all" && (
        // Turns the shape about its middle: above its top side, wherever that points.
        <div
          data-handle
          data-turn
          aria-hidden="true"
          className="pointer-events-auto absolute bottom-full left-1/2 mb-1 flex h-8 w-5 -translate-x-1/2 cursor-grab flex-col items-center active:cursor-grabbing"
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
        !reshaping &&
        sizing !== "none" &&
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
          : (sizing === "width" ? WIDTH_HANDLES : onScaleFrame ? CORNERS : BOX_HANDLES).map((h) => (
              <div
                key={`${h.dx},${h.dy}`}
                data-handle
                aria-hidden="true"
                className="pointer-events-auto absolute size-3 -translate-1/2 rounded-sm border-2 border-accent bg-card"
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

/** A box's fill in CSS, under its outline too. */
const painted = (s: Shape): React.CSSProperties =>
  fades(s)
    ? { backgroundImage: fadeCss(seeThrough(s.fill, s.fillOpacity), seeThrough(s.fade, s.fadeOpacity), wayOf(s)), backgroundOrigin: "border-box" }
    : { backgroundColor: seeThrough(s.fill!, s.fillOpacity) };
/** The colour in the middle of a fade. */
const middleOf = (s: Shape & { fill: string; fade: string }) => {
  const { colour, solid } = between(s.fill, s.fade, s.fillOpacity, s.fadeOpacity, 0.5);
  return seeThrough(colour, solid);
};

/** A freeform shape or line: its outline, with a wide, invisible one under it so a thin line is easy to grab. */
function PathDrawing({ shape, fallback }: { shape: Shape; fallback: string }) {
  const { points, curves, starts, closed, w, h, fill, fillOpacity, stroke, strokeWidth } = shape;
  const d = useMemo(() => pathData(drawnOutline({ points, curves, starts, w, h }), closed), [points, curves, starts, w, h, closed]);
  const outline = stroke ?? (closed ? "none" : fallback);
  const filled = closed && fill !== null;
  const id = useId();
  const fading = fades(shape) ? shape : null;
  return (
    <svg className="pointer-events-none absolute inset-0 overflow-visible" width={Math.max(w, 1)} height={Math.max(h, 1)} aria-hidden="true">
      {fading && (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" {...fadeLine(Math.max(w, 1), Math.max(h, 1), wayOf(fading))}>
          {fadeStops(fading.fill, fading.fade, fading.fillOpacity, fading.fadeOpacity).map(({ at, colour, solid }) => (
            <stop key={at} offset={at} stopColor={colour} stopOpacity={solid} />
          ))}
        </linearGradient>
      )}
      <path
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={Math.max(16, strokeWidth)}
        strokeLinejoin="round"
        strokeLinecap="round"
        style={{ pointerEvents: filled ? "all" : "stroke" }}
      />
      <path
        d={d}
        fill={fading ? `url(#${id})` : filled ? fill : "none"}
        {...(fading ? {} : closed ? { fillOpacity } : { strokeOpacity: fillOpacity })}
        stroke={outline}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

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
    if (shape.type === "frame") value = value.replace(/\s+/g, " ").trim(); // a name is one line
    if (value === saved.current) return;
    saved.current = value;
    void onChange(shape.id, { text: value }, session)?.catch(() => {});
  };
  // Before it's drawn: a letter typed sooner would be a shortcut.
  useLayoutEffect(() => {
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
      aria-label={shape.type === "frame" ? "Frame name" : `${SHAPE_NAMES[shape.type]} text`}
      className="size-full resize-none bg-transparent outline-none"
      style={style}
      value={text}
      maxLength={5000}
      onChange={(e) => setText(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && shape.type === "frame")) {
          e.preventDefault();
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
