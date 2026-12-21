import { AIRCRAFT_RADIUS_NM, type FeedEvent, type FeedInfo, type GeoPoint, type RouteAirport, airportByCode } from "../../shared/protocol.js";
import { type LatLon, greatCircle, routeNear, splitRoute } from "../../shared/geo.js";
import { type FeedData, latestEvents, orderedKeys, sortedKeys } from "../feeds.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { MARKERS, type MarkerKind, markerFor } from "./markers.js";
import { groupDrawColor, groupFor } from "./markerGroups.js";
import type { TransitLine } from "./transitPath.js";

/**
 * Drawing for the widgets that are pictures (map, chart): plain 2D canvas, no chart library. The
 * maths is pure and tested (widgetDraw.test.ts); the draw functions take the colours from the page
 * (widgetColors()), so they follow the theme.
 */

/** Colours for drawing, from the page's CSS variables (tokens.css). */
export interface DrawColors {
  card: string;
  /** The accent: the range an aircraft feed watches. */
  accent: string;
  text: string;
  muted: string;
  line: string;
  /** Categorical series colours, in fixed order (--series-1 …): a key's colour is its place in sortedKeys(). */
  series: string[];
  /** The dark theme: for colours chosen per theme, such as an airline's (markerGroups.ts). */
  dark: boolean;
}

export function widgetColors(): DrawColors {
  const css = getComputedStyle(document.documentElement);
  const get = (name: string) => css.getPropertyValue(name).trim();
  return {
    card: get("--card"),
    accent: get("--accent"),
    text: get("--text"),
    muted: get("--muted"),
    line: get("--border"),
    series: Array.from({ length: SERIES_SLOTS }, (_, i) => get(`--series-${i + 1}`)),
    dark: document.documentElement.dataset.theme === "dark",
  };
}

/** Series colour slots defined in tokens.css. */
export const SERIES_SLOTS = 8;
/** Lines a chart of a whole feed shows at most: more would be a tangle, and need more than direct labels. */
export const CHART_SERIES_MAX = 4;
/** How much time a chart shows at most, ending at the latest event; less while the page has less. */
export const CHART_WINDOW_MS = 2 * 60_000;

/** A key's colour slot: its place among the feed's keys, so it keeps its colour whatever else is shown. */
export function slotOf(feed: FeedData, key: string): number {
  return Math.max(0, sortedKeys(feed).indexOf(key)) % SERIES_SLOTS;
}

// ---------- Numbers ----------

