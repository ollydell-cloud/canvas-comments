import { memo, useSyncExternalStore } from "react";
import type { RemoteCursor } from "../../shared/protocol.js";
import { isAssistantName } from "../../shared/mentions.js";
import { textColorFor, useAvatarColor } from "../avatar.js";
import type { CursorStore, Flash } from "../cursors.js";

/**
 * Everyone else's mouse pointers, with their names, in the world's overlay (where `--zoom` is
 * set), and the outlines around items an AI assistant just changed. Subscribes to the store
 * itself, so cursor messages re-render only this layer. Decorative for screen readers: who's
 * here is already in the header's avatars, and what changed is in History.
 */
export function RemoteCursors({ store }: { store: CursorStore }) {
  const cursors = useSyncExternalStore(store.subscribe, store.get);
  const flashes = useSyncExternalStore(store.subscribe, store.getFlashes);
  return (
    <div aria-hidden="true">
      {flashes.map((f) => (
        <FlashBoxes key={f.id} flash={f} />
      ))}
      {[...cursors.values()].map((c) => (
        <CursorAt key={c.id} cursor={c} />
      ))}
    </div>
  );
}

/** One assistant change's outlines, in world units, in the assistant's colour; fades out by itself. */
const FlashBoxes = memo(function FlashBoxes({ flash }: { flash: Flash }) {
  const color = useAvatarColor(flash.by);
  return flash.boxes.map((b, i) => (
    <div
      key={i}
      // 1500ms: AGENT_FLASH_MS, after which the store removes it.
      className="pointer-events-none absolute top-0 left-0 z-40 animate-[agent-flash_1500ms_ease-out_forwards] rounded-xl"
      style={{
        translate: `${b.x - 6}px ${b.y - 6}px`,
        width: b.w + 12,
        height: b.h + 12,
        // A ring of a constant screen width, whatever the zoom.
        boxShadow: `0 0 0 calc(3px / var(--zoom, 1)) ${color}`,
      }}
    />
  ));
});

const CursorAt = memo(function CursorAt({ cursor }: { cursor: RemoteCursor }) {
  const color = useAvatarColor(cursor.author);
  // An assistant's pointer jumps from one change to the next: a long, eased glide shows where it went.
  const agent = isAssistantName(cursor.author);
  return (
    // Placed like pins: translate in world units, then unscaled so it keeps its screen size at any
    // zoom. Separate translate and scale properties, so only the movement is animated: positions
    // arrive at most 20 times a second, and the short glide hides the steps.
    <div
      // --layer-hint is cleared for a moment when the zoom settles, to redraw the label sharply (InfiniteCanvas).
      className={`pointer-events-none absolute top-0 left-0 z-50 size-0 transition-[translate] motion-reduce:transition-none ${agent ? "duration-700 ease-in-out" : "duration-100 ease-linear"}`}
      style={{ translate: `${cursor.x}px ${cursor.y}px`, scale: "calc(1 / var(--zoom, 1))", willChange: "var(--layer-hint, translate)" }}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" className="absolute top-0 left-0 drop-shadow-sm" style={{ translate: "-1px -1px" }}>
        <path d="M1.5 1.5 L17 7.5 L10 10 L7.5 17 Z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span
        className={`absolute top-4 left-4 truncate rounded-full border-[1.5px] border-white px-2 py-0.5 text-xs font-medium whitespace-nowrap shadow-sm ${cursor.status ? "max-w-72" : "max-w-40"}`}
        style={{ backgroundColor: color, color: textColorFor(color) }}
      >
        {cursor.author}
        {cursor.status && <span className="font-normal opacity-85"> · {cursor.status}…</span>}
      </span>
    </div>
  );
});
