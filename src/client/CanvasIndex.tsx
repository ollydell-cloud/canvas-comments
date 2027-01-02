import { type ReactNode, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ThemeButton, useThemeChoice } from "./theme.js";
import { type Canvas, type CanvasOptions, type CanvasSummary, type CanvasTemplate, LIMITS, thumbnailUrl } from "../shared/protocol.js";
import { AccountsContext, Avatar, AvatarContext } from "./avatar.js";
import { AiAccessButton } from "./AccessTokens.js";
import { ApiKeysButton } from "./ApiKeys.js";
import { PROVIDER_LABELS, signOut } from "./auth.js";
import { PersonButton, PersonContext, PersonPanel } from "./PersonPanel.js";
import { useRelease } from "./appVersion.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { OWNERS, type Owner, SORTS, type Sort, arrange, keepOrder, sameOrder } from "./dashboard.js";
import { DASHBOARD, Link, WIDGETS, canvasPath, navigate } from "./route.js";
import { WidgetCard } from "./WidgetCard.js";
import { timeAgo } from "./time.js";
import { btn, btnLink, btnSecondary, field, hint } from "./ui.js";
import { Tooltip } from "./Tooltip.js";
import { ConnectionBanner } from "./ConnectionBanner.js";
import { useFeeds } from "./config.js";
import { type ConnectionStatus, useRealtime } from "./useRealtime.js";
import { CloseButton } from "./CloseButton.js";
import { ShareDialog, shareCanvas } from "./Share.js";
import { newLabel, titleWith, useNewsByCanvas } from "./useNews.js";
import { CanvasOptionsDialog } from "./CanvasOptions.js";
import { OpenFileButton, useCanvasDownload } from "./CanvasFiles.js";

const STATUS_DOT = { open: "text-[#2f9e44]", connecting: "text-[#e8a317]", closed: "text-danger", offline: "text-danger" } as const;
const STATUS_TEXT = { open: "Live", connecting: "Connecting…", closed: "Reconnecting…", offline: "Offline" } as const;
const STATUS_DETAIL = {
  open: "Connected: changes are shared as they happen",
  connecting: "Connecting to the server",
  closed: "Lost the server: trying again",
  offline: "This device is offline: it reconnects when the network is back",
} as const;
const MAX_AVATARS = 4;
const PREFS_KEY = "canvas-comments:dashboard";

/**
 * The canvas types. `preview` is a picture of the type's items, from public/templates/, made by
 * `npm run template-previews`: run it after changing TEMPLATE_ITEMS.
 */
const TEMPLATES: { value: CanvasTemplate; label: string; description: string; preview: string | null }[] = [
  { value: "blank", label: "Blank", description: "Only the grid, for comments", preview: null },
  { value: "demo", label: "Demo items", description: "3D models, a sticky note, an image and a checklist", preview: "/templates/demo.webp" },
  { value: "shapes", label: "Shape study", description: "Six 3D shapes in different colours and finishes", preview: "/templates/shapes.webp" },
  { value: "planets", label: "Solar system", description: "A glowing sun, Earth, Mars and a ringed Saturn, in 3D", preview: "/templates/planets.webp" },
  { value: "ceramics", label: "Ceramics range", description: "Three 3D vases, a brief and a sign-off checklist", preview: "/templates/ceramics.webp" },
  {
    value: "workshop",
    label: "Ideas workshop",
    description: "A large wall: over 300 sticky notes in eight themes, with checklists and 3D prototypes",
    preview: "/templates/workshop.webp",
  },
];
const templateOf = (value: CanvasTemplate) => TEMPLATES.find((t) => t.value === value)!;

/** The box round thumbnails and previews: plain, without the canvas's grid. */
const PICTURE_BOX = "overflow-hidden rounded-md border border-line bg-bg";
/** In place of a picture, where a blank canvas is chosen. */
const PLUS = <span className="text-3xl font-light text-muted">+</span>;

/** "Live", "Connecting…", "Reconnecting…" or "Offline", with a coloured dot. */
export function StatusLabel({ status, short = false }: { status: ConnectionStatus; /** Only the dot while all's well. */ short?: boolean }) {
  return (
    <Tooltip side="bottom" label={`Connection: ${STATUS_TEXT[status]}`} detail={STATUS_DETAIL[status]}>
      <span role="status" aria-label="Connection">
        <span className={`mr-1 ${STATUS_DOT[status]}`} aria-hidden="true">
          ●
        </span>
        <span className={short && status === "open" ? "sr-only" : ""}>{STATUS_TEXT[status]}</span>
      </span>
    </Tooltip>
  );
}

export interface User {
  author: string;
  color: string;
  onChange: () => void;
  /** Signed in with Google or GitHub: the name is the account's, so **sign out** instead of **change**. */
  signedIn: boolean;
}

type ViewMode = "grid" | "list";
interface Prefs {
  view: ViewMode;
  sort: Sort;
}

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return { view: saved.view === "grid" ? "grid" : "list", sort: saved.sort && saved.sort in SORTS ? saved.sort : "active" };
  } catch {
    return { view: "list", sort: "active" };
  }
}

/**
 * The dashboard (`/dashboard`): the canvas types to start from, and every canvas, live, as a
 * list or a grid, filtered by owner and sorted.
 */
