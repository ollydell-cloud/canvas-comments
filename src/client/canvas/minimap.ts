import { drawnOutline, flatLines } from "../../shared/path.js";
import type { Camera, Rect } from "./camera.js";
import type { CanvasItem } from "./items.js";

/** A comment pin on the map: its anchor, and its colour (the starter's avatar; grey when resolved). */
export interface MapMarker {
  x: number;
  y: number;
  color: string;
  resolved: boolean;
}

/** Where the map's frame sits in its box: map pixel = (world − frame origin) × scale + offset. */
export interface MapLayout {
  frame: Rect;
  scale: number;
  ox: number;
  oy: number;
}

/** The part of the world on screen, for a camera and a viewport of w × h screen pixels. */
export function viewInWorld(camera: Camera, w: number, h: number): Rect {
  return { x: 0 - camera.x / camera.zoom, y: 0 - camera.y / camera.zoom, w: w / camera.zoom, h: h / camera.zoom }; // 0 − …: no −0
}

/** The smallest rectangle holding all of them. */
export function union(...rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
}

/** What the map always shows: the items' bounds and every pin. */
export function contentBounds(itemBounds: Rect, markers: readonly MapMarker[]): Rect {
  return markers.length ? union(itemBounds, ...markers.map((m) => ({ x: m.x, y: m.y, w: 0, h: 0 }))) : itemBounds;
}

/**
 * What the map shows: the content and the view, with a margin of `margin` times the larger side.
 * Panning away from the content widens it, so the view's rectangle never leaves the map.
 */
export function mapFrame(content: Rect, view: Rect, margin = 0.06): Rect {
  const all = union(content, view);
  const m = Math.max(all.w, all.h) * margin;
  return { x: all.x - m, y: all.y - m, w: all.w + m * 2, h: all.h + m * 2 };
}

const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

/**
 * The frame to draw, changing it only when it must: while the content and view still fit in the
 * previous frame, and fill enough of it, the previous one is kept (the same object). So panning
 * doesn't rescale the map every frame, and its items can be drawn once and reused. A new frame
 * gets a wider margin (15%), so panning outwards doesn't need another straight away.
 */
export function nextFrame(previous: Rect | null, content: Rect, view: Rect): Rect {
  const needed = union(content, view);
  if (previous && contains(previous, needed) && previous.w <= needed.w * 2 && previous.h <= needed.h * 2) return previous;
  return mapFrame(content, view, 0.15);
}

/** Fits a frame into a box of w × h map pixels, centred, keeping its shape. */
export function layoutFor(frame: Rect, w: number, h: number): MapLayout {
  const scale = Math.min(w / Math.max(frame.w, 1e-6), h / Math.max(frame.h, 1e-6));
  return { frame, scale, ox: (w - frame.w * scale) / 2, oy: (h - frame.h * scale) / 2 };
}

export function toMap(layout: MapLayout, x: number, y: number): { x: number; y: number } {
  return { x: (x - layout.frame.x) * layout.scale + layout.ox, y: (y - layout.frame.y) * layout.scale + layout.oy };
}

export function toWorld(layout: MapLayout, mx: number, my: number): { x: number; y: number } {
  return { x: (mx - layout.ox) / layout.scale + layout.frame.x, y: (my - layout.oy) / layout.scale + layout.frame.y };
}

/** The camera that puts world point (x, y) in the centre of a w × h view, at the same zoom. */
export function centredOn(camera: Camera, x: number, y: number, w: number, h: number): Camera {
  return { zoom: camera.zoom, x: w / 2 - x * camera.zoom, y: h / 2 - y * camera.zoom };
}

/** The page's colours, read once (and again when the colour scheme changes): canvases can't use CSS variables. */
export interface MapColors {
  card: string;
  line: string;
  muted: string;
  accent: string;
}

