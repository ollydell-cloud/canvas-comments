import { memo, useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { NOT_TYPING } from "./typingState.js";
import type { ClientMessage, Thread, Typing } from "../shared/protocol.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { canMoveThread } from "./canvas/CommentPins.js";
import { ThreadCard } from "./ThreadCard.js";
import { Avatar } from "./avatar.js";
import { type RemovedBy, useNewArrivals, waitingLabel } from "./newArrivals.js";
import { timeAgo } from "./time.js";
import { TypingIndicator } from "./typing.js";
import { btnLink, btnSecondary, hint } from "./ui.js";
import { Tooltip } from "./Tooltip.js";
import { CloseButton } from "./CloseButton.js";
import { READING, useMediaQuery } from "./media.js";
import { NewDot } from "./NewDot.js";
import { type News, newLabel } from "./useNews.js";

export type Filter = "open" | "resolved" | "all";

interface Props {
  threads: Thread[];
  selected: Thread | null;
  filter: Filter;
  onFilter: (f: Filter) => void;
  onSelect: (id: string | null) => void;
  /** Moves the canvas to the thread's pin at the zoom it was created at. */
  onShow: (thread: Thread) => void;
  me: string;
  disabled: boolean;
  /** On a canvas locked by someone else: its owner, who alone can comment. Null otherwise. */
  lockedBy?: string | null;
  send: (msg: ClientMessage) => boolean;
  /** The comment playback is showing, if any. */
  highlightId?: string | null;
  notify: (msg: ClientMessage) => void;
  /** Other people writing, by thread (excluding me). */
  typing: Typing;
  /** Threads with something new for me: a dot marks them. */
  news?: News;
  /** A thread open beside its pin, marked in the list. */
  activeId?: string | null;
  /** Leave out the title and filter tabs, when they're shown elsewhere (the rolled-up panel). */
  headerless?: boolean;
  /** Move keyboard focus into a thread when it opens (not during playback, which keeps focus on its controls). */
  focusOnOpen?: boolean;
  /** Resolves these threads in one request; null if not sent. Shows **Resolve all** in the list. */
  onResolveAll?: (threadIds: string[]) => Promise<Thread[]> | null;
  /** Thread id → who deleted it, so the list can tell my deletions from other people's. */
  removedBy?: RemovedBy;
  /** The canvas's owner, who can move any thread. */
  owner?: string | null;
  /** Starts moving a thread's pin: the next click on the canvas places it. Shows **Move** to those allowed. */
  onStartMove?: (threadId: string) => void;
  /** Plays the comments in the list, oldest first; null when there are none. Shows **Play comments** in the header. */
  onPlay?: (() => void) | null;
  /** Closes the panel: given where it covers the canvas (narrow screens), and shown as an × at its top right. */
  onClose?: () => void;
}

/** **Play comments**, beside the filters: always shown (disabled with nothing to play), so the header never shifts. */
export function PlayButton({ onPlay }: { onPlay: (() => void) | null }) {
  return (
    <Tooltip
      side="bottom"
      label={onPlay ? "Play comments" : "No comments to play"}
      detail={onPlay ? "Go through the comments in the list, oldest first" : undefined}
    >
      <button
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-accent hover:bg-card disabled:cursor-default disabled:text-muted disabled:opacity-50 disabled:hover:bg-transparent"
        onClick={onPlay ?? undefined}
        disabled={!onPlay}
        aria-label="Play comments"
      >
        <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 5l11 7-11 7z" fill="currentColor" />
        </svg>
      </button>
    </Tooltip>
  );
}

/** If focus was lost (its element went away), put it on `selector` instead. */
function restoreFocus(selector: string) {
  if (document.activeElement && document.activeElement !== document.body) return;
  document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
}

export function CommentsPanel(props: Props) {
  // Remember the thread that was open, so closing it returns focus to its entry in the list.
  const lastOpen = useRef<string | null>(null);
  const selectedId = props.selected?.id ?? null;
  useEffect(() => {
    if (selectedId) {
      lastOpen.current = selectedId;
    } else if (lastOpen.current) {
      // Back to the list (rendered by now): return focus to the entry that was open.
      restoreFocus(`[data-thread-entry="${lastOpen.current}"]`);
      lastOpen.current = null;
    }
  }, [selectedId]);
  // Keyed, so another thread (playback moving on) replaces the view instead of moving its
  // composer and buttons to new heights, which counts as layout shift.
  return props.selected ? <ThreadView key={props.selected.id} {...props} thread={props.selected} /> : <ListView {...props} />;
}

const NO_NEWS: News = new Map();

/** Open / Resolved / All, with counts. */
export function FilterTabs({ threads, filter, onFilter, news = NO_NEWS }: Pick<Props, "threads" | "filter" | "onFilter" | "news">) {
  /** Something new that this filter hides: Open or Resolved, whichever isn't shown. */
  const hidesNews = (key: Filter) =>
    key !== "all" && filter !== "all" && key !== filter && threads.some((t) => t.resolved === (key === "resolved") && news.has(t.id));
  const counts = {
    open: threads.filter((t) => !t.resolved).length,
    resolved: threads.filter((t) => t.resolved).length,
    all: threads.length,
  };
  const tabs: [Filter, string][] = [
    ["open", "Open"],
    ["resolved", "Resolved"],
    ["all", "All"],
  ];
  return (
    // A group of pressed buttons, not tabs: they filter one list rather than switch between panels.
    <div role="group" aria-label="Show comments" className="flex gap-0.5 rounded-lg border border-line bg-card p-1 text-[13px]">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          aria-pressed={filter === key}
          onClick={() => onFilter(key)}
          className={`relative cursor-pointer rounded-md px-2.5 py-1 whitespace-nowrap ${filter === key ? "bg-accent text-white" : "text-muted hover:text-fg"}`}
        >
          {label} <span className="tabular-nums opacity-80">{counts[key]}</span>
          {hidesNews(key) && (
            <>
              <NewDot className="-top-1 -right-1" />
              <span className="sr-only">, with new comments</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

function ListView({
  threads,
  filter,
  onFilter,
  onSelect,
  typing,
  news = NO_NEWS,
  activeId,
  headerless,
  disabled,
  onResolveAll,
  me,
  removedBy,
  onPlay,
  onClose,
}: Props) {
  const reading = useMediaQuery(READING);
  // Changes other people make to which threads are in this list wait for a button, so they
  // don't move the list under you: joining threads stay out, leaving ones stay in their place.
  const { pending, reveal } = useNewArrivals(threads, me, filter, removedBy);
  // Deleted threads are gone from `threads`: put their last known version back, in date order.
  const deleted = [...pending.values()].filter((p) => p.change === "deleted").map((p) => p.thread);
  const rows = deleted.length ? [...threads, ...deleted].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : threads;
  const shown = rows.filter((t) => (pending.has(t.id) ? pending.get(t.id)!.leaving : filter === "all" || t.resolved === (filter === "resolved")));
  const waiting = rows.filter((t) => pending.has(t.id));
  const joining = waiting.filter((t) => !pending.get(t.id)!.leaving);

  /**
   * Applies the waiting changes. Focus goes to the newest joining thread, brought into view;
   * with only leaving ones, to the entry after the first that leaves (or before it, at the end).
   */
  const showNew = () => {
    const firstLeaving = shown.findIndex((t) => pending.get(t.id)?.leaving);
    const staying = shown.filter((t) => !pending.get(t.id)?.leaving);
    const target = joining[0]?.id ?? (firstLeaving >= 0 ? (shown.slice(firstLeaving).find((t) => !pending.has(t.id)) ?? staying.at(-1))?.id : undefined);
    flushSync(reveal); // render the change now, so the entry exists to focus
    const entry = target ? document.querySelector<HTMLElement>(`[data-thread-entry="${target}"]`) : null;
    entry?.focus({ preventScroll: true });
    entry?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  return (
    <>
      {!headerless &&
        (onClose ? (
          // Over the canvas, on a narrow screen: the title and × on a row of their own, so the filters fit below.
          <>
            <div className="-my-1 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Comments</h2>
              <CloseButton label="Close comments" onClick={onClose} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <FilterTabs threads={threads} filter={filter} onFilter={onFilter} news={news} />
              {onPlay !== undefined && <PlayButton onPlay={onPlay} />}
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Comments</h2>
            <span className="ml-auto" />
            <FilterTabs threads={threads} filter={filter} onFilter={onFilter} news={news} />
            {onPlay !== undefined && <PlayButton onPlay={onPlay} />}
          </div>
        ))}
      <div className="flex items-center justify-between gap-3">
        <p className={hint}>
          {reading ? (
            <>
              Choose <strong className="font-medium">New comment</strong> on the canvas, then tap where it goes.
            </>
          ) : (
            <>
              Choose <strong className="font-medium">Comment</strong>
              <span className="[@media(hover:none)_and_(pointer:coarse)]:hidden"> (C)</span> in the toolbar, then{" "}
              <span className="[@media(hover:none)_and_(pointer:coarse)]:hidden">click</span>
              <span className="hidden [@media(hover:none)_and_(pointer:coarse)]:inline">tap</span> where it goes.
            </>
          )}
        </p>
        {onResolveAll && <ResolveAll threads={threads} disabled={disabled} onResolveAll={onResolveAll} />}
      </div>

      {/* Sticky over the list, with no height of its own (the negative margin cancels the gap), so
          appearing doesn't move anything. Always rendered, so the live region announces new threads. */}
      <div className="sticky top-0 z-10 -mb-3 flex h-0 items-start justify-center" aria-live="polite">
        {waiting.length > 0 && (
          <button
            className="mt-1 flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white shadow-lg enabled:hover:brightness-110"
            onClick={showNew}
          >
            {/* New threads go to the top; the others join or leave in their place by date. */}
            {waiting.every((t) => pending.get(t.id)!.change === "new") && <span aria-hidden="true">↑</span>}
            {waitingLabel(waiting.map((t) => pending.get(t.id)!.change))}
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="mt-8 text-center text-muted">
          {filter === "resolved" ? "No resolved comments." : filter === "open" ? "No open comments." : "No comments yet."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((t) => (
            <li key={t.id}>
              <ThreadSummary
                thread={t}
                typing={typing[t.id] ?? NOT_TYPING}
                fresh={news.get(t.id) ?? 0}
                active={t.id === activeId}
                leaving={!!pending.get(t.id)?.leaving}
                deleted={pending.get(t.id)?.change === "deleted"}
                onSelect={onSelect}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * **Resolve all**: after asking, resolves every open thread, whatever the filter, in one
 * threads.resolve request. The server skips any resolved or deleted in the meantime.
 */
function ResolveAll({ threads, disabled, onResolveAll }: { threads: Thread[]; disabled: boolean; onResolveAll: NonNullable<Props["onResolveAll"]> }) {
  const open = threads.filter((t) => !t.resolved);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const resolveAll = () => {
    setConfirming(false);
    const request = onResolveAll(open.map((t) => t.id));
    if (!request) return; // not connected; the error banner says so
    setBusy(true);
    setResult(null);
    request
      .then(
        (changed) => setResult(`Resolved ${changed.length} ${changed.length === 1 ? "thread" : "threads"}.`),
        () => {}, // refused or disconnected: the error banner says why
      )
      .finally(() => setBusy(false));
  };

  return (
    <>
      <span role="status" className={`${hint} shrink-0`}>
        {result}
      </span>
      {(open.length > 0 || busy) && (
        <button className={`${btnLink} shrink-0 text-xs`} disabled={disabled || busy} onClick={() => setConfirming(true)} aria-haspopup="dialog">
          {busy ? "Resolving…" : `Resolve all (${open.length})`}
        </button>
      )}
      <ConfirmDialog
        open={confirming}
        title={`Resolve ${open.length === 1 ? "the open thread" : `all ${open.length} open threads`}?`}
        confirmLabel="Resolve all"
        danger={false}
        onCancel={() => setConfirming(false)}
        onConfirm={resolveAll}
      >
        <p>They move to Resolved, for everyone. Anyone can reopen a thread later.</p>
      </ConfirmDialog>
    </>
  );
}

/** One entry in the list. Memoised, like the pins: it re-renders only when its own thread changes. */
const ThreadSummary = memo(function ThreadSummary({
  thread,
  typing,
  fresh,
  active,
  leaving,
  deleted,
  onSelect,
}: {
  thread: Thread;
  typing: string[];
  /** How many comments in it are new for me. */
  fresh: number;
  active: boolean;
  /** Someone else moved it out of this filter: dimmed, until the list applies the change. */
  leaving: boolean;
  /** Someone else deleted it: shown as it was, marked Deleted, and can't be opened. */
  deleted: boolean;
  onSelect: (id: string) => void;
}) {
  const first = thread.comments[0];
  const replies = thread.comments.length - 1;

  return (
    <button
      onClick={() => onSelect(thread.id)}
      disabled={deleted}
      data-thread-entry={thread.id}
      aria-current={active || undefined}
      className={`relative flex w-full cursor-pointer flex-col gap-1 rounded-[10px] border bg-card px-3.5 py-3 text-left hover:border-accent ${active ? "border-accent ring-2 ring-accent/25" : "border-line"} ${leaving ? "opacity-60" : ""} disabled:cursor-default disabled:hover:border-line`}
    >
      {fresh > 0 && (
        <>
          <NewDot className="-top-1 -left-1" />
          <span className="sr-only">{newLabel(fresh)}. </span>
        </>
      )}
      <div className="flex w-full items-center gap-2 text-[13px]">
        {first && !first.deleted && <Avatar name={first.author} size="xs" />}
        <span className="font-semibold">{first?.deleted ? "Deleted comment" : first?.author}</span>
        <time className="text-xs text-muted" dateTime={thread.updatedAt}>
          {timeAgo(thread.updatedAt)}
        </time>
        <span className="ml-auto">{deleted ? <StatusPill deleted /> : <StatusPill resolved={thread.resolved} />}</span>
      </div>
      <p className={`line-clamp-2 text-sm wrap-anywhere ${first?.deleted ? "text-muted italic" : ""}`}>{first?.deleted ? "Comment deleted" : first?.body}</p>
      {/* Typing shows on the replies line, so the entry doesn't grow and push the list down. */}
      {typing.length > 0 ? (
        <TypingIndicator names={typing} className="w-full" />
      ) : (
        <p className="text-xs text-muted">{replies > 0 ? `${replies} ${replies === 1 ? "reply" : "replies"}` : "No replies"}</p>
      )}
    </button>
  );
});

function StatusPill({ resolved = false, deleted = false }: { resolved?: boolean; deleted?: boolean }) {
  if (deleted) {
    return <span className="rounded-full border border-line px-2 py-0.5 text-[11px] font-medium text-muted">Deleted</span>;
  }
  return resolved ? (
    <span className="rounded-full bg-line px-2 py-0.5 text-[11px] font-medium text-muted">Resolved</span>
  ) : (
    <span className="rounded-full bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] px-2 py-0.5 text-[11px] font-medium text-accent">Open</span>
  );
}

/** The thread as a card beside its pin: the same view, with a close button instead of the back link. */
export function ThreadPopover(props: Props & { thread: Thread }) {
  // When the card closes, return focus to its pin if it was inside the card.
  const id = props.thread.id;
  useEffect(() => () => restoreFocus(`[data-pin="${id}"]`), [id]);
  return (
    <div
      role="dialog"
      aria-label="Comment thread"
      data-thread-card
      className="pointer-events-auto absolute -top-10 left-[44px] flex max-h-[min(60vh,34rem)] w-[340px] flex-col rounded-xl border border-line bg-card shadow-xl group-data-[side=left]/anchored:right-3 group-data-[side=left]/anchored:left-auto"
    >
      {/* Tail pointing at the pin. */}
      <span
        aria-hidden="true"
        className="absolute top-[19px] -left-[7px] size-3 rotate-45 border-b border-l border-line bg-card group-data-[side=left]/anchored:-right-[7px] group-data-[side=left]/anchored:left-auto group-data-[side=left]/anchored:rotate-[225deg]"
      />
      <div className="relative flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain p-3">
        <ThreadView {...props} variant="card" />
      </div>
    </div>
  );
}

function ThreadView({
  thread,
  onSelect,
  onShow,
  me,
  disabled,
  lockedBy = null,
  send,
  highlightId,
  notify,
  typing,
  variant = "panel",
  focusOnOpen = true,
  owner = null,
  onStartMove,
  onClose,
}: Props & { thread: Thread; variant?: "panel" | "card" }) {
  const card = variant === "card";
  // Opening a thread replaces what was clicked (a list entry) or appears elsewhere (a card),
  // so move focus to the thread, where screen readers announce it.
  const container = useRef<HTMLDivElement>(null);
  // Only when a different thread opens (the id is the trigger), not when this one changes.
  const focusThread = useEffectEvent((_openedId: string) => {
    if (focusOnOpen) container.current?.focus({ preventScroll: true });
  });
  useEffect(() => focusThread(thread.id), [thread.id]);
  const starter = thread.comments[0];
  const resolve = (
    <button
      className={`${btnSecondary} ${card ? "px-2.5 py-1 text-[13px]" : ""}`}
      disabled={disabled}
      onClick={() => send({ type: "thread.resolve", threadId: thread.id, resolved: !thread.resolved })}
    >
      {thread.resolved ? (
        "Reopen"
      ) : (
        <>
          <span aria-hidden="true">✓ </span>Resolve
        </>
      )}
    </button>
  );
  const move = onStartMove && canMoveThread(thread, me, owner, lockedBy !== null) && (
    <button
      className={`${btnLink} ${card ? "text-[13px]" : "text-sm"}`}
      disabled={disabled}
      onClick={() => onStartMove(thread.id)}
      title="Move this thread's pin: choose a new spot on the canvas, or drag the pin"
    >
      Move
    </button>
  );
  const name = `Thread by ${starter && !starter.deleted ? starter.author : "a deleted comment"}${thread.resolved ? ", resolved" : ""}`;
  return (
    <div ref={container} tabIndex={-1} role="group" aria-label={name} className={`flex flex-col outline-none ${card ? "gap-2" : "gap-3"}`}>
      {card ? (
        <div className="flex items-center gap-2">
          <StatusPill resolved={thread.resolved} />
          <span className="ml-auto" />
          {move}
          {resolve}
          <CloseButton label="Close thread" onClick={() => onSelect(null)} />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <button className={`${btnLink} text-sm`} onClick={() => onSelect(null)}>
            ← All comments
          </button>
          <span className="flex items-center gap-3">
            {move}
            {resolve}
            {onClose && <CloseButton label="Close comments" className="-ml-1" onClick={onClose} />}
          </span>
        </div>
      )}
      <div className="flex items-center gap-2 text-xs text-muted empty:hidden">
        {!card && <StatusPill resolved={thread.resolved} />}
        {thread.resolved && thread.resolvedBy && thread.resolvedAt && (
          <span>
            by {thread.resolvedBy} · {timeAgo(thread.resolvedAt)}
          </span>
        )}
        <button
          className={`${btnLink} ml-auto`}
          onClick={() => onShow(thread)}
          title={thread.anchor.zoom ? `Centre the pin at ${Math.round(thread.anchor.zoom * 100)}%, the zoom it was added at` : "Centre the pin"}
        >
          Show on canvas{thread.anchor.zoom ? ` · ${Math.round(thread.anchor.zoom * 100)}%` : ""}
        </button>
      </div>
      <ThreadCard
        thread={thread}
        me={me}
        disabled={disabled}
        lockedBy={lockedBy}
        send={send}
        highlightId={highlightId}
        notify={notify}
        typing={typing[thread.id] ?? NOT_TYPING}
        plain={card}
      />
    </div>
  );
}
