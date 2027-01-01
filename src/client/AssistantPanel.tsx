import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { AI_PROVIDER_INFO, AI_PROVIDERS, type AiProvider, type KeyedAi } from "../shared/ai.js";
import { type Assistant, type AssistantMessage, LIMITS } from "../shared/protocol.js";
import { Avatar } from "./avatar.js";
import { CloseButton } from "./CloseButton.js";
import { SparkIcon } from "./SparkIcon.js";
import { TOUCH, useMediaQuery } from "./media.js";
import { clock } from "./time.js";
import { Tooltip } from "./Tooltip.js";

/** What decides whether this person can ask. */
export interface Asking {
  /** The server keeps API keys (KEYS_SECRET). */
  available: boolean;
  /** The server has an Ollama, for everyone who can ask it: no key needed. */
  ollama: boolean;
  signedIn: boolean;
  /** Who they can ask: those they have a key for, and Ollama; null until known. */
  providers: readonly AiProvider[] | null;
  /** They have a key for Tripo, so the services they ask with a key can make 3D models. */
  makesModels: boolean;
}

interface Props {
  open: boolean;
  /** The canvas's conversations, oldest first: none until someone first asks; several only on canvases from when assistants were items. */
  assistants: readonly Assistant[];
  /** Locked by someone else, or not connected: read only. */
  readOnly: boolean;
  asking: Asking;
  /** Changes the service of a conversation. */
  onProvider: (id: string, provider: AiProvider) => void;
  /**
   * Asks in a conversation, or (id null) starts the canvas's first one with `provider`. Resolves with
   * the conversation's id once the server has taken the question; null if not connected.
   */
  onAsk: (id: string | null, provider: AiProvider, question: string) => Promise<string> | null;
  onClear: (id: string) => void;
  /** Opens the API keys dialog, on a provider. */
  onOpenKeys: (provider: KeyedAi) => void;
  onClose: () => void;
}

/** The conversation shown until another is chosen: the oldest with something in it, or else the oldest. */
export const mainConversation = (assistants: readonly Assistant[]): Assistant | null =>
  assistants.find((a) => a.messages.length > 0 || a.pending) ?? assistants[0] ?? null;

/** Names a conversation in the list of several: its first question, or its service. */
const conversationName = (a: Assistant) => {
  const first = a.messages.find((m) => m.role === "question")?.text.replace(/\s+/g, " ");
  const { assistant: name } = AI_PROVIDER_INFO[a.provider];
  return first ? `${name}: ${first.length > 40 ? `${first.slice(0, 39)}…` : first}` : name;
};

/**
 * The canvas's AI assistant: a panel of the app's own, over the canvas at its bottom right, which
 * stays put as the canvas pans and zooms. Each person opens and closes their own; the conversation is
 * the canvas's, shared by everyone on it. Always mounted, so a question half written survives closing it.
 */
