import { useEffect, useState } from "react";
import { type RouteAirport, flightFeedId } from "../shared/protocol.js";
import { airlineFor } from "./aircraft.js";
import { routeLabel } from "./canvas/FlightRoute.js";
import { TailFin } from "./canvas/TailFin.js";
import { Link, widgetPath } from "./route.js";
import { looksLikeFlight } from "./flightNumber.js";

/** What the server's flight search answers (GET /api/flight, RouteBook.resolve()). */
export interface FlightMatch {
  callsign: string;
  airline: { icao: string; iata: string | null; name: string } | null;
  route: RouteAirport[] | null;
}

/** How long typing must pause before asking the server. */
const PAUSE_MS = 300;

/**
 * The flight a search names, from the server: undefined while asking (or not a flight number), null
 * when it isn't one the server can follow. Asks once typing pauses; a newer search wins.
 */
export function useFlightSearch(text: string): FlightMatch | null | undefined {
  const query = text.trim().toUpperCase();
  const asking = looksLikeFlight(query);
  const [answer, setAnswer] = useState<{ query: string; match: FlightMatch | null } | null>(null);
  useEffect(() => {
    if (!asking) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/flight?${new URLSearchParams({ q: query })}`, { signal: abort.signal })
        .then((r) => (r.ok ? (r.json() as Promise<FlightMatch>) : null))
        .then((match) => setAnswer({ query, match }))
        .catch(() => {
          if (!abort.signal.aborted) setAnswer({ query, match: null });
        });
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [asking, query]);
  if (!asking) return null;
  return answer?.query === query ? answer.match : undefined;
}

/**
 * A flight found by the search, as a card like a widget's, linking to its own map
 * (`/widgets/flight.<callsign>`): its callsign, airline with its tail fin, and route when known.
 * While the server is asked, the same card says so, so nothing below it moves when the answer comes.
 */
export function FlightCard({ query, match }: { query: string; match: FlightMatch | undefined }) {
  const card = "flex h-full min-h-[92px] gap-3 rounded-[10px] border border-line bg-card p-3.5";
  if (!match)
    return (
      <div className={`${card} items-center text-muted`} role="status">
        Looking up {query.trim().toUpperCase()}…
      </div>
    );
  const airline = airlineFor(match.callsign);
  return (
    <Link href={widgetPath(flightFeedId(match.callsign))} className={`group ${card} hover:border-accent focus-visible:outline-2 focus-visible:outline-accent`}>
      {airline ? <TailFin airline={airline} size={32} /> : <span className="size-8 shrink-0" aria-hidden="true" />}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium group-hover:text-accent">Flight {match.callsign}</span>
        <span className="text-[13px] text-muted">{match.airline?.name ?? airline?.name ?? "Airline not known"}</span>
        <span className="mt-1 text-xs text-muted">{match.route ? routeLabel(match.route) : "Route not known"}</span>
      </span>
    </Link>
  );
}
