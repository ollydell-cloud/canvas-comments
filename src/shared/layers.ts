/**
 * Layering of a canvas's sticky notes and diagrams: one order for both kinds, by `z` (higher is
 * drawn on top), then by when each was added, then by id, so every browser stacks them the same.
 * Frames (frames.ts) are under all the others, larger ones first, so what's in one always shows. Template
 * items are always underneath, and comment pins always on top.
 */
export interface Layered {
  id: string;
  z: number;
  createdAt: string;
  /** A shape's type and size, to tell frames. */
  type?: string;
  w?: number;
  h?: number;
}

export const isFrame = (item: { type?: string }): boolean => item.type === "frame";

/** The four ways to move an item in the stack. */
export const ARRANGE = ["front", "forward", "backward", "back"] as const;
export type Arrange = (typeof ARRANGE)[number];

/** Bottom first. */
export function byLayer(a: Layered, b: Layered): number {
  if (isFrame(a) !== isFrame(b)) return isFrame(a) ? -1 : 1;
  if (isFrame(a)) {
    const larger = (b.w ?? 0) * (b.h ?? 0) - (a.w ?? 0) * (a.h ?? 0);
    if (larger !== 0) return larger;
  }
  if (a.z !== b.z) return a.z - b.z;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Each item's place in the stack, from 1 at the bottom: its CSS z-index. */
export function layerRanks(items: Layered[]): Map<string, number> {
  return new Map([...items].sort(byLayer).map((item, i) => [item.id, i + 1]));
}

/**
 * The `z` that moves item `id` to the front or back, or one place forward or backward (past the
 * next item up or down, between it and the one after). Null when it can't go that way: already
 * at the top or bottom, not on the canvas, or a frame, whose layer isn't chosen.
 */
export function arrangedZ(items: Layered[], id: string, to: Arrange): number | null {
  const stack = items.filter((item) => !isFrame(item)).sort(byLayer);
  const i = stack.findIndex((item) => item.id === id);
  if (i < 0) return null;
  const up = to === "front" || to === "forward";
  if (up ? i === stack.length - 1 : i === 0) return null;
  switch (to) {
    case "front":
      return stack.at(-1)!.z + 1;
    case "back":
      return stack[0]!.z - 1;
    case "forward": {
      const next = stack[i + 1]!.z;
      const after = stack[i + 2]?.z;
      return after !== undefined && after > next ? (next + after) / 2 : next + 1;
    }
    case "backward": {
      const prev = stack[i - 1]!.z;
      const before = stack[i - 2]?.z;
      return before !== undefined && before < prev ? (before + prev) / 2 : prev - 1;
    }
  }
}

/** Which ways item `id` can move: for the Arrange menu. */
export function arrangeOptions(items: Layered[], id: string): Record<Arrange, boolean> {
  const can = (to: Arrange) => arrangedZ(items, id, to) !== null;
  return { front: can("front"), forward: can("forward"), backward: can("backward"), back: can("back") };
}

/** Largest `z` a client may send: keeps the arithmetic above exact enough. */
export const Z_MAX = 1e15;
