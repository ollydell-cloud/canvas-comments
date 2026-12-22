import { type ReactNode, createContext, use, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { type HistoryEntry, type PersonEntry, agentNameFor } from "../shared/protocol.js";
import { mentionReplyOwner } from "../shared/mentions.js";
import { Avatar } from "./avatar.js";
import { HistoryItem, dayLabel } from "./HistoryPanel.js";
import { Link, canvasPath } from "./route.js";
import { Tooltip } from "./Tooltip.js";
import { btnLink, btnSecondary } from "./ui.js";
import type { AgentUndone, Person } from "./useRealtime.js";
import { CloseButton } from "./CloseButton.js";

/** Opens a person's panel; null where there's none (names are then plain text). */
export const PersonContext = createContext<((name: string) => void) | null>(null);

/**
 * A person's name that opens their panel (PersonPanel). Clicks stop here, so a name inside a
 * card that opens something else (a dashboard card, a thread) opens only the panel.
 */
export function PersonButton({ name, className = "", children }: { name: string; className?: string; children?: ReactNode }) {
  const show = use(PersonContext);
  if (!show) return <span className={className}>{children ?? name}</span>;
  return (
    <Tooltip side="bottom" label={name} detail="Show their activity">
      <button
        type="button"
        className={`relative z-[1] cursor-pointer text-left hover:underline ${className}`}
        aria-haspopup="dialog"
        // Shown as something other than the name (an avatar): the name is its label.
        aria-label={children ? `Show ${name}'s activity` : undefined}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          show(name);
        }}
      >
        {children ?? name}
      </button>
    </Tooltip>
  );
}

interface Props {
  /** Whose panel is open; null: closed. */
  name: string | null;
  me: string;
  onClose: () => void;
  /** Asks the server about them; null if not connected. */
  getPerson: (name: string) => Promise<Person> | null;
  /** When the page last caught up after a lost connection: an open panel fetches again. */
  resyncedAt: number | null;
  /** On a canvas: that canvas. Its activity is all the panel shows, and entries can open threads. Null on the dashboard: every canvas. */
  here: { canvasId: string; added: HistoryEntry[]; threadIds: ReadonlySet<string>; onShowThread: (threadId: string) => void } | null;
  /** Undoes your own AI assistant's last change on this canvas; shown in its panel. Null if not connected. */
  onUndoAgent?: (name: string) => Promise<AgentUndone> | null;
}

type Loaded = { state: "loading" } | { state: "failed" } | ({ state: "loaded" } & Person);
const LOADING: Loaded = { state: "loading" };

/**
 * One person, in a panel on the right like History: whether they're online and on which canvases,
 * and what they did, latest first. On a canvas, only there (with changes added live); on the
 * dashboard, on every canvas, each entry naming its canvas.
 */
