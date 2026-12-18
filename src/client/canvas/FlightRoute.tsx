import { useState } from "react";
import type { GeoPoint, RouteAirport } from "../../shared/protocol.js";
import { type LatLon, greatCircle, minutesToArrival, routeNear, routeProgress, splitRoute } from "../../shared/geo.js";
import { countryName } from "../airports.js";
import { clock, duration } from "../time.js";
import { Tooltip } from "../Tooltip.js";
import { formatDistance, useUnitSystem } from "../speedUnits.js";
import { MARKERS, markerFor } from "./markers.js";
import { type MapView, fitView, project } from "./widgetDraw.js";
import { MapCredit, MapTiles } from "./MapTiles.js";

/** The code people know an airport by: IATA (CMN), else ICAO (GMMN). */
export const airportCode = (a: RouteAirport) => a.iata ?? a.code;
/** Where an airport is, in a word: its city, else its name. */
export const airportPlace = (a: RouteAirport) => a.city ?? a.name;

/** A route in a line: "Casablanca (CMN) → Cairo (CAI)", with any stops between. */
export function routeLabel(route: readonly RouteAirport[]): string {
  return route.map((a) => `${airportPlace(a)} (${airportCode(a)})`).join(" → ");
}

/**
 * How far along its route an aircraft is: a bar filled to `flown`, with the aircraft's own marker
 * (markerFor(), its type's shape) flying along it, nose at the point reached. Near the start the
 * marker stays whole inside the bar's start. In the summary (RouteSummary) and the table's Left column.
 */
