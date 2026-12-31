import { memo, useMemo, useSyncExternalStore } from "react";
import type { Framed } from "../../shared/frames.js";
import type { Shape } from "../../shared/protocol.js";
import type { Rect } from "./camera.js";
import { cutPath, cutsOf } from "./cuts.js";
import type { CanvasItem } from "./items.js";

/**
 * Cuts off what sticks out of the frames that do that (cuts.ts), with a style sheet: a CSS path for each item's element, so
 * no kind of item has to know of it, and what's cut off can't be clicked either. An item that's selected, pressed or
 * dragged shows whole.
 */

/** What an item's element has its id in, where that isn't its kind (Selection.tsx). */
const ATTRIBUTE: Partial<Record<CanvasItem["kind"], string>> = { picture: "image", asset: "model" };
/** How a sticky note is turned (Notes.tsx). */
const NOTE_TURN = -1;

/** The frame being resized by its handles, as large as it's shown: what it cuts off follows. */
let resizing: ({ id: string } & Rect) | null = null;
const listeners = new Set<() => void>();
export function showResizing(frame: ({ id: string } & Rect) | null) {
  resizing = frame;
  for (const tell of listeners) tell();
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};

interface Props {
  /** Every item's box for the frames, hidden ones too. */
  framed: readonly Framed[];
  items: readonly CanvasItem[];
  shapes: readonly Shape[];
  hidden: ReadonlySet<string>;
  /** The selected items' ids, with spaces between: one string, so nothing is worked out again while they're the same. */
  selected: string;
  /** A shape's change being made in its editor. */
  preview: ({ id: string } & Partial<Pick<Shape, "stroke" | "strokeWidth" | "radius">>) | null;
}

export const Cuts = memo(function Cuts({ framed, items, shapes, hidden, selected, preview }: Props) {
  const resized = useSyncExternalStore(subscribe, () => resizing);
  const css = useMemo(() => {
    const byId = new Map(shapes.map((s) => [s.id, s]));
    for (const change of [preview, resized]) {
      const shape = change && byId.get(change.id);
      if (shape) byId.set(shape.id, { ...shape, ...change });
    }
    const cuts = cutsOf(framed, byId, hidden, new Set(selected.split(" ")));
    if (cuts.size === 0) return "";
    return items
      .flatMap((item) => {
        const region = cuts.get(item.id);
        if (!region) return [];
        const turn = item.kind === "note" ? NOTE_TURN : (byId.get(item.id)?.rotation ?? 0);
        return `[data-${ATTRIBUTE[item.kind] ?? item.kind}="${CSS.escape(item.id)}"]:not(:active){clip-path:${cutPath(region, item, turn)}}`;
      })
      .join("\n");
  }, [framed, items, shapes, hidden, selected, preview, resized]);
  return css && <style>{css}</style>;
});