export function PersonPanel({ name, me, onClose, getPerson, here, resyncedAt, onUndoAgent }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The answer and whose it is: anything else (another name, or none yet) shows as loading.
  const [answer, setAnswer] = useState<{ name: string; loaded: Loaded } | null>(null);
  const loaded: Loaded = answer && answer.name === name ? answer.loaded : LOADING;

  const load = (who: string) => {
    const request = getPerson(who) ?? Promise.reject(new Error("Not connected"));
    request.then(
      (person) => setAnswer({ name: who, loaded: { state: "loaded", ...person } }),
      () => setAnswer({ name: who, loaded: { state: "failed" } }),
    );
  };
  const retry = (who: string) => {
    setAnswer(null);
    load(who);
  };
  // Fetch afresh each time it opens or shows someone else (name is the trigger).
  const loadFor = useEffectEvent(load);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (name !== null) {
      if (!el.open) el.showModal();
      loadFor(name);
    } else if (el.open) el.close();
  }, [name]);

  // Back after a lost connection: fetch again, for changes missed meanwhile. The old answer stays until the new one comes.
  const refresh = useEffectEvent(() => {
    if (name !== null) load(name);
  });
  useEffect(() => {
    if (resyncedAt !== null) refresh();
  }, [resyncedAt]);

  // Forget the answer on closing, so reopening never shows someone's old activity first.
  const close = () => {
    setAnswer(null);
    onClose();
  };

  const added = here?.added;
  const canvasId = here?.canvasId;
  // Fetched entries plus theirs recorded here since, latest first, each once.
  const entries = useMemo((): PersonEntry[] => {
    if (loaded.state !== "loaded") return [];
    const live = canvasId && added ? added.filter((e) => e.by === name).map((e) => ({ ...e, canvasId, canvasName: "" })) : [];
    const seen = new Set<string>();
    return [...live, ...loaded.entries].filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => b.at.localeCompare(a.at));
  }, [loaded, added, canvasId, name]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-0 ml-auto h-dvh max-h-dvh w-[min(26rem,100vw)] max-w-none border-l border-line bg-card p-0 text-fg shadow-2xl backdrop:bg-black/25"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {name !== null && (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id={titleId} className="flex min-w-0 items-center gap-2.5 text-base font-semibold">
              <Avatar name={name} size="md" />
              <span className="truncate">
                {name}
                {name === me && <span className="font-normal text-muted"> (you)</span>}
              </span>
            </h2>
            <CloseButton label={`Close ${name}'s activity`} onClick={close} autoFocus />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {loaded.state === "loading" ? (
              <p className="text-muted">Loading…</p>
            ) : loaded.state === "failed" ? (
              <p className="text-muted">
                Couldn't load their activity.{" "}
                <button className={btnLink} onClick={() => retry(name)}>
                  Try again
                </button>
              </p>
            ) : (
              <>
                {/* My assistant: "✨ me's assistant" through MCP, or "Claude (for me)" from the canvas's own assistant. */}
                {here && onUndoAgent && (name === agentNameFor(me) || mentionReplyOwner(name) === me) && (
                  <UndoAgent key={name} onUndo={() => onUndoAgent(name)} />
                )}
                <Online online={loaded.online} canvasId={canvasId ?? null} />
                <h3 className="mt-4 text-xs font-semibold tracking-wide text-muted uppercase">
                  {here ? "Activity on this canvas" : "Activity on every canvas"}
                </h3>
                <ActivityList entries={entries} name={name} here={here} />
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

/**
 * In your own AI assistant's panel: puts back what it changed in its last step (one tool call),
 * within 30 minutes, once. Items someone changed since are left, and the result says so.
 */
function UndoAgent({ onUndo }: { onUndo: () => Promise<AgentUndone> | null }) {
  const [state, setState] = useState<{ busy: boolean; said: string | null }>({ busy: false, said: null });
  const undo = () => {
    const request = onUndo();
    if (!request) return setState({ busy: false, said: "Not connected. Try again in a moment." });
    setState({ busy: true, said: null });
    request.then(
      ({ undone, skipped }) =>
        setState({
          busy: false,
          said:
            (undone === 1 ? "Undid 1 change." : `Undid ${undone} changes.`) +
            (skipped > 0 ? ` Kept what was changed since on ${skipped === 1 ? "1 item" : `${skipped} items`}.` : ""),
        }),
      (err: Error) => setState({ busy: false, said: err.message }),
    );
  };
  return (
    <div className="mb-4 rounded-lg border border-line p-3 text-[13px]">
      <p className="text-muted">It works as you. You can undo its last step, within 30 minutes. What others changed since stays.</p>
      <button type="button" className={`${btnSecondary} mt-2`} disabled={state.busy} onClick={undo}>
        Undo its last change
      </button>
      <p role="status" className="mt-2 empty:hidden">
        {state.said}
      </p>
    </div>
  );
}

/** "Online now on: here, Shape study" or "Not online now". */
function Online({ online, canvasId }: { online: Person["online"]; canvasId: string | null }) {
  if (online.length === 0) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-muted">
        <span className="size-2 rounded-full bg-line" aria-hidden="true" />
        Not online now
      </p>
    );
  }
  // This canvas first, as "this canvas".
  const sorted = [...online].sort((a, b) => Number(b.id === canvasId) - Number(a.id === canvasId));
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted">
      <span className="size-2 rounded-full bg-[#22c55e]" aria-hidden="true" />
      <span className="font-semibold text-fg">Online now</span> on
      {sorted.map((c, i) => (
        <span key={c.id}>
          {c.id === canvasId ? (
            "this canvas"
          ) : (
            <Link href={canvasPath(c.id)} className="text-accent hover:underline">
              {c.name}
            </Link>
          )}
          {i < sorted.length - 1 && ","}
        </span>
      ))}
    </p>
  );
}

function ActivityList({ entries, name, here }: { entries: PersonEntry[]; name: string; here: Props["here"] }) {
  if (entries.length === 0)
    return (
      <p className="mt-2 text-[13px] text-muted">
        {name} hasn't done anything {here ? "here" : "on any canvas"} yet.
      </p>
    );
  const items: ReactNode[] = [];
  let day = "";
  for (const entry of entries) {
    const d = dayLabel(entry.at);
    if (d !== day) {
      day = d;
      items.push(
        <li key={`day:${d}`} className="sticky top-0 z-10 -mx-4 bg-card px-4 pt-3 pb-1 text-xs font-semibold text-muted">
          {d}
        </li>,
      );
    }
    items.push(
      <HistoryItem
        key={`${entry.canvasId}:${entry.id}`}
        entry={entry}
        canShow={!!here && !!entry.threadId && here.threadIds.has(entry.threadId)}
        onShowThread={here?.onShowThread ?? (() => {})}
        where={
          !here && (
            <>
              {" "}
              on{" "}
              <Link href={canvasPath(entry.canvasId)} className="text-accent hover:underline">
                {entry.canvasName}
              </Link>
            </>
          )
        }
      />,
    );
  }
  return <ol className="flex flex-col">{items}</ol>;
}