export function RouteBar({
  flown,
  at,
  size,
  className = "",
}: {
  flown: number;
  at: GeoPoint;
  /** The marker's length, px. */ size: number;
  className?: string;
}) {
  const percent = Math.round(flown * 100);
  const marker = markerFor(at);
  return (
    <div
      className={`relative h-1 rounded-full bg-line ${className}`}
      role="progressbar"
      aria-label="Distance flown"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      title={`${percent}% flown`}
    >
      <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${flown * 100}%` }} />
      {marker ? (
        // Nose up in MARKERS, turned to point along the bar; the box ends at the nose (x = 1 once turned).
        <svg
          width={(size * 2.1) / 2.2}
          height={size}
          viewBox="-1.1 -1.1 2.1 2.2"
          aria-hidden="true"
          className="absolute top-1/2 -translate-x-full -translate-y-1/2 overflow-visible"
          style={{ left: `max(${(size * 2.1) / 2.2}px, ${flown * 100}%)` }}
        >
          {/* An outline in the card's colour under the whole shape (its parts overlap), so it stands off the bar. */}
          <g transform="rotate(90)">
            <path d={MARKERS[marker.kind]} className="fill-card stroke-card" strokeWidth={0.3} strokeLinejoin="round" />
            <path d={MARKERS[marker.kind]} className="fill-accent" />
          </g>
        </svg>
      ) : (
        <div
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-accent"
          style={{ left: `${flown * 100}%` }}
        />
      )}
    </div>
  );
}

/**
 * A flight's route in its summary: where it left and where it's going, with any stops, a bar showing
 * how far along it is, the distance left, and roughly when it lands (minutesToArrival: at its speed
 * now, in the viewer's time); then a small map of the whole route with the aircraft on it (RouteMap).
 * Each airport's full name and country on hover. `collapsible` (on a phone): the map is hidden until
 * the route's details are tapped, and opens under them, so nothing above them moves.
 */
export function RouteSummary({
  route,
  at,
  now,
  width,
  color,
  collapsible = false,
  onShowRoute,
  routeShown = false,
}: {
  route: readonly RouteAirport[];
  at: GeoPoint;
  now: number;
  width: number;
  color: string;
  collapsible?: boolean;
  /** Clicking the route's map fits the main map to the route, or (`routeShown`) back to everything. */
  onShowRoute?: () => void;
  routeShown?: boolean;
}) {
  const from = route[0]!;
  const to = route.at(-1)!;
  const stops = route.slice(1, -1);
  const { leftKm, flown } = routeProgress(route, at);
  const minutes = minutesToArrival(leftKm, at.speed, at.aircraft?.ground);
  const [open, setOpen] = useState(false);
  const [system] = useUnitSystem();
  // Keyed by the route, so another aircraft's starts with its own view.
  const drawn = <RouteMap key={route.map((a) => a.code).join("-")} route={route} at={at} w={width} h={ROUTE_MAP_HEIGHT} color={color} />;
  const label = routeShown ? "Show everything on the map" : "Show this route on the map";
  const map = onShowRoute ? (
    <Tooltip label={label} detail={routeShown ? undefined : "Fits the main map to its airports and the aircraft"}>
      <button
        type="button"
        aria-pressed={routeShown}
        aria-label={label}
        className={`block cursor-pointer rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${routeShown ? "ring-2 ring-accent" : "hover:ring-1 hover:ring-line"}`}
        onClick={onShowRoute}
      >
        {drawn}
      </button>
    </Tooltip>
  ) : (
    drawn
  );
  const details = (
    <>
      <div className="flex items-start justify-between gap-2">
        <Airport airport={from} />
        <Airport airport={to} end />
      </div>
      <RouteBar flown={flown} at={at} size={16} className="mt-2" />
      <div className="mt-1.5 flex justify-between gap-2 text-muted">
        <span className="tabular-nums">{formatDistance(leftKm, system, 10)} to go</span>
        {stops.length > 0 && <span className="truncate">via {stops.map(airportCode).join(", ")}</span>}
      </div>
      {/* Always there, empty when it can't say, so the facts below don't jump as the speed changes. */}
      <div className="min-h-4 text-muted">
        {minutes != null && (
          <Tooltip label="Estimated arrival" detail="From the distance left and its speed now, with time to land. Winds and holding can change it.">
            <span className="tabular-nums" tabIndex={0}>
              Lands in about {duration(minutes)}, around {clock(now + minutes * 60_000, { zone: true })}
            </span>
          </Tooltip>
        )}
      </div>
    </>
  );
  if (!collapsible)
    return (
      // Its details first, then its map, as on a phone once opened.
      <section aria-label="Route" className="mt-2 border-t border-line pt-2">
        {details}
        <div className="mt-2">{map}</div>
      </section>
    );
  return (
    <section aria-label="Route" className="mt-2 border-t border-line pt-2">
      {/* A div with a button's role: the airports inside have their own tooltips. */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={open ? "Hide the route's map" : "Show the route's map"}
        className="-mx-1 cursor-pointer rounded-md px-1 py-0.5 hover:bg-bg"
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(!open);
          }
        }}
      >
        {details}
        <div className="flex justify-center text-muted" aria-hidden="true">
          <svg className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} viewBox="0 0 24 24">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      {open && map}
    </section>
  );
}

/**
 * The route's place in an aircraft's summary before its route is known, the same height as
 * `RouteSummary` (the same rows, with blank text), so nothing below it moves when the route comes.
 * `waiting`: it may still come (the server fetches an airline's routes when first needed), so the
 * rows pulse; otherwise it says there's none.
 */
export function RoutePlaceholder({ width, collapsible = false, waiting }: { width: number; collapsible?: boolean; waiting: boolean }) {
  // Text of about the right length, hidden behind a bar of its own size.
  const bar = "rounded bg-line text-transparent select-none motion-safe:animate-pulse";
  return (
    <section aria-label="Route" aria-busy={waiting} className="relative mt-2 border-t border-line pt-2">
      {/* Once there's no route, the rows keep their room but don't show: a quiet box with the words instead. */}
      <div aria-hidden="true" className={`${collapsible ? "-mx-1 px-1 py-0.5 " : ""}${waiting ? "" : "invisible"}`}>
        <div className="flex items-start justify-between gap-2">
          {[false, true].map((end) => (
            <div key={String(end)} className={`flex flex-col ${end ? "items-end" : ""}`}>
              <span className={`text-sm font-semibold ${bar}`}>XXX</span>
              <span className={bar}>Somewhere</span>
            </div>
          ))}
        </div>
        <div className={`mt-1.5 h-1 ${bar}`} />
        <div className="mt-1.5 flex">
          <span className={bar}>0,000 km to go</span>
        </div>
        <div className="min-h-4" />
        {collapsible && <div className="h-4" />}
        {!collapsible && <div className={`mt-2 ${bar}`} style={{ width, height: ROUTE_MAP_HEIGHT }} />}
      </div>
      {waiting ? (
        <p className="sr-only">Looking for the route</p>
      ) : (
        <p className="absolute inset-x-0 top-2 bottom-0 grid place-items-center rounded-md border border-dashed border-line px-2 text-center text-muted">
          Route not known for this flight
        </p>
      )}
    </section>
  );
}

function Airport({ airport, end = false }: { airport: RouteAirport; end?: boolean }) {
  const country = airport.country ? countryName(airport.country) : null;
  return (
    <Tooltip label={airport.name} detail={[airport.city, country].filter(Boolean).join(", ")}>
      <div className={`flex min-w-0 flex-col ${end ? "items-end text-right" : ""}`} tabIndex={0}>
        <span className="text-sm font-semibold tabular-nums">{airportCode(airport)}</span>
        <span className="max-w-32 truncate text-muted">{airportPlace(airport)}</span>
      </div>
    </Tooltip>
  );
}

/** The route map's height in the summary, px: wide and short, as most routes are. */
const ROUTE_MAP_HEIGHT = 112;

/** A great-circle path through `stops` as SVG path data, in the map's pixels; longitudes run on past ±180°. */
function pathData(stops: readonly LatLon[], view: MapView, w: number, h: number): string {
  let d = "";
  let lonShift = 0;
  stops.slice(1).forEach((to, i) => {
    const from = stops[i]!;
    const path = greatCircle({ lat: from.lat, lon: from.lon + lonShift }, { lat: to.lat, lon: to.lon + lonShift }, 50);
    lonShift = path.at(-1)!.lon - to.lon;
    path.forEach((p, j) => {
      const { x, y } = project(view, w, h, p);
      d += `${i === 0 && j === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    });
  });
  return d;
}

