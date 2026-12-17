import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { Airport } from "../shared/airports.js";
import { AIRCRAFT_RADIUS_NM, type FeedInfo, type FeedKind, airportFeedId } from "../shared/protocol.js";
import { AirportMap } from "./AirportMap.js";
import { countryName, fold, searchAirports } from "./airports.js";
import { Avatar, AvatarContext } from "./avatar.js";
import { type User, ChangeName, HelpLink } from "./CanvasIndex.js";
import { useFeeds } from "./config.js";
import { DASHBOARD, Link, WIDGETS, navigate, widgetPath } from "./route.js";
import { UseMyLocation } from "./canvas/AirportPicker.js";
import { ThemeButton } from "./theme.js";
import { Tooltip } from "./Tooltip.js";
import { field, hint } from "./ui.js";
import { WidgetCard } from "./WidgetCard.js";
import { FlightCard, useFlightSearch } from "./FlightSearch.js";

/** The page's sections, in order: what each kind of feed shows. Aircraft have their own, last. */
const SECTIONS: { kind: FeedKind; title: string; about: string }[] = [
  { kind: "geo_point", title: "Maps", about: "Buses, trains and ships moving on a map" },
  { kind: "price_tick", title: "Prices", about: "Prices as they change, as a number, a chart or a table" },
  { kind: "status_event", title: "Alerts", about: "Messages as they come, newest first" },
  { kind: "counter", title: "Counts", about: "Numbers that go up and down, as a number, a chart or a table" },
];

/** Words that find every airport's aircraft, typed or begun. */
const AIRCRAFT_WORDS = ["aircraft", "airports", "planes", "flights", "adsb.lol"];

/** Whether a feed matches what was typed (already folded): its name or what it is. */
const matches = (feed: FeedInfo, query: string) => !query || fold(`${feed.name} ${feed.about}`).includes(query);

/**
 * The widgets page (`/widgets`): every live data feed, by what it shows, each linking to its own page,
 * with aircraft near every airport in AIRPORTS, which the dashboard and the feed menus don't list
 * one by one. **Find a widget** filters them all; what's typed is kept in the address (`?q=`). A flight
 * number or callsign also finds that flight (FlightSearch.tsx), to follow on its own map.
 * No connection: nothing here changes.
 */
