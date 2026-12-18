import type { ReactNode } from "react";
import { type FeedInfo, type FeedKind, viewsFor } from "../shared/protocol.js";
import { Link, widgetPath } from "./route.js";
import { VIEW_NAMES } from "./canvas/Widgets.js";

/** An icon for each kind of feed: a pin for positions, a line for prices, a bell for alerts, bars for counts. */
const KIND_ICON: Record<FeedKind, ReactNode> = {
  geo_point: <path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />,
  price_tick: <path d="M4 17l5-5 3 3 7-8M15 7h4v4" />,
  status_event: <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Zm4 4h4" />,
  counter: <path d="M5 20V12M10 20V6M15 20v-9M20 20V4" />,
};

/** A feed's icon, in the accent colour. */
export function KindIcon({ kind, small = false }: { kind: FeedKind; small?: boolean }) {
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-lg bg-accent/10 text-accent ${small ? "size-7" : "size-9"}`}>
      <svg
        className={small ? "size-4" : "size-5"}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {KIND_ICON[kind]}
      </svg>
    </span>
  );
}

/**
 * A live data feed as a card linking to its widget's own page (`/widgets/<feed id>`): its icon,
 * name, what it is and the ways it can be shown. On the dashboard and the widgets page.
 */
export function WidgetCard({ feed }: { feed: FeedInfo }) {
  return (
    <Link
      href={widgetPath(feed.id)}
      className="group flex h-full gap-3 rounded-[10px] border border-line bg-card p-3.5 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      <KindIcon kind={feed.kind} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium group-hover:text-accent">{feed.name}</span>
        <span className="text-[13px] text-muted">{feed.about}</span>
        <span className="mt-1 text-xs text-muted">
          {viewsFor(feed.id)
            .map((v) => VIEW_NAMES[v])
            .join(" · ")}
        </span>
      </span>
    </Link>
  );
}