export const AssistantPanel = memo(function AssistantPanel({ open, assistants, readOnly, asking, onProvider, onAsk, onClear, onOpenKeys, onClose }: Props) {
  const [text, setText] = useState("");
  /** The conversation chosen, asked in or cleared: kept, so other people's changes to another don't switch it. */
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** The service to start the canvas's first conversation with; until chosen, the first one this person can ask. */
  const [startWith, setStartWith] = useState<AiProvider | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const current = assistants.find((a) => a.id === chosenId) ?? mainConversation(assistants);
  const provider = current?.provider ?? startWith ?? asking.providers?.[0] ?? (asking.ollama && !asking.available ? "ollama" : "anthropic");
  // Those that could answer here. The conversation's own stays listed whatever the server has now.
  const offered = AI_PROVIDERS.filter((p) => p === provider || (p === "ollama" ? asking.ollama : asking.available || !asking.ollama));
  const name = AI_PROVIDER_INFO[provider].assistant;
  const listed = assistants.filter((a) => a.id === current?.id || a.messages.length > 0 || a.pending);
  if (!open) return null;

  const pickProvider = (next: AiProvider) => (current ? onProvider(current.id, next) : setStartWith(next));
  const ask = (question: string) => {
    const sent = onAsk(current?.id ?? null, provider, question);
    return sent && sent.then(setChosenId);
  };
  const clear = (id: string) => {
    if (!confirmClear) return setConfirmClear(true);
    setConfirmClear(false);
    setChosenId(id);
    onClear(id);
  };

  return (
    <section
      id="assistant-panel"
      aria-label="AI assistant"
      // Under the rolled-up comments when those are over the canvas's top right; most of the width on phones, above the canvas's controls.
      className="absolute right-3 bottom-3 z-20 flex h-[min(35rem,calc(100%-5.5rem))] w-[380px] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-line bg-card text-fg shadow-lg short:h-[calc(100%-1.5rem)]"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onClose();
      }}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-3 text-xs">
        <SparkIcon className="size-4 shrink-0 text-accent" />
        <h2 className="sr-only">AI assistant</h2>
        <Tooltip
          side="bottom"
          label="AI service"
          detail={
            !asking.ollama
              ? "Who answers. Each person asks with their own key for it"
              : asking.available
                ? "Who answers. Each person asks with their own key; Ollama needs none"
                : "Who answers: a model this server runs"
          }
        >
          <select
            className="min-w-0 cursor-pointer rounded-md border border-transparent bg-transparent py-1 pr-1 text-sm font-medium hover:border-line disabled:cursor-default disabled:hover:border-transparent"
            value={provider}
            disabled={readOnly}
            onChange={(e) => pickProvider(e.target.value as AiProvider)}
            aria-label="AI service"
          >
            {offered.map((p) => (
              <option key={p} value={p}>
                {AI_PROVIDER_INFO[p].assistant === AI_PROVIDER_INFO[p].company
                  ? AI_PROVIDER_INFO[p].assistant
                  : `${AI_PROVIDER_INFO[p].assistant} (${AI_PROVIDER_INFO[p].company})`}
              </option>
            ))}
          </select>
        </Tooltip>
        <span className="flex-1" />
        {current && current.messages.length > 0 && !readOnly && (
          // Two steps: clearing can't be undone. Fixed width, so the bar doesn't shift.
          <Tooltip side="bottom" label="Clear conversation" detail="For everyone. Can't be undone">
            <button
              type="button"
              className={`h-7 w-[5.5rem] shrink-0 cursor-pointer rounded-md px-1.5 text-right text-xs hover:bg-bg ${confirmClear ? "text-danger" : "text-muted hover:text-fg"}`}
              onClick={() => clear(current.id)}
              onBlur={() => setConfirmClear(false)}
              aria-label={confirmClear ? "Confirm clearing the conversation" : "Clear the conversation"}
            >
              {confirmClear ? "Really clear?" : "Clear"}
            </button>
          </Tooltip>
        )}
        <CloseButton label="Close the AI assistant" onClick={onClose} />
      </div>
      {listed.length > 1 && (
        <div className="shrink-0 border-b border-line px-3 py-1.5">
          <select
            className="w-full cursor-pointer truncate rounded-md border border-line bg-bg px-2 py-1 text-xs"
            value={current?.id}
            onChange={(e) => setChosenId(e.target.value)}
            aria-label="Conversation"
          >
            {listed.map((a) => (
              <option key={a.id} value={a.id}>
                {conversationName(a)}
              </option>
            ))}
          </select>
        </div>
      )}
      <Conversation
        key={current?.id ?? "new"}
        messages={current?.messages ?? NO_MESSAGES}
        pending={current?.pending ?? null}
        name={name}
        makesModels={asking.makesModels && provider !== "ollama"}
      />
      <Composer
        provider={provider}
        pending={!!current?.pending}
        text={text}
        onText={setText}
        readOnly={readOnly}
        asking={asking}
        onAsk={ask}
        onOpenKeys={onOpenKeys}
      />
    </section>
  );
});

const NO_MESSAGES: AssistantMessage[] = [];

