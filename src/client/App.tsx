import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Anchor, Thread } from "../shared/protocol.js";
import { CommentsPanel, type Filter } from "./CommentsPanel.js";
import { UsernameGate } from "./UsernameGate.js";
import { Avatar, AvatarContext, fallbackColor } from "./avatar.js";
import { CommentPins, type Draft } from "./canvas/CommentPins.js";
import { type CanvasHandle, InfiniteCanvas } from "./canvas/InfiniteCanvas.js";
import { itemAt } from "./canvas/items.js";
import { btnLink, btnSecondary } from "./ui.js";
import { useRealtime } from "./useRealtime.js";

const STATUS_DOT = { open: "text-[#2f9e44]", connecting: "text-[#e8a317]", closed: "text-danger" } as const;

const STORAGE_KEY = "canvas-comments:author";
const COLOR_KEY = "canvas-comments:avatar-color";
const MAX_ONLINE_AVATARS = 4;

export function App() {
  const [author, setAuthor] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));
  const [color, setColor] = useState<string | null>(() => localStorage.getItem(COLOR_KEY));
  const [changing, setChanging] = useState(false);

  if (!author || changing) {
    return (
      <UsernameGate
        initialName={author ?? ""}
        initialColor={color}
        onCancel={author ? () => setChanging(false) : undefined}
        onSubmit={(name, chosen) => {
          localStorage.setItem(STORAGE_KEY, name);
          localStorage.setItem(COLOR_KEY, chosen);
          setAuthor(name);
          setColor(chosen);
          setChanging(false);
        }}
      />
    );
  }

  return <Board author={author} color={color ?? fallbackColor(author)} onChange={() => setChanging(true)} />;
}

function Board({ author, color, onChange }: { author: string; color: string; onChange: () => void }) {
  const rt = useRealtime(author, color);
  // My own colour applies straight away, before the server echoes it back.
  const avatars = useMemo(() => ({ ...rt.avatars, [author]: color }), [rt.avatars, author, color]);
  const connected = rt.status === "open";
  const [showComments, setShowComments] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const [filter, setFilter] = useState<Filter>("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Where my last new thread was dropped, so it can be opened once the server confirms it. */
  const pending = useRef<Anchor | null>(null);
  const canvas = useRef<CanvasHandle>(null);

  const selected = rt.threads.find((t) => t.id === selectedId) ?? null;
  const openCount = rt.threads.filter((t) => !t.resolved).length;
  // The canvas shows the pins that match the filter, plus the open thread.
  const pinned = rt.threads.filter(
    (t) => t.id === selectedId || filter === "all" || t.resolved === (filter === "resolved"),
  );

  // Open my new thread as soon as it arrives from the server.
  useEffect(() => {
    const p = pending.current;
    if (!p) return;
    const mine = rt.threads.find(
      (t) => t.anchor?.x === p.x && t.anchor.y === p.y && t.comments[0]?.author === author,
    );
    if (mine) {
      pending.current = null;
      setSelectedId(mine.id);
      setShowComments(true);
    }
  }, [rt.threads, author]);

  // Escape closes the new-comment box, then the open thread.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as Element).closest?.("input, textarea")) return;
      if (draft) setDraft(null);
      else setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft]);

  const onCanvasClick = useCallback(
    ({ x, y, zoom }: { x: number; y: number; zoom: number }) => {
      // A click away from an open new-comment box closes it; otherwise it starts one.
      if (draft) return setDraft(null);
      setSelectedId(null);
      setDraft({ x, y, zoom, objectId: itemAt(x, y)?.id ?? null });
    },
    [draft],
  );

  const createThread = (body: string) => {
    if (!draft) return false;
    const anchor: Anchor = { objectId: draft.objectId, x: draft.x, y: draft.y, zoom: draft.zoom };
    const ok = rt.send({ type: "thread.create", body, anchor });
    if (ok) {
      pending.current = anchor;
      setDraft(null);
    }
    return ok;
  };

  /** Shows a thread's pin as its author saw it: centred, at the zoom they commented at. */
  const showOnCanvas = (thread: Thread) => {
    if (thread.anchor) canvas.current?.focus(thread.anchor.x, thread.anchor.y, thread.anchor.zoom);
  };

  const selectFromList = (id: string | null) => {
    setSelectedId(id);
    const thread = rt.threads.find((t) => t.id === id);
    if (thread) showOnCanvas(thread);
  };

  return (
    <AvatarContext value={avatars}>
    <div className="flex h-dvh flex-col">
      <header className="z-10 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5">
        <h1 className="m-0 text-lg font-bold">Canvas Comments</h1>
        <div className="flex items-center gap-3.5 text-[13px] text-muted">
          <span title={rt.status}>
            <span className={`mr-1 ${STATUS_DOT[rt.status]}`}>●</span>
            {rt.status === "open" ? "Live" : rt.status === "connecting" ? "Connecting…" : "Offline"}
          </span>
          <span className="flex items-center gap-1.5" title={rt.online.join(", ")}>
            <span className="flex -space-x-1" aria-hidden="true">
              {rt.online.slice(0, MAX_ONLINE_AVATARS).map((name) => (
                <Avatar key={name} name={name} size="sm" className="ring-2 ring-card" />
              ))}
            </span>
            {rt.online.length > MAX_ONLINE_AVATARS && <span>+{rt.online.length - MAX_ONLINE_AVATARS}</span>}
            {rt.online.length} online
          </span>
          <span className="flex items-center gap-1.5">
            <Avatar name={author} size="sm" />
            {author} · <button className={btnLink} onClick={onChange}>change</button>
          </span>
          <a className="text-muted hover:text-accent" href="/docs/user-guide/" target="_blank" rel="noopener">
            Help
          </a>
          <button
            className={btnSecondary}
            onClick={() => setShowComments((v) => !v)}
            aria-expanded={showComments}
            aria-controls="comments-panel"
          >
            {showComments ? "Hide comments" : `Comments (${openCount})`}
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <main className="min-w-0 flex-1">
          <InfiniteCanvas ref={canvas} onCanvasClick={onCanvasClick}>
            <CommentPins
              threads={pinned}
              selectedId={selectedId}
              onSelect={(id) => {
                setDraft(null);
                setSelectedId(id);
                setShowComments(true);
              }}
              draft={draft}
              onDraftSubmit={createThread}
              onDraftCancel={() => setDraft(null)}
              disabled={!connected}
              onReveal={(rect) => canvas.current?.centerRect(rect)}
            />
          </InfiniteCanvas>
        </main>

        {showComments && (
          <aside
            id="comments-panel"
            aria-label="Comments"
            className="flex w-[380px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-line bg-bg p-4 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:w-full max-md:max-w-[380px] max-md:shadow-xl"
          >
            {rt.error && (
              <div
                className="flex justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_12%,var(--card))] px-3 py-2 text-sm"
                role="alert"
              >
                {rt.error}
                <button className={btnLink} onClick={rt.clearError}>dismiss</button>
              </div>
            )}

            <CommentsPanel
              threads={rt.threads}
              selected={selected}
              filter={filter}
              onFilter={setFilter}
              onSelect={selectFromList}
              onShow={showOnCanvas}
              me={author}
              disabled={!connected}
              send={rt.send}
            />
          </aside>
        )}
      </div>
    </div>
    </AvatarContext>
  );
}