/**
 * A small map of a flight's whole route, as on a flight's own map: a faint line from where it left
 * to the aircraft, a dashed one on to where it's going, the airports as rings with their codes, and
 * the aircraft turned to its heading, over OpenStreetMap's tiles (MapTiles). The view fits the
 * airports and the aircraft, and is kept while they stay in it, so the tiles aren't fetched again
 * at every update.
 */
function RouteMap({ route, at, w, h, color }: { route: readonly RouteAirport[]; at: GeoPoint; w: number; h: number; color: string }) {
  const [view, setView] = useState<MapView | null>(null);
  // Refitted while rendering when the aircraft leaves the view (React's way to adjust state to props).
  // Longitudes running on from the aircraft, so a route across ±180° fits the way it flies (routeNear()).
  const near = routeNear(route, at);
  const next = fitView([...near, at], w, h, view);
  if (next !== view) setView(next);
  const [tiled, setTiled] = useState(false);
  if (!next) return null;
  const { behind, ahead } = splitRoute(near, at);
  const plane = project(next, w, h, at);
  const marker = markerFor(at);
  return (
    <div className="relative overflow-hidden rounded-md bg-bg" style={{ width: w, height: h }}>
      <MapTiles view={next} w={w} h={h} onReady={setTiled} />
      <svg className="absolute inset-0" width={w} height={h} aria-hidden="true">
        <g fill="none" style={{ stroke: color }} strokeWidth={1.5}>
          <path d={pathData(behind, next, w, h)} opacity={0.4} />
          <path d={pathData(ahead, next, w, h)} strokeDasharray="5 4" opacity={0.9} />
        </g>
        {near.map((a) => {
          const { x, y } = project(next, w, h, a);
          return (
            <g key={a.code}>
              <circle cx={x} cy={y} r={3.5} className="fill-card" style={{ stroke: color }} strokeWidth={2} />
              <text x={x} y={y - 7} textAnchor="middle" className="fill-fg stroke-card text-[10px] font-semibold" strokeWidth={3} paintOrder="stroke">
                {airportCode(a)}
              </text>
            </g>
          );
        })}
        {marker ? (
          <path
            d={MARKERS[marker.kind]}
            transform={`translate(${plane.x} ${plane.y}) rotate(${at.heading ?? 0}) scale(10)`}
            style={{ fill: color }}
            className="stroke-card"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            paintOrder="stroke"
            fillRule="evenodd"
          />
        ) : (
          <circle cx={plane.x} cy={plane.y} r={4} style={{ fill: color }} className="stroke-card" strokeWidth={2} />
        )}
      </svg>
      {tiled && <MapCredit />}
    </div>
  );
}
