import { type ReactNode, memo, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Thread, Typing } from "../../shared/protocol.js";
import { Composer } from "../Composer.js";
import { initials, textColorFor, useAvatarColor } from "../avatar.js";
import { TypingDots, typingText } from "../typing.js";
import { NOT_TYPING } from "../typingState.js";

export interface Draft {
  x: number;
  y: number;
  objectId: string | null;
  /** The zoom when the user clicked, saved with the pin. */
  zoom: number;
}

interface Props {
  threads: Thread[];
  selectedId: string | null;
  /** Other people writing, by thread: their pins show a typing bubble. */
  typing: Typing;
  onSelect: (id: string) => void;
  draft: Draft | null;
  onDraftSubmit: (body: string) => boolean;
  onDraftCancel: () => void;
  disabled: boolean;
  /** Called with the screen rectangle of a new comment (pin and box), so the canvas can bring it into view. */
  onReveal: (rect: DOMRect) => void;
}

/**
 * Pins in world space. Each pin's tip sits on its anchor point, and the pin is
 * scaled by 1 / zoom so it stays the same size on screen at every zoom level.
 */
export function CommentPins({ threads, selectedId, typing, onSelect, draft, onDraftSubmit, onDraftCancel, disabled, onReveal }: Props) {
  const newComment = useRef<HTMLDivElement>(null);
  // Only when a new box opens or moves (its position is the trigger), not on every re-render.
  const revealDraft = useEffectEvent((_x?: number, _y?: number) => {
    const box = newComment.current;
    if (!box) return;
    // The pin and its box together, so both end up in view.
    const pin = box.getBoundingClientRect();
    const popover = box.lastElementChild!.getBoundingClientRect();
    const left = Math.min(pin.left, popover.left);
    const top = Math.min(pin.top, popover.top);
    onReveal(new DOMRect(left, top, Math.max(pin.right, popover.right) - left, Math.max(pin.bottom, popover.bottom) - top));
    // A box moved by clicking elsewhere keeps its text; give it the focus back.
    box.querySelector("textarea")?.focus({ preventScroll: true });
  });
  const draftX = draft?.x;
  const draftY = draft?.y;
  useLayoutEffect(() => revealDraft(draftX, draftY), [draftX, draftY]);

  return (
    <>
      {threads.map((t) => (
        <PinAt key={t.id} thread={t} selected={t.id === selectedId} typing={typing[t.id] ?? NOT_TYPING} onSelect={onSelect} />
      ))}

      {draft && (
        <Pinned x={draft.x} y={draft.y} z={30}>
          <div ref={newComment} className="relative" data-no-pan>
            <span className="grid size-8 place-items-center rounded-full rounded-bl-none border-2 border-dashed border-accent bg-card text-lg leading-none text-accent shadow-md">
              +
            </span>
            <div
              className="absolute top-0 left-10 w-72 rounded-xl border border-line bg-card p-3 shadow-lg"
              role="dialog"
              aria-label="New comment"
            >
              <Composer
                autoFocus
                placeholder="Add a comment…"
                disabled={disabled}
                onSubmit={onDraftSubmit}
                onCancel={onDraftCancel}
                cancelButton={false} // Escape closes it
              />
            </div>
          </div>
        </Pinned>
      )}
    </>
  );
}

/**
 * One pin at its anchor. Memoised: it re-renders only when its own thread, selection or typing
 * changes, not when another thread does (the props are kept stable for that: unchanged threads
 * keep their object, `typing` reuses arrays, and `onSelect` is a stable callback).
 */
const PinAt = memo(function PinAt({
  thread,
  selected,
  typing,
  onSelect,
}: {
  thread: Thread;
  selected: boolean;
  typing: string[];
  onSelect: (id: string) => void;
}) {
  return (
    <Pinned x={thread.anchor.x} y={thread.anchor.y} z={selected ? 20 : thread.resolved ? 1 : 10}>
      <Pin thread={thread} selected={selected} typing={typing} onClick={() => onSelect(thread.id)} />
    </Pinned>
  );
});

/**
 * Places its children with their bottom-left corner on the world point (x, y), at a constant
 * screen size. The point goes in the transform, not in `left`/`top`: Chrome snaps layout
 * positions to whole pixels of the world, which the zoom then magnifies (at 64× a pin landed up
 * to 32 px from where it was placed). Transforms aren't snapped.
 */
function Pinned({ x, y, z, children }: { x: number; y: number; z: number; children: ReactNode }) {
  return (
    <div
      className="absolute top-0 left-0 size-0 will-change-transform"
      style={{ transform: `translate(${x}px, ${y}px) scale(calc(1 / var(--zoom, 1)))`, zIndex: z }}
    >
      <div className="absolute bottom-0 left-0">{children}</div>
    </div>
  );
}

function Pin({ thread, selected, typing, onClick }: { thread: Thread; selected: boolean; typing: string[]; onClick: () => void }) {
  const first = thread.comments[0];
  const author = first?.deleted ? "" : (first?.author ?? "");
  const replies = thread.comments.length - 1;
  const preview = first && !first.deleted ? `${first.author}: ${first.body}` : "Comment thread";
  // Open pins wear the starter's avatar; resolved pins are grey with a tick.
  const avatarColor = useAvatarColor(author);
  const background = thread.resolved ? undefined : author ? avatarColor : undefined;

  return (
    <button
      type="button"
      data-pin={thread.id}
      onClick={onClick}
      title={`${preview}${thread.resolved ? " (resolved)" : ""}${typing.length ? `\n${typingText(typing)}` : ""}`}
      aria-label={`Open thread. ${preview}${thread.resolved ? ". Resolved" : ""}${typing.length ? `. ${typingText(typing)}` : ""}`}
      aria-pressed={selected}
      className={[
        "relative grid size-8 origin-bottom-left cursor-pointer place-items-center rounded-full rounded-bl-none border-2 border-white text-xs font-semibold tracking-tight text-white shadow-md transition-transform hover:scale-110",
        thread.resolved ? "bg-muted opacity-75" : background ? "" : "bg-muted",
        selected ? "scale-115 ring-4 ring-accent/35" : "",
      ].join(" ")}
      style={background ? { backgroundColor: background, color: textColorFor(background) } : undefined}
    >
      {thread.resolved ? "✓" : author ? initials(author) : "•"}
      {replies > 0 && (
        <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-fg px-1 text-[10px] leading-none text-bg">
          {replies + 1}
        </span>
      )}
      {typing.length > 0 && (
        <span className="absolute -top-2.5 -left-3 grid h-4 place-items-center rounded-full border border-line bg-card px-1.5 text-accent shadow-sm">
          <TypingDots />
        </span>
      )}
    </button>
  );
}
