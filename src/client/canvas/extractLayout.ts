import { LIMITS } from "../../shared/protocol.js";

/** Where one part of a model is drawn in its frame (partPlaces() in modelScene.ts): its centre and the side of the frame it would fill on its own, as shares of the frame's side. */
export interface PartPlace {
  part: string;
  /** For a part model taken apart: which of its pieces. */
  piece?: number;
  x: number;
  y: number;
  side: number;
}

/** The space between parts laid out side by side, as a share of the model's frame, and at the least, in world units. */
const GAP_SHARE = 0.08;
const GAP_MIN = 16;

/**
 * The frames for a model's parts (or a part's pieces) when it's taken apart (model.extract): each the
 * size it was in the model, at the height it was, side by side in the order they were from left to right (the
 * library's order where they were level), the row centred where the model was. Sizes are kept within
 * the canvas's limits for a model. If the row would cover any of `avoid` (the canvas's other models),
 * it moves down a row at a time until it doesn't, so taking a part apart doesn't pile its pieces on
 * the parts beside it.
 */
export function layoutParts(
  frame: { x: number; y: number; w: number },
  places: readonly PartPlace[],
  avoid: readonly Box[] = [],
): { part: string; piece?: number; x: number; y: number; size: number }[] {
  const sized = places
    .map((p, i) => ({
      part: p.part,
      piece: p.piece,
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
  const row = sized.map((p) => {
    const placed = { part: p.part, ...(p.piece !== undefined && { piece: p.piece }), x: Math.round(x), y: Math.round(p.centreY - p.size / 2), size: p.size };
    x += p.size + gap;
    return placed;
  });
  // A row down at a time, as far as the row is high, until it's clear (or after MAX_TRIES).
  const top = Math.min(...row.map((p) => p.y));
  const step = Math.max(...row.map((p) => p.y + p.size)) - top + gap;
  const covers = (down: number) => row.some((p) => avoid.some((b) => overlaps({ x: p.x, y: p.y + down, w: p.size, h: p.size }, b)));
  let down = 0;
  for (let i = 0; i < MAX_TRIES && covers(down); i++) down += step;
  return down === 0 ? row : row.map((p) => ({ ...p, y: p.y + down }));
}

/** A frame on the canvas: top left corner and size, in world units. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** How many rows down layoutParts() looks for a clear place before giving up and using the last. */
const MAX_TRIES = 20;
