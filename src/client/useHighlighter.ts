import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HIGHLIGHTER_SIZES, type HighlighterColor, LIMITS, type Stroke } from "../shared/protocol.js";
import { simplifyStroke } from "../shared/stroke.js";
import type { DrawHandler } from "./canvas/InfiniteCanvas.js";
import type { StrokePreviewHandle } from "./canvas/Strokes.js";

interface Options {
  createStroke: (points: number[], color: HighlighterColor, width: number) => Promise<Stroke> | null;
  /** A line is started. */
  onStart: () => void;
}

/** The Highlighter tool: its colour and size, and drawing with it. `size`: an index into HIGHLIGHTER_SIZES. */
export function useHighlighter({ createStroke, onStart }: Options) {
  const [color, setColor] = useState<HighlighterColor>("yellow");
  const [size, setSizeState] = useState(1);
  const setSize = useCallback((next: number) => setSizeState(Math.min(HIGHLIGHTER_SIZES.length - 1, Math.max(0, next))), []);
  const preview = useRef<StrokePreviewHandle>(null);
  /** The line being drawn: its thickness in world units, its colour, and the zoom it's drawn at. */
  const drawingAt = useRef<{ width: number; zoom: number; color: HighlighterColor } | null>(null);
  /** The latest of what the handler needs, which stays the same object. */
  const latest = useRef({ color, size, onStart });
  useEffect(() => {
    latest.current = { color, size, onStart };
  });
  const handler = useMemo<DrawHandler>(
    () => ({
      start(at, zoom) {
        const { color, size, onStart } = latest.current;
        const width = Math.min(LIMITS.strokeWidthMax, Math.max(LIMITS.strokeWidthMin, Math.round((HIGHLIGHTER_SIZES[size]! / zoom) * 100) / 100));
        drawingAt.current = { width, zoom, color };
        onStart();
        preview.current?.start(at, color, width);
      },
      move: (at) => preview.current?.add(at),
      end(cancel) {
        const line = preview.current?.finish();
        const drawn = drawingAt.current;
        drawingAt.current = null;
        if (!line || !drawn) return;
        if (cancel) return line.remove();
        // Points closer than half a screen pixel to the line add nothing.
        const sent = createStroke(simplifyStroke(line.points, 0.5 / drawn.zoom), drawn.color, drawn.width);
        if (!sent) return line.remove();
        // Shown until the saved stroke replaces it (or it couldn't be saved).
        void sent.then(line.remove, line.remove);
      },
    }),
    [createStroke],
  );

  return { color, setColor, size, setSize, handler, /** For StrokePreview, which shows the line being drawn. */ preview };
}
