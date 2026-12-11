import { useEffect, useId, useMemo, useState } from "react";
import { type Canvas, type CanvasSummary, type CanvasTemplate, LIMITS, thumbnailUrl } from "../shared/protocol.js";
import { Avatar, AvatarContext } from "./avatar.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { Link, canvasPath, navigate } from "./route.js";
import { timeAgo } from "./time.js";
import { btn, btnLink, btnLinkDanger, field, hint } from "./ui.js";
import { type ConnectionStatus, useRealtime } from "./useRealtime.js";

const STATUS_DOT = { open: "text-[#2f9e44]", connecting: "text-[#e8a317]", closed: "text-danger" } as const;
const MAX_AVATARS = 4;

const TEMPLATES: { value: CanvasTemplate; label: string; description: string }[] = [
  { value: "blank", label: "Blank", description: "Only the grid, for comments" },
  { value: "demo", label: "Demo items", description: "3D models, a sticky note, an image and a checklist" },
  { value: "shapes", label: "Shape study", description: "Six 3D shapes in different colours and finishes" },
  { value: "planets", label: "Solar system", description: "A glowing sun, Earth, Mars and a ringed Saturn, in 3D" },
  { value: "ceramics", label: "Ceramics range", description: "Three 3D vases, a brief and a sign-off checklist" },
];

/** "Live", "Connecting…" or "Offline", with a coloured dot. */
export function StatusLabel({ status }: { status: ConnectionStatus }) {
  return (
    <span role="status" aria-label="Connection" title={`Connection: ${status}`}>
      <span className={`mr-1 ${STATUS_DOT[status]}`} aria-hidden="true">●</span>
      {status === "open" ? "Live" : status === "connecting" ? "Connecting…" : "Offline"}
    </span>
  );
}

interface User {
  author: string;
  color: string;
  onChange: () => void;
}

