import { useEffect, useId, useRef, useState } from "react";
import { AI_PROVIDER_INFO, AI_PROVIDERS, type AiProvider, type ApiKeyInfo } from "../shared/ai.js";
import { refreshApiKeys, useApiKeys } from "./useApiKeys.js";
import { CloseButton } from "./CloseButton.js";
import { useConfig } from "./config.js";
import { Tooltip } from "./Tooltip.js";
import { dateTime, timeAgo } from "./time.js";
import { btn, btnLink, btnLinkDanger, field, hint } from "./ui.js";

/**
 * **API keys** in the dashboard's top bar, for a signed-in person, when the server can keep keys
 * (`KEYS_SECRET`): their own keys for Anthropic, OpenAI and Google Gemini, which the AI assistant on
 * a canvas answers their questions with (PUT/DELETE /api/keys, src/server/apiKeys.ts).
 */
export function ApiKeysButton() {
  const { apiKeys } = useConfig();
  const [open, setOpen] = useState(false);
  if (!apiKeys) return null;
  return (
    <>
      <Tooltip side="bottom" label="API keys" detail="Your own keys for Claude, ChatGPT and Gemini, for the AI assistant on a canvas">
        <button className={btnLink} onClick={() => setOpen(true)}>
          API keys
        </button>
      </Tooltip>
      <ApiKeysDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** The dialog, also opened from an AI assistant on a canvas; `provider` is the one to start on. */
export function ApiKeysDialog({ open, onClose, provider }: { open: boolean; onClose: () => void; provider?: AiProvider }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // showModal() focuses the first control; the key box asked for goes first (once the list has loaded, its row does it).
      el.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    } else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Only while open: a typed key is gone when the dialog closes. */}
      {open && <ApiKeys titleId={titleId} onClose={onClose} start={provider} />}
    </dialog>
  );
}

async function errorOf(res: Response): Promise<string> {
  try {
    return ((await res.json()) as { error?: string }).error ?? `The server said ${res.status}.`;
  } catch {
    return `The server said ${res.status}.`;
  }
}

function ApiKeys({ titleId, onClose, start }: { titleId: string; onClose: () => void; start?: AiProvider }) {
  const keys = useApiKeys(true);
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold">
          API keys
        </h2>
        <CloseButton label="Close API keys" onClick={onClose} className="-mr-2" />
      </div>
      <p className="text-muted">
        Add your own API key for an AI service, and the <strong className="font-medium text-fg">AI assistant</strong> on a canvas answers your questions with
        it. The service charges you for what you ask. Each question sends the canvas&apos;s comments, notes, checklists and diagrams to the service.
      </p>
      <p className={hint}>
        Keys are kept encrypted and are never shown again, only their last four characters. Use a personal key with a spending limit, not one shared with your
        team or used in production.
      </p>
      {keys === null ? (
        <p className={hint}>Loading…</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {AI_PROVIDERS.map((p) => (
            <ProviderRow key={p} provider={p} info={keys.find((k) => k.provider === p) ?? null} autoFocus={p === start} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ProviderRow({ provider, info, autoFocus }: { provider: AiProvider; info: ApiKeyInfo | null; autoFocus: boolean }) {
  const { company, assistant, keysUrl, placeholder } = AI_PROVIDER_INFO[provider];
  const id = useId();
  const [editing, setEditing] = useState(info === null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const showForm = editing || info === null;

  useEffect(() => {
    if (autoFocus && showForm) input.current?.focus({ preventScroll: true });
  }, [autoFocus, showForm]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/keys/${provider}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: value }),
      });
      if (!res.ok) return setProblem(await errorOf(res));
      setValue("");
      setEditing(false);
      await refreshApiKeys();
    } catch {
      setProblem("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setConfirming(false);
    setProblem(null);
    try {
      const res = await fetch(`/api/keys/${provider}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) setProblem(await errorOf(res));
      setEditing(true);
      await refreshApiKeys();
    } catch {
      setProblem("Couldn't reach the server. Check your connection and try again.");
    }
  };

  return (
    <li className="flex flex-col gap-2 px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">
            {company} <span className="font-normal text-muted">· {assistant}</span>
          </div>
          {info ? (
            <div className={hint}>
              Key <span className="font-mono">…{info.hint}</span> ·{" "}
              <Tooltip label="Added" detail={dateTime(info.addedAt)}>
                <span>added {timeAgo(info.addedAt)}</span>
              </Tooltip>
              {" · "}
              <Tooltip label="Last worked" detail={dateTime(info.checkedAt)}>
                <span>worked {timeAgo(info.checkedAt)}</span>
              </Tooltip>
            </div>
          ) : (
            <div className={hint}>No key</div>
          )}
        </div>
        {info && (
          <div className="flex shrink-0 items-center gap-3 text-[13px]">
            {!editing && (
              <button type="button" className={btnLink} onClick={() => setEditing(true)} aria-label={`Replace your ${company} key`}>
                Replace
              </button>
            )}
            {/* Two steps, and a fixed width, so the row doesn't shift. */}
            <button
              type="button"
              className={`${btnLinkDanger} w-24 text-right`}
              onClick={() => (confirming ? void remove() : setConfirming(true))}
              onBlur={() => setConfirming(false)}
              aria-label={confirming ? `Confirm removing your ${company} key` : `Remove your ${company} key`}
            >
              {confirming ? "Really remove?" : "Remove"}
            </button>
          </div>
        )}
      </div>
      {showForm && (
        <form onSubmit={save} className="flex flex-col gap-1.5">
          <label htmlFor={id} className="sr-only">
            Your {company} API key
          </label>
          <div className="flex gap-2">
            <input
              ref={input}
              id={id}
              data-autofocus={autoFocus || undefined}
              type="password"
              className={`${field} font-mono`}
              placeholder={placeholder}
              value={value}
              autoComplete="off"
              spellCheck={false}
              maxLength={300}
              onChange={(e) => setValue(e.target.value)}
            />
            <button type="submit" className={`${btn} shrink-0`} disabled={busy || !value.trim()}>
              {busy ? "Checking…" : info ? "Replace key" : "Add key"}
            </button>
            {info && (
              <button type="button" className={`${btnLink} shrink-0 text-[13px]`} onClick={() => (setEditing(false), setValue(""), setProblem(null))}>
                Keep the old one
              </button>
            )}
          </div>
          <p className={hint}>
            <a href={keysUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-accent">
              Make a key at {company}
            </a>
            . It&apos;s checked with {company} before it&apos;s kept.
          </p>
        </form>
      )}
      {/* Reserved line only when there's a form or a problem, so an error appearing doesn't move what's below it. */}
      {(showForm || problem) && (
        <p role="alert" className="-mt-1 min-h-4 text-xs text-danger">
          {problem}
        </p>
      )}
    </li>
  );
}
