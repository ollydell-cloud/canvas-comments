import { useEffect, useState } from "react";

/** The cursor shown everywhere while something is dragged: `no-drop` where it can't be dropped. */
export type DragCursor = "grabbing" | "no-drop";

function show(cursor: DragCursor | null) {
  const root = document.documentElement;
  if (cursor) root.dataset.dragCursor = cursor;
  else delete root.dataset.dragCursor;
}

/**
 * Sets the cursor for the whole page while a drag lasts (see `[data-drag-cursor]` in styles.css),
 * so it stays the same when the pointer leaves the element the drag started on, and doesn't
 * change over buttons or text on the way. Cleared if the component unmounts mid-drag, for
 * example when the note being dragged is deleted by someone else.
 */
export function useDragCursor(): (cursor: DragCursor | null) => void {
  // A plain object, not a ref: whether this component set the cursor, read in the cleanup.
  const [owner] = useState(() => {
    const o = {
      owns: false,
      set: (cursor: DragCursor | null) => {
        o.owns = cursor !== null;
        show(cursor);
      },
    };
    return o;
  });
  useEffect(
    () => () => {
      if (owner.owns) show(null);
    },
    [owner],
  );
  return owner.set;
}