/** A value for a label: whole numbers with separators, smaller ones with two decimals. */
export function formatValue(value: number): string {
  const abs = Math.abs(value);
  // Under 1 (a coin at $0.0476): four significant digits, not two decimals.
  if (abs > 0 && abs < 1) return value.toLocaleString("en", { maximumSignificantDigits: 4 });
  const digits = abs >= 1000 || Number.isInteger(value) ? 0 : abs >= 100 ? 1 : 2;
  return value.toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** A length of time, roughly: "45 s", "2 min". */
export function durationLabel(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
}

/** How long ago the chart's left edge is: "45 s ago", "2 min ago". */
export const agoLabel = (ms: number) => `${durationLabel(ms)} ago`;

/** "+0.50%", "−1.23%"; under 0.01% two significant digits ("−0.0043%"), so a small move doesn't read as none. */
export function formatPercent(value: number): string {
  const abs = Math.abs(value);
  const digits = abs > 0 && abs < 0.01 ? abs.toLocaleString("en", { maximumSignificantDigits: 2 }) : abs.toFixed(2);
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${digits}%`;
}

/** About `count` round tick values covering min to max (1, 2 or 5 times a power of ten apart). */
export function niceTicks(min: number, max: number, count = 3): number[] {
  if (!(max > min)) return [min];
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  // The round step whose tick count is nearest the one asked for.
  const step = [1, 2, 5, 10].map((m) => m * power).reduce((best, s) => (Math.abs((max - min) / s - count) < Math.abs((max - min) / best - count) ? s : best));
  const ticks = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) ticks.push(Number(t.toFixed(10)));
  return ticks;
}

/**
 * Moves labels (their centres, in pixels) apart so none are closer than `gap`, keeping their
 * order and staying between `min` and `max`: the names at the ends of a chart's lines.
 */
export function spreadLabels(ys: number[], gap: number, min: number, max: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const placed = order.map((o) => o.y);
  // Down from the top, pushing each below the one above; then up from the bottom, pulling back any pushed past `max`.
  for (let k = 0; k < placed.length; k++) placed[k] = Math.max(placed[k]!, k === 0 ? min : placed[k - 1]! + gap);
  for (let k = placed.length - 1; k >= 0; k--) placed[k] = Math.min(placed[k]!, k === placed.length - 1 ? max : placed[k + 1]! - gap);
  const out = Array.from({ length: ys.length }, () => 0);
  order.forEach((o, k) => (out[o.i] = placed[k]!));
  return out;
}

// ---------- Chart ----------

export interface Series {
  key: string;
  slot: number;
  /** [time, value] pairs, oldest first: raw values for one series, % change since the window's start for several. */
  points: [number, number][];
  /** The latest raw value, for its label. */
  latest: number;
}

export interface ChartData {
  series: Series[];
  /** Several series are indexed (% change), so one axis fits them all; one series shows its values. */
  indexed: boolean;
  start: number;
  end: number;
  /** Keys the chart leaves out (beyond CHART_SERIES_MAX). */
  hidden: number;
}

/** A price's or counter's number. */
export const valueOf = (event: FeedEvent): number | null =>
  event.kind === "price_tick" ? event.payload.price : event.kind === "counter" ? event.payload.value : null;

/**
 * What a chart shows: the widget's key, or the feed's first CHART_SERIES_MAX keys, over at most the
 * last CHART_WINDOW_MS before the latest event (the server's clock, so a page's wrong clock can't empty it).
 * A ranked feed (FeedInfo.ranked) shows its largest keys, in their own units rather than % change.
 */
export function chartData(feed: FeedData, key: string | null, ranked = false): ChartData {
  const all = orderedKeys(feed, ranked);
  const keys = key ? all.filter((k) => k === key) : all.slice(0, CHART_SERIES_MAX);
  let end = 0;
  let first = Infinity;
  for (const k of keys) {
    const events = feed.keys.get(k) ?? [];
    end = Math.max(end, events.at(-1)?.ts ?? 0);
    first = Math.min(first, events[0]?.ts ?? Infinity);
  }
  // The last CHART_WINDOW_MS, or all there is if that's less: a page that has just opened fills the width.
  const start = Math.max(end - CHART_WINDOW_MS, Number.isFinite(first) ? first : end);
  const indexed = keys.length > 1 && !ranked;
  const series: Series[] = [];
  for (const k of keys) {
    const raw: [number, number][] = [];
    for (const event of feed.keys.get(k) ?? []) {
      const v = valueOf(event);
      if (v !== null && event.ts >= start) raw.push([event.ts, v]);
    }
    if (raw.length === 0) continue;
    const base = raw[0]![1];
    const points = indexed ? raw.map(([t, v]): [number, number] => [t, base ? (v / base - 1) * 100 : 0]) : raw;
    series.push({ key: k, slot: slotOf(feed, k), points, latest: raw[raw.length - 1]![1] });
  }
  return { series, indexed, start, end, hidden: key ? 0 : Math.max(0, all.length - CHART_SERIES_MAX) };
}

/** The plot's margins, in CSS pixels: room for the value axis on the left and the line names on the right (at least). */
export const CHART_MARGIN = { left: 52, right: 84, top: 10, bottom: 22 };

/** Roughly how wide a character of the labels' 11 px font is, digits and capitals included. */
const LABEL_CHAR_PX = 6.6;
/** The gap before a label, and after it. */
const LABEL_PAD_PX = 16;

/** A line's name at its end: its key and latest value, or only the key when there isn't room. */
export function endLabel(s: { key: string; latest: number }, full: boolean): string {
  return full ? `${s.key} ${formatValue(s.latest)}` : s.key;
}

/**
 * The right margin: wide enough for the longest end label ("BTC-USD 47,097"), at least
 * CHART_MARGIN.right and at most 40% of the chart. `full` says whether labels fit with their value.
 */
export function chartRight(data: ChartData, w: number): { margin: number; full: boolean } {
  const width = (full: boolean) => Math.max(0, ...data.series.map((s) => endLabel(s, full).length)) * LABEL_CHAR_PX + LABEL_PAD_PX;
  const max = Math.max(CHART_MARGIN.right, w * 0.4);
  const full = width(true) <= max;
  return { margin: Math.min(max, Math.max(CHART_MARGIN.right, width(full))), full };
}

export interface ChartScale {
  x: (t: number) => number;
  y: (v: number) => number;
  /** Time at an x position: for hovering. */
  t: (x: number) => number;
  ticks: number[];
}

export function chartScale(data: ChartData, w: number, h: number): ChartScale {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of data.series) {
    for (const [, v] of s.points) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  if (!Number.isFinite(lo)) {
    lo = 0;
    hi = 1;
  }
  if (data.indexed) {
    // Keep "no change" in view.
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1;
  lo -= pad;
  hi += pad;
  const left = CHART_MARGIN.left;
  const right = w - chartRight(data, w).margin;
  const top = CHART_MARGIN.top;
  const bottom = h - CHART_MARGIN.bottom;
  const span = data.end - data.start || 1;
  return {
    x: (t) => left + ((t - data.start) / span) * (right - left),
    y: (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top),
    t: (x) => data.start + ((x - left) / (right - left || 1)) * span,
    ticks: niceTicks(lo, hi, 3),
  };
}

const FONT = '11px system-ui, -apple-system, "Segoe UI", sans-serif';

export function drawChart(ctx: CanvasRenderingContext2D, data: ChartData, w: number, h: number, colors: DrawColors, hoverT: number | null): void {
  ctx.clearRect(0, 0, w, h);
  ctx.font = FONT;
  if (data.series.length === 0) return;
  const scale = chartScale(data, w, h);
  const labels = chartRight(data, w);
  const left = CHART_MARGIN.left;
  const right = w - labels.margin;
  // Recessive grid: hairlines at the ticks, labels in the muted ink, tabular figures.
  ctx.lineWidth = 1;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const tick of scale.ticks) {
    const y = Math.round(scale.y(tick)) + 0.5;
    ctx.strokeStyle = colors.line;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = colors.muted;
    ctx.fillText(data.indexed ? formatPercent(tick) : formatValue(tick), left - 6, y);
  }
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillText(agoLabel(data.end - data.start), left, h - 6);
  ctx.textAlign = "right";
  ctx.fillText("now", right, h - 6);

  // The lines: 2px, round joins.
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const s of data.series) {
    ctx.strokeStyle = colors.series[s.slot]!;
    ctx.beginPath();
    s.points.forEach(([t, v], i) => (i ? ctx.lineTo(scale.x(t), scale.y(v)) : ctx.moveTo(scale.x(t), scale.y(v))));
    ctx.stroke();
  }

  // Each line named at its end, with its latest value: identity never by colour alone.
  const ends = data.series.map((s) => scale.y(s.points[s.points.length - 1]![1]));
  const labelYs = spreadLabels(ends, 14, CHART_MARGIN.top + 6, h - CHART_MARGIN.bottom - 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  data.series.forEach((s, i) => {
    const [t, v] = s.points[s.points.length - 1]!;
    const x = scale.x(t);
    ctx.fillStyle = colors.series[s.slot]!;
    ctx.beginPath();
    ctx.arc(x, scale.y(v), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colors.card; // a ring of the surface, so the dot stands off the line
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = colors.text;
    ctx.fillText(endLabel(s, labels.full), right + 10, labelYs[i]!);
  });

  if (hoverT !== null) {
    const x = Math.round(scale.x(hoverT)) + 0.5;
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, CHART_MARGIN.top);
    ctx.lineTo(x, h - CHART_MARGIN.bottom);
    ctx.stroke();
    for (const s of data.series) {
      const point = nearestPoint(s.points, hoverT);
      if (!point) continue;
      ctx.fillStyle = colors.series[s.slot]!;
      ctx.beginPath();
      ctx.arc(scale.x(point[0]), scale.y(point[1]), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = colors.card;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

/** The point nearest time `t` (points oldest first). */
export function nearestPoint(points: readonly [number, number][], t: number): [number, number] | null {
  let best: [number, number] | null = null;
  for (const p of points) if (!best || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
  return best;
}

// ---------- Map ----------

/**
 * What a map shows: its centre and zoom in Web Mercator, as web maps use: at zoom z the world
 * is 256 × 2^z pixels across. Positions are placed with the same maths, so they line up with the
 * basemap (basemap.ts, which converts the zoom for MapLibre).
 */
export interface MapView {
  lat: number;
  lon: number;
  zoom: number;
}

/** The world's size at zoom 0, in pixels. */
const WORLD = 256;
/** Web Mercator stops here: the world is square. */
const MAX_LAT = 85.05112878;
/** The smallest area a map fits, in world units: about 200 m, so one vehicle isn't zoomed into a street. */
const MIN_SPAN = 0.0015;
/** The deepest zoom a map fits to: streets, still with their names. */
export const MAX_MAP_ZOOM = 18;

/** A longitude as x on the world at zoom 0 (0 to 256, west to east). */
export function worldX(lon: number): number {
  return ((lon + 180) / 360) * WORLD;
}

/** A latitude as y on the world at zoom 0 (0 to 256, north to south). */
export function worldY(lat: number): number {
  const s = Math.sin((Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD;
}

function latitudeOf(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD))) * 180) / Math.PI;
}

/**
 * Each key's latest event in the order a table lists them: alerts newest first, a ranked feed's
 * largest first (people on each canvas), the rest by key. A map point's summary steps through the
 * same order (stepKey()).
 */
export function tableOrder(feed: FeedData, ranked = false, now = Date.now()): FeedEvent[] {
  const latest = latestEvents(feed, undefined, now);
  if (feed.kind === "status_event") return latest.sort((a, b) => b.ts - a.ts);
  if (ranked) {
    const rank = new Map(orderedKeys(feed, true).map((key, i) => [key, i]));
    return latest.sort((a, b) => rank.get(a.key)! - rank.get(b.key)!);
  }
  return latest.sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
}

/**
 * The key `step` places after (1) or before (−1) `current` in `keys`, wrapping round at either end.
 * Worked out from the keys as they are now, so keys added or gone since don't matter; a `current`
 * that's gone steps to the first or last. Null with no keys.
 */
export function stepKey(keys: readonly string[], current: string, step: 1 | -1): string | null {
  if (keys.length === 0) return null;
  const i = keys.indexOf(current);
  if (i < 0) return step === 1 ? keys[0]! : keys.at(-1)!;
  return keys[(i + step + keys.length) % keys.length]!;
}

/** Between a map and a summary below it. */
export const BELOW_GAP = 8;
/** A map (or 3D view) at least this much taller than wide shows a point's summary below itself, not over it. */
export const BELOW_MIN = 160;

/**
 * A map's height with a summary `needed` pixels tall below it, in a body `w` × `bodyH`: what's left
 * after the summary, but no taller than a square, and no shorter than 60% of a square (the summary
 * scrolls instead). Before the summary is measured (0), a square.
 */
export function mapHeight(w: number, bodyH: number, needed: number): number {
  const square = Math.min(w, bodyH);
  const left = needed ? bodyH - BELOW_GAP - needed : square;
  return Math.round(Math.max(square * 0.6, Math.min(square, left)));
}

/** Positions in the feed: each key's latest. */
export function mapPoints(feed: FeedData): FeedEvent<"geo_point">[] {
  return latestEvents(feed, "geo_point").filter((e) => e.kind === "geo_point");
}

/**
 * The area an aircraft feed watches, for its map before any aircraft are in it: the edges of its
 * circle, AIRCRAFT_RADIUS_NM around its point or airport. Null for other feeds and flights.
 */
export function homeArea(info: FeedInfo | undefined): { lat: number; lon: number }[] | null {
  const centre = info?.centre ?? (info?.airport ? airportByCode(info.airport) : undefined);
  if (!centre) return null;
  const dLat = (AIRCRAFT_RADIUS_NM * 1.852) / 111.2;
  const dLon = dLat / Math.max(0.05, Math.cos((centre.lat * Math.PI) / 180));
  return [
    { lat: centre.lat + dLat, lon: centre.lon },
    { lat: centre.lat - dLat, lon: centre.lon },
    { lat: centre.lat, lon: centre.lon - dLon },
    { lat: centre.lat, lon: centre.lon + dLon },
  ];
}

/** The circle an aircraft feed watches (homeArea()), its centre and radius, km; null for other feeds and flights. */
export function homeRange(info: FeedInfo | undefined): { lat: number; lon: number; radiusKm: number } | null {
  const centre = info?.centre ?? (info?.airport ? airportByCode(info.airport) : undefined);
  return centre ? { lat: centre.lat, lon: centre.lon, radiusKm: AIRCRAFT_RADIUS_NM * 1.852 } : null;
}

/** Points around a circle on the ground, `radiusKm` from `centre`: close enough to true over the 111 km an aircraft feed watches. */
export function rangeOutline(centre: { lat: number; lon: number }, radiusKm: number, segments = 96): { lat: number; lon: number }[] {
  const dLat = radiusKm / 111.2;
  const dLon = dLat / Math.max(0.05, Math.cos((centre.lat * Math.PI) / 180));
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return { lat: centre.lat + Math.cos(a) * dLat, lon: centre.lon + Math.sin(a) * dLon };
  });
}

/** The range an aircraft feed watches, on the map: a faint fill in the accent, edged in it. */
function drawRange(
  ctx: CanvasRenderingContext2D,
  range: { lat: number; lon: number; radiusKm: number },
  view: MapView,
  w: number,
  h: number,
  colors: DrawColors,
): void {
  ctx.beginPath();
  rangeOutline(range, range.radiusKm).forEach((p, i) => {
    const { x, y } = project(view, w, h, p);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.save();
  ctx.fillStyle = colors.accent;
  ctx.globalAlpha = colors.dark ? 0.12 : 0.08;
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.restore();
}

/**
 * A view moved so what it shows sits in the left `w − covered` pixels of a map `w` wide, rather
 * than its middle: for a map whose right side a panel covers.
 */
export function shiftedLeft(view: MapView, covered: number): MapView {
  return covered > 0 ? { ...view, lon: view.lon + (covered / 2 / 2 ** view.zoom / WORLD) * 360 } : view;
}

/** The zooms a person can zoom a map to: the whole world (about) to MAX_MAP_ZOOM's streets. */
export const MIN_USER_ZOOM = 1;

/** A longitude brought into −180 to 180, so a map panned round the world keeps working. */
const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/**
 * A view panned by `dx`, `dy` pixels of a map: what was under the pointer stays under it, so the
 * view's centre moves the other way. Its latitude stops at Web Mercator's edges.
 */
export function panView(view: MapView, dx: number, dy: number): MapView {
  const scale = 2 ** view.zoom;
  const y = Math.max(0, Math.min(WORLD, worldY(view.lat) - dy / scale));
  return { ...view, lat: latitudeOf(y), lon: wrapLon(view.lon - (dx / scale / WORLD) * 360) };
}

/**
 * A view zoomed by `by` levels (1 doubles the scale) about the point `x`, `y` of a map `w` × `h`
 * (its middle if not given), which stays where it is. The zoom stays within MIN_USER_ZOOM and MAX_MAP_ZOOM.
 */
export function zoomView(view: MapView, by: number, w: number, h: number, x = w / 2, y = h / 2): MapView {
  const zoom = Math.max(MIN_USER_ZOOM, Math.min(MAX_MAP_ZOOM, view.zoom + by));
  if (zoom === view.zoom) return view;
  const at = unproject(view, w, h, x, y);
  // Where that point would be at the new zoom, then panned back under the pointer.
  const moved = project({ ...view, zoom }, w, h, at);
  return panView({ ...view, zoom }, x - moved.x, y - moved.y);
}

/** How far inside a map's edge, in pixels, a point counts as in view for centreOn(). */
const IN_VIEW_MARGIN = 24;

/**
 * A view that shows `p` at its zoom: `view` itself while `p` is in the part of the map `w` × `h`
 * not covered on the right by `covered` pixels (a docked panel), else the same zoom centred on `p`
 * in that part. For a point without a route to fit, so going to it doesn't zoom into its street.
 */
export function centreOn(view: MapView, p: { lat: number; lon: number }, w: number, h: number, covered = 0): MapView {
  const at = project(view, w, h, p);
  const m = Math.min(IN_VIEW_MARGIN, (w - covered) / 4, h / 4);
  if (at.x >= m && at.x <= w - covered - m && at.y >= m && at.y <= h - m) return view;
  return shiftedLeft({ lat: p.lat, lon: p.lon, zoom: view.zoom }, covered);
}

/**
 * The view a map shows: the points with a margin, centred. `whole` rounds the zoom down to a whole
 * number. The current view is kept while every point is still inside it
 * and fitting again wouldn't zoom in by a whole level, so the map doesn't jitter, or fetch a new
 * image, as things move.
 */
export function fitView(points: readonly Pick<GeoPoint, "lat" | "lon">[], w: number, h: number, current: MapView | null, whole = false): MapView | null {
  if (points.length === 0 || w <= 0 || h <= 0) return current;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    const x = worldX(p.lon);
    const y = worldY(p.lat);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const spanX = Math.max(maxX - minX, MIN_SPAN) * 1.15;
  const spanY = Math.max(maxY - minY, MIN_SPAN) * 1.15;
  const fit = Math.min(MAX_MAP_ZOOM, Math.max(0, Math.log2(Math.min(w / spanX, h / spanY))));
  const zoom = whole ? Math.floor(fit) : fit;
  // Kept while every point is inside and fitting again wouldn't zoom in a whole level.
  if (current && (!whole || Number.isInteger(current.zoom)) && zoom - current.zoom < 1) {
    const scale = 2 ** current.zoom;
    const inside =
      (minX - worldX(current.lon)) * scale >= -w / 2 &&
      (maxX - worldX(current.lon)) * scale <= w / 2 &&
      (minY - worldY(current.lat)) * scale >= -h / 2 &&
      (maxY - worldY(current.lat)) * scale <= h / 2;
    if (inside) return current;
  }
  return { lat: latitudeOf((minY + maxY) / 2), lon: ((minX + maxX) / 2 / WORLD) * 360 - 180, zoom };
}

/** Where a position is in a map of `w` × `h` pixels showing `view`. */
export function project(view: MapView, w: number, h: number, p: { lat: number; lon: number }): { x: number; y: number } {
  const scale = 2 ** view.zoom;
  return { x: (worldX(p.lon) - worldX(view.lon)) * scale + w / 2, y: (worldY(p.lat) - worldY(view.lat)) * scale + h / 2 };
}

/** The position at `x`, `y` in a map of `w` × `h` pixels showing `view`: project()'s inverse. */
export function unproject(view: MapView, w: number, h: number, x: number, y: number): { lat: number; lon: number } {
  const scale = 2 ** view.zoom;
  return { lat: latitudeOf(worldY(view.lat) + (y - h / 2) / scale), lon: view.lon + (((x - w / 2) / scale) * 360) / WORLD };
}

export function drawMap(
  ctx: CanvasRenderingContext2D,
  points: readonly FeedEvent<"geo_point">[],
  view: MapView | null,
  w: number,
  h: number,
  colors: DrawColors,
  hoverKey: string | null,
  pickedKey: string | null,
  grid: boolean,
  trails: ReadonlyMap<string, readonly TrailPoint[]> | null = null,
  allRoutes = false,
  transit: TransitLine | null = null,
  airports: readonly MapAirport[] | null = null,
  hoverAirport: string | null = null,
  range: { lat: number; lon: number; radiusKm: number } | null = null,
): void {
  ctx.clearRect(0, 0, w, h);
  if (!view) return;
  // Without map tiles under it: a faint grid, so movement reads against something.
  if (grid) {
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const x = Math.round((w * i) / 6) + 0.5;
      const y = Math.round((h * i) / 6) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }
  if (range) drawRange(ctx, range, view, w, h, colors);
  // Each point's colour: its group's (markerGroups.ts), or the first series colour for a feed without groups.
  const colorOf = (e: FeedEvent<"geo_point">) => groupDrawColor(groupFor(e.feedId, e.payload.label), colors);
  // The airports the app watches, under everything else: those on a route drawn below are left to it.
  if (airports) {
    const routed = new Set<string>();
    for (const e of points) if (allRoutes || e.key === pickedKey) for (const a of e.payload.aircraft?.route ?? []) if (a.iata) routed.add(a.iata);
    drawAirports(ctx, airports, view, w, h, colors, routed, hoverAirport);
  }
  // Routes next, under the markers: the picked aircraft's, or every one's on a flight's own map (`allRoutes`),
  // and the picked transit vehicle's line (`transit`).
  for (const e of points) {
    const route = e.payload.aircraft?.route;
    if (route && (allRoutes || e.key === pickedKey)) drawRoute(ctx, route, e.payload, view, w, h, colorOf(e), colors);
    if (transit && e.key === pickedKey) drawTransitLine(ctx, transit, view, w, h, colorOf(e), colors);
  }
  // With one picked, the others fade back (OTHERS_ALPHA), so it and its route stand out; one pointed at stays clear.
  const dimming = pickedKey !== null && points.some((e) => e.key === pickedKey);
  const alphaOf = (e: FeedEvent<"geo_point">) => (dimming && e.key !== pickedKey && e.key !== hoverKey ? OTHERS_ALPHA : 1);
  // Trails next, under every marker.
  if (trails)
    for (const e of points) {
      ctx.globalAlpha = alphaOf(e);
      drawTrail(ctx, trails.get(e.key), e.payload, view, w, h, colorOf(e), e.key === pickedKey || e.key === hoverKey);
    }
  ctx.globalAlpha = 1;
  const draw = (e: FeedEvent<"geo_point">, picked: boolean) => {
    const { x, y } = project(view, w, h, e.payload);
    const color = colorOf(e);
    const marker = markerFor(e.payload);
    if (marker) return drawMarker(ctx, x, y, e.payload, marker, picked, picked || e.key === hoverKey, color, colors.card);
    const r = picked || e.key === hoverKey ? 6 : 4;
    if (picked) {
      // The one whose summary is open: a ring around it, on the card's colour so it shows on any map.
      ctx.beginPath();
      ctx.arc(x, y, r + 5, 0, Math.PI * 2);
      ctx.strokeStyle = colors.card;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (e.payload.heading !== null) {
      // Which way it's going: a short line ahead of the dot.
      const a = (e.payload.heading * Math.PI) / 180;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.sin(a) * (r + 6), y - Math.cos(a) * (r + 6));
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    // Stopped: hollow, so it reads without colour.
    ctx.fillStyle = e.payload.speed === 0 ? colors.card : color;
    ctx.fill();
    ctx.strokeStyle = e.payload.speed === 0 ? color : colors.card;
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  let picked: FeedEvent<"geo_point"> | null = null;
  for (const e of points) {
    if (e.key === pickedKey) picked = e;
    else {
      ctx.globalAlpha = alphaOf(e);
      draw(e, false);
    }
  }
  ctx.globalAlpha = 1;
  // Last, so it's on top, then the name of its next stop over everything.
  if (picked) draw(picked, true);
  if (picked && transit) drawStopName(ctx, transit, view, w, h, colors);
}

/** An airport an aircraft map marks (AIRPORTS in src/shared/airports.ts): its code and position, and its name and city for its tooltip. */
export interface MapAirport {
  code: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
}

/**
 * The airports the app watches (AIRPORTS), on an aircraft map: each a small grey dot ringed in the
 * card's colour, with its code beside it, so they read as places rather than aircraft. Codes that
 * would overlap one already drawn are left out (on a zoomed-out map many airports are close), and
 * so are the airports in `skip`, which a route draws itself. The one pointed at (`hover`) is drawn
 * stronger, with its code always.
 */
export function drawAirports(
  ctx: CanvasRenderingContext2D,
  airports: readonly MapAirport[],
  view: MapView,
  w: number,
  h: number,
  colors: DrawColors,
  skip: ReadonlySet<string> = new Set(),
  hover: string | null = null,
): void {
  ctx.save();
  ctx.font = "600 10px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const labels: { x: number; y: number; w: number }[] = [];
  const overlaps = (x: number, y: number, width: number) => labels.some((l) => x < l.x + l.w && x + width > l.x && Math.abs(y - l.y) < 12);
  // The one pointed at last, over the rest.
  const ordered = hover ? [...airports.filter((a) => a.code !== hover), ...airports.filter((a) => a.code === hover)] : airports;
  for (const a of ordered) {
    if (skip.has(a.code)) continue;
    const { x, y } = project(view, w, h, a);
    if (x < -30 || x > w + 30 || y < -10 || y > h + 10) continue;
    const pointed = a.code === hover;
    ctx.globalAlpha = pointed ? 1 : 0.75;
    ctx.beginPath();
    ctx.arc(x, y, pointed ? 4.5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = colors.muted;
    ctx.fill();
    ctx.strokeStyle = colors.card;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const width = ctx.measureText(a.code).width;
    if (!pointed && overlaps(x + 6, y, width)) continue;
    labels.push({ x: x + 6, y, w: width });
    // On a halo of the card's colour, so it reads on any map.
    ctx.strokeStyle = colors.card;
    ctx.lineWidth = 3;
    ctx.strokeText(a.code, x + 6, y);
    ctx.fillStyle = pointed ? colors.text : colors.muted;
    ctx.fillText(a.code, x + 6, y);
  }
  ctx.restore();
}

/** The airport drawn nearest `x`, `y` on a map, within `radius` pixels: for its tooltip and click. */
export function airportNear<T extends MapAirport>(
  airports: readonly T[],
  view: MapView | null,
  w: number,
  h: number,
  x: number,
  y: number,
  radius: number,
): T | null {
  if (!view) return null;
  let best: { airport: T; d: number } | null = null;
  for (const airport of airports) {
    const p = project(view, w, h, airport);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius && (!best || d < best.d)) best = { airport, d };
  }
  return best?.airport ?? null;
}

/** How strongly the other markers and trails are drawn while one is picked. */
const OTHERS_ALPHA = 0.3;

/**
 * A flight's route, through the aircraft: a faint line from where it left to where it is, and a
 * dashed one on to where it's going, each along great circles, with its airports as rings with
 * their codes beside them. Through the aircraft, since real flights detour from the direct path
 * (round closed airspace, weather). A route reaches far beyond an airport's map, so there it runs
 * off the edges, pointing the way.
 */
function drawRoute(
  ctx: CanvasRenderingContext2D,
  route: readonly RouteAirport[],
  at: LatLon,
  view: MapView,
  w: number,
  h: number,
  color: string,
  colors: DrawColors,
): void {
  // Longitudes running on from the aircraft, so a route across ±180° is drawn the way it flies.
  const near = routeNear(route, at);
  const { behind, ahead } = splitRoute(near, at);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.3;
  strokePath(ctx, behind, view, w, h);
  ctx.globalAlpha = 0.8;
  ctx.setLineDash([5, 4]);
  strokePath(ctx, ahead, view, w, h);
  ctx.restore();
  ctx.save();
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const a of near) {
    const { x, y } = project(view, w, h, a);
    if (x < -40 || x > w + 40 || y < -20 || y > h + 20) continue;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = colors.card;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Its code, on a halo of the card's colour so it reads on any map.
    const code = a.iata ?? a.code;
    ctx.strokeStyle = colors.card;
    ctx.lineWidth = 3;
    ctx.strokeText(code, x + 7, y);
    ctx.fillStyle = colors.text;
    ctx.fillText(code, x + 7, y);
  }
  ctx.restore();
}

/**
 * A line through `stops` along great circles. Longitudes carry on across ±180° (greatCircle()), and
 * each part starts where the last ended, so a path across the Pacific stays one line.
 */
/**
 * A transit vehicle's line (transitLine()): where it has come from faint, where it's going strong,
 * its stops as small dots (those it has passed faint), and the stop it's at or going to ringed
 * (named by drawStopName(), over the markers).
 */
function drawTransitLine(ctx: CanvasRenderingContext2D, line: TransitLine, view: MapView, w: number, h: number, color: string, colors: DrawColors): void {
  const stroke = (path: readonly LatLon[]) => {
    ctx.beginPath();
    path.forEach((p, i) => {
      const { x, y } = project(view, w, h, p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.3;
  stroke(line.behind);
  ctx.globalAlpha = 0.75;
  stroke(line.ahead);
  ctx.globalAlpha = 1;
  line.stops.forEach((s, i) => {
    const { x, y } = project(view, w, h, s);
    if (x < -10 || x > w + 10 || y < -10 || y > h + 10) return;
    const next = i === line.next;
    ctx.globalAlpha = line.next >= 0 && i < line.next ? 0.45 : 1;
    ctx.beginPath();
    ctx.arc(x, y, next ? 5 : 2.5, 0, Math.PI * 2);
    ctx.fillStyle = colors.card;
    ctx.fill();
    ctx.lineWidth = next ? 2.5 : 1.5;
    ctx.stroke();
  });
  ctx.restore();
}

/** The name of the stop a transit vehicle is at or going to, beside it on the side with room, on a halo of the card's colour. */
function drawStopName(ctx: CanvasRenderingContext2D, line: TransitLine, view: MapView, w: number, h: number, colors: DrawColors): void {
  const next = line.stops[line.next];
  if (!next) return;
  const { x, y } = project(view, w, h, next);
  ctx.save();
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const width = ctx.measureText(next.name).width;
  // On the side with room, and inside the map either way.
  const tx = Math.max(4, Math.min(w - 4 - width, x + 9 + width < w - 4 ? x + 9 : x - 9 - width));
  ctx.lineWidth = 4;
  ctx.strokeStyle = colors.card;
  ctx.strokeText(next.name, tx, y);
  ctx.fillStyle = colors.text;
  ctx.fillText(next.name, tx, y);
  ctx.restore();
}

function strokePath(ctx: CanvasRenderingContext2D, stops: readonly LatLon[], view: MapView, w: number, h: number): void {
  ctx.beginPath();
  let lonShift = 0;
  stops.slice(1).forEach((to, i) => {
    const from = stops[i]!;
    const path = greatCircle({ lat: from.lat, lon: from.lon + lonShift }, { lat: to.lat, lon: to.lon + lonShift });
    lonShift = path.at(-1)!.lon - to.lon;
    path.forEach((p, j) => {
      const { x, y } = project(view, w, h, p);
      if (i === 0 && j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
  });
  ctx.stroke();
}

/** Fainter towards the oldest end: from TRAIL_ALPHA_OLDEST to TRAIL_ALPHA_NEWEST (more for the picked or pointed-at one). */
const TRAIL_ALPHA_OLDEST = 0.08;
const TRAIL_ALPHA_NEWEST = 0.55;

/**
 * A light line through where a point has been (its trail, oldest first) to where it is now, each
 * segment a little stronger than the one before. Skips a segment across the date line, which would
 * cross the whole map.
 */
function drawTrail(
  ctx: CanvasRenderingContext2D,
  trail: readonly TrailPoint[] | undefined,
  now: { lat: number; lon: number },
  view: MapView,
  w: number,
  h: number,
  color: string,
  strong: boolean,
): void {
  if (!trail?.length) return;
  const path = trail.map(([lat, lon]) => ({ lat, lon }));
  const last = path[path.length - 1]!;
  if (last.lat !== now.lat || last.lon !== now.lon) path.push(now);
  if (path.length < 2) return;
  // Scaled by the alpha it's drawn at (fainter while another is picked).
  const base = ctx.globalAlpha;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = strong ? 3 : 2;
  // Flat ends: round ones overlap at each joint, which shows as darker dots at these alphas.
  ctx.lineCap = "butt";
  const boost = strong ? 1.6 : 1;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    if (Math.abs(a.lon - b.lon) > 180) continue;
    const from = project(view, w, h, a);
    const to = project(view, w, h, b);
    ctx.globalAlpha = base * Math.min(1, (TRAIL_ALPHA_OLDEST + ((TRAIL_ALPHA_NEWEST - TRAIL_ALPHA_OLDEST) * i) / (path.length - 1)) * boost);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  ctx.restore();
}

const markerPaths = new Map<MarkerKind, Path2D>();

/**
 * An aircraft or vehicle seen from above (markerFor()), nose along its heading, `size` pixels long:
 * filled with the series colour and outlined in the card's, or hollow when stopped. A helicopter
 * has its rotor's disc.
 */
function drawMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  p: GeoPoint,
  { kind, size }: { kind: MarkerKind; size: number },
  picked: boolean,
  large: boolean,
  color: string,
  card: string,
) {
  let path = markerPaths.get(kind);
  if (!path) markerPaths.set(kind, (path = new Path2D(MARKERS[kind])));
  const half = (size / 2) * (large ? 1.3 : 1);
  if (picked) {
    ctx.beginPath();
    ctx.arc(x, y, half + 5, 0, Math.PI * 2);
    ctx.strokeStyle = card;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const stopped = p.speed === 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(((p.heading ?? 0) * Math.PI) / 180);
  ctx.scale(half, half);
  ctx.lineJoin = "round";
  if (kind === "heli") {
    ctx.beginPath();
    ctx.arc(0, -0.2, 0.85, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    const base = ctx.globalAlpha;
    ctx.globalAlpha = base * 0.5;
    ctx.lineWidth = 1.25 / half;
    ctx.stroke();
    ctx.globalAlpha = base;
  }
  if (stopped) {
    // Hollow, so it reads without colour, as stopped dots do.
    ctx.fillStyle = card;
    ctx.fill(path);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 / half;
    ctx.stroke(path);
  } else {
    // The outline first, twice as wide, so half of it shows around the fill.
    ctx.strokeStyle = card;
    ctx.lineWidth = 3 / half;
    ctx.stroke(path);
    ctx.fillStyle = color;
    ctx.fill(path);
  }
  ctx.restore();
}

/** A heading in degrees as one of eight compass points: 0 is "N", 90 "E". */
export function compassPoint(heading: number): string {
  const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return points[Math.round((((heading % 360) + 360) % 360) / 45) % 8]!;
}

/** The point under (x, y), within `radius` pixels, nearest first. */
export function pointNear(points: readonly FeedEvent<"geo_point">[], view: MapView | null, w: number, h: number, x: number, y: number, radius: number) {
  if (!view) return null;
  let best: { event: FeedEvent<"geo_point">; d: number } | null = null;
  for (const event of points) {
    const p = project(view, w, h, event.payload);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius && (!best || d < best.d)) best = { event, d };
  }
  return best?.event ?? null;
}
