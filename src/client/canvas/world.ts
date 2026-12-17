import { createContext } from "react";
import { GRID_SIZE } from "../../shared/protocol.js";

/** World coordinates for content inside the canvas (sticky notes being dragged), from the camera at that moment. */
export interface World {
  /** The world point under a client (viewport) point. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  zoom(): number;
  /**
   * Where an item dragged to (x, y), its top left, goes: on the nearest grid point when the
   * canvas snaps to the grid, else rounded to a tenth of a pixel.
   */
  place(x: number, y: number): { x: number; y: number };
  /**
   * A length an item is resized to, between `min` and `max`: a whole number of grid squares when
   * the canvas snaps to the grid (so a snapped item's far corner is on the grid too), else whole pixels.
   */
  size(value: number, min: number, max: number): number;
}

/** (x, y) on the nearest grid point (GRID_SIZE) when `snap`, else rounded to a tenth. */
export function snapPoint(x: number, y: number, snap: boolean): { x: number; y: number } {
  if (snap) return { x: Math.round(x / GRID_SIZE) * GRID_SIZE, y: Math.round(y / GRID_SIZE) * GRID_SIZE };
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

/**
 * `value` kept between `min` and `max`, rounded to whole pixels, or with `snap` to the nearest
 * multiple of GRID_SIZE that is within them (the limits themselves, if none is).
 */
export function snapSize(value: number, min: number, max: number, snap: boolean): number {
  const clamped = Math.min(max, Math.max(min, value));
  if (!snap) return Math.round(clamped);
  const lowest = Math.ceil(min / GRID_SIZE) * GRID_SIZE;
  const highest = Math.floor(max / GRID_SIZE) * GRID_SIZE;
  if (lowest > highest) return Math.round(clamped);
  return Math.min(highest, Math.max(lowest, Math.round(clamped / GRID_SIZE) * GRID_SIZE));
}

export const WorldContext = createContext<World>({
  toWorld: (x, y) => ({ x, y }),
  zoom: () => 1,
  place: (x, y) => snapPoint(x, y, false),
  size: (value, min, max) => snapSize(value, min, max, false),
});

/** The canvas's zoom once it has stopped changing, for drawing 3D models sharp: it doesn't change on every frame of a zoom. */
export const SettledZoomContext = createContext(1);
