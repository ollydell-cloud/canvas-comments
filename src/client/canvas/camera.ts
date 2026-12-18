import { LIMITS } from "../../shared/protocol.js";

// Camera math for the infinite canvas.
// A world point (wx, wy) appears on screen at (wx * zoom + x, wy * zoom + y),
// measured from the top-left corner of the canvas viewport.

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_ZOOM = LIMITS.zoomMin;
export const MAX_ZOOM = LIMITS.zoomMax;

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Scales the zoom by `factor`, keeping the world point under screen point (sx, sy) fixed. */
export function zoomAt(cam: Camera, factor: number, sx: number, sy: number): Camera {
  const zoom = clampZoom(cam.zoom * factor);
  const k = zoom / cam.zoom;
  return { zoom, x: sx - (sx - cam.x) * k, y: sy - (sy - cam.y) * k };
}

/** The camera that fits `bounds` inside a viewport of the given size, with padding. */
export function fitBounds(bounds: Rect, viewW: number, viewH: number, padding = 64): Camera {
  const zoom = clampZoom(Math.min((viewW - padding * 2) / bounds.w, (viewH - padding * 2) / bounds.h, 1));
  return {
    zoom,
    x: viewW / 2 - (bounds.x + bounds.w / 2) * zoom,
    y: viewH / 2 - (bounds.y + bounds.h / 2) * zoom,
  };
}

/**
 * The camera that brings `bounds` (world units) fully into a viewport of the given size, `padding`
 * screen pixels in from its edges, moving as little as it can: null if it's already in view; else
 * a pan at the same zoom, just far enough, if it fits at that zoom; else zoomed out to fit it, as
 * fitBounds() does, centred on it. It never zooms in.
 */
export function revealBounds(cam: Camera, bounds: Rect, viewW: number, viewH: number, padding = 64): Camera | null {
  const left = bounds.x * cam.zoom + cam.x;
  const top = bounds.y * cam.zoom + cam.y;
  const right = left + bounds.w * cam.zoom;
  const bottom = top + bounds.h * cam.zoom;
  if (left >= padding && top >= padding && right <= viewW - padding && bottom <= viewH - padding) return null;
  // Too big at this zoom: fitting it zooms out.
  if (right - left > viewW - padding * 2 || bottom - top > viewH - padding * 2) return fitBounds(bounds, viewW, viewH, padding);
  // Just far enough on each axis: whichever edge is out comes to the padding.
  const dx = left < padding ? padding - left : right > viewW - padding ? viewW - padding - right : 0;
  const dy = top < padding ? padding - top : bottom > viewH - padding ? viewH - padding - bottom : 0;
  return { ...cam, x: cam.x + dx, y: cam.y + dy };
}

/**
 * Interpolates between two cameras so the motion looks like one smooth zoom:
 * the zoom changes at a constant rate (in log space) about the single screen
 * point both cameras agree on. Falls back to a straight pan when the zoom is unchanged.
 */
export function interpolate(from: Camera, to: Camera, t: number): Camera {
  if (t >= 1) return to; // land exactly on the target, so zoom-limit checks hold
  if (Math.abs(from.zoom - to.zoom) < 1e-6) {
    return { zoom: from.zoom, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  }
  // Screen point that shows the same world point in both cameras.
  const wx = (to.x - from.x) / (from.zoom - to.zoom);
  const wy = (to.y - from.y) / (from.zoom - to.zoom);
  const sx = wx * from.zoom + from.x;
  const sy = wy * from.zoom + from.y;
  const zoom = from.zoom * (to.zoom / from.zoom) ** t;
  return { zoom, x: sx - wx * zoom, y: sy - wy * zoom };
}

export function boundsOf(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: right - x, h: bottom - y };
}