export function WidgetsIndex({ author, color, onChange, signedIn }: User) {
  const feeds = useFeeds();
  const [text, setText] = useState(() => new URLSearchParams(location.search).get("q") ?? "");
  useEffect(() => {
    document.title = "Widgets · Canvas Comments";
  }, []);
  const avatars = useMemo(() => ({ [author]: color }), [author, color]);

  const search = (value: string) => {
    setText(value);
    // The address follows, without a new history entry for each letter.
    history.replaceState(null, "", value ? `${WIDGETS}?${new URLSearchParams({ q: value })}` : WIDGETS);
  };
  const query = fold(text);
  // Aircraft feeds are shown by airport, in their own section: not as cards.
  const listed = feeds.filter((f) => !f.airport && matches(f, query));
  const shownAirports = AIRCRAFT_WORDS.some((w) => w.startsWith(query)) ? searchAirports("") : searchAirports(text);
  const total = feeds.filter((f) => !f.airport).length + searchAirports("").length;
  // A flight number: the flight, first. Undefined while asking the server, null when it isn't one.
  const flight = useFlightSearch(text);
  const found = listed.length + shownAirports.length + (flight === null ? 0 : 1);

  return (
    <AvatarContext value={avatars}>
      <div className="min-h-dvh">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5">
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2">
            <Tooltip side="bottom" label="Dashboard" detail="All canvases and widgets">
              <Link href={DASHBOARD} className="shrink-0 text-muted hover:text-accent">
                Dashboard
              </Link>
            </Tooltip>
            <span aria-hidden="true" className="text-muted">
              /
            </span>
            <h1 className="m-0 min-w-0 truncate text-lg font-bold">Widgets</h1>
          </nav>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted">
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <Avatar name={author} size="sm" titled={false} />
              {author} · <ChangeName author={author} onChange={onChange} signedIn={signedIn} />
            </span>
            <ThemeButton />
            <HelpLink href="/docs/user-guide/widgets" />
          </div>
        </header>

        <main className="mx-auto flex max-w-6xl flex-col gap-8 p-4 sm:p-6">
          <div className="flex flex-col gap-3">
            <p className="text-muted">
              Live data, each on its own page. To put one on a canvas, choose <strong>Widget</strong> in a canvas&apos;s tools.
            </p>
            <div className="flex flex-col gap-1.5 sm:max-w-md">
              <label htmlFor="widget-search" className="text-[13px] font-medium">
                Find a widget
              </label>
              <input
                id="widget-search"
                type="search"
                className={field}
                value={text}
                onChange={(e) => search(e.target.value)}
                placeholder="A name, city, airport code, country or flight number"
                autoComplete="off"
                spellCheck={false}
              />
              {/* Always there, so the sections don't move as the count changes. */}
              <p className={hint} role="status">
                {query ? `${found} of ${total} widgets` : `${total} widgets`}
              </p>
            </div>
          </div>

          {found === 0 && <p className="rounded-[10px] border border-dashed border-line p-8 text-center text-muted">No widgets match “{text.trim()}”.</p>}

          <FeedSection
            id="widgets-flight"
            title="Flight"
            about="This flight wherever it is, with its route, from adsb.lol's open ADS-B data"
            count={flight === null ? 0 : 1}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <FlightCard query={text} match={flight ?? undefined} />
            </div>
          </FeedSection>

          {SECTIONS.map(({ kind, title, about }) => {
            const shown = listed.filter((f) => f.kind === kind);
            return (
              <FeedSection key={kind} id={`widgets-${kind}`} title={title} about={about} count={shown.length}>
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map((feed) => (
                    <li key={feed.id}>
                      <WidgetCard feed={feed} />
                    </li>
                  ))}
                </ul>
              </FeedSection>
            );
          })}
          {/* Last: so many that the other sections would be out of sight below them. */}
          <FeedSection
            id="widgets-aircraft"
            title="Aircraft near airports"
            about={`Aircraft within ${AIRCRAFT_RADIUS_NM} nautical miles of each airport, on a map, from adsb.lol's open ADS-B data, every 15 seconds`}
            count={shownAirports.length}
          >
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <UseMyLocation
                className="flex h-8 cursor-pointer items-center gap-2 rounded-md border border-line bg-card px-3 text-sm text-fg hover:border-accent disabled:cursor-wait disabled:text-muted"
                onFound={(feedId) => navigate(widgetPath(feedId))}
              />
              <p className={`${hint} leading-8`}>Aircraft around you, wherever you are, instead of around an airport.</p>
            </div>
            <AirportMap airports={shownAirports} />
            <AirportList airports={shownAirports} />
          </FeedSection>
        </main>
      </div>
    </AvatarContext>
  );
}

/** One kind of feed: its heading, with how many are shown, and its widgets. Hidden when there are none. */
function FeedSection({ id, title, about, count, children }: { id: string; title: string; about: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div>
        <h2 id={id} className="text-xl font-semibold">
          {title}
          <span className="ml-2 text-base font-normal text-muted">{count}</span>
        </h2>
        <p className={`${hint} mt-1`}>{about}</p>
      </div>
      {children}
    </section>
  );
}

/** Aircraft near each airport: one compact link per airport, by city, to its aircraft feed's page. */
function AirportList({ airports }: { airports: Airport[] }) {
  return (
    <ul className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
      {airports.map((a) => (
        <li key={a.code}>
          <Link
            href={widgetPath(airportFeedId(a.code))}
            className="group flex items-baseline gap-2.5 rounded-md px-2 py-1.5 hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="w-9 shrink-0 font-mono text-[13px] font-semibold text-accent">{a.code}</span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate">
                <span className="group-hover:text-accent">{a.city}</span>
                <span className="text-[13px] text-muted"> · {countryName(a.country)}</span>
              </span>
              <span className="truncate text-xs text-muted">{a.name}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
