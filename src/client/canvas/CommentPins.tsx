import { type PointerEvent, type ReactNode, memo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { Anchor, Thread, Typing } from "../../shared/protocol.js";
import { Composer } from "../Composer.js";
import { initials, textColorFor, useAvatarColor } from "../avatar.js";
import { TypingDots, typingText } from "../typing.js";
import { NOT_TYPING } from "../typingState.js";
import { useDragCursor } from "../dragCursor.js";
import { timeAgo } from "../time.js";
import { NewDot } from "../NewDot.js";
import { type News, newLabel } from "../useNews.js";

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
  /** Threads with something new for me: their pins have a dot. */
  news: News;
  onSelect: (id: string) => void;
  draft: Draft | null;
  /** What the new comment's box is called in keptText.ts. */
  draftKeptAs: string;
  onDraftSubmit: (body: string) => boolean;
  onDraftCancel: () => void;
  disabled: boolean;
  /** Called with the screen rectangle of a new comment (pin and box), so the canvas can bring it into view. */
  onReveal: (rect: DOMRect) => void;
  /** Who's looking, and the canvas's owner: a thread's starter and the owner can drag its pin. */
  me: string;
  owner: string | null;
  /** A locked canvas, for someone other than its owner: nothing moves. */
  readOnly: boolean;
  /** A pin was dropped at a world point, at the current zoom. Settles when the server has answered; null if not sent. */
  onMove: (threadId: string, to: { x: number; y: number; zoom: number }) => Promise<unknown> | null;
}

/** Pixels a pointer must travel before a press on a pin becomes a drag, rather than a click. */
const DRAG_THRESHOLD = 4;
/** How long the mouse rests on a pin before its preview opens, so moving across the canvas doesn't flash previews. */
const PREVIEW_DELAY = 250;

/** Can `me` move this thread's pin? Its starter or the canvas's owner, unless the canvas is read-only for them. */
export function canMoveThread(thread: Thread, me: string, owner: string | null, readOnly: boolean): boolean {
  return !readOnly && (thread.comments[0]?.author === me || owner === me);
}

/**
 * Pins in world space. Each pin's tip sits on its anchor point, and the pin is
 * scaled by 1 / zoom so it stays the same size on screen at every zoom level.
 */
export function CommentPins({
  threads,
  selectedId,
  typing,
  news,
  onSelect,
  draft,
  draftKeptAs,
  onDraftSubmit,
  onDraftCancel,
  disabled,
  onReveal,
  me,
  owner,
  readOnly,
  onMove,
}: Props) {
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
        <PinAt
          key={t.id}
          thread={t}
          selected={t.id === selectedId}
          typing={typing[t.id] ?? NOT_TYPING}
          fresh={news.get(t.id) ?? 0}
          onSelect={onSelect}
          movable={!disabled && canMoveThread(t, me, owner, readOnly)}
          onMove={onMove}
        />
      ))}

      {draft && (
        <Pinned x={draft.x} y={draft.y} z={30}>
          <div ref={newComment} className="relative" data-no-pan>
            <span className="grid size-8 place-items-center rounded-full rounded-bl-none border-2 border-dashed border-accent bg-card text-lg leading-none text-accent shadow-md">
              +
            </span>
            {/* On phones, as wide as fits beside the tools (leftMargin() in InfiniteCanvas.tsx). */}
            <div
              className="absolute top-0 left-10 w-[min(18rem,calc(100vw-8.25rem))] rounded-xl border border-line bg-card p-3 shadow-lg short:w-[17rem]"
              role="dialog"
              aria-label="New comment"
            >
              <Composer
                autoFocus
                keepAs={draftKeptAs}
                placeholder="Add a comment, or ask @Claude…"
                disabled={disabled}
                onSubmit={onDraftSubmit}
                onCancel={onDraftCancel}
                cancelButton={false} // Escape closes it (touch screens show Cancel: see Composer)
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
  fresh,
  onSelect,
  movable,
  onMove,
}: {
  thread: Thread;
  selected: boolean;
  typing: string[];
  /** How many comments in it are new for me. */
  fresh: number;
  onSelect: (id: string) => void;
  movable: boolean;
  onMove: Props["onMove"];
}) {
  const drag = useDrag(thread, movable, onMove);
  const preview = usePreview();
  // Not while it's open (its card shows it all) or being moved.
  const previewing = preview.shown && !selected && !drag.active;
  return (
    <Pinned x={thread.anchor.x} y={thread.anchor.y} z={drag.active ? 40 : previewing ? 35 : selected ? 20 : thread.resolved ? 1 : 10}>
      <Pin
        thread={thread}
        selected={selected}
        typing={typing}
        fresh={fresh}
        onClick={() => {
          preview.hide();
          if (!drag.endedClick()) onSelect(thread.id);
        }}
        drag={drag}
        preview={preview.handlers}
      />
      {previewing && <PinPreview thread={thread} typing={typing} />}
    </Pinned>
  );
});

