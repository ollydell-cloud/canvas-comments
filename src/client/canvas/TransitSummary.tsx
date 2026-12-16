import { useEffect, useId, useRef, useState } from "react";
import type { GeoPoint, TransitTrip } from "../../shared/protocol.js";
import { useTransitRoute } from "../transit.js";
import { type TransitLine, transitLine } from "./transitPath.js";

/**
 * A transit vehicle's trip in its summary: its route's name and where it's going ("Orange Line, to
 * Forest Hills"), the stop it's at or going to, and how many after it. Three lines, always, so the
 * facts below don't move as the route's details arrive or the vehicle moves on. With its stops known,
 * the lines are a button that shows every stop below them (StopList), with where the vehicle is.
 */
export function TransitSummary({ feedId, trip, at, color }: { feedId: string; trip: TransitTrip; at: GeoPoint; color: string }) {
  const route = useTransitRoute(feedId, trip.route);
  const line = route ? transitLine(route, trip, at) : null;
  const stop = line?.stops[line.next] ?? null;
  const after = line && stop ? line.stops.length - 1 - line.next : 0;
  const [open, setOpen] = useState(false);
  const listId = useId();
  const canOpen = Boolean(line && line.stops.length > 1);
  const lines = (
    <>
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate font-medium">
          {route === undefined ? "Looking up its route…" : route === null ? "Route details not known" : route.name}
          {line?.towards && <span className="font-normal text-muted">, to {line.towards}</span>}
        </span>
        {canOpen && (
          <svg viewBox="0 0 12 12" className={`size-3 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      <div className="min-h-4 truncate text-muted">
        {stop && (
          <>
            {trip.at ? "At " : "Next stop: "}
            <span className="text-fg">{stop.name}</span>
          </>
        )}
      </div>
      <div className="min-h-4 truncate text-muted">
        {after > 0 && `Then ${after} more ${after === 1 ? "stop" : "stops"}${line?.towards ? ` to ${line.towards}` : ""}`}
      </div>
    </>
  );
  return (
    <section aria-label="Trip" className="mt-2 border-t border-line pt-2">
      {canOpen ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="-mx-1 block w-[calc(100%+0.5rem)] cursor-pointer rounded px-1 text-left hover:bg-line/40"
        >
          {lines}
        </button>
      ) : (
        lines
      )}
      {open && line && <StopList id={listId} line={line} at={trip.at} color={color} />}
    </section>
  );
}

/** One stop's row height, px: the line runs through every row. */
const ROW = 22;

/**
 * Every stop on the vehicle's pattern, top to bottom, on a line in its colour: the stops it has passed
 * faint, the one it's at filled, and the vehicle drawn on the line just before the stop it's going to.
 */
function StopList({ id, line, at, color }: { id: string; line: TransitLine; at: boolean; color: string }) {
  const { stops, next } = line;
  const known = next >= 0;
  // On opening, the summary scrolls to show the vehicle's stop: by its own scroll position, not
  // scrollIntoView(), which could scroll the canvas or the page too.
  const currentRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const row = currentRow.current;
    const box = row?.closest<HTMLElement>("[role=dialog]");
    if (!row || !box) return;
    const rowTop = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const wanted = rowTop - box.clientHeight / 2 + ROW / 2;
    if (rowTop + ROW > box.scrollTop + box.clientHeight || rowTop < box.scrollTop) box.scrollTop = Math.max(0, wanted);
  }, []);
  return (
    <>
      <p className="mt-1.5 flex items-center gap-1 text-muted">
        <svg viewBox="0 0 12 12" className="size-3 shrink-0" aria-hidden="true">
          <path d="M6 1.5v8M2.5 6.5 6 10l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        In order of travel{line.towards ? `, to ${line.towards}` : ""}
      </p>
      <ol id={id} aria-label={`Stops, in order of travel${line.towards ? ` to ${line.towards}` : ""}`} className="mt-1">
        {stops.map((s, i) => {
          const passed = known && i < next;
          const current = i === next;
          // The line's top half comes from the stop before; the bottom half goes on to the next.
          const topPassed = known && i <= next;
          const bottomPassed = known && i < next;
          return (
            <li key={`${s.id}-${i}`} ref={current ? currentRow : undefined} className="relative flex items-center pl-6" style={{ height: ROW }}>
              {i > 0 && (
                <span className="absolute top-0 left-[7px] h-1/2 w-[3px]" style={{ background: color, opacity: topPassed ? 0.35 : 1 }} aria-hidden="true" />
              )}
              {i < stops.length - 1 && (
                <span
                  className="absolute bottom-0 left-[7px] h-1/2 w-[3px]"
                  style={{ background: color, opacity: bottomPassed ? 0.35 : 1 }}
                  aria-hidden="true"
                />
              )}
              {/* Which way it travels: a chevron on the line between each stop and the next, except where the vehicle is drawn. */}
              {i < stops.length - 1 && !(known && !at && i === next - 1) && (
                <svg
                  viewBox="0 0 11 8"
                  className="absolute bottom-0 left-[3px] z-10 h-2 w-[11px] translate-y-1/2"
                  style={{ opacity: bottomPassed ? 0.45 : 1 }}
                  aria-hidden="true"
                >
                  <path d="M2 2l3.5 3.5L9 2" fill="none" stroke="var(--card)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M2 2l3.5 3.5L9 2" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              <span
                className={`absolute top-1/2 -translate-y-1/2 rounded-full border-2 ${current ? "left-[2px] size-[13px]" : "left-[4px] size-[9px]"}`}
                style={{ borderColor: color, background: current && at ? color : "var(--card)", opacity: passed ? 0.45 : 1 }}
                aria-hidden="true"
              />
              {/* On its way to this stop: the vehicle on the line between it and the one before. */}
              {current && !at && (
                <span
                  className="absolute top-0 left-[3px] z-20 size-[11px] -translate-y-1/2 rounded-full border-2 border-card"
                  style={{ background: color }}
                  aria-hidden="true"
                />
              )}
              <span className={`truncate ${current ? "font-medium text-fg" : passed ? "text-muted" : ""}`}>
                {s.name}
                {current && <span className="sr-only">{at ? " (it's here)" : " (next stop)"}</span>}
                {passed && <span className="sr-only"> (passed)</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