/** A light fill for each kind of item, like the item itself: models and notes in their colour. */
function fillOf(item: CanvasItem, colors: MapColors): string {
  if (item.kind === "model" || item.kind === "asset") return item.color;
  if (item.kind === "note") return item.color ?? "#ffe58a"; // the sticky note's own yellow
  if (item.kind === "image" || item.kind === "picture") return "#e8916b";
  if (item.kind === "shape") return item.fill ?? colors.card;
  return colors.card;
}

/**
 * Draws what's on the canvas: items as rounded blocks and pins as dots. Only when the layout,
 * the pins or the colours change: the view's rectangle is a separate element (`viewBox()`).
 * `w` and `h` are CSS pixels; the canvas is `dpr` times larger.
 */
export function drawContent(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  layout: MapLayout,
  items: readonly CanvasItem[],
  markers: readonly MapMarker[],
  colors: MapColors,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const drawItem = (item: CanvasItem) => {
    const a = toMap(layout, item.x, item.y);
    if (item.kind === "stroke") {
      // A highlighter stroke: its line, not a block.
      const p = item.points;
      ctx.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        const px = a.x + p[i]! * layout.scale;
        const py = a.y + p[i + 1]! * layout.scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      if (p.length === 2) ctx.lineTo(a.x + p[0]! * layout.scale, a.y + p[1]! * layout.scale);
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(1, item.width * layout.scale);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalAlpha = 0.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    if (item.kind === "shape" && item.path) {
      // A freeform shape: its outline, not a block.
      const { path } = item;
      const [mx, my] = [a.x + (item.w * layout.scale) / 2, a.y + (item.h * layout.scale) / 2];
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate((path.rotation * Math.PI) / 180);
      ctx.beginPath();
      for (const p of flatLines(drawnOutline({ ...path, w: item.w, h: item.h }), path.closed)) {
        for (let i = 0; i < p.length; i += 2) ctx[i === 0 ? "moveTo" : "lineTo"]((p[i]! - item.w / 2) * layout.scale, (p[i + 1]! - item.h / 2) * layout.scale);
        if (path.closed) ctx.closePath();
      }
      if (path.closed) {
        ctx.fillStyle = item.fill ?? "transparent";
        ctx.fill();
      }
      ctx.strokeStyle = path.stroke ?? colors.muted;
      ctx.lineWidth = Math.max(1, path.strokeWidth * layout.scale);
      ctx.lineJoin = ctx.lineCap = "round";
      if (!path.closed || (path.stroke && path.strokeWidth > 0)) ctx.stroke();
      ctx.restore();
      return;
    }
    const iw = Math.max(2, item.w * layout.scale);
    const ih = Math.max(2, item.h * layout.scale);
    ctx.beginPath();
    ctx.roundRect(a.x, a.y, iw, ih, Math.min(3, iw / 4, ih / 4));
    ctx.fillStyle = fillOf(item, colors);
    ctx.globalAlpha = item.kind === "model" || item.kind === "asset" ? 0.75 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  for (const item of items) {
    const { within } = item;
    if (!within) {
      drawItem(item);
      continue;
    }
    // Cut off by a frame.
    const { x, y } = toMap(layout, within.x, within.y);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, within.w * layout.scale, within.h * layout.scale);
    ctx.clip();
    drawItem(item);
    ctx.restore();
  }

  // Open pins on top of resolved ones.
  for (const resolved of [true, false]) {
    for (const m of markers) {
      if (m.resolved !== resolved) continue;
      const p = toMap(layout, m.x, m.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, resolved ? 2 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = resolved ? colors.muted : m.color;
      ctx.fill();
    }
  }
}

/**
 * Where the view's rectangle goes on the map, in map pixels: at least 6 × 6, so it can still be
 * seen and grabbed when zoomed far in. It's an element over the canvas, moved with a transform.
 */
export function viewBox(layout: MapLayout, view: Rect): { x: number; y: number; w: number; h: number } {
  const a = toMap(layout, view.x, view.y);
  const vw = view.w * layout.scale;
  const vh = view.h * layout.scale;
  const w = Math.max(6, vw);
  const h = Math.max(6, vh);
  return { x: a.x + (vw - w) / 2, y: a.y + (vh - h) / 2, w, h };
}