interface Preview {
  shown: boolean;
  hide: () => void;
  handlers: {
    onPointerEnter: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerLeave: () => void;
    onFocus: (e: React.FocusEvent<HTMLButtonElement>) => void;
    onBlur: () => void;
  };
}

/** Whether a pin's preview is open: after the mouse rests on it, or at once with keyboard focus; never on touch. */
function usePreview(): Preview {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hide = () => {
    clearTimeout(timer.current);
    setShown(false);
  };
  return {
    shown,
    hide,
    handlers: {
      onPointerEnter: (e) => {
        if (e.pointerType !== "mouse" || e.buttons) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setShown(true), PREVIEW_DELAY);
      },
      onPointerLeave: hide,
      onFocus: (e) => {
        if (e.currentTarget.matches(":focus-visible")) setShown(true);
      },
      onBlur: hide,
    },
  };
}

/**
 * A pin's hover preview: the pin grows into a card from its tip, with who started the thread,
 * when, the start of the comment and how many replies. It covers the pin but lets the pointer
 * through, so the pin stays hovered and a click still opens the thread. Hidden from screen
 * readers: the pin's name says the same.
 */
function PinPreview({ thread, typing }: { thread: Thread; typing: string[] }) {
  const first = thread.comments[0];
  const deleted = !first || first.deleted;
  const author = deleted ? "" : first.author;
  const color = useAvatarColor(author);
  const replies = thread.comments.length - 1;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 left-0 w-64 origin-bottom-left rounded-2xl rounded-bl-none border border-line bg-card p-3 text-left text-[13px] text-fg shadow-xl motion-safe:animate-[pin-preview_140ms_ease-out]"
    >
      <div className="flex items-center gap-2">
        <span
          className={`grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${author ? "" : "bg-muted text-white"}`}
          style={author ? { backgroundColor: color, color: textColorFor(color) } : undefined}
        >
          {author ? initials(author) : "•"}
        </span>
        <span className="min-w-0 truncate font-semibold">{author || "Comment deleted"}</span>
        {first && <span className="shrink-0 text-xs text-muted">{timeAgo(first.createdAt)}</span>}
        {thread.resolved && <span className="ml-auto shrink-0 rounded-full bg-bg px-1.5 text-[11px] text-muted">✓ Resolved</span>}
      </div>
      {!deleted && <p className="mt-1.5 line-clamp-3 break-words whitespace-pre-line">{first.body}</p>}
      {(replies > 0 || typing.length > 0) && (
        <p className="mt-1.5 flex items-center gap-2 text-xs text-muted">
          {replies > 0 && <span>{replies === 1 ? "1 reply" : `${replies} replies`}</span>}
          {typing.length > 0 && (
            <span className="flex min-w-0 items-center gap-1.5 text-accent">
              <TypingDots />
              <span className="truncate">{typingText(typing)}</span>
            </span>
          )}
        </p>
      )}
    </div>
  );
}

interface Drag {
  /** Being dragged, or dropped and waiting for the server. */
  active: boolean;
  movable: boolean;
  /** The pin's offset from its anchor, in screen pixels. */
  offset: { dx: number; dy: number } | null;
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerCancel: () => void;
  };
  /** True (once) if the click that follows ended a drag, so it shouldn't open the thread. */
  endedClick: () => boolean;
}

/**
 * Dragging a pin. The pin is scaled by 1 / zoom, so an offset inside it is in screen pixels; the
 * drop point in the world is the anchor plus the offset divided by the zoom. After the drop the
 * pin stays where it was dropped until the thread arrives with its new anchor (or the move fails).
 */
