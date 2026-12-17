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
}

/** (x, y) on the nearest grid point (GRID_SIZE) when `snap`, else rounded to a tenth. */
export function snapPoint(x: number, y: number, snap: boolean): { x: number; y: number } {
  if (snap) return { x: Math.round(x / GRID_SIZE) * GRID_SIZE, y: Math.round(y / GRID_SIZE) * GRID_SIZE };
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

export const WorldContext = createContext<World>({ toWorld: (x, y) => ({ x, y }), zoom: () => 1, place: (x, y) => snapPoint(x, y, false) });

/** The canvas's zoom once it has stopped changing, for drawing 3D models sharp: it doesn't change on every frame of a zoom. */
export const SettledZoomContext = createContext(1);
