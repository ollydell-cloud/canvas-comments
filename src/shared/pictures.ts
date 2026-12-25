import { IMAGE_DEFAULT_EDGE, LIMITS } from "./protocol.js";

/** A new picture is no smaller than this on its shortest side, so it can be seen and pressed. */
const NEW_EDGE_MIN = 24;

/** A new picture's size on the canvas, in world units: its size in pixels, at most IMAGE_DEFAULT_EDGE on its longest side, and at least NEW_EDGE_MIN on its shortest. */
export function initialSize(width: number, height: number): { w: number; h: number } {
  let scale = Math.min(1, IMAGE_DEFAULT_EDGE / Math.max(width, height));
  scale = Math.max(scale, NEW_EDGE_MIN / Math.min(width, height));
  return {
    w: Math.min(LIMITS.imageSizeMax, Math.max(NEW_EDGE_MIN, Math.round(width * scale))),
    h: Math.min(LIMITS.imageSizeMax, Math.max(NEW_EDGE_MIN, Math.round(height * scale))),
  };
}
