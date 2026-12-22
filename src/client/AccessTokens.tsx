import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { AccessToken, TokenScope } from "../shared/protocol.js";
import { CloseButton } from "./CloseButton.js";
import { CopyField } from "./Share.js";
import { Tooltip } from "./Tooltip.js";
import { dateTime, timeAgo } from "./time.js";
import { btn, btnLink, btnLinkDanger, field, hint } from "./ui.js";

/**
 * **AI access** in the dashboard's top bar, for a signed-in person: the MCP endpoint's address, and
 * their personal access tokens (GET/POST/DELETE /api/tokens, src/server/tokens.ts), which let an AI
 * assistant comment, reply, resolve threads and add notes as them, and with **Can also edit**
 * change, move and delete what's on the canvas too. A new token is shown once.
 */
export function AiAccessButton({ author }: { author: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip side="bottom" label="AI access" detail="Connect an AI assistant, and manage its access tokens">
        <button className={btnLink} onClick={() => setOpen(true)}>
          AI access
        </button>
      </Tooltip>
      <AiAccessDialog open={open} author={author} onClose={() => setOpen(false)} />
    </>
  );
}

function AiAccessDialog({ open, author, onClose }: { open: boolean; author: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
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
      {/* Only while open: a token shown once is gone when the dialog closes. */}
      {open && <AiAccess titleId={titleId} author={author} onClose={onClose} />}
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

function AiAccess({ titleId, author, onClose }: { titleId: string; author: string; onClose: () => void }) {
  const endpoint = `${location.origin}/mcp`;
  const [tokens, setTokens] = useState<AccessToken[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  /** The token whose handle is being changed, and what's typed. */
  const [renaming, setRenaming] = useState<{ id: string; handle: string } | null>(null);
  const [scope, setScope] = useState<TokenScope>("comment");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ token: string; name: string; scope: TokenScope } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  /** The person's tokens from the server, or the problem getting them. */
  const fetchTokens = useCallback(
    (): Promise<{ tokens: AccessToken[] } | { problem: string }> =>
      fetch("/api/tokens").then(
        async (res) => (res.ok ? ((await res.json()) as { tokens: AccessToken[] }) : { problem: await errorOf(res) }),
        () => ({ problem: "Couldn't reach the server. Check your connection and try again." }),
      ),
    [],
  );
  const load = useCallback(async () => {
    const got = await fetchTokens();
    if ("tokens" in got) setTokens(got.tokens);
    else setProblem(got.problem);
  }, [fetchTokens]);
  useEffect(() => {
    let live = true;
    void fetchTokens().then((got) => {
      if (!live) return;
      if ("tokens" in got) setTokens(got.tokens);
      else setProblem(got.problem);
    });
    return () => {
      live = false;
    };
  }, [fetchTokens]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, scope, handle }),
      });
      if (!res.ok) return setProblem(await errorOf(res));
      const body = (await res.json()) as { token: string; info: AccessToken };
      setMade({ token: body.token, name: body.info.name, scope: body.info.scope });
      setName("");
      setHandle("");
      setScope("comment");
      await load();
    } catch {
      setProblem("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const saveHandle = async () => {
    if (!renaming) return;
    setProblem(null);
    try {
      const res = await fetch(`/api/tokens/${encodeURIComponent(renaming.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ handle: renaming.handle }),
      });
      if (!res.ok) return setProblem(await errorOf(res));
      setRenaming(null);
      await load();
    } catch {
      setProblem("Couldn't reach the server. Check your connection and try again.");
    }
  };

  const revoke = async (id: string) => {
    setConfirming(null);
    setProblem(null);
    try {
      const res = await fetch(`/api/tokens/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) setProblem(await errorOf(res));
      await load();
    } catch {
      setProblem("Couldn't reach the server. Check your connection and try again.");
    }
  };

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold">
          AI access
        </h2>
        <CloseButton label="Close AI access" onClick={onClose} className="-mr-2" />
      </div>
      <p className="text-muted">
        Connect an AI assistant, such as Claude, ChatGPT or Cursor, to read canvases and their comments. With an access token, it can also add comments, reply,
        resolve threads and add sticky notes, as <strong className="font-medium text-fg">{author}</strong>. A token that can also edit lets it change, move and
        delete what's on the canvas.
      </p>

      <CopyField
        label="Server address"
        value={endpoint}
        copyLabel="Copy address"
        note="Paste this where your assistant asks for an MCP server (HTTP). It can read without a token."
      />

      {made ? (
        <div className="flex flex-col gap-2 rounded-lg border border-accent/50 bg-accent/5 p-3">
          <CopyField
            label={`Your new token: ${made.name}`}
            value={made.token}
            copyLabel="Copy token"
            note={`Copy it now: you won't see it again. Anyone with it can ${made.scope === "edit" ? "comment and edit" : "comment"} as you, so keep it private, and don't paste it into chats or shared files.`}
          />
          <p className={hint}>In Claude Code, for example:</p>
          <pre className="overflow-x-auto rounded-md border border-line bg-bg p-2 font-mono text-xs whitespace-pre-wrap break-all">
            {`claude mcp add --transport http canvas-comments ${endpoint} --header "Authorization: Bearer ${made.token}"`}
          </pre>
        </div>
      ) : (
        <form onSubmit={create} className="flex flex-col gap-1.5">
          <label htmlFor={`${titleId}-name`} className="font-medium">
            New access token
          </label>
          <div className="flex gap-2">
            <input
              id={`${titleId}-name`}
              className={field}
              placeholder="Such as Claude Code"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" className={`${btn} shrink-0`} disabled={busy || !name.trim()}>
              Create token
            </button>
          </div>
          <label htmlFor={`${titleId}-handle`} className="mt-1 font-medium">
            Mention as <span className="font-normal text-muted">(optional)</span>
          </label>
          <div className="flex items-center gap-1">
            <span className="text-muted" aria-hidden="true">
              @
            </span>
            <input
              id={`${titleId}-handle`}
              className={`${field} max-w-48`}
              placeholder="Cursor"
              value={handle}
              maxLength={20}
              autoComplete="off"
              aria-describedby={`${titleId}-handle-hint`}
              onChange={(e) => setHandle(e.target.value)}
            />
          </div>
          <p id={`${titleId}-handle-hint`} className={hint}>
            One word. Write it after @ in a comment, and the assistant using this token can pick it up with get_mentions. Only your own comments reach it.
          </p>
          <fieldset className="mt-1 flex flex-col gap-1">
            <legend className="sr-only">What it can do</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name={`${titleId}-scope`} className="mt-1" checked={scope === "comment"} onChange={() => setScope("comment")} />
              <span>
                <span className="font-medium">Comment only</span>
                <span className={`${hint} block`}>Add comments and replies, resolve threads, and add sticky notes.</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name={`${titleId}-scope`} className="mt-1" checked={scope === "edit"} onChange={() => setScope("edit")} />
              <span>
                <span className="font-medium">Can also edit</span>
                <span className={`${hint} block`}>
                  Also add, change, move and delete notes, checklists, diagrams, shapes and 3D models, move, resize, layer and delete anything else, and undo
                  its last change.
                </span>
              </span>
            </label>
          </fieldset>
          <p className={hint}>Tokens last 90 days. You can have up to 10.</p>
        </form>
      )}

      {/* Reserved line, so an error appearing doesn't move the list. */}
      <p role="alert" className="-my-2 min-h-5 text-xs text-danger">
        {problem}
      </p>

      <section aria-labelledby={`${titleId}-list`} className="flex flex-col gap-2">
        <h3 id={`${titleId}-list`} className="font-medium">
          Your tokens
        </h3>
        {tokens === null ? (
          <p className={hint}>Loading…</p>
        ) : tokens.length === 0 ? (
          <p className={hint}>None yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {t.name} <span className="font-mono text-xs font-normal text-muted">…{t.hint}</span>
                  </div>
                  <div className={hint}>{t.scope === "edit" ? "Can comment and edit" : "Can comment"}</div>
                  {renaming?.id === t.id ? (
                    <form
                      className="mt-1 flex items-center gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveHandle();
                      }}
                    >
                      <span className="text-muted" aria-hidden="true">
                        @
                      </span>
                      <input
                        className={`${field} max-w-40 py-1 text-xs`}
                        aria-label={`Mention ${t.name} as`}
                        placeholder="None"
                        value={renaming.handle}
                        maxLength={20}
                        autoComplete="off"
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- it opens on purpose, from Change
                        autoFocus
                        onChange={(e) => setRenaming({ id: t.id, handle: e.target.value })}
                        onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setRenaming(null))}
                      />
                      <button type="submit" className={`${btnLink} text-xs`}>
                        Save
                      </button>
                    </form>
                  ) : (
                    <div className={hint}>
                      {t.handle ? <>Mention as @{t.handle}</> : "No handle"}
                      {" · "}
                      <button type="button" className={`${btnLink} text-xs`} onClick={() => setRenaming({ id: t.id, handle: t.handle ?? "" })}>
                        {t.handle ? "Change" : "Add one"}
                      </button>
                    </div>
                  )}
                  <div className={hint}>
                    <Tooltip label="Created" detail={dateTime(t.createdAt)}>
                      <span>Created {timeAgo(t.createdAt)}</span>
                    </Tooltip>
                    {" · "}
                    {t.lastUsedAt ? (
                      <Tooltip label="Last used" detail={dateTime(t.lastUsedAt)}>
                        <span>used {timeAgo(t.lastUsedAt)}</span>
                      </Tooltip>
                    ) : (
                      "never used"
                    )}
                    {" · "}
                    <Tooltip label="Expires" detail={dateTime(t.expiresAt)}>
                      <span>expires {timeAgo(t.expiresAt)}</span>
                    </Tooltip>
                  </div>
                </div>
                {/* Two steps: an assistant using it stops working at once. Fixed width, so the row doesn't shift. */}
                <button
                  type="button"
                  className={`${btnLinkDanger} w-24 shrink-0 text-right text-[13px]`}
                  onClick={() => (confirming === t.id ? void revoke(t.id) : setConfirming(t.id))}
                  onBlur={() => setConfirming((c) => (c === t.id ? null : c))}
                  aria-label={confirming === t.id ? `Confirm revoking ${t.name}` : `Revoke ${t.name}`}
                >
                  {confirming === t.id ? "Really revoke?" : "Revoke"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
