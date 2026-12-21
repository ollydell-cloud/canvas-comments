import { memo, use, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { AI_PROVIDER_INFO, AI_PROVIDERS, type AiProvider, type ApiKeyInfo } from "../../shared/ai.js";
import { type Assistant, type AssistantMessage, LIMITS } from "../../shared/protocol.js";
import { hasKey } from "../useApiKeys.js";
import { Avatar } from "../avatar.js";
import { useDragCursor } from "../dragCursor.js";
import { TOUCH, useMediaQuery } from "../media.js";
import { clock } from "../time.js";
import { Tooltip } from "../Tooltip.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { useWheelScroll } from "./wheelScroll.js";
import { WorldContext } from "./world.js";

/** The title bar's height, in world units. */
export const ASSISTANT_HEADER = 36;
/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;

/** Assistants as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function assistantItems(assistants: readonly Assistant[]): CanvasItem[] {
  return assistants.map((a) => ({ id: a.id, kind: "assistant", label: assistantLabel(a), x: a.x, y: a.y, w: a.w, h: a.h }));
}

/** "Claude assistant": its name in its title bar and to screen readers. */
export const assistantLabel = (a: { provider: AiProvider }) => `${AI_PROVIDER_INFO[a.provider].assistant} assistant`;

export interface AssistantHandlers {
  onSelect: (id: string | null) => void;
  /** Moves or resizes an assistant; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  onResize: (id: string, w: number, h: number) => Promise<unknown> | null;
  onProvider: (id: string, provider: AiProvider) => void;
  /** Asks a question; resolves once the server has taken it (the answer comes later), rejects with the problem. */
  onAsk: (id: string, question: string) => Promise<unknown> | null;
  onClear: (id: string) => void;
  /** Opens the API keys dialog, on a provider. */
  onOpenKeys: (provider: AiProvider) => void;
  /** A click on an assistant with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

/** What decides whether this person can ask. */
export interface Asking {
  /** The server keeps API keys (KEYS_SECRET). */
  available: boolean;
  signedIn: boolean;
  /** Their keys; null until known. */
  keys: readonly ApiKeyInfo[] | null;
}

interface LayerProps extends AssistantHandlers {
  assistants: readonly Assistant[];
  tool: Tool;
  selectedId: string | null;
  /** Locked by someone else, or not connected: assistants can't be changed or asked. */
  readOnly: boolean;
  asking: Asking;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's AI assistants, in world space, stacked with the other items by `layers`. */
export function AssistantsLayer({ assistants, selectedId, layers, ...rest }: LayerProps) {
  return (
    <>
      {assistants.map((a) => (
        <AssistantFrame key={a.id} assistant={a} layer={layers.get(a.id) ?? 0} selected={a.id === selectedId} {...rest} />
      ))}
    </>
  );
}

interface FrameProps extends AssistantHandlers {
  assistant: Assistant;
  layer: number;
  selected: boolean;
  tool: Tool;
  readOnly: boolean;
  asking: Asking;
}

const AssistantFrame = memo(function AssistantFrame({
  assistant,
  layer,
  selected,
  tool,
  readOnly,
  asking,
  onSelect,
  onMove,
  onResize,
  onProvider,
  onAsk,
  onClear,
  onOpenKeys,
  onComment,
}: FrameProps) {
  const world = use(WorldContext);
  /** Where and how big it's shown while dragged or resized, and until the server has the change. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const [sizing, setSizing] = useState<{ w: number; h: number } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const resize = useRef<{ start: { x: number; y: number }; size: { w: number; h: number } | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? assistant.x;
  const y = dragAt?.y ?? assistant.y;
  const w = sizing?.w ?? assistant.w;
  const h = sizing?.h ?? assistant.h;
  const label = assistantLabel(assistant);
  const { assistant: name } = AI_PROVIDER_INFO[assistant.provider];

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Controls, the conversation (to select its text) and the question box keep their own presses.
    if (e.button !== 0 || (e.target as Element).closest("a, button, select, textarea, [data-resize], [data-messages]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - assistant.x, y: grab.y - assistant.y }, at: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly) return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = world.place(at.x - p.grab.x, at.y - p.grab.y);
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.at) {
      const sent = onMove(assistant.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null));
      onSelect(assistant.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(assistant.id);
  };

  // The corner handle: drag to resize, within the limits.
  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { start: world.toWorld(e.clientX, e.clientY), size: null };
  };
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resize.current;
    if (!r) return;
    const at = world.toWorld(e.clientX, e.clientY);
    const clamp = (v: number) => world.size(v, LIMITS.assistantSizeMin, LIMITS.assistantSizeMax);
    r.size = { w: clamp(assistant.w + at.x - r.start.x), h: clamp(assistant.h + at.y - r.start.y) };
    setSizing(r.size);
  };
  const onResizeUp = () => {
    const r = resize.current;
    resize.current = null;
    if (!r?.size) return;
    const sent = onResize(assistant.id, r.size.w, r.size.h);
    if (!sent) return setSizing(null);
    void sent.finally(() => setSizing(null));
  };

  return (
    <div
      data-no-pan
      data-assistant={assistant.id}
      role="group"
      aria-label={label}
      tabIndex={0}
      className={`absolute top-0 left-0 flex touch-none flex-col overflow-hidden rounded-xl border border-line bg-card text-fg shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected ? "ring-2 ring-accent" : ""
      } ${dragAt ? "shadow-xl" : ""} ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{ width: w, height: h, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Keyboard: Tab selects an assistant (Delete then deletes it); Tab again reaches its controls.
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(assistant.id)}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-line pr-1 pl-3 text-xs" style={{ height: ASSISTANT_HEADER }}>
        <SparkIcon className="size-4 shrink-0 text-accent" />
        <Tooltip label="AI service" detail="Who answers. Each person asks with their own key for it">
          <select
            className="min-w-0 cursor-pointer rounded-md border border-transparent bg-transparent py-0.5 pr-1 font-medium hover:border-line disabled:cursor-default disabled:hover:border-transparent"
            value={assistant.provider}
            disabled={readOnly}
            onChange={(e) => onProvider(assistant.id, e.target.value as AiProvider)}
            aria-label="AI service"
          >
            {AI_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {AI_PROVIDER_INFO[p].assistant === AI_PROVIDER_INFO[p].company
                  ? AI_PROVIDER_INFO[p].assistant
                  : `${AI_PROVIDER_INFO[p].assistant} (${AI_PROVIDER_INFO[p].company})`}
              </option>
            ))}
          </select>
        </Tooltip>
        <span className="flex-1" />
        {assistant.messages.length > 0 && !readOnly && (
          // Two steps: clearing can't be undone. Fixed width, so the bar doesn't shift.
          <Tooltip label="Clear conversation" detail="For everyone. Can't be undone">
            <button
              type="button"
              className={`h-6 w-[5.5rem] cursor-pointer rounded-md px-1.5 text-right text-xs hover:bg-bg ${confirmClear ? "text-danger" : "text-muted hover:text-fg"}`}
              onClick={() => (confirmClear ? (setConfirmClear(false), onClear(assistant.id)) : setConfirmClear(true))}
              onBlur={() => setConfirmClear(false)}
              aria-label={confirmClear ? "Confirm clearing the conversation" : "Clear the conversation"}
            >
              {confirmClear ? "Really clear?" : "Clear"}
            </button>
          </Tooltip>
        )}
      </div>
      <Conversation assistant={assistant} name={name} />
      <Composer assistant={assistant} readOnly={readOnly} asking={asking} commenting={tool === "comment"} onAsk={onAsk} onOpenKeys={onOpenKeys} />
      {selected && !readOnly && (
        <div
          data-resize
          aria-hidden="true"
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize rounded-tl-sm border-t-2 border-l-2 border-accent bg-card"
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
        />
      )}
    </div>
  );
});

function SparkIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3l1.9 5.6L19.5 10.5 13.9 12.4 12 18l-1.9-5.6L4.5 10.5l5.6-1.9z" fill="currentColor" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" fill="currentColor" opacity=".7" />
    </svg>
  );
}

/** The conversation, newest at the bottom, kept scrolled to the bottom while you're there. */
function Conversation({ assistant, name }: { assistant: Assistant; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useWheelScroll(box);
  const last = assistant.messages.at(-1)?.id;
  const pending = assistant.pending !== null;
  // New messages scroll into view, unless the reader has scrolled up to read something earlier.
  const follow = useEffectEvent((_last: string | undefined, _pending: boolean) => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  });
  useLayoutEffect(() => follow(last, pending), [last, pending]);

  return (
    <div
      ref={box}
      data-messages
      className="min-h-0 flex-1 cursor-auto overflow-y-auto overscroll-contain px-3 py-2 text-sm select-text"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
      }}
      aria-live="polite"
    >
      {assistant.messages.length === 0 && !pending ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center text-muted">
          <p className="font-medium text-fg">Ask {name} about this canvas</p>
          <p className="text-xs">Such as “What did we decide?”, “Which questions are still open?” or “Summarise the notes”.</p>
          <p className="text-xs">Everyone here sees the conversation.</p>
        </div>
      ) : (
        <ol className="flex flex-col gap-3">
          {assistant.messages.map((m) => (
            <Message key={m.id} message={m} />
          ))}
          {assistant.pending && (
            <li className="flex items-center gap-2 text-xs text-muted">
              <span className="inline-flex gap-0.5" aria-hidden="true">
                <span className="size-1.5 animate-pulse rounded-full bg-accent" />
                <span className="size-1.5 animate-pulse rounded-full bg-accent [animation-delay:150ms]" />
                <span className="size-1.5 animate-pulse rounded-full bg-accent [animation-delay:300ms]" />
              </span>
              {name} is answering {assistant.pending.by}…
            </li>
          )}
        </ol>
      )}
    </div>
  );
}

function Message({ message: m }: { message: AssistantMessage }) {
  if (m.role === "question") {
    return (
      <li className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5 text-xs text-muted">
          <Avatar name={m.author} size="sm" />
          <span className="font-medium text-fg">{m.author}</span>
          <span>{clock(m.at)}</span>
        </div>
        <p className="rounded-lg bg-bg px-2.5 py-1.5 break-words whitespace-pre-wrap">{m.text}</p>
      </li>
    );
  }
  const by = m.provider ? AI_PROVIDER_INFO[m.provider].assistant : "Assistant";
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <SparkIcon className="size-3.5 text-accent" />
        <span className="font-medium text-fg">{by}</span>
        {m.model && !m.error && (
          <Tooltip label="Model" detail={`${m.model}, with ${m.author}'s key`}>
            <span className="truncate">{m.model}</span>
          </Tooltip>
        )}
      </div>
      {/* Plain text, never HTML: answers come from outside. */}
      <p className={`break-words whitespace-pre-wrap ${m.error ? "rounded-lg border border-danger/40 px-2.5 py-1.5 text-danger" : ""}`}>{m.text}</p>
    </li>
  );
}

/** The question box, or why this person can't ask. */
function Composer({
  assistant,
  readOnly,
  asking,
  commenting,
  onAsk,
  onOpenKeys,
}: {
  assistant: Assistant;
  readOnly: boolean;
  asking: Asking;
  commenting: boolean;
  onAsk: AssistantHandlers["onAsk"];
  onOpenKeys: AssistantHandlers["onOpenKeys"];
}) {
  const [text, setText] = useState("");
  /** A problem asking, with the service it was about: another service hides it. */
  const [failed, setFailed] = useState<{ text: string; provider: AiProvider } | null>(null);
  const problem = failed?.provider === assistant.provider ? failed.text : null;
  const setProblem = (text: string | null) => setFailed(text === null ? null : { text, provider: assistant.provider });
  const [sending, setSending] = useState(false);
  const touch = useMediaQuery(TOUCH);
  const { company, assistant: name } = AI_PROVIDER_INFO[assistant.provider];

  const why = readOnly
    ? null
    : !asking.available
      ? "This server doesn't keep API keys, so nobody can ask."
      : !asking.signedIn
        ? `Sign in with Google or GitHub to ask ${name} with your own ${company} API key.`
        : asking.keys !== null && !hasKey(asking.keys, assistant.provider)
          ? "no-key"
          : null;
  if (readOnly) return null;
  if (why === "no-key") {
    return (
      <div className="shrink-0 border-t border-line px-3 py-2 text-xs text-muted">
        To ask {name}, add your {company} API key.{" "}
        <button type="button" className="cursor-pointer font-medium text-accent hover:underline" onClick={() => onOpenKeys(assistant.provider)}>
          Add a key
        </button>
      </div>
    );
  }
  if (why) return <p className="shrink-0 border-t border-line px-3 py-2 text-xs text-muted">{why}</p>;

  const busy = sending || assistant.pending !== null;
  const send = () => {
    const question = text.trim();
    if (!question || busy) return;
    const sent = onAsk(assistant.id, question);
    if (!sent) return setProblem("Not connected. Try again in a moment.");
    setSending(true);
    setProblem(null);
    sent.then(
      () => setText(""),
      (err: unknown) => setProblem(err instanceof Error ? err.message : "Couldn't ask."),
    );
    void sent.finally(() => setSending(false));
  };

  return (
    <form
      className="flex shrink-0 flex-col gap-1 border-t border-line p-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="flex items-end gap-2">
        <textarea
          className={`max-h-32 min-h-9 flex-1 resize-none rounded-md border border-line bg-bg px-2 py-1.5 text-sm focus:outline-2 focus:-outline-offset-1 focus:outline-accent ${commenting ? "pointer-events-none" : ""}`}
          rows={1}
          value={text}
          maxLength={LIMITS.assistantQuestionMax}
          placeholder={`Ask ${name}…`}
          aria-label={`Ask ${name} about this canvas`}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            // Enter asks, Shift+Enter adds a line; on touch screens Enter adds a line and the button asks.
            if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button
          type="submit"
          className="h-9 shrink-0 cursor-pointer rounded-md bg-accent px-3 text-sm text-white disabled:cursor-not-allowed disabled:opacity-50"
          disabled={busy || !text.trim()}
        >
          Ask
        </button>
      </div>
      {/* Reserved line, so a problem appearing doesn't move the conversation. */}
      <p role="alert" className="min-h-4 px-0.5 text-xs text-danger">
        {problem}
      </p>
    </form>
  );
}