export function CanvasIndex({ author, color, onChange, signedIn }: User) {
  const rt = useRealtime(author, color, null);
  const avatars = useMemo(() => ({ ...rt.avatars, [author]: color }), [rt.avatars, author, color]);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [owner, setOwner] = useState<Owner>("anyone");
  /** The create form is open. */
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Whose panel is open (PersonPanel): their activity on every canvas. */
  const [person, setPerson] = useState<string | null>(null);
  useNewsByCanvas(author, signedIn, rt.status === "open", rt.notify);
  const newAnywhere = Object.values(rt.news).reduce((n, count) => n + count, 0);
  useEffect(() => {
    document.title = titleWith(newAnywhere, "Dashboard · Canvas Comments");
  }, [newAnywhere]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const updatePrefs = (change: Partial<Prefs>) => {
    const next = { ...prefs, ...change };
    setPrefs(next);
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  };

  // The order on screen: sorted when the page loads or the sort or filter changes, then kept
  // while canvases come, go and get busier (see keepOrder), so rows don't move under the pointer.
  const byId = useMemo(() => new Map((rt.canvases ?? []).map((c) => [c.id, c])), [rt.canvases]);
  const arranged = useMemo(() => arrange(rt.canvases ?? [], author, owner, prefs.sort), [rt.canvases, author, owner, prefs.sort]);
  const orderKey = `${owner}:${prefs.sort}`;
  const [order, setOrder] = useState({ key: orderKey, ids: arranged });
  let ids = order.ids;
  if (order.key !== orderKey) {
    ids = arranged;
    setOrder({ key: orderKey, ids });
  } else {
    const kept = keepOrder(order.ids, arranged);
    if (!sameOrder(kept, order.ids)) {
      ids = kept;
      setOrder({ key: orderKey, ids });
    }
  }
  const shown = ids.map((id) => byId.get(id)).filter((c) => c !== undefined);

  const copyLink = (canvas: MenuCanvas) => {
    navigator.clipboard.writeText(new URL(canvasPath(canvas.id), location.origin).href).then(
      () => setNotice(`Link to “${canvas.name}” copied`),
      () => setNotice("Couldn't copy the link"),
    );
  };
  const actions: EntryActions = {
    me: author,
    disabled: rt.status !== "open",
    onRename: rt.renameCanvas,
    onLock: rt.lockCanvas,
    onDelete: rt.deleteCanvas,
    onCopy: (id) => openCopy(rt.copyCanvas(id)),
    onCopyLink: copyLink,
  };

  return (
    <AvatarContext value={avatars}>
      <AccountsContext value={rt.accounts}>
        <PersonContext value={setPerson}>
          <div className="min-h-dvh">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5">
              <h1 className="m-0 text-lg font-bold">Canvas Comments</h1>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted">
                <StatusLabel status={rt.status} />
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <Avatar name={author} size="sm" titled={false} />
                  {author} · <ChangeName author={author} onChange={onChange} signedIn={signedIn} />
                </span>
                {signedIn && <AiAccessButton author={author} />}
                {signedIn && <ApiKeysButton />}
                <ThemeButton />
                <HelpLink href="/docs/user-guide/canvases" />
              </div>
            </header>

            <main className="mx-auto flex max-w-6xl flex-col gap-8 p-4 sm:p-6">
              <TemplateStrip rt={rt} />

              <section aria-labelledby="canvases-heading" className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="canvases-heading" className="text-xl font-semibold">
                    Canvases{rt.canvases && <span className="ml-2 text-base font-normal text-muted">{shown.length}</span>}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <OpenFileButton disabled={rt.status !== "open"} openCanvas={rt.openCanvas} onOpened={(canvas) => navigate(canvasPath(canvas.id))} />
                    <button className={btn} onClick={() => setCreating(true)} aria-haspopup="dialog">
                      <span aria-hidden="true">+ </span>Create new
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
                  <Choice label="Filter by" value={owner} options={OWNERS} onChange={setOwner} />
                  <Choice label="Sort by" value={prefs.sort} options={SORTS} onChange={(sort) => updatePrefs({ sort })} />
                  <div className="ml-auto flex rounded-md border border-line" role="group" aria-label="Show as">
                    {(["grid", "list"] as const).map((v) => (
                      <button
                        key={v}
                        aria-pressed={prefs.view === v}
                        onClick={() => updatePrefs({ view: v })}
                        className="cursor-pointer px-2.5 py-1 text-muted first:rounded-l-md last:rounded-r-md aria-pressed:bg-accent/10 aria-pressed:text-accent"
                      >
                        {v === "grid" ? "Grid" : "List"}
                      </button>
                    ))}
                  </div>
                </div>

                {rt.canvases === null ? (
                  <p className="text-muted">
                    {rt.status === "offline"
                      ? "Offline. Waiting for the connection…"
                      : rt.status === "closed"
                        ? "Can't reach the server. Retrying…"
                        : "Loading…"}
                  </p>
                ) : shown.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-line p-8 text-center text-muted">
                    {owner === "me" ? "You don't own any canvases yet. The ones you create are yours." : "No canvases yet."}
                  </p>
                ) : prefs.view === "list" ? (
                  <CanvasTable canvases={shown} news={rt.news} actions={actions} />
                ) : (
                  // grid-cols-1 on phones: an automatic column would grow to its content's width (Safari counts a thumbnail's 480 px).
                  <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {shown.map((c) => (
                      <li key={c.id}>
                        <CanvasCard canvas={c} fresh={rt.news[c.id] ?? 0} actions={actions} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <WidgetList />
              <ReleaseLine />
            </main>

            <CreateDialog open={creating} rt={rt} onClose={() => setCreating(false)} />
            {/* Copying a link: said briefly, in a fixed place that covers nothing important. */}
            <p role="status" className="pointer-events-none fixed inset-x-0 bottom-4 flex justify-center">
              {notice && <span className="rounded-md bg-fg px-3 py-1.5 text-[13px] text-bg shadow-lg">{notice}</span>}
            </p>
            <ConnectionBanner
              status={rt.status}
              disconnectedAt={rt.disconnectedAt}
              resynced={rt.resynced}
              needsReload={rt.needsReload}
              reconnect={rt.reconnect}
            />
            <PersonPanel name={person} me={author} onClose={() => setPerson(null)} getPerson={rt.getPerson} here={null} resyncedAt={rt.resynced?.at ?? null} />
          </div>
        </PersonContext>
      </AccountsContext>
    </AvatarContext>
  );
}

/**
 * The first few live data feeds, in one row, each linking to its widget's own page (`/widgets/<feed id>`), where
 * it can be watched without putting it on a canvas; **All widgets** opens the widgets page (`/widgets`).
 */
function WidgetList() {
  const feeds = useFeeds();
  return (
    <section aria-labelledby="widgets-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div>
          <h2 id="widgets-heading" className="text-xl font-semibold">
            Live data widgets<span className="ml-2 text-base font-normal text-muted">{feeds.length}</span>
          </h2>
          <p className={`${hint} mt-1`}>Open one on its own page, or add it to a canvas with the Widget tool.</p>
        </div>
        <Link href={WIDGETS} className="text-[13px] text-accent hover:underline">
          All widgets<span aria-hidden="true"> →</span>
        </Link>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {feeds.slice(0, 3).map((feed) => (
          // Three across where there's room, otherwise two.
          <li key={feed.id} className="max-lg:nth-3:hidden">
            <WidgetCard feed={feed} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Choice<K extends string>({ label, value, options, onChange }: { label: string; value: K; options: Record<K, string>; onChange: (value: K) => void }) {
  const id = useId();
  return (
    <span className="flex items-center gap-2">
      <label htmlFor={id} className="whitespace-nowrap text-muted">
        {label}
      </label>
      {/* The browser's own arrow sits against the edge: draw one with room around it instead. */}
      <span className="relative inline-flex">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as K)} className={`${field} w-auto cursor-pointer appearance-none py-1 pr-9`}>
          {(Object.keys(options) as K[]).map((k) => (
            <option key={k} value={k}>
              {options[k]}
            </option>
          ))}
        </select>
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          className="pointer-events-none absolute top-1/2 right-3 size-3 -translate-y-1/2 text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </span>
    </span>
  );
}

type Realtime = ReturnType<typeof useRealtime>;

/** Makes a canvas and opens it once the server has saved it. `making` is its type meanwhile. A refusal shows as the page's error. */
function useCreateCanvas(rt: Realtime) {
  const [making, setMaking] = useState<CanvasTemplate | null>(null);
  const create = (template: CanvasTemplate, robots = 0) => {
    if (making) return;
    const created = rt.createCanvas(NEW_CANVAS_NAME, template, robots);
    if (!created) return; // not connected, which the page says
    setMaking(template);
    rt.clearError();
    created.then(
      (canvas) => navigate(canvasPath(canvas.id)),
      () => setMaking(null),
    );
  };
  return { making, create };
}

/** The canvas types, each with a picture of its items: choosing one makes a canvas of it. */
function TemplateStrip({ rt }: { rt: Realtime }) {
  const { making, create } = useCreateCanvas(rt);
  return (
    <section aria-labelledby="templates-heading" className="rounded-xl bg-fg/[0.04] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="templates-heading" className="text-base font-medium">
          Start a new canvas
        </h2>
        <p role="alert" className="text-[13px] text-danger">
          {rt.error}
        </p>
      </div>
      <ul className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
        {TEMPLATES.map((t) => (
          <li key={t.value} className="shrink-0">
            <button
              onClick={() => create(t.value)}
              disabled={making !== null || rt.status !== "open"}
              title={t.description}
              className="group flex w-36 cursor-pointer flex-col gap-1.5 text-left disabled:cursor-default disabled:opacity-60 sm:w-40"
            >
              <span
                aria-hidden="true"
                className={`${PICTURE_BOX} flex h-[84px] w-full items-center justify-center bg-card group-hover:border-accent group-focus-visible:outline-2 group-focus-visible:outline-accent`}
              >
                {t.preview ? <img src={t.preview} alt="" className="size-full object-contain p-1" /> : PLUS}
              </span>
              <span className="truncate text-[13px]">{making === t.value ? "Creating…" : t.value === "blank" ? "Blank canvas" : t.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The create form, in a dialog: the type, and robot users. */
function CreateDialog({ open, rt, onClose }: { open: boolean; rt: Realtime; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="new-canvas-heading"
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Each opening starts a fresh form. */}
      {open && <NewCanvas rt={rt} onCancel={onClose} />}
    </dialog>
  );
}

/** A whole number of robot users from 1 to LIMITS.robotsMax; an empty field counts as 1. */
function clampRobots(value: number | ""): number {
  return Math.min(LIMITS.robotsMax, Math.max(1, Math.round(Number(value) || 1)));
}

/** What a new canvas is called until its owner renames it (**rename** on the canvas page). */
const NEW_CANVAS_NAME = "Untitled";

/** Opens a copy of a canvas once the server has made it; a refusal shows as the page's error. */
export function openCopy(copy: Promise<Canvas> | null): void {
  copy?.then(
    (canvas) => navigate(canvasPath(canvas.id)),
    () => {},
  );
}

function NewCanvas({ rt, onCancel }: { rt: Realtime; onCancel: () => void }) {
  const [template, setTemplate] = useState<CanvasTemplate>("blank");
  const [withRobots, setWithRobots] = useState(false);
  const [robots, setRobots] = useState<number | "">(3);
  const { making, create } = useCreateCanvas(rt);
  const robotsId = useId();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        create(template, withRobots ? clampRobots(robots) : 0);
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="new-canvas-heading" className="text-base font-semibold">
          New canvas
        </h2>
        <CloseButton label="Close without creating" onClick={onCancel} className="-mr-2" />
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5">Start with</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TEMPLATES.map((t) => (
            <label
              key={t.value}
              className="flex cursor-pointer flex-col gap-2 rounded-md border border-line p-2 has-checked:border-accent has-checked:bg-accent/8 has-checked:outline-1 has-checked:outline-accent has-focus-visible:outline-2 has-focus-visible:outline-accent"
            >
              <span aria-hidden="true" className={`${PICTURE_BOX} flex h-20 items-center justify-center sm:h-24`}>
                {t.preview ? <img src={t.preview} alt="" className="size-full object-contain p-1" /> : PLUS}
              </span>
              <span className="flex items-start gap-2">
                {/* Hidden, but still a radio for the keyboard and screen readers: the card's border shows the choice. */}
                <input
                  type="radio"
                  name="template"
                  value={t.value}
                  checked={template === t.value}
                  onChange={() => setTemplate(t.value)}
                  autoFocus={t.value === "blank"}
                  className="sr-only"
                />
                <span>
                  <span className="block font-medium">{t.label}</span>
                  <span className={hint}>{t.description}</span>
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={withRobots} onChange={(e) => setWithRobots(e.target.checked)} aria-describedby={`${robotsId}-hint`} />
            Add robot users
          </label>
          <label className="flex items-center gap-2 has-disabled:opacity-50">
            <span className="sr-only">Number of robot users</span>
            <input
              id={robotsId}
              type="number"
              inputMode="numeric"
              min={1}
              max={LIMITS.robotsMax}
              step={1}
              className={`${field} w-20 py-1 tabular-nums`}
              value={robots}
              disabled={!withRobots}
              onChange={(e) => setRobots(e.target.value === "" ? "" : Number(e.target.value))}
              // Kept within 1 to the maximum, so what's sent is always valid.
              onBlur={() => setRobots(clampRobots(robots))}
            />
            <span className="text-[13px] whitespace-nowrap text-muted">up to {LIMITS.robotsMax}</span>
          </label>
        </div>
        <p id={`${robotsId}-hint`} className={hint}>
          For demos: pretend people who, while anyone has the canvas open, move their pointers around and now and then reply to open comments.
        </p>
      </div>
      {/* Always in view, also where the form is taller than the screen: it stays at the bottom while the rest scrolls. */}
      <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-card px-5 py-3">
        {/* Reserved line, so an error doesn't move the buttons. */}
        <p role="alert" className="mr-auto min-h-5 text-[13px] text-danger">
          {rt.status !== "open" ? "Not connected. Reconnecting…" : rt.error}
        </p>
        <button type="submit" className={btn} disabled={making !== null || rt.status !== "open"}>
          {making ? "Creating…" : "Create canvas"}
        </button>
      </div>
    </form>
  );
}

interface EntryActions {
  me: string;
  /** Not connected: the owner's controls are shown but disabled. */
  disabled: boolean;
  onRename: (canvasId: string, name: string) => boolean;
  onLock: (canvasId: string, locked: boolean) => boolean;
  onDelete: (canvasId: string) => unknown;
  /** **Copy this canvas**: the copy is opened once the server has made it. */
  onCopy: (canvasId: string) => unknown;
  /** Only on the dashboard: **Copy link** (the canvas page has **Share**). */
  onCopyLink?: (canvas: MenuCanvas) => void;
  /** Only on the canvas's page, while something is new for me: **Mark all as read**. */
  onMarkRead?: () => void;
}

/** What the ⋯ menu needs of a canvas: a summary on the dashboard, the canvas itself on its page. */
type MenuCanvas = Pick<Canvas, "id" | "name" | "locked" | "createdBy">;

const countsOf = (c: CanvasSummary) => `${c.open} open · ${c.threads} ${c.threads === 1 ? "thread" : "threads"}`;

/** How many comments on a canvas are new for me, over the corner of its card or picture, so it moves nothing. */
const NewCount = ({ n }: { n: number }) =>
  n > 0 && (
    <span
      aria-hidden="true"
      data-new-count
      className="pointer-events-none absolute -top-2 -left-2 z-[1] grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-semibold text-white tabular-nums ring-2 ring-bg"
    >
      {n > 99 ? "99+" : n}
    </span>
  );
/** The same in words, in the canvas's link. */
const NewWords = ({ n }: { n: number }) => n > 0 && <span className="sr-only">, {newLabel(n)}</span>;

/** The list view: a table, a row per canvas. Each row opens its canvas (a stretched link). */
function CanvasTable({ canvases, news, actions }: { canvases: CanvasSummary[]; news: Readonly<Record<string, number>>; actions: EntryActions }) {
  const th = "px-3 py-2 text-left text-xs font-medium text-muted";
  return (
    <table className="w-full table-fixed border-collapse text-[13px]">
      <thead>
        <tr className="border-b border-line">
          <th scope="col" className={`${th} w-auto`}>
            Name
          </th>
          <th scope="col" className={`${th} hidden w-44 md:table-cell`}>
            Online users
          </th>
          <th scope="col" className={`${th} hidden w-32 sm:table-cell`}>
            Last active
          </th>
          <th scope="col" className={`${th} hidden w-36 lg:table-cell`}>
            Owner
          </th>
          <th scope="col" className={`${th} w-12`}>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {canvases.map((c) => (
          <tr
            key={c.id}
            className="relative border-b border-line has-[a:hover]:bg-card has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-accent"
          >
            <td className="px-3 py-2.5">
              <span className="flex items-center gap-3">
                <span className="relative shrink-0">
                  <Thumbnail canvas={c} className="h-9 w-16" />
                  <NewCount n={news[c.id] ?? 0} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <Link href={canvasPath(c.id)} className="truncate font-semibold text-fg no-underline after:absolute after:inset-0 focus-visible:outline-none">
                    {c.name}
                    <NewWords n={news[c.id] ?? 0} />
                  </Link>
                  <span className="truncate text-xs text-muted">
                    {c.locked && <LockedLabel canvas={c} me={actions.me} />}
                    {templateOf(c.template).label} · {countsOf(c)}
                  </span>
                </span>
              </span>
            </td>
            <td className="hidden px-3 py-2.5 md:table-cell">
              <OnlineUsers canvas={c} me={actions.me} compact />
            </td>
            <td className="hidden truncate px-3 py-2.5 text-muted sm:table-cell">{timeAgo(c.updatedAt)}</td>
            <td className="hidden px-3 py-2.5 text-muted lg:table-cell">
              <OwnerName canvas={c} />
            </td>
            <td className="px-3 py-2.5 text-right">
              <CanvasMenu canvas={c} threads={c.threads} actions={actions} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The grid view: a card per canvas, with a large picture. The whole card opens it. */
function CanvasCard({ canvas, fresh, actions }: { canvas: CanvasSummary; fresh: number; actions: EntryActions }) {
  return (
    <div className="relative flex h-full flex-col gap-2.5 rounded-[10px] border border-line bg-card p-3 has-[a:hover]:border-accent has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-accent">
      <NewCount n={fresh} />
      <Thumbnail canvas={canvas} className="aspect-[2/1] w-full" />
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            href={canvasPath(canvas.id)}
            className="truncate font-semibold text-fg no-underline after:absolute after:inset-0 after:rounded-[10px] focus-visible:outline-none"
          >
            {canvas.name}
            <NewWords n={fresh} />
          </Link>
          <span className="truncate text-xs text-muted">
            {canvas.locked && <LockedLabel canvas={canvas} me={actions.me} />}
            {templateOf(canvas.template).label}
          </span>
        </div>
        <CanvasMenu canvas={canvas} threads={canvas.threads} actions={actions} />
      </div>
      <p className="text-[13px] text-muted">
        {countsOf(canvas)} · active {timeAgo(canvas.updatedAt)}
      </p>
      <div className="flex items-center justify-between gap-3">
        <OnlineUsers canvas={canvas} me={actions.me} />
        <span className="max-w-1/2 shrink-0 text-[13px] text-muted">
          <OwnerName canvas={canvas} label />
        </span>
      </div>
    </div>
  );
}

/**
 * Which release this is, at the foot of the dashboard: "Canvas Comments v1.16.0" linking to its
 * release notes; the commit until GitHub has the release; "development build" locally. One line of
 * fixed height, so it moves nothing when it fills in.
 */
function ReleaseLine() {
  const release = useRelease();
  const what = !release ? null : release.version && release.url ? (
    <a
      href={release.url}
      target="_blank"
      rel="noopener"
      className="text-muted underline-offset-2 hover:text-accent hover:underline"
      title={release.commit ? `Commit ${release.commit}` : undefined}
    >
      {release.version}
      <span className="sr-only"> release notes (opens in a new tab)</span>
    </a>
  ) : release.commit ? (
    <span title="The release notes appear shortly after a deploy">commit {release.commit}</span>
  ) : (
    "development build"
  );
  return (
    <footer className="flex h-9 items-end border-t border-line pt-4 text-xs leading-5 text-muted" aria-label="Release">
      {what && <>Canvas Comments&nbsp;{what}</>}
    </footer>
  );
}

/** Who owns the canvas, with their avatar; the default canvas belongs to everyone. */
function OwnerName({ canvas, label = false }: { canvas: CanvasSummary; label?: boolean }) {
  if (!canvas.createdBy) return <span>{label ? "Owner: everyone" : "Everyone"}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={`Owner: ${canvas.createdBy}`}>
      {label && <span className="sr-only">Owner: </span>}
      <Avatar name={canvas.createdBy} size="xs" />
      <PersonButton name={canvas.createdBy} className="truncate" />
    </span>
  );
}

function LockedLabel({ canvas, me }: { canvas: CanvasSummary; me: string }) {
  return <span title={canvas.createdBy === me ? "Only you can change it" : `Read-only: only ${canvas.createdBy} can change it`}>Locked · </span>;
}

/** Who has the canvas open. One line, always: people arriving and leaving don't change its height. */
function OnlineUsers({ canvas, me, compact = false }: { canvas: CanvasSummary; me: string; compact?: boolean }) {
  const { online } = canvas;
  const who = online.map((name) => (name === me ? `${name} (you)` : name)).join(", ");
  return (
    <span className="flex h-6 min-w-0 items-center gap-1.5 text-[13px] text-muted">
      {online.length === 0 ? (
        compact ? (
          <span aria-label="No one here now">–</span>
        ) : (
          "No one here now"
        )
      ) : (
        <>
          <span className="flex shrink-0 -space-x-1">
            {online.slice(0, MAX_AVATARS).map((name) => (
              <PersonButton key={name} name={name} className="rounded-full">
                <Avatar name={name} size="sm" className="ring-2 ring-card" titled={false} />
              </PersonButton>
            ))}
          </span>
          {online.length > MAX_AVATARS && <span aria-hidden="true">+{online.length - MAX_AVATARS}</span>}
          <span className={compact ? "sr-only" : "truncate"} title={who}>
            <span className="sr-only">Here now: </span>
            {who}
          </span>
        </>
      )}
    </span>
  );
}

interface CanvasMenuProps {
  canvas: MenuCanvas;
  /** How many threads deleting it takes with it. */
  threads: number;
  actions: EntryActions;
  /** On the canvas's own page: **Rename…** edits the name in place, and there's no **Open in new tab**. */
  onRenameHere?: () => void;
  /** On the canvas's own page: **Background and grid…** opens its options (CanvasOptionsDialog). */
  onOptionsHere?: () => void;
  /** On phones, on the canvas's own page: what the top row has no room for (PageMenuItems). */
  pageItems?: ReactNode;
}

const MENU_ITEM = "block w-full cursor-pointer px-3 py-1.5 text-left whitespace-nowrap enabled:hover:bg-fg/5 disabled:cursor-not-allowed disabled:opacity-50";

/** What's about the page and the person rather than the canvas, in the canvas's ⋯ menu on its page. */
export function PageMenuItems({
  author,
  signedIn,
  onChange,
  onHistory,
  onShortcuts,
  view,
}: {
  author: string;
  signedIn: boolean;
  onChange: () => void;
  onHistory: () => void;
  /** Null on phones, which have no keys. */
  onShortcuts: (() => void) | null;
  /** Where threads open, and to change it: only where both ways are offered. */
  view: { pinned: boolean; onToggle: () => void } | null;
}) {
  const theme = useThemeChoice();
  const item = (label: string, onClick: () => void) => (
    <button role="menuitem" className={`${MENU_ITEM} pointer-coarse:py-2`} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <>
      {item("History", onHistory)}
      {view && item(view.pinned ? "Open threads in the panel" : "Open threads by their pins", view.onToggle)}
      {/* Stays open, to go through the themes. */}
      <button role="menuitem" data-stays className={`${MENU_ITEM} pointer-coarse:py-2`} onClick={theme.toNext}>
        Theme: {theme.label}
      </button>
      <a role="menuitem" className={`${MENU_ITEM} pointer-coarse:py-2`} href="/docs/user-guide/" target="_blank" rel="noopener">
        Help<span className="sr-only"> (opens in a new tab)</span>
      </a>
      {onShortcuts && item("Keyboard shortcuts", onShortcuts)}
      {!signedIn && item("Change your name…", onChange)}
      {item(`Sign out ${author}`, () => void signOut())}
    </>
  );
}

/**
 * The ⋯ menu on a canvas, on the dashboard and next to the name on the canvas's page: open it in
 * a new tab (dashboard), rename it, its background and grid (its page), share it, copy its link (dashboard), copy it, download it as
 * a file, and for its owner, lock
 * or unlock and delete it. On the dashboard it sits above the stretched link, so clicking it
 * doesn't open the canvas.
 */
export function CanvasMenu({ canvas, threads, actions, onRenameHere, onOptionsHere, pageItems }: CanvasMenuProps) {
  const here = onRenameHere !== undefined;
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<"rename" | "share" | "delete" | null>(null);
  const url = new URL(canvasPath(canvas.id), location.origin).href;
  const readOnly = canvas.locked && canvas.createdBy !== actions.me;
  // Back to ⋯ once the dialog has closed: closing a modal returns focus to what had it before,
  // the menu item, which is gone by then.
  const refocus = () => requestAnimationFrame(() => button.current?.focus());
  const { download, notice } = useCanvasDownload(canvas);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const owner = canvas.createdBy === actions.me;
  const menuId = useId();
  const menu = useRef<HTMLSpanElement>(null);
  // On a phone, or after a long name, there may not be room for all of it to the right.
  useLayoutEffect(() => {
    if (!open || !menu.current) return;
    const past = menu.current.getBoundingClientRect().right + 8 - document.documentElement.clientWidth;
    if (past > 0) menu.current.style.translate = `${-past}px`;
  }, [open]);

  // Close on a click elsewhere, or Escape (focus back on the button).
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const item = (label: ReactNode, onClick: () => void, danger = false, disabled = false) => (
    <button
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        setOpen(false);
        onClick();
      }}
      className={`${MENU_ITEM} ${pageItems ? "pointer-coarse:py-2" : ""} ${danger ? "text-danger" : ""}`}
    >
      {label}
    </button>
  );

  return (
    <span ref={root} className={`relative inline-block shrink-0 ${open ? "z-30" : "z-10"}`}>
      <Tooltip side="bottom" label="Canvas actions" detail={owner ? "Rename, share, lock or delete" : readOnly ? "Share" : "Rename or share"}>
        <button
          ref={button}
          aria-label={`Actions for ${canvas.name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen(!open)}
          className={`${btnLink} rounded-md px-2 text-lg leading-6 hover:bg-fg/5`}
        >
          ⋯
        </button>
      </Tooltip>
      {open && (
        <span
          ref={menu}
          id={menuId}
          role="menu"
          className={`absolute top-full ${here ? "left-0" : "right-0"} z-20 mt-1 block min-w-40 rounded-md border border-line bg-card py-1 text-left text-[13px] shadow-lg ${pageItems ? "max-h-[calc(100dvh-4rem)] overflow-y-auto short:grid short:w-max short:grid-cols-2" : ""}`}
        >
          <span className="block">
            {actions.onMarkRead && item("Mark all as read", actions.onMarkRead)}
            {!here && item("Open in new tab", () => window.open(url, "_blank", "noopener"))}
            {!readOnly && item("Rename…", () => (onRenameHere ? onRenameHere() : setDialog("rename")), false, actions.disabled)}
            {!readOnly && onOptionsHere && item("Background and grid…", onOptionsHere, false, actions.disabled)}
            {item("Share…", () => shareCanvas(canvas.name, url, () => setDialog("share")))}
            {actions.onCopyLink && item("Copy link", () => actions.onCopyLink?.(canvas))}
            {item("Copy this canvas", () => actions.onCopy(canvas.id), false, actions.disabled)}
            {item("Download as a file", download, false, actions.disabled)}
            {owner && item(canvas.locked ? "Unlock" : "Lock", () => actions.onLock(canvas.id, !canvas.locked), false, actions.disabled)}
            {owner && item("Delete…", () => setDialog("delete"), true, actions.disabled)}
          </span>
          {pageItems && (
            <span
              className="mt-1 block border-t border-line pt-1 short:mt-0 short:border-t-0 short:border-l short:pt-0"
              onClick={(e) => (e.target as Element).closest("[role=menuitem]:not([data-stays])") && setOpen(false)}
            >
              {pageItems}
            </span>
          )}
        </span>
      )}
      {notice}
      <RenameDialog
        open={dialog === "rename"}
        name={canvas.name}
        onRename={(name) => actions.onRename(canvas.id, name)}
        onClose={() => {
          setDialog(null);
          refocus();
        }}
      />
      <ShareDialog
        open={dialog === "share"}
        url={url}
        name={canvas.name}
        locked={canvas.locked}
        onClose={() => {
          setDialog(null);
          refocus();
        }}
      />
      {owner && (
        <ConfirmDialog
          open={dialog === "delete"}
          title={`Delete “${canvas.name}”?`}
          confirmLabel="Delete canvas"
          onConfirm={() => {
            setDialog(null);
            actions.onDelete(canvas.id);
          }}
          onCancel={() => setDialog(null)}
        >
          {deleteWarning(threads)}
        </ConfirmDialog>
      )}
    </span>
  );
}

/**
 * **Rename…** from a canvas's ⋯ menu: a modal with the name to change. Enter or **Rename**
 * saves; Escape, a click outside or **Cancel** leaves it. A name that wasn't sent (not
 * connected) keeps the dialog open.
 */
function RenameDialog({ open, name, onRename, onClose }: { open: boolean; name: string; onRename: (name: string) => boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const save = (value: string) => {
    const next = value.trim();
    if (next && next !== name && !onRename(next)) return;
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => open && onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(String(new FormData(e.currentTarget).get("name") ?? ""));
          }}
        >
          <h2 id={titleId} className="text-base font-semibold">
            Rename canvas
          </h2>
          <input
            name="name"
            aria-label="Canvas name"
            autoFocus
            required
            maxLength={LIMITS.canvasNameMax}
            defaultValue={name}
            onFocus={(e) => e.currentTarget.select()}
            className={`${field} mt-3 w-full`}
          />
          <p className={`${hint} mt-1.5`}>The new name is shown to everyone.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={btn}>
              Rename
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/**
 * A picture of the canvas's items, without comments, at a fixed size, so the picture arriving
 * doesn't move anything. Until the canvas's own is captured, its type's preview (the items are
 * the same). Blank canvases show an empty box.
 */
function Thumbnail({ canvas, className }: { canvas: CanvasSummary; className: string }) {
  const src = canvas.thumbnail ? thumbnailUrl(canvas.id, canvas.thumbnail) : templateOf(canvas.template).preview;
  return (
    // The picture is out of the layout (absolute), so its own size (480 px wide) never sizes the box: the box sizes it.
    <span aria-hidden="true" className={`${PICTURE_BOX} relative block shrink-0 ${className}`}>
      {src && <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-contain" />}
    </span>
  );
}

/** What deleting a canvas with `threads` threads takes with it. */
function deleteWarning(threads: number): string {
  return threads === 0
    ? "The canvas will be deleted for everyone. This can't be undone."
    : `The canvas and its ${threads} ${threads === 1 ? "thread" : "threads"} will be deleted for everyone. This can't be undone.`;
}

interface CanvasNameProps {
  canvas: Canvas | null;
  me: string;
  onCopy: (canvasId: string) => unknown;
  /** Given while something here is new for me. */
  onMarkRead?: () => void;
  /** Not connected: the controls are shown but disabled. */
  disabled: boolean;
  threadCount: number;
  onRename: (canvasId: string, name: string) => boolean;
  onLock: (canvasId: string, locked: boolean) => boolean;
  onOptions: (canvasId: string, options: Partial<CanvasOptions>) => boolean;
  onDelete: (canvasId: string) => void;
  /** On phones, where the top is one row: what goes between the name and ⋯ (who's here), and what goes in ⋯. */
  beforeMenu?: ReactNode;
  pageItems?: ReactNode;
}

/**
 * The canvas's name in the board's header, renamed in place, with its ⋯ menu (`CanvasMenu`):
 * rename and background and grid (anyone, unless it's locked), share, and lock or delete (its owner). On a locked
 * canvas it shows "Locked".
 */
export function CanvasName({
  canvas,
  me,
  disabled,
  threadCount,
  onRename,
  onLock,
  onOptions,
  onDelete,
  onCopy,
  onMarkRead,
  beforeMenu,
  pageItems,
}: CanvasNameProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [options, setOptions] = useState(false);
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
          className="-my-px w-64 max-w-full rounded-md border border-line bg-card px-1.5 text-lg leading-7 font-bold focus:outline-2 focus:-outline-offset-1 focus:outline-accent"
        />
      </form>
    );
  }

  return (
    <span className={`flex min-w-0 gap-2 ${pageItems ? "flex-1 items-center" : "items-baseline"}`}>
      <h1 className={`m-0 truncate text-lg leading-7 font-bold ${beforeMenu ? "mr-auto" : ""}`} title={canvas?.name}>
        {canvas?.name ?? "…"}
      </h1>
      {canvas?.locked && (
        <Tooltip side="bottom" label="Locked" detail={owner ? "Only you can change this canvas" : `Read-only: only ${canvas.createdBy} can change this canvas`}>
          <span className="shrink-0 rounded-full border border-line px-2 text-xs text-muted">
            Locked<span className="sr-only">{owner ? ": only you can change this canvas" : `: read-only, only ${canvas.createdBy} can change it`}</span>
          </span>
        </Tooltip>
      )}
      {beforeMenu}
      {canvas && (
        <CanvasMenu
          canvas={canvas}
          threads={threadCount}
          actions={{ me, disabled, onRename, onLock, onDelete, onCopy, onMarkRead }}
          onRenameHere={() => setEditing(canvas.name)}
          onOptionsHere={() => setOptions(true)}
          pageItems={pageItems}
        />
      )}
      {canvas && (
        <CanvasOptionsDialog open={options && !readOnly} options={canvas} onChange={(o) => onOptions(canvas.id, o)} onClose={() => setOptions(false)} />
      )}
    </span>
  );
}

const MISSING = {
  canvas: ["Canvas not found", "This canvas doesn't exist. Check the link, or choose one from the list."],
  page: ["Page not found", "There's nothing at this address."],
  deleted: ["Canvas deleted", "This canvas was deleted, with its comments."],
  widget: ["Widget not found", "There's no live data widget at this address. Choose one from the dashboard."],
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
        <Link href={DASHBOARD} className={btn}>
          See all canvases
        </Link>
      </div>
    </main>
  );
}

/**
 * After your name in the top bar: **sign out** (signOut(): forgets the name on this device and goes
 * to the home page), with **change** before it for a typed name, to pick another.
 */
export function ChangeName({ author, onChange, signedIn = false }: { author: string; onChange: () => void; signedIn?: boolean }) {
  const account = useContext(AccountsContext)[author];
  if (signedIn) {
    return (
      <Tooltip side="bottom" label="Sign out" detail={`Signed in${account ? ` with ${PROVIDER_LABELS[account.provider]}` : ""} as ${author}`}>
        <button className={btnLink} onClick={() => void signOut()} aria-label={`Sign out (you are ${author})`}>
          sign out
        </button>
      </Tooltip>
    );
  }
  return (
    <>
      <Tooltip side="bottom" label="Change your name" detail={`You're shown to others as ${author}`}>
        <button className={btnLink} onClick={onChange} aria-label={`Change username (you are ${author})`}>
          change
        </button>
      </Tooltip>
      {" · "}
      <Tooltip side="bottom" label="Sign out" detail="Forget your name on this device and go to the home page">
        <button className={btnLink} onClick={() => void signOut()} aria-label={`Sign out (you are ${author})`}>
          sign out
        </button>
      </Tooltip>
    </>
  );
}

/** **Help** in the top bar: the user guide, in a new tab. */
export function HelpLink({ href }: { href: string }) {
  return (
    <Tooltip side="bottom" label="User guide" detail="Opens in a new tab">
      <a className="text-muted hover:text-accent" href={href} target="_blank" rel="noopener">
        Help<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </Tooltip>
  );
}
