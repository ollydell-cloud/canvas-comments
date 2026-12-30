import { type ReactNode, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import type { HistoryEntry } from "../shared/protocol.js";
import { Avatar } from "./avatar.js";
import { PersonButton } from "./PersonPanel.js";
import { dateTime, timeAgo } from "./time.js";
import { btnLink } from "./ui.js";
import type { History } from "./useRealtime.js";
import { CloseButton } from "./CloseButton.js";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Asks the server for the history; null if not connected. */
  getHistory: () => Promise<History> | null;
  /** When the page last caught up after a lost connection: an open panel fetches again. */
  resyncedAt: number | null;
  /** Entries recorded since the page connected, oldest first. */
  added: HistoryEntry[];
  /** Threads still on the canvas, which an entry can show. */
  threadIds: ReadonlySet<string>;
  onShowThread: (threadId: string) => void;
}

type Loaded = { state: "loading" } | { state: "failed" } | ({ state: "loaded" } & History);

/**
 * The canvas's history, latest first, in a panel on the right: every recorded change, and before
 * recording began, what the threads still show. Entries recorded while it's open are added live.
 */
export function HistoryPanel({ open, onClose, getHistory, added, threadIds, onShowThread, resyncedAt }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

  const load = () => {
    setLoaded({ state: "loading" });
    const request = getHistory();
    if (!request) return setLoaded({ state: "failed" });
    request.then(
      (history) => setLoaded({ state: "loaded", ...history }),
      () => setLoaded({ state: "failed" }),
    );
  };
  // Fetch afresh each time it opens (open is the trigger, not getHistory's identity).
  const loadOnOpen = useEffectEvent(load);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      loadOnOpen();
    } else if (!open && el.open) el.close();
  }, [open]);

  // Back after a lost connection: fetch again in place, for changes missed meanwhile (no "loading" flash).
  const refresh = useEffectEvent(() => {
    if (!open) return;
    getHistory()?.then(
      (history) => setLoaded({ state: "loaded", ...history }),
      () => {},
    );
  });
  useEffect(() => {
    if (resyncedAt !== null) refresh();
  }, [resyncedAt]);

  // Fetched entries plus any recorded since, latest first, each once.
  const entries = useMemo(() => {
    if (loaded.state !== "loaded") return [];
    const seen = new Set<string>();
    return [...added, ...loaded.entries].filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => b.at.localeCompare(a.at));
  }, [loaded, added]);
  const since = loaded.state === "loaded" ? (loaded.since ?? added[0]?.at ?? null) : null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-0 ml-auto h-dvh max-h-dvh w-[min(26rem,100vw)] max-w-none border-l border-line bg-card p-0 text-fg shadow-2xl backdrop:bg-black/25"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id={titleId} className="text-base font-semibold">
              History
            </h2>
            <CloseButton label="Close history" onClick={onClose} autoFocus />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {loaded.state === "loading" ? (
              <p className="text-muted">Loading…</p>
            ) : loaded.state === "failed" ? (
              <p className="text-muted">
                Couldn't load the history.{" "}
                <button className={btnLink} onClick={load}>
                  Try again
                </button>
              </p>
            ) : (
              <HistoryList entries={entries} since={since} threadIds={threadIds} onShowThread={onShowThread} />
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

function HistoryList({
  entries,
  since,
  threadIds,
  onShowThread,
}: {
  entries: HistoryEntry[];
  since: string | null;
  threadIds: ReadonlySet<string>;
  onShowThread: (id: string) => void;
}) {
  const items: ReactNode[] = [];
  let day = "";
  let markedSince = false;
  for (const entry of entries) {
    // Where recorded history ends, going back: what follows is rebuilt from the threads.
    if (!markedSince && !entry.recorded) {
      markedSince = true;
      items.push(
        <li key="since" className="my-3 rounded-md bg-bg px-3 py-2 text-xs text-muted">
          {since ? `Changes have been recorded since ${dateTime(since)}. ` : "Changes are recorded from now on. "}
          Before that, this shows what the comments show: renames, locks, likes and deleted comments or threads from then aren't here.
        </li>,
      );
    }
    const d = dayLabel(entry.at);
    if (d !== day) {
      day = d;
      items.push(
        <li key={`day:${d}`} className="sticky top-0 z-10 -mx-4 bg-card px-4 pt-3 pb-1 text-xs font-semibold text-muted">
          {d}
        </li>,
      );
    }
    items.push(<HistoryItem key={entry.id} entry={entry} canShow={!!entry.threadId && threadIds.has(entry.threadId)} onShowThread={onShowThread} />);
  }
  if (items.length === 0) return <p className="text-muted">Nothing has happened here yet.</p>;
  return <ol className="flex flex-col">{items}</ol>;
}

/** One entry: who did what, and when. `where`: the canvas it happened on (a person's panel on the dashboard). */
export function HistoryItem({
  entry,
  canShow,
  onShowThread,
  where,
}: {
  entry: HistoryEntry;
  canShow: boolean;
  onShowThread: (id: string) => void;
  where?: ReactNode;
}) {
  const subject = entry.subject && (
    <>
      {" "}
      {canShow ? (
        <button className="inline cursor-pointer text-left text-accent hover:underline" onClick={() => onShowThread(entry.threadId!)} title="Show this thread">
          “{entry.subject}”
        </button>
      ) : (
        <span className="text-fg">“{entry.subject}”</span>
      )}
    </>
  );
  return (
    <li className="flex gap-2.5 py-2 text-[13px]">
      {entry.by ? <Avatar name={entry.by} size="sm" /> : <span className="size-6 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="break-words text-muted">
          {entry.by && (
            <>
              <PersonButton name={entry.by} className="font-semibold text-fg" />{" "}
            </>
          )}
          {describe(entry, subject)}
          {where}
        </p>
        <time className="text-xs text-muted" dateTime={entry.at} title={dateTime(entry.at)}>
          {timeAgo(entry.at)}
        </time>
      </div>
    </li>
  );
}

/** Items hidden, shown, locked or unlocked: one by its words, or how many. */
const flagged = (what: string, count: number | undefined, subject: ReactNode): ReactNode =>
  count === 1 ? (
    <>
      {what} an item{subject && <>:{subject}</>}
    </>
  ) : (
    `${what} ${count} items`
  );

/** What happened, after the person's name. */
function describe(entry: HistoryEntry, subject: ReactNode): ReactNode {
  const quote = (text: string | undefined) => text && <span className="text-fg">“{text}”</span>;
  switch (entry.type) {
    case "canvas.created":
      return entry.by ? "created the canvas" : "The canvas was created";
    case "canvas.copied":
      return <>made this canvas as a copy of {quote(entry.from)}</>;
    case "canvas.opened":
      return "made this canvas from a file";
    case "canvas.renamed":
      return (
        <>
          renamed the canvas from {quote(entry.from)} to {quote(entry.to)}
        </>
      );
    case "canvas.locked":
      return "locked the canvas";
    case "canvas.unlocked":
      return "unlocked the canvas";
    case "canvas.background":
      return (
        <>
          changed the background from {quote(entry.from)} to {quote(entry.to)}
        </>
      );
    case "canvas.wallpaper":
      return (
        <>
          changed the background picture from {quote(entry.from)} to {quote(entry.to)}
        </>
      );
    case "canvas.grid":
      return (
        <>
          changed the grid from {quote(entry.from)} to {quote(entry.to)}
        </>
      );
    case "canvas.snap":
      return `turned snap to grid ${entry.to === "on" ? "on" : "off"}`;
    case "thread.created":
      return <>started a thread:{subject}</>;
    case "thread.moved":
      return <>moved the thread{subject}</>;
    case "thread.resolved":
      return <>resolved{subject}</>;
    case "thread.reopened":
      return <>reopened{subject}</>;
    case "threads.resolved":
      return `resolved ${entry.count} threads at once`;
    case "threads.reopened":
      return `reopened ${entry.count} threads at once`;
    case "thread.deleted":
      return <>deleted the thread{subject}</>;
    case "thread.restored":
      return <>brought back the thread{subject}</>;
    case "comment.added":
      return (
        <>
          replied to{subject}: {quote(entry.to)}
        </>
      );
    case "comment.edited":
      return (
        <>
          edited a comment in{subject}
          {entry.to && <>, now {quote(entry.to)}</>}
        </>
      );
    case "comment.deleted":
      return <>deleted a comment in{subject}</>;
    case "comment.restored":
      return <>brought back a comment in{subject}</>;
    case "items.added":
      return flagged("added", entry.count, subject);
    case "items.hidden":
      return flagged("hid", entry.count, subject);
    case "items.shown":
      return flagged("showed", entry.count, subject);
    case "items.locked":
      return flagged("locked", entry.count, subject);
    case "items.unlocked":
      return flagged("unlocked", entry.count, subject);
    case "note.added":
      return "added a sticky note";
    case "note.edited":
      return "wrote on a sticky note";
    case "note.recoloured":
      return <>changed the colour of a sticky note{subject && <>:{subject}</>}</>;
    case "note.moved":
      return <>moved a sticky note{subject && <>:{subject}</>}</>;
    case "note.deleted":
      return <>deleted a sticky note{subject && <>:{subject}</>}</>;
    case "note.restored":
      return <>brought back a sticky note{subject && <>:{subject}</>}</>;
    case "diagram.added":
      return <>added a diagram{subject && <>:{subject}</>}</>;
    case "diagram.edited":
      return <>edited a diagram{subject && <>:{subject}</>}</>;
    case "diagram.moved":
      return <>moved a diagram{subject && <>:{subject}</>}</>;
    case "diagram.deleted":
      return <>deleted a diagram{subject && <>:{subject}</>}</>;
    case "diagram.restored":
      return <>brought back a diagram{subject && <>:{subject}</>}</>;
    case "widget.added":
      return <>added a widget{subject && <>:{subject}</>}</>;
    case "widget.edited":
      return <>changed a widget{subject && <>, now{subject}</>}</>;
    case "widget.moved":
      return <>moved a widget{subject && <>:{subject}</>}</>;
    case "widget.resized":
      return <>resized a widget{subject && <>:{subject}</>}</>;
    case "widget.deleted":
      return <>deleted a widget{subject && <>:{subject}</>}</>;
    case "widget.restored":
      return <>brought back a widget{subject && <>:{subject}</>}</>;
    case "model.added":
      return <>added a 3D model{subject && <>:{subject}</>}</>;
    case "model.generated":
      return <>had a 3D model made by AI{subject && <>:{subject}</>}</>;
    case "model.edited":
      return <>changed the look of a 3D model{subject && <>:{subject}</>}</>;
    case "model.reshaped":
      return <>reshaped a 3D model{subject && <>:{subject}</>}</>;
    case "model.turned":
      return <>turned a 3D model{subject && <>:{subject}</>}</>;
    case "model.moved":
      return <>moved a 3D model{subject && <>:{subject}</>}</>;
    case "model.resized":
      return <>resized a 3D model{subject && <>:{subject}</>}</>;
    case "model.deleted":
      return <>deleted a 3D model{subject && <>:{subject}</>}</>;
    case "model.restored":
      return <>brought back a 3D model{subject && <>:{subject}</>}</>;
    case "model.extracted":
      return <>took a 3D model apart{subject && <>:{subject}</>}</>;
    case "checklist.added":
      return <>added a checklist{subject && <>:{subject}</>}</>;
    case "checklist.edited":
      return <>edited a checklist{subject && <>:{subject}</>}</>;
    case "checklist.ticked":
      return (
        <>
          ticked {entry.to ? <span className="text-fg">“{entry.to}”</span> : "a task"} in a checklist{subject && <>:{subject}</>}
        </>
      );
    case "checklist.unticked":
      return (
        <>
          unticked {entry.to ? <span className="text-fg">“{entry.to}”</span> : "a task"} in a checklist{subject && <>:{subject}</>}
        </>
      );
    case "checklist.moved":
      return <>moved a checklist{subject && <>:{subject}</>}</>;
    case "checklist.deleted":
      return <>deleted a checklist{subject && <>:{subject}</>}</>;
    case "checklist.restored":
      return <>brought back a checklist{subject && <>:{subject}</>}</>;
    case "stroke.added":
      return "highlighted on the canvas";
    case "stroke.recoloured":
      return "changed the colour of a highlight";
    case "stroke.moved":
      return "moved a highlight";
    case "stroke.deleted":
      return "deleted a highlight";
    case "stroke.restored":
      return "brought back a highlight";
    case "stroke.erased":
      return "rubbed out part of a highlight";
    case "video.added":
      return <>added a video{subject && <>:{subject}</>}</>;
    case "video.changed":
      return <>changed a video's link{subject && <>, now{subject}</>}</>;
    case "video.moved":
      return <>moved a video{subject && <>:{subject}</>}</>;
    case "video.resized":
      return <>resized a video{subject && <>:{subject}</>}</>;
    case "video.deleted":
      return <>deleted a video{subject && <>:{subject}</>}</>;
    case "video.restored":
      return <>brought back a video{subject && <>:{subject}</>}</>;
    case "image.added":
      return <>added a picture{subject && <>:{subject}</>}</>;
    case "image.moved":
      return <>moved a picture{subject && <>:{subject}</>}</>;
    case "image.resized":
      return <>resized a picture{subject && <>:{subject}</>}</>;
    case "image.deleted":
      return <>deleted a picture{subject && <>:{subject}</>}</>;
    case "image.restored":
      return <>brought back a picture{subject && <>:{subject}</>}</>;
    case "shape.added":
      return <>added a shape{subject && <>:{subject}</>}</>;
    case "shape.edited":
      return <>changed a shape{subject && <>:{subject}</>}</>;
    case "shape.moved":
      return <>moved a shape{subject && <>:{subject}</>}</>;
    case "shape.resized":
      return <>resized a shape{subject && <>:{subject}</>}</>;
    case "shape.deleted":
      return <>deleted a shape{subject && <>:{subject}</>}</>;
    case "shape.restored":
      return <>brought back a shape{subject && <>:{subject}</>}</>;
    case "component.made":
      return <>made a component{subject && <>:{subject}</>}</>;
    case "component.unmade":
      return <>made a component an ordinary frame{subject && <>:{subject}</>}</>;
    case "colour.added":
      return <>named a colour: {subject}</>;
    case "colour.changed":
      return <>changed the colour {subject}</>;
    case "colour.renamed":
      return <>renamed a colour: {subject}</>;
    case "colour.deleted":
      return <>deleted the colour {subject}</>;
    case "component.copied":
      return <>added a linked copy{subject && <>:{subject}</>}</>;
    case "component.reset":
      return <>reset a linked copy{subject && <>:{subject}</>}</>;
    case "component.detached":
      return <>detached a linked copy{subject && <>:{subject}</>}</>;
    case "component.attached":
      return <>linked a copy again{subject && <>:{subject}</>}</>;
    case "assistant.added":
      return <>added an AI assistant{subject && <>:{subject}</>}</>;
    case "assistant.changed":
      return (
        <>
          switched an AI assistant from {entry.from ?? "one service"} to {entry.to ?? "another"}
        </>
      );
    case "assistant.moved":
      return <>moved an AI assistant{subject && <>:{subject}</>}</>;
    case "assistant.resized":
      return <>resized an AI assistant{subject && <>:{subject}</>}</>;
    case "assistant.deleted":
      return <>deleted an AI assistant{subject && <>:{subject}</>}</>;
    case "assistant.restored":
      return <>brought back an AI assistant{subject && <>:{subject}</>}</>;
    case "assistant.asked":
      return <>asked an AI assistant: {quote(entry.to)}</>;
    case "assistant.cleared":
      return <>cleared an AI assistant's conversation{subject && <>:{subject}</>}</>;
  }
}

/** "Today", "Yesterday", or the date. */
export function dayLabel(at: string): string {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}
