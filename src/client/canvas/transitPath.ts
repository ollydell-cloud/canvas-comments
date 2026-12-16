import type { TransitRoute, TransitStop, TransitTrip } from "../../shared/protocol.js";
import type { LatLon } from "../../shared/geo.js";
import { decodePolyline } from "../../shared/polyline.js";

export { decodePolyline };

/** Decoded shapes, by their text: a route's patterns are decoded once, not every frame. */
const decoded = new Map<string, LatLon[]>();
function pathOf(shape: string): LatLon[] {
  let path = decoded.get(shape);
  if (!path) {
    path = decodePolyline(shape);
    if (decoded.size > 400) decoded.clear();
    decoded.set(shape, path);
  }
  return path;
}

/** Squared distance on a flat map, in degrees with longitude scaled by latitude: enough to compare nearby things. */
function flat(a: LatLon, b: LatLon, cos: number): number {
  const dx = (a.lon - b.lon) * cos;
  const dy = a.lat - b.lat;
  return dx * dx + dy * dy;
}

/** The path's segment nearest `p` (its start index) and how near, squared, in flat degrees. */
export function nearestSegment(path: readonly LatLon[], p: LatLon): { index: number; d2: number } {
  const cos = Math.cos((p.lat * Math.PI) / 180);
  let best = { index: 0, d2: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const abx = (b.lon - a.lon) * cos;
    const aby = b.lat - a.lat;
    const len = abx * abx + aby * aby;
    const t = len > 0 ? Math.max(0, Math.min(1, ((p.lon - a.lon) * cos * abx + (p.lat - a.lat) * aby) / len)) : 0;
    const d2 = flat(p, { lat: a.lat + aby * t, lon: a.lon + (b.lon - a.lon) * t }, cos);
    if (d2 < best.d2) best = { index: i, d2 };
  }
  if (path.length === 1) best = { index: 0, d2: flat(p, path[0]!, cos) };
  return best;
}

/** A vehicle's line to draw: its pattern's path split where it is, its stops in order, and which is next. */
export interface TransitLine {
  behind: LatLon[];
  ahead: LatLon[];
  stops: (TransitStop & { id: string })[];
  /** The stop it's at or going to, as an index into `stops`; -1 when not known. */
  next: number;
  /** Whether it's at that stop. */
  at: boolean;
  /** Where it's going: the direction's destination, else its pattern's last stop. */
  towards: string | null;
}

/**
 * The vehicle's line on its route: the pattern it's most likely on, the ones in its direction that
 * call at its next stop first, then the most usual and nearest to where it is. Null when the route
 * has no pattern for it.
 */
export function transitLine(route: TransitRoute, trip: TransitTrip, at: LatLon): TransitLine | null {
  // The stop from the vehicle's own report, else from its timetable (a train's `next`).
  const stopId = trip.stop ?? route.next ?? null;
  const atStop = trip.stop ? trip.at : (route.at ?? false);
  let candidates = route.patterns.filter((p) => trip.direction === null || p.direction === trip.direction);
  const calling = stopId ? candidates.filter((p) => p.stops.includes(stopId)) : [];
  if (calling.length) candidates = calling;
  let best: { pattern: TransitRoute["patterns"][number]; path: LatLon[]; index: number; score: number } | null = null;
  for (const pattern of candidates) {
    const path = pathOf(pattern.shape);
    if (path.length < 2) continue;
    const { index, d2 } = nearestSegment(path, at);
    // About 100 m (in flat degrees, squared) for each step less usual: the usual pattern wins unless another is clearly nearer.
    const score = Math.sqrt(d2) + (pattern.typicality - 1) * 0.001;
    if (!best || score < best.score) best = { pattern, path, index, score };
  }
  if (!best) return null;
  const { pattern, path, index } = best;
  const stops = pattern.stops.flatMap((id) => {
    const s = route.stops[id];
    return s ? [{ id, ...s }] : [];
  });
  const direction = pattern.direction;
  return {
    behind: [...path.slice(0, index + 1), at],
    ahead: [at, ...path.slice(index + 1)],
    stops,
    next: stopId ? stops.findIndex((s) => s.id === stopId) : -1,
    at: atStop,
    towards: route.destinations?.[direction] ?? stops.at(-1)?.name ?? null,
  };
}