/** The conversation, newest at the bottom, kept scrolled to the bottom while you're there. */
function Conversation({
  messages,
  pending: waiting,
  name,
  makesModels,
}: {
  messages: readonly AssistantMessage[];
  pending: Assistant["pending"];
  name: string;
  makesModels: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const last = messages.at(-1)?.id;
  const pending = waiting !== null;
  // New messages scroll into view, unless the reader has scrolled up to read something earlier.
  const follow = useEffectEvent((_last: string | undefined, _pending: boolean) => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  });
  useLayoutEffect(() => follow(last, pending), [last, pending]);

  return (
    <div
      ref={box}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2 text-sm select-text"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
      }}
      aria-live="polite"
    >
      {messages.length === 0 && !pending ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center text-muted">
          <p className="font-medium text-fg">Ask {name} about this canvas</p>
          <p className="text-xs">
            Such as “What did we decide?”, “Summarise the notes” or{" "}
            {makesModels ? "“Make a 3D model of an elephant-shaped teapot”" : "“Which questions are still open?”"}.
          </p>
          <p className="text-xs">Everyone here sees the conversation.</p>
        </div>
      ) : (
        <ol className="flex flex-col gap-3">
          {messages.map((m) => (
            <Message key={m.id} message={m} />
          ))}
          {waiting && (
            <li className="flex items-center gap-2 text-xs text-muted">
              <span className="inline-flex gap-0.5" aria-hidden="true">
                <span className="size-1.5 animate-pulse rounded-full bg-accent" />
                <span className="size-1.5 animate-pulse rounded-full bg-accent [animation-delay:150ms]" />
                <span className="size-1.5 animate-pulse rounded-full bg-accent [animation-delay:300ms]" />
              </span>
              {name} is answering {waiting.by}…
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
          <Tooltip label="Model" detail={m.provider === "ollama" ? `${m.model}, on this server's Ollama` : `${m.model}, with ${m.author}'s key`}>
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
  provider,
  pending,
  text,
  onText,
  readOnly,
  asking,
  onAsk,
  onOpenKeys,
}: {
  provider: AiProvider;
  /** A question is being answered: one at a time. */
  pending: boolean;
  text: string;
  onText: (text: string) => void;
  readOnly: boolean;
  asking: Asking;
  onAsk: (question: string) => Promise<unknown> | null;
  onOpenKeys: Props["onOpenKeys"];
}) {
  /** A problem asking, with the service it was about: another service hides it. */
  const [failed, setFailed] = useState<{ text: string; provider: AiProvider } | null>(null);
  const problem = failed?.provider === provider ? failed.text : null;
  const setProblem = (text: string | null) => setFailed(text === null ? null : { text, provider });
  const [sending, setSending] = useState(false);
  const touch = useMediaQuery(TOUCH);
  const box = useRef<HTMLTextAreaElement>(null);
  const { company, assistant: name } = AI_PROVIDER_INFO[provider];
  // Opening the panel is to ask something: straight into the box, but not where that brings up a keyboard.
  const focusBox = useEffectEvent(() => {
    if (!touch) box.current?.focus({ preventScroll: true });
  });
  useEffect(() => focusBox(), []);

  const why = readOnly
    ? null
    : provider === "ollama"
      ? !asking.ollama
        ? "This server has no Ollama set up. Choose another service above to ask."
        : asking.providers !== null && !asking.providers.includes("ollama")
          ? "Sign in with Google or GitHub to ask Ollama."
          : null
      : !asking.available
        ? `This server doesn't keep API keys, so nobody can ask ${name}.`
        : !asking.signedIn
          ? `Sign in with Google or GitHub to ask ${name} with your own ${company} API key.`
          : asking.providers !== null && !asking.providers.includes(provider)
            ? "no-key"
            : null;
  if (readOnly) return null;
  if (why === "no-key" && provider !== "ollama") {
    return (
      <div className="shrink-0 border-t border-line px-3 py-2 text-xs text-muted">
        To ask {name}, add your {company} API key.{" "}
        <button type="button" className="cursor-pointer font-medium text-accent hover:underline" onClick={() => onOpenKeys(provider)}>
          Add a key
        </button>
      </div>
    );
  }
  if (why) return <p className="shrink-0 border-t border-line px-3 py-2 text-xs text-muted">{why}</p>;

  const busy = sending || pending;
  const send = () => {
    const question = text.trim();
    if (!question || busy) return;
    const sent = onAsk(question);
    if (!sent) return setProblem("Not connected. Try again in a moment.");
    setSending(true);
    setProblem(null);
    sent.then(
      () => onText(""),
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
          ref={box}
          className="field-sizing-content max-h-32 min-h-9 flex-1 resize-none rounded-md border border-line bg-bg px-2 py-1.5 text-sm focus:outline-2 focus:-outline-offset-1 focus:outline-accent"
          rows={1}
          value={text}
          maxLength={LIMITS.assistantQuestionMax}
          placeholder={`Ask ${name}…`}
          aria-label={`Ask ${name} about this canvas`}
          onChange={(e) => {
            onText(e.target.value);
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