function useDrag(thread: Thread, movable: boolean, onMove: Props["onMove"]): Drag {
  const start = useRef<{ pointerId: number; x: number; y: number; dragging: boolean } | null>(null);
  const dragged = useRef(false);
  const [offset, setOffset] = useState<{ dx: number; dy: number; from: Anchor; dropped: boolean } | null>(null);
  const dragCursor = useDragCursor();
  // The thread arrived moved: its new anchor replaces the offset. (Adjusted during render, so the
  // pin never shows the new anchor and the offset together.)
  if (offset?.dropped && thread.anchor !== offset.from) setOffset(null);

  const cancel = () => {
    start.current = null;
    dragCursor(null);
    setOffset(null);
  };
  return {
    active: offset !== null,
    movable,
    offset,
    endedClick: () => {
      const was = dragged.current;
      dragged.current = false;
      return was;
    },
    handlers: {
      onPointerDown: (e) => {
        if (!movable || e.button !== 0 || offset?.dropped) return;
        start.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e) => {
        const s = start.current;
        if (!s || s.pointerId !== e.pointerId) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (!s.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!s.dragging) dragCursor("grabbing");
        s.dragging = true;
        setOffset({ dx, dy, from: thread.anchor, dropped: false });
      },
      onPointerUp: (e) => {
        const s = start.current;
        start.current = null;
        if (s) dragCursor(null);
        if (!s?.dragging || !offset) return;
        dragged.current = true; // the click that follows isn't a click on the pin
        const zoom = Number.parseFloat(getComputedStyle(e.currentTarget).getPropertyValue("--zoom")) || 1;
        const moved = onMove(thread.id, { x: thread.anchor.x + offset.dx / zoom, y: thread.anchor.y + offset.dy / zoom, zoom });
        if (!moved) return setOffset(null);
        setOffset({ ...offset, dropped: true });
        // Refused, or answered unchanged: back to the anchor. (A move is cleared above, in render.)
        moved.then(
          () => setOffset((o) => (o?.from === thread.anchor ? null : o)),
          () => setOffset(null),
        );
      },
      onPointerCancel: cancel,
    },
  };
}

/**
 * Places its children with their bottom-left corner on the world point (x, y), at a constant
 * screen size. The point goes in the transform, not in `left`/`top`: Chrome snaps layout
 * positions to whole pixels of the world, which the zoom then magnifies (at 64× a pin landed up
 * to 32 px from where it was placed). Transforms aren't snapped.
 */
function Pinned({ x, y, z, children }: { x: number; y: number; z: number; children: ReactNode }) {
  return (
    <div
      className="absolute top-0 left-0 size-0"
      // --layer-hint is cleared for a moment when the zoom settles, to redraw it sharply (InfiniteCanvas).
      style={{ transform: `translate(${x}px, ${y}px) scale(calc(1 / var(--zoom, 1)))`, zIndex: z, willChange: "var(--layer-hint, transform)" }}
    >
      <div className="absolute bottom-0 left-0">{children}</div>
    </div>
  );
}

function Pin({
  thread,
  selected,
  typing,
  fresh,
  onClick,
  drag,
  preview,
}: {
  thread: Thread;
  selected: boolean;
  typing: string[];
  fresh: number;
  onClick: () => void;
  drag: Drag;
  preview: Preview["handlers"];
}) {
  const first = thread.comments[0];
  const author = first?.deleted ? "" : (first?.author ?? "");
  const replies = thread.comments.length - 1;
  const summary = first && !first.deleted ? `${first.author}: ${first.body}` : "Comment thread";
  // Open pins wear the starter's avatar; resolved pins are grey with a tick.
  const avatarColor = useAvatarColor(author);
  const background = thread.resolved ? undefined : author ? avatarColor : undefined;

  return (
    <button
      type="button"
      data-pin={thread.id}
      onClick={onClick}
      aria-label={`Open thread. ${fresh > 0 ? `${newLabel(fresh)}. ` : ""}${summary}${thread.resolved ? ". Resolved" : ""}${typing.length ? `. ${typingText(typing)}` : ""}`}
      aria-pressed={selected}
      {...drag.handlers}
      {...preview}
      onPointerDown={(e) => {
        preview.onPointerLeave(); // pressing starts a click or a drag: no preview
        drag.handlers.onPointerDown(e);
      }}
      className={[
        "relative grid size-8 origin-bottom-left cursor-pointer place-items-center rounded-full rounded-bl-none border-2 border-white text-xs font-semibold tracking-tight text-white shadow-md transition-[scale] hover:scale-110",
        thread.resolved ? "bg-muted opacity-75" : background ? "" : "bg-muted",
        selected ? "scale-115 ring-4 ring-accent/35" : "",
        drag.movable ? "touch-none" : "",
        drag.offset ? "shadow-xl transition-none" : "",
      ].join(" ")}
      style={{
        ...(background && { backgroundColor: background, color: textColorFor(background) }),
        ...(drag.offset && { translate: `${drag.offset.dx}px ${drag.offset.dy}px` }),
      }}
    >
      {thread.resolved ? "✓" : author ? initials(author) : "•"}
      {replies > 0 && (
        <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-fg px-1 text-[10px] leading-none text-bg">
          {replies + 1}
        </span>
      )}
      {fresh > 0 && <NewDot className="-right-1 -bottom-1" />}
      {typing.length > 0 && (
        <span className="absolute -top-2.5 -left-3 grid h-4 place-items-center rounded-full border border-line bg-card px-1.5 text-accent shadow-sm">
          <TypingDots />
        </span>
      )}
    </button>
  );
}
