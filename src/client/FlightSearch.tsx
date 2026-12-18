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

/** A flight's status now, as GET /api/flight sends it (FlightStatus in the server's adsbLol.ts). */
export interface FlightStatus {
  state: "airborne" | "ground" | "unseen";
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  lat: number | null;
  lon: number | null;
  type: string | null;
  reg: string | null;
  at: number | null;
}

const num = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** One line for the card: "Airborne · 11,000 m · 850 km/h · 2 min ago". */
export function statusSummary(status: FlightStatus | null | undefined, now = Date.now()): { label: string; detail: string } {
  if (!status) return { label: "Status unavailable", detail: "" };
  if (status.state === "unseen") return { label: "Not flying right now", detail: "No receiver is hearing this flight" };
  const parts: string[] = [];
  if (status.state === "airborne" && status.altitude !== null) parts.push(`${num.format(Math.round(status.altitude / 10) * 10)} m`);
  if (status.speed !== null && status.speed >= 1) parts.push(`${num.format(status.speed)} km/h`);
  if (status.heading !== null && status.state === "airborne") parts.push(`heading ${num.format(status.heading)}°`);
  if (status.at !== null) {
    const s = Math.max(0, Math.round((now - status.at) / 1000));
    parts.push(s < 60 ? "just now" : `${Math.round(s / 60)} min ago`);
  }
  const plane = [status.type, status.reg].filter(Boolean).join(" · ");
  if (plane) parts.unshift(plane);
  return { label: status.state === "ground" ? "On the ground" : "Airborne", detail: parts.join(" · ") };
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
 * A flight's status now, from the server (GET /api/flight/status): undefined while asking, null when
 * it can't be had. Asked after the card is shown, so the card doesn't wait on adsb.lol.
 */
export function useFlightStatus(callsign: string | null): FlightStatus | null | undefined {
  const [answer, setAnswer] = useState<{ callsign: string; status: FlightStatus | null } | null>(null);
  useEffect(() => {
    if (!callsign) return;
    const abort = new AbortController();
    fetch(`/api/flight/status?${new URLSearchParams({ callsign })}`, { signal: abort.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ status: FlightStatus | null }>) : null))
      .then((body) => setAnswer({ callsign, status: body?.status ?? null }))
      .catch(() => {
        if (!abort.signal.aborted) setAnswer({ callsign, status: null });
      });
    return () => abort.abort();
  }, [callsign]);
  if (!callsign) return null;
  return answer?.callsign === callsign ? answer.status : undefined;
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
  return <FoundFlight match={match} />;
}

function FoundFlight({ match }: { match: FlightMatch }) {
  const card = "flex h-full min-h-[92px] gap-3 rounded-[10px] border border-line bg-card p-3.5";
  const airline = airlineFor(match.callsign);
  const raw = useFlightStatus(match.callsign);
  const status = statusSummary(raw);
  const dot = raw?.state === "airborne" ? "bg-green-500" : raw?.state === "ground" ? "bg-amber-500" : "bg-muted";
  return (
    <Link href={widgetPath(flightFeedId(match.callsign))} className={`group ${card} hover:border-accent focus-visible:outline-2 focus-visible:outline-accent`}>
      {airline ? <TailFin airline={airline} size={32} /> : <span className="size-8 shrink-0" aria-hidden="true" />}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium group-hover:text-accent">Flight {match.callsign}</span>
        <span className="text-[13px] text-muted">{match.airline?.name ?? airline?.name ?? "Airline not known"}</span>
        <span className="mt-1 text-xs text-muted">{match.route ? routeLabel(match.route) : "Route not known"}</span>
        {raw === undefined ? (
          <span className="mt-1.5 flex flex-col gap-1.5" role="status" aria-label="Looking up status">
            <span className="h-3.5 w-24 rounded bg-line motion-safe:animate-pulse" />
            <span className="h-3 w-48 max-w-full rounded bg-line motion-safe:animate-pulse" />
          </span>
        ) : (
          <span className="mt-1 flex items-start gap-1.5 text-[13px]">
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
            <span>
              <span className="font-medium">{status.label}</span>
              {status.detail && <span className="block text-xs text-muted">{status.detail}</span>}
            </span>
          </span>
        )}
      </span>
    </Link>
  );
}
