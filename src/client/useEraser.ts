import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ERASER_SIZES, LIMITS, type Stroke } from "../shared/protocol.js";
import { eraseStroke } from "../shared/stroke.js";
import type { DrawHandler } from "./canvas/InfiniteCanvas.js";
import { absolutePoints, eraserCursor, simplifyStroke } from "./canvas/Strokes.js";

interface Options {
  /** The highlighter strokes on the canvas, and which it leaves whole, as the server does: locked ones, and those in linked copies. */
  strokes: Stroke[];
  isKept: (id: string) => boolean;
  eraseStrokes: (path: number[], radius: number) => Promise<unknown> | null;
  /** Rubbing starts. */
  onStart: () => void;
}

/** The Eraser tool: its size (an index into ERASER_SIZES), and rubbing out highlighter strokes with it. */
export function useEraser({ strokes, isKept, eraseStrokes, onStart }: Options) {
  const [size, setSizeState] = useState(1);
  const setSize = useCallback((next: number) => setSizeState(Math.min(ERASER_SIZES.length - 1, Math.max(0, next))), []);
  /** What's left of each stroke the eraser has touched, shown while it rubs and until the server answers. */
  const [erasing, setErasing] = useState<ReadonlyMap<string, number[][]> | null>(null);
  /** The rub under way: the eraser's path (world, flat), its radius, the zoom, and the strokes it has touched. */
  const rub = useRef<{ path: number[]; radius: number; zoom: number; touched: Set<string>; checked: number; frame: number } | null>(null);
  /** The latest of what the handler needs, which stays the same object. */
  const latest = useRef({ strokes, size, onStart });
  useEffect(() => {
    latest.current = { strokes: strokes.filter((s) => !isKept(s.id)), size, onStart };
  });
  const erase = useMemo<DrawHandler>(() => {
    // Once a frame: finds the strokes near the path's new part, then cuts every stroke touched with the whole path.
    const update = () => {
      const r = rub.current;
      if (!r) return;
      r.frame = 0;
      const { path, radius } = r;
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (let i = Math.max(0, r.checked - 2); i < path.length; i += 2) {
        minX = Math.min(minX, path[i]!);
        maxX = Math.max(maxX, path[i]!);
        minY = Math.min(minY, path[i + 1]!);
        maxY = Math.max(maxY, path[i + 1]!);
      }
      r.checked = path.length;
      const strokes = latest.current.strokes;
      for (const s of strokes) {
        const reach = radius + s.width / 2;
        if (s.x - reach <= maxX && s.x + s.w + reach >= minX && s.y - reach <= maxY && s.y + s.h + reach >= minY) r.touched.add(s.id);
      }
      const next = new Map<string, number[][]>();
      for (const s of strokes) {
        if (!r.touched.has(s.id)) continue;
        const pieces = eraseStroke(absolutePoints(s), s.width, path, radius);
        if (pieces) next.set(s.id, pieces);
      }
      setErasing((before) => (next.size === 0 && !before?.size ? before : next));
    };
    return {
      start(at, zoom) {
        latest.current.onStart();
        const radius = Math.min(LIMITS.strokeWidthMax, Math.max(LIMITS.strokeWidthMin, ERASER_SIZES[latest.current.size]! / 2 / zoom));
        rub.current = { path: [at.x, at.y], radius, zoom, touched: new Set(), checked: 0, frame: requestAnimationFrame(update) };
      },
      move(at) {
        const r = rub.current;
        if (!r) return;
        r.path.push(at.x, at.y);
        r.frame ||= requestAnimationFrame(update);
      },
      end(cancel) {
        const r = rub.current;
        if (!r) return;
        cancelAnimationFrame(r.frame);
        update();
        rub.current = null;
        if (cancel || r.touched.size === 0) return setErasing(null);
        const sent = eraseStrokes(simplifyStroke(r.path, 0.5 / r.zoom), Math.round(r.radius * 1000) / 1000);
        if (!sent) return setErasing(null);
        // Shown until the server's pieces replace the strokes (or it couldn't erase them).
        const clear = () => setErasing(null);
        void sent.then(clear, clear);
      },
    };
  }, [eraseStrokes]);
  // The same handler, with a pointer the eraser's size.
  const handler = useMemo<DrawHandler>(() => ({ ...erase, cursor: eraserCursor(ERASER_SIZES[size]!) }), [erase, size]);

  return { size, setSize, handler, erasing };
}
