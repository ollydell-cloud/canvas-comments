import { useEffect, useId, useRef, useState } from "react";
import {
  AI_MODELS,
  type AiProvider,
  type ApiKeyInfo,
  KEY_PROVIDER_INFO,
  KEY_PROVIDERS,
  type KeyProvider,
  customModels,
  defaultModel,
  isAiProvider,
  modelPrice,
} from "../shared/ai.js";
import { refreshApiKeys, useApiKeys } from "./useApiKeys.js";
import { CloseButton } from "./CloseButton.js";
import { useConfig } from "./config.js";
import { Tooltip } from "./Tooltip.js";
import { dateTime, timeAgo } from "./time.js";
import { btn, btnLink, btnLinkDanger, field, hint } from "./ui.js";

/**
 * **API keys** in the dashboard's top bar, for a signed-in person, when the server can keep keys
 * (`KEYS_SECRET`): their own keys for Anthropic, OpenAI, Google Gemini and OpenRouter, which the AI
 * assistant on a canvas answers their questions with, and the model each key uses, and for Tripo,
 * which makes the new 3D models they ask the assistant for (PUT/PATCH/DELETE /api/keys,
 * src/server/apiKeys.ts).
 */
export function ApiKeysButton() {
  const { apiKeys } = useConfig();
  const [open, setOpen] = useState(false);
  if (!apiKeys) return null;
  return (
    <>
      <Tooltip
        side="bottom"
        label="API keys"
        detail="Your own keys for Claude, ChatGPT, Gemini and OpenRouter, and which model each uses, for the AI assistant on a canvas; and for Tripo, to have it make new 3D models"
      >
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
      <p className={hint}>
        Each key starts on its service&apos;s cheapest model. Choose a bigger one under <strong className="font-medium text-fg">Model</strong> for harder
        questions. Prices are the service&apos;s, in US dollars per million tokens sent and received.
      </p>
      <p className={hint}>
        A key for <strong className="font-medium text-fg">Tripo</strong> lets the assistant make new 3D models you describe, such as an elephant-shaped teapot.
        Tripo charges credits for each one, and gets only the description.
      </p>
      {keys === null ? (
        <p className={hint}>Loading…</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {KEY_PROVIDERS.map((p) => (
            <ProviderRow key={p} provider={p} info={keys.find((k) => k.provider === p) ?? null} autoFocus={p === start} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ProviderRow({ provider, info, autoFocus }: { provider: KeyProvider; info: ApiKeyInfo | null; autoFocus: boolean }) {
  const { company, assistant, keysUrl, placeholder } = KEY_PROVIDER_INFO[provider];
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
            {company}
            {assistant !== company && <span className="font-normal text-muted"> · {assistant}</span>}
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
      {info?.model && !editing && isAiProvider(provider) && <ModelChoice provider={provider} current={info.model} />}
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

/** The select's value for **Other model…**: a space, which no model id has. */
const OTHER = " other";

/** **Model** for a provider with a key: the listed models with their prices; OpenRouter also takes any id it serves. */
function ModelChoice({ provider, current }: { provider: AiProvider; current: string }) {
  const id = useId();
  const otherId = useId();
  const listed = AI_MODELS[provider];
  const known = listed.some((m) => m.id === current);
  const custom = customModels(provider);
  const [other, setOther] = useState(!known && custom);
  const [typed, setTyped] = useState(known ? "" : current);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const choose = async (model: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/keys/${provider}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: model === defaultModel(provider) ? null : model }),
      });
      if (!res.ok) return setProblem(await errorOf(res));
      await refreshApiKeys();
    } catch {
      setProblem("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="shrink-0 text-[13px] text-muted">
          Model
        </label>
        <select
          id={id}
          className={`${field} min-w-0 cursor-pointer py-1 text-[13px]`}
          value={other ? OTHER : current}
          disabled={busy}
          onChange={(e) => {
            if (e.target.value === OTHER) return (setOther(true), setProblem(null));
            setOther(false);
            void choose(e.target.value);
          }}
        >
          {/* A model set on the server (AI_MODEL_*) that isn't listed. */}
          {!known && !custom && <option value={current}>{current}</option>}
          {listed.map((m, i) => (
            <option key={m.id} value={m.id}>
              {m.name} · {modelPrice(m)}
              {i === 0 ? " · cheapest" : ""}
            </option>
          ))}
          {custom && <option value={OTHER}>Other model…</option>}
        </select>
      </div>
      {other && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim() && typed.trim() !== current) void choose(typed.trim());
          }}
        >
          <label htmlFor={otherId} className="sr-only">
            OpenRouter model id
          </label>
          <input
            id={otherId}
            className={`${field} font-mono text-[13px]`}
            placeholder="vendor/model"
            value={typed}
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button type="submit" className={`${btn} shrink-0`} disabled={busy || !typed.trim() || typed.trim() === current}>
            Use it
          </button>
        </form>
      )}
      {other && (
        <p className={hint}>
          Any model from{" "}
          <a href="https://openrouter.ai/models?supported_parameters=tools" target="_blank" rel="noopener noreferrer" className="underline hover:text-accent">
            OpenRouter&apos;s list
          </a>{" "}
          that can use tools, by its id.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
