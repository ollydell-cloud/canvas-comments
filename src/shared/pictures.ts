import { IMAGE_DEFAULT_EDGE, LIMITS } from "./protocol.js";

/** A new picture's size on the canvas, in world units: its size in pixels, at most IMAGE_DEFAULT_EDGE on its longest side, and at least LIMITS.imageSizeMin on its shortest. */
export function initialSize(width: number, height: number): { w: number; h: number } {
  let scale = Math.min(1, IMAGE_DEFAULT_EDGE / Math.max(width, height));
  scale = Math.max(scale, LIMITS.imageSizeMin / Math.min(width, height));
  return {
    w: Math.min(LIMITS.imageSizeMax, Math.max(LIMITS.imageSizeMin, Math.round(width * scale))),
    h: Math.min(LIMITS.imageSizeMax, Math.max(LIMITS.imageSizeMin, Math.round(height * scale))),
  };
}
