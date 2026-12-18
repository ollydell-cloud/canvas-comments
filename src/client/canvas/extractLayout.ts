import { LIMITS } from "../../shared/protocol.js";

/** Where one part of a model is drawn in its frame (partPlaces() in modelScene.ts): its centre and the side of the frame it would fill on its own, as shares of the frame's side. */
export interface PartPlace {
  part: string;
  x: number;
  y: number;
  side: number;
}

/** The space between parts laid out side by side, as a share of the model's frame, and at the least, in world units. */
const GAP_SHARE = 0.08;
const GAP_MIN = 16;

/**
 * The frames for a model's parts when it's taken apart (model.extract): each part the size it was in
 * the model, at the height it was, side by side in the order they were from left to right (the
 * library's order where they were level), the row centred where the model was. Sizes are kept within
 * the canvas's limits for a model.
 */
export function layoutParts(frame: { x: number; y: number; w: number }, places: readonly PartPlace[]): { part: string; x: number; y: number; size: number }[] {
  const sized = places
    .map((p, i) => ({
      part: p.part,
      i,
      centreX: p.x,
      centreY: frame.y + p.y * frame.w,
      size: Math.round(Math.min(LIMITS.modelSizeMax, Math.max(LIMITS.modelSizeMin, p.side * frame.w))),
    }))
    // Level within a hundredth of the frame: the library's order.
    .sort((a, b) => (Math.abs(a.centreX - b.centreX) < 0.01 ? a.i - b.i : a.centreX - b.centreX));
  const gap = Math.max(GAP_MIN, Math.round(frame.w * GAP_SHARE));
  const total = sized.reduce((sum, p) => sum + p.size, 0) + gap * Math.max(0, sized.length - 1);
  let x = frame.x + frame.w / 2 - total / 2;
  return sized.map((p) => {
    const placed = { part: p.part, x: Math.round(x), y: Math.round(p.centreY - p.size / 2), size: p.size };
    x += p.size + gap;
    return placed;
  });
}
