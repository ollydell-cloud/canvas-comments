import { createContext } from "react";

/** World coordinates for content inside the canvas (sticky notes being dragged), from the camera at that moment. */
export interface World {
  /** The world point under a client (viewport) point. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  zoom(): number;
}

export const WorldContext = createContext<World>({ toWorld: (x, y) => ({ x, y }), zoom: () => 1 });

/** The canvas's zoom once it has stopped changing, for drawing 3D models sharp: it doesn't change on every frame of a zoom. */
export const SettledZoomContext = createContext(1);
