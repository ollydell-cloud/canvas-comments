import { useState } from "react";
import type { GeoPoint } from "../../shared/protocol.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { MapCredit, MapTiles } from "./MapTiles.js";
import { MARKERS, markerFor } from "./markers.js";
import { type MapView, fitView, project } from "./widgetDraw.js";
import { duration } from "../time.js";
import { Tooltip } from "../Tooltip.js";

/** The track map's height, px: the route map's (ROUTE_MAP_HEIGHT in FlightRoute.tsx). */
export const TRAIL_MAP_HEIGHT = 112;
/** How strongly the track's oldest and newest segments are drawn: it fades as it gets older, as on the map. */
const OLDEST = 0.25;
const NEWEST = 0.9;

/**
 * Where a point has been, in its summary before its route: its stored positions (its trail, oldest
 * first) as dots on the basemap, joined by a line that fades with age, to the point now, with its
 * marker. Fitted once to them, and refitted only when the point leaves the view. Until it has
 * positions, a box of the same size says so.
 */
export function TrailMap({
  trail,
  at,
  now,
  w,
  color,
  shown = false,
  onShow,
}: {
  trail: readonly TrailPoint[];
  at: GeoPoint;
  now: number;
  w: number;
  color: string;
  /** The main view is fitted to this track (a click on it toggles it). */
  shown?: boolean;
  onShow?: () => void;
}) {
  const h = TRAIL_MAP_HEIGHT;
  const points = trail.map(([lat, lon]) => ({ lat, lon }));
  const last = points.at(-1);
  if (!last || last.lat !== at.lat || last.lon !== at.lon) points.push({ lat: at.lat, lon: at.lon });
  const [view, setView] = useState<MapView | null>(null);
  // Refitted while rendering when the point leaves the view (React's way to adjust state to props).
  const next = fitView(points, w, h, view);
  if (next !== view) setView(next);
  const [tiled, setTiled] = useState(false);
  if (!next || points.length < 2) {
    // The same size, so nothing moves when the first positions come.
    return (
      <figure className="m-0 mt-2 border-t border-line pt-2">
        <figcaption className="mb-1 text-fg">Track</figcaption>
        <div className="grid place-items-center rounded-md border border-dashed border-line text-muted" style={{ width: w, height: h }}>
          No earlier positions yet
        </div>
      </figure>
    );
  }
  const xy = points.map((p) => project(next, w, h, p));
  const here = xy.at(-1)!;
  const marker = markerFor(at);
  const label = shown ? "Show everything" : "Show this track";
  const drawn = (
    <div className="relative overflow-hidden rounded-md bg-bg" style={{ width: w, height: h }}>
      <MapTiles view={next} w={w} h={h} onReady={setTiled} />
      <svg className="absolute inset-0" width={w} height={h} role="img" aria-label={`Its last ${trail.length} positions, on a map`}>
        <g fill="none" style={{ stroke: color }} strokeWidth={2} strokeLinecap="round">
          {xy.slice(1).map((to, i) => {
            const from = xy[i]!;
            return <line key={i} x1={from.x} y1={from.y} x2={to.x} y2={to.y} opacity={OLDEST + ((NEWEST - OLDEST) * (i + 1)) / (xy.length - 1)} />;
          })}
        </g>
        {xy.slice(0, -1).map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={2.5} className="stroke-card" style={{ fill: color }} strokeWidth={1} />
        ))}
        {marker ? (
          <path
            d={MARKERS[marker.kind]}
            transform={`translate(${here.x} ${here.y}) rotate(${at.heading ?? 0}) scale(10)`}
            style={{ fill: color }}
            className="stroke-card"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            paintOrder="stroke"
            fillRule="evenodd"
          />
        ) : (
          <circle cx={here.x} cy={here.y} r={4} style={{ fill: color }} className="stroke-card" strokeWidth={2} />
        )}
      </svg>
      {tiled && <MapCredit />}
    </div>
  );
  const since = trail[0] ? duration(Math.round((now - trail[0][2]) / 60_000)) : null;
  return (
    <figure className="m-0 mt-2 border-t border-line pt-2">
      <figcaption className="mb-1 flex justify-between text-fg">
        <span>Track</span>
        <span className="text-muted">
          {trail.length} {trail.length === 1 ? "position" : "positions"}
          {since && `, the last ${since}`}
        </span>
      </figcaption>
      {onShow ? (
        <Tooltip label={label} detail={shown ? undefined : "Fits the main view to where it has been"}>
          <button
            type="button"
            aria-pressed={shown}
            aria-label={label}
            className={`block cursor-pointer rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${shown ? "ring-2 ring-accent" : "hover:ring-1 hover:ring-line"}`}
            onClick={onShow}
          >
            {drawn}
          </button>
        </Tooltip>
      ) : (
        drawn
      )}
    </figure>
  );
}
