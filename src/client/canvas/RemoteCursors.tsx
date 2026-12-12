import { memo, useSyncExternalStore } from "react";
import type { RemoteCursor } from "../../shared/protocol.js";
import { textColorFor, useAvatarColor } from "../avatar.js";
import type { CursorStore } from "../cursors.js";

/**
 * Everyone else's mouse pointers, with their names, in the world's overlay (where `--zoom` is
 * set). Subscribes to the store itself, so cursor messages re-render only this layer.
 * Decorative for screen readers: who's here is already in the header's avatars.
 */
export function RemoteCursors({ store }: { store: CursorStore }) {
  const cursors = useSyncExternalStore(store.subscribe, store.get);
  return (
    <div aria-hidden="true">
      {[...cursors.values()].map((c) => (
        <CursorAt key={c.id} cursor={c} />
      ))}
    </div>
  );
}

const CursorAt = memo(function CursorAt({ cursor }: { cursor: RemoteCursor }) {
  const color = useAvatarColor(cursor.author);
  return (
    // Placed like pins: translate in world units, then unscaled so it keeps its screen size at any
    // zoom. Separate translate and scale properties, so only the movement is animated: positions
    // arrive at most 20 times a second, and the short glide hides the steps.
    <div
      // --layer-hint is cleared for a moment when the zoom settles, to redraw the label sharply (InfiniteCanvas).
      className="pointer-events-none absolute top-0 left-0 z-50 size-0 transition-[translate] duration-100 ease-linear motion-reduce:transition-none"
      style={{ translate: `${cursor.x}px ${cursor.y}px`, scale: "calc(1 / var(--zoom, 1))", willChange: "var(--layer-hint, translate)" }}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" className="absolute top-0 left-0 drop-shadow-sm" style={{ translate: "-1px -1px" }}>
        <path d="M1.5 1.5 L17 7.5 L10 10 L7.5 17 Z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span
        className="absolute top-4 left-4 max-w-40 truncate rounded-full border-[1.5px] border-white px-2 py-0.5 text-xs font-medium whitespace-nowrap shadow-sm"
        style={{ backgroundColor: color, color: textColorFor(color) }}
      >
        {cursor.author}
      </span>
    </div>
  );
});
