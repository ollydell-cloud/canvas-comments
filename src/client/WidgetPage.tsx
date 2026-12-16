import { useEffect, useMemo, useState } from "react";
import { VIEWS_FOR_KIND, type WidgetView, feedInfo } from "../shared/protocol.js";
import { AccountsContext, Avatar, AvatarContext } from "./avatar.js";
import { type User, ChangeName, HelpLink, NotFound, StatusLabel } from "./CanvasIndex.js";
import { ConnectionBanner } from "./ConnectionBanner.js";
import { DASHBOARD, Link, WIDGETS, navigate, widgetPath } from "./route.js";
import { ThemeButton } from "./theme.js";
import { Tooltip } from "./Tooltip.js";
import { useRealtime } from "./useRealtime.js";
import { StandaloneWidget, VIEW_NAMES } from "./canvas/Widgets.js";

/** How the page is shown, from its address: `?view=` if it suits the feed (else the feed's first), and `?key=`. */
function readQuery(feedId: string): { view: WidgetView; key: string | null } {
  const query = new URLSearchParams(location.search);
  const views = VIEWS_FOR_KIND[feedInfo(feedId)?.kind ?? "status_event"];
  const asked = query.get("view") as WidgetView | null;
  return { view: asked && views.includes(asked) ? asked : views[0]!, key: query.get("key") || null };
}

/**
 * A live data widget on its own page (`/widgets/<feed id>`), not on a canvas: the feed, as large as
 * the window allows, shown as the person chooses. The choice is kept in the address, so a link
 * opens it the same way; nothing is saved. The connection watches the feed with feed.watch.
 */
export function WidgetPage({ author, color, onChange, signedIn, feedId }: User & { feedId: string }) {
  const info = feedInfo(feedId);
  const rt = useRealtime(author, color, null, info ? feedId : null);
  const avatars = useMemo(() => ({ ...rt.avatars, [author]: color }), [rt.avatars, author, color]);
  const [shown, setShown] = useState(() => readQuery(feedId));
  useEffect(() => {
    if (info) document.title = `${info.name} · Canvas Comments`;
  }, [info]);

  if (!info) return <NotFound what="widget" />;

  const setup = (_id: string, fields: { view?: WidgetView; key?: string | null; feedId?: string }) => {
    // Another airport is another feed's page.
    if (fields.feedId) return navigate(widgetPath(fields.feedId, fields.view ?? shown.view));
    const next = { view: fields.view ?? shown.view, key: fields.key !== undefined ? fields.key : shown.key };
    setShown(next);
    // The address follows, without a new history entry for each change.
    history.replaceState(null, "", widgetPath(feedId, next.view, next.key));
  };
  const views = VIEWS_FOR_KIND[info.kind];

  return (
    <AvatarContext value={avatars}>
      <AccountsContext value={rt.accounts}>
        <div className="flex h-dvh flex-col">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5 compact:gap-y-1.5 compact:py-2">
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2">
              <Tooltip side="bottom" label="Dashboard" detail="All canvases and widgets">
                <Link href={DASHBOARD} className="shrink-0 text-muted hover:text-accent">
                  Dashboard
                </Link>
              </Tooltip>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              <Tooltip side="bottom" label="Widgets" detail="Every live data widget">
                <Link href={WIDGETS} className="shrink-0 text-muted hover:text-accent">
                  Widgets
                </Link>
              </Tooltip>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              <h1 className="min-w-0 truncate text-lg font-bold">{info.name}</h1>
            </nav>
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted">
              <StatusLabel status={rt.status} />
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <Avatar name={author} size="sm" titled={false} className="compact:hidden" />
                {author} · <ChangeName author={author} onChange={onChange} signedIn={signedIn} />
              </span>
              <ThemeButton />
              <HelpLink href="/docs/user-guide/widgets" />
            </div>
          </header>
          <main className="flex min-h-0 flex-1 flex-col gap-3 p-4 compact:p-2 sm:p-6">
            {/* Left out on phones, to give the widget the room. */}
            <p className="text-sm text-muted compact:hidden">
              {info.about}. Show it as {views.map((v) => VIEW_NAMES[v]).join(", ")}. To put it on a canvas, choose <strong>Widget</strong> in a canvas&apos;s
              tools.
            </p>
            <div className="min-h-[18rem] flex-1">
              <StandaloneWidget feedId={feedId} view={shown.view} shownKey={shown.key} feeds={rt.feeds} onSetup={setup} />
            </div>
          </main>
          <ConnectionBanner
            status={rt.status}
            disconnectedAt={rt.disconnectedAt}
            resynced={rt.resynced}
            needsReload={rt.needsReload}
            reconnect={rt.reconnect}
          />
        </div>
      </AccountsContext>
    </AvatarContext>
  );
}