/** The index page (`/`): every canvas, live, and a form to create one. */
export function CanvasIndex({ author, color, onChange }: User) {
  const rt = useRealtime(author, color, null);
  const avatars = useMemo(() => ({ ...rt.avatars, [author]: color }), [rt.avatars, author, color]);
  useEffect(() => {
    document.title = "Canvases · Canvas Comments";
  }, []);

  return (
    <AvatarContext value={avatars}>
      <div className="min-h-dvh">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5">
          <h1 className="m-0 text-lg font-bold">Canvas Comments</h1>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted">
            <StatusLabel status={rt.status} />
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <Avatar name={author} size="sm" />
              {author} · <button className={btnLink} onClick={onChange} aria-label={`Change username (you are ${author})`}>change</button>
            </span>
            <a className="text-muted hover:text-accent" href="/docs/user-guide/canvases" target="_blank" rel="noopener">
              Help<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        </header>

        <main className="mx-auto flex max-w-3xl flex-col gap-8 p-4 sm:p-6">
          <NewCanvas rt={rt} />
          <section aria-labelledby="canvases-heading" className="flex flex-col gap-3">
            <h2 id="canvases-heading" className="text-base font-semibold">
              Canvases{rt.canvases && <span className="ml-1.5 font-normal text-muted">{rt.canvases.length}</span>}
            </h2>
            {rt.canvases === null ? (
              <p className="text-muted">{rt.status === "closed" ? "Offline. Reconnecting…" : "Loading…"}</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {rt.canvases.map((c) => (
                  <li key={c.id}>
                    <CanvasEntry canvas={c} me={author} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </main>
      </div>
    </AvatarContext>
  );
}

function NewCanvas({ rt }: { rt: ReturnType<typeof useRealtime> }) {
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<CanvasTemplate>("blank");
  const [creating, setCreating] = useState(false);
  const nameId = useId();
  const trimmed = name.trim();

  const create = () => {
    if (!trimmed || creating) return;
    const created = rt.createCanvas(trimmed, template);
    if (!created) return; // not connected: the banner says so, and the name is kept
    setCreating(true);
    rt.clearError();
    // Open it once the server has saved it. A refusal is shown in the banner.
    created.then(
      (canvas) => navigate(canvasPath(canvas.id)),
      () => setCreating(false),
    );
  };

  return (
    <section aria-labelledby="new-canvas-heading">
      <h2 id="new-canvas-heading" className="mb-3 text-base font-semibold">
        New canvas
      </h2>
      <form
        className="flex flex-col gap-3 rounded-[10px] border border-line bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId}>Name</label>
          <input
            id={nameId}
            className={field}
            required
            autoComplete="off"
            maxLength={LIMITS.canvasNameMax}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Launch review"
          />
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5">Start with</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map((t) => (
              <label
                key={t.value}
                className="flex cursor-pointer items-start gap-2 rounded-md border border-line p-2.5 has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-accent"
              >
                <input type="radio" name="template" value={t.value} checked={template === t.value} onChange={() => setTemplate(t.value)} className="mt-1" />
                <span>
                  <span className="block font-medium">{t.label}</span>
                  <span className={hint}>{t.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex items-center gap-3">
          <button type="submit" className={btn} disabled={!trimmed || creating || rt.status !== "open"}>
            {creating ? "Creating…" : "Create canvas"}
          </button>
          {/* Reserved line, so an error doesn't push the list down. */}
          <p role="alert" className="min-h-5 text-[13px] text-danger">
            {rt.error}
          </p>
        </div>
      </form>
    </section>
  );
}

function CanvasEntry({ canvas, me }: { canvas: CanvasSummary; me: string }) {
  const { online } = canvas;
  const template = TEMPLATES.find((t) => t.value === canvas.template)!;
  const who = online.map((name) => (name === me ? `${name} (you)` : name)).join(", ");
  return (
    <Link
      href={canvasPath(canvas.id)}
      className="flex items-center gap-4 rounded-[10px] border border-line bg-card p-3 text-fg no-underline hover:border-accent focus-visible:outline-2 focus-visible:outline-accent sm:p-4"
    >
      <Thumbnail canvas={canvas} />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate font-semibold">{canvas.name}</span>
        <span className="shrink-0 text-xs text-muted">
          {canvas.locked && <span title={`Read-only: only ${canvas.createdBy} can change it`}>Locked · </span>}
          {template.label}
        </span>
      </span>
      <span className="text-[13px] text-muted">
        {canvas.open} open · {canvas.threads} {canvas.threads === 1 ? "thread" : "threads"} · active {timeAgo(canvas.updatedAt)}
      </span>
      {/* One line, always: people arriving and leaving don't change the entry's height. */}
      <span className="flex h-6 min-w-0 items-center gap-1.5 text-[13px] text-muted">
        {online.length === 0 ? (
          "No one here now"
        ) : (
          <>
            <span className="flex shrink-0 -space-x-1" aria-hidden="true">
              {online.slice(0, MAX_AVATARS).map((name) => (
                <Avatar key={name} name={name} size="sm" className="ring-2 ring-card" />
              ))}
            </span>
            {online.length > MAX_AVATARS && <span aria-hidden="true">+{online.length - MAX_AVATARS}</span>}
            <span className="truncate" title={who}>
              <span className="sr-only">Here now: </span>
              {who}
            </span>
          </>
        )}
      </span>
      </span>
    </Link>
  );
}

/**
 * A picture of the canvas's items, without comments. A fixed size, so the picture arriving
 * doesn't move anything; until then, and for blank canvases, the canvas's dotted grid.
 */
function Thumbnail({ canvas }: { canvas: CanvasSummary }) {
  return (
    <span
      aria-hidden="true"
      className="grid h-[60px] w-[112px] shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-bg bg-[radial-gradient(circle_at_1px_1px,color-mix(in_srgb,var(--muted)_45%,transparent)_0.8px,transparent_0)] bg-size-[8px_8px] sm:h-[80px] sm:w-[160px]"
    >
      {canvas.thumbnail ? (
        <img src={thumbnailUrl(canvas.id, canvas.thumbnail)} alt="" loading="lazy" className="size-full object-contain" />
      ) : (
        canvas.template === "demo" && <span className="text-[11px] text-muted">No preview yet</span>
      )}
    </span>
  );
}

interface CanvasNameProps {
  canvas: Canvas | null;
  me: string;
  /** Not connected: the controls are shown but disabled. */
  disabled: boolean;
  threadCount: number;
  onRename: (canvasId: string, name: string) => boolean;
  onLock: (canvasId: string, locked: boolean) => boolean;
  onDelete: (canvasId: string) => void;
}

/**
 * The canvas's name in the board's header, and what can be done to it: rename (anyone, unless
 * it's locked), and lock or delete (its owner). On a locked canvas, others see "Locked".
 */
export function CanvasName({ canvas, me, disabled, threadCount, onRename, onLock, onDelete }: CanvasNameProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const owner = canvas !== null && canvas.createdBy === me;
  const readOnly = canvas !== null && canvas.locked && !owner;

  if (canvas && editing !== null && !readOnly) {
    const save = () => {
      const name = editing.trim();
      if (name && name !== canvas.name && !onRename(canvas.id, name)) return; // not sent: keep the box
      setEditing(null);
    };
    return (
      <form
        className="min-w-0"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          aria-label="Canvas name"
          autoFocus
          maxLength={LIMITS.canvasNameMax}
          value={editing}
          onChange={(e) => setEditing(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setEditing(null);
            }
          }}
          className="w-64 max-w-full rounded-md border border-line bg-card px-1.5 text-lg leading-7 font-bold focus:outline-2 focus:-outline-offset-1 focus:outline-accent"
        />
      </form>
    );
  }

  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <h1 className="m-0 truncate text-lg leading-7 font-bold" title={canvas?.name}>
        {canvas?.name ?? "…"}
      </h1>
      {canvas?.locked && (
        <span
          className="shrink-0 rounded-full border border-line px-2 text-xs text-muted"
          title={owner ? "Only you can change this canvas" : `Read-only: only ${canvas.createdBy} can change this canvas`}
        >
          Locked<span className="sr-only">{owner ? ": only you can change this canvas" : `: read-only, only ${canvas.createdBy} can change it`}</span>
        </span>
      )}
      {canvas && !readOnly && (
        <button className={`${btnLink} shrink-0 text-[13px]`} disabled={disabled} onClick={() => setEditing(canvas.name)} aria-label={`Rename canvas ${canvas.name}`}>
          rename
        </button>
      )}
      {canvas && owner && (
        <>
          <button
            className={`${btnLink} shrink-0 text-[13px]`}
            disabled={disabled}
            onClick={() => onLock(canvas.id, !canvas.locked)}
            title={canvas.locked ? "Let everyone comment again" : "Make the canvas read-only for everyone but you"}
          >
            {canvas.locked ? "unlock" : "lock"}
          </button>
          <button className={`${btnLinkDanger} shrink-0 text-[13px]`} disabled={disabled} onClick={() => setConfirming(true)} aria-haspopup="dialog">
            delete
          </button>
          <ConfirmDialog
            open={confirming}
            title={`Delete “${canvas.name}”?`}
            confirmLabel="Delete canvas"
            onConfirm={() => {
              setConfirming(false);
              onDelete(canvas.id);
            }}
            onCancel={() => setConfirming(false)}
          >
            {threadCount === 0
              ? "The canvas will be deleted for everyone. This can't be undone."
              : `The canvas and its ${threadCount} ${threadCount === 1 ? "thread" : "threads"} will be deleted for everyone. This can't be undone.`}
          </ConfirmDialog>
        </>
      )}
    </span>
  );
}

const MISSING = {
  canvas: ["Canvas not found", "This canvas doesn't exist. Check the link, or choose one from the list."],
  page: ["Page not found", "There's nothing at this address."],
  deleted: ["Canvas deleted", "This canvas was deleted, with its comments."],
} as const;

/** A canvas or page that doesn't exist (or was just deleted, by `by`), with the way back. */
export function NotFound({ what, by }: { what: keyof typeof MISSING; by?: string }) {
  const [title, text] = MISSING[what];
  useEffect(() => {
    document.title = "Not found · Canvas Comments";
  }, []);
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-muted">{by ? `${by} deleted this canvas, with its comments.` : text}</p>
        <Link href="/" className={btn}>
          See all canvases
        </Link>
      </div>
    </main>
  );
}
