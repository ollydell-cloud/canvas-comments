import { Suspense, lazy, memo, use, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useWheelScroll } from "./wheelScroll.js";
import { MOTION_FRAME_MS, forecasts, motionFor } from "./motion.js";
import {
  type FeedEvent,
  type FeedKind,
  LIMITS,
  STATUS_LEVELS,
  type StatusLevel,
  GEO_WORDS,
  TOP_SPEED,
  type Widget,
  type WidgetView,
  feedInfo,
  isAircraftFeed,
  FLIGHT_FEED,
  airportFeedId,
  type GeoPoint,
  type RouteAirport,
  viewsFor,
} from "../../shared/protocol.js";
import { pausedAfterMs } from "../../shared/feeds.js";
import { Tooltip } from "../Tooltip.js";
import { AirportButton } from "./AirportPicker.js";
import { PointSummary, dockedCover } from "./PointSummary.js";
import { searchRows } from "./tableSearch.js";
import { minutesToArrival, routeNear, routeProgress } from "../../shared/geo.js";
import { clock, clockSeconds, duration, zoneName } from "../time.js";
import { RouteBar, airportCode, airportPlace, routeLabel } from "./FlightRoute.js";
import { transitLine } from "./transitPath.js";
import { useTransitRoute } from "../transit.js";
import { groupColor, groupCounts, groupFor, rankGroups } from "./markerGroups.js";
import { airlineFor, aircraftType } from "../aircraft.js";
import { MARKERS, type MarkerKind, VEHICLE_NAMES, markerFor } from "./markers.js";
import { TailFin } from "./TailFin.js";
import { MapCredit, MapTiles } from "./MapTiles.js";
import { MapWeather } from "./MapWeather.js";
import { LayerKey, LayersControl, type LayersChoice, NO_LAYER, useWeather } from "./Weather.js";
import { layerInfo } from "./weatherLayer.js";
import { type SceneArea, sceneArea } from "./flight3d.js";
import {
  type SpeedUnit,
  UNIT_LABELS,
  UNIT_NAMES,
  type UnitSystem,
  formatAltitude,
  formatDistance,
  formatSpeed,
  nextUnit,
  shownUnit,
  useSpeedUnit,
  useUnitSystem,
} from "../speedUnits.js";
import { useDragCursor } from "../dragCursor.js";
import { type FeedData, type FeedStore, orderedKeys } from "../feeds.js";
import { STILL, TOUCH, WIDE, useMediaQuery } from "../media.js";
import { useTheme } from "../theme.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { registerSnapshot } from "./thumbnail.js";
import {
  type MapView as MapArea,
  CHART_MARGIN,
  chartData,
  chartRight,
  chartScale,
  drawChart,
  drawMap,
  durationLabel,
  fitView,
  shiftedLeft,
  formatPercent,
  formatValue,
  mapPoints,
  project,
  nearestPoint,
  pointNear,
  slotOf,
  stepKey,
  tableOrder,
  BELOW_GAP,
  BELOW_MIN,
  mapHeight,
  valueOf,
  widgetColors,
  homeArea,
  homeRange,
} from "./widgetDraw.js";
import { MAX_MAP_ZOOM, MIN_USER_ZOOM, airportNear, centreOn, compassPoint, panView, zoomView } from "./widgetDraw.js";
import { AIRPORTS } from "../../shared/airports.js";
import { navigate, widgetPath } from "../route.js";
import { WorldContext, snapPoint, snapSize } from "./world.js";

/** Each view's name, in menus and labels. */
export const VIEW_NAMES: Record<WidgetView, string> = { map: "Map", chart: "Chart", table: "Table", kpi: "Number", "3d": "3D" };

/** Aircraft in 3D, with three.js: loaded only when a widget shows it. */
const Flights3D = lazy(() => import("./Flights3D.js"));

/** "Prices (simulated) · Chart": the widget's name, above its frame and for screen readers. */
export function widgetLabel(widget: Pick<Widget, "feedId" | "view" | "key">): string {
  const feed = feedInfo(widget.feedId)?.name ?? "Unknown feed";
  return `${feed}${widget.key ? ` · ${widget.key}` : ""} · ${VIEW_NAMES[widget.view]}`;
}

/** Widgets as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function widgetItems(widgets: readonly Widget[]): CanvasItem[] {
  return widgets.map((w) => ({ id: w.id, kind: "widget", label: widgetLabel(w), feedId: w.feedId, view: w.view, x: w.x, y: w.y, w: w.w, h: w.h }));
}

/** The view a widget gets on a new feed: its own if that suits the feed, or the feed's first. */
export function viewFor(feedId: string, current: WidgetView): WidgetView {
  const views = viewsFor(feedId);
  return views.includes(current) ? current : views[0]!;
}

/** Room around a widget's content, and its header's height, in world units. */
const PAD = 12;
const HEADER = 32;
/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** The drawing's resolution: more than the screen's, so it stays sharp when zoomed in a little. */
const resolution = () => Math.min(3, (window.devicePixelRatio || 1) * 1.5);

/** Re-renders when the feed changes; returns its data (mutated in place: read it now, don't keep it). */
/** A map at least this wide (CSS pixels) shows a point's summary as a panel at its right, leaving most of the map in view. */
const DOCK_MIN_WIDTH = 560;

function useFeed(feeds: FeedStore, feedId: string): FeedData | undefined {
  useSyncExternalStore(
    (cb) => feeds.subscribe(feedId, cb),
    () => feeds.versionOf(feedId),
  );
  return feeds.get(feedId);
}

export interface WidgetHandlers {
  onSelect: (id: string | null) => void;
  /** Moves or resizes a widget; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  onResize: (id: string, w: number, h: number) => Promise<unknown> | null;
  /** Changes how a widget shows its feed: its view, or the one key it shows. */
  onSetup: (id: string, fields: { view?: WidgetView; key?: string | null; feedId?: string }) => void;
  /** A click on a widget with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends WidgetHandlers {
  widgets: readonly Widget[];
  feeds: FeedStore;
  tool: Tool;
  selectedId: string | null;
  /** Locked by someone else, or not connected: widgets can't be changed. */
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here. */
  lockedIds: ReadonlySet<string>;
  /** Each note's, diagram's and widget's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's live data widgets, in world space, stacked with the notes and diagrams by `layers`. */
export function WidgetsLayer({ widgets, selectedId, layers, lockedIds, ...rest }: LayerProps) {
  return (
    <>
      {widgets.map((widget) => (
        <WidgetFrame
          key={widget.id}
          widget={widget}
          layer={layers.get(widget.id) ?? 0}
          selected={widget.id === selectedId}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(widget.id)}
        />
      ))}
    </>
  );
}

interface FrameProps extends WidgetHandlers {
  widget: Widget;
  feeds: FeedStore;
  layer: number;
  selected: boolean;
  tool: Tool;
  readOnly: boolean;
}

const WidgetFrame = memo(function WidgetFrame({ widget, feeds, layer, selected, tool, readOnly, onSelect, onMove, onResize, onSetup, onComment }: FrameProps) {
  const world = use(WorldContext);
  /** Where and how big it's shown while dragged or resized, and until the server has the change. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const [sizing, setSizing] = useState<{ w: number; h: number } | null>(null);
  // `pansMap`: pressed on a map that pans, which a drag pans instead of moving the widget (`panned` once it has).
  const press = useRef<{
    start: { x: number; y: number };
    grab: { x: number; y: number };
    at: { x: number; y: number } | null;
    pansMap: boolean;
    panned?: boolean;
  } | null>(null);
  const resize = useRef<{ start: { x: number; y: number }; size: { w: number; h: number } | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? widget.x;
  const y = dragAt?.y ?? widget.y;
  const w = sizing?.w ?? widget.w;
  const h = sizing?.h ?? widget.h;
  const label = widgetLabel(widget);
  // The point chosen: a table row to show on the map (showOnMap()), or the one whose summary is open
  // on the map or in 3D. Kept when the view changes, so the next view opens focused on it; another feed forgets it.
  const [pick, setPick] = useState<string | null>(null);
  const showOnMap = (key: string) => {
    setPick(key);
    onSetup(widget.id, { view: "map" });
  };
  // A weather layer on an aircraft map or 3D view: this person's, kept when the view changes, so both show it.
  const [layers, setLayers] = useState<LayersChoice>(NO_LAYER);
  // The table's search: this person's, not saved. Kept when the view changes; another feed clears it.
  const [search, setSearch] = useState("");
  const setup: WidgetHandlers["onSetup"] = (id, fields) => {
    if (fields.feedId) {
      setSearch("");
      setPick(null);
    }
    onSetup(id, fields);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("a, button, input, select, [data-resize], [data-show-on-map]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    // A drag on a map that pans (data-pans) pans it rather than moving the widget; a click still selects or comments.
    const pansMap = Boolean((e.target as Element).closest("[data-pans]"));
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - widget.x, y: grab.y - widget.y }, at: null, pansMap };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p) return;
    if (p.pansMap) {
      if (Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) > CLICK_SLOP) p.panned = true;
      return;
    }
    if (readOnly) return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = world.place(at.x - p.grab.x, at.y - p.grab.y);
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.panned) return;
    if (p.at) {
      const sent = onMove(widget.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null));
      onSelect(widget.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(widget.id);
  };

  // The corner handle: drag to resize, within the limits.
  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { start: world.toWorld(e.clientX, e.clientY), size: null };
  };
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resize.current;
    if (!r) return;
    const at = world.toWorld(e.clientX, e.clientY);
    const clamp = (v: number) => world.size(v, LIMITS.widgetSizeMin, LIMITS.widgetSizeMax);
    r.size = { w: clamp(widget.w + at.x - r.start.x), h: clamp(widget.h + at.y - r.start.y) };
    setSizing(r.size);
  };
  const onResizeUp = () => {
    const r = resize.current;
    resize.current = null;
    if (!r?.size) return;
    const sent = onResize(widget.id, r.size.w, r.size.h);
    if (!sent) return setSizing(null);
    void sent.finally(() => setSizing(null));
  };

  const bodyW = w - PAD * 2;
  const bodyH = h - PAD * 2 - HEADER;
  return (
    <div
      data-no-pan
      data-widget={widget.id}
      role="group"
      aria-label={label}
      tabIndex={0}
      className={`absolute top-0 left-0 touch-none rounded-xl border border-line bg-card shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected ? "ring-2 ring-accent" : ""
      } ${dragAt ? "shadow-xl" : ""} ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{ width: w, height: h, padding: PAD, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Keyboard: Tab selects a widget (Delete then deletes it).
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(widget.id)}
    >
      <WidgetHeader widget={widget} feeds={feeds} editable={selected && !readOnly} onSetup={setup} search={search} onSearch={setSearch} />
      <div className="relative" style={{ width: bodyW, height: bodyH }}>
        {bodyW > 0 && bodyH > 0 && (
          <WidgetBody
            widget={widget}
            feeds={feeds}
            w={bodyW}
            h={bodyH}
            origin={{ x: x + PAD, y: y + PAD + HEADER }}
            commenting={tool === "comment"}
            // Not on a read-only canvas (the view can't change), nor with the comment tool (a click comments).
            onShowOnMap={readOnly || tool === "comment" ? undefined : showOnMap}
            pick={pick}
            onPick={setPick}
            layers={layers}
            onLayers={setLayers}
            search={search}
            onSearch={setSearch}
          />
        )}
      </div>
      {selected && !readOnly && (
        <div
          data-resize
          aria-hidden="true"
          className="absolute -right-1.5 -bottom-1.5 size-4 cursor-nwse-resize rounded-sm border-2 border-accent bg-card"
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
        />
      )}
    </div>
  );
});

/**
 * A widget on its own, not on a canvas (its page, `/widgets/<feed id>`): the same header and views,
 * filling the box it's given. Its view and key are the page's, changed with `onSetup`, not saved.
 */
export function StandaloneWidget({
  feedId,
  view,
  shownKey,
  feeds,
  onSetup,
}: {
  feedId: string;
  view: WidgetView;
  shownKey: string | null;
  feeds: FeedStore;
  onSetup: WidgetHandlers["onSetup"];
}) {
  const body = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = body.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setSize({ w: Math.floor(width), h: Math.floor(height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // The views place their hover tips from "world" points; here the world is the body's own pixels.
  const [world] = useState(() => ({
    toWorld: (clientX: number, clientY: number) => {
      const r = body.current?.getBoundingClientRect();
      return { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) };
    },
    zoom: () => 1,
    place: (x: number, y: number) => snapPoint(x, y, false),
    size: (value: number, min: number, max: number) => snapSize(value, min, max, false),
  }));
  const [pick, setPick] = useState<string | null>(null);
  const showOnMap = (key: string) => {
    setPick(key);
    onSetup("page", { view: "map" });
  };
  const [layers, setLayers] = useState<LayersChoice>(NO_LAYER);
  const [search, setSearch] = useState("");
  // Kept when the view changes, as on a canvas (WidgetFrame); another airport is another page.
  const setup: WidgetHandlers["onSetup"] = (id, fields) => {
    if (fields.feedId) setPick(null);
    onSetup(id, fields);
  };
  const now = new Date(0).toISOString();
  const widget: Widget = {
    id: "page",
    canvasId: "",
    x: 0,
    y: 0,
    w: size?.w ?? 0,
    h: size?.h ?? 0,
    feedId,
    view,
    key: shownKey,
    z: 0,
    createdBy: "",
    createdAt: now,
    updatedBy: "",
    updatedAt: now,
  };
  return (
    <div
      role="group"
      aria-label={widgetLabel(widget)}
      className="flex size-full flex-col rounded-xl border border-line bg-card shadow-sm"
      style={{ padding: PAD }}
    >
      <WidgetHeader widget={widget} feeds={feeds} editable onSetup={setup} search={search} onSearch={setSearch} />
      <div ref={body} className="relative min-h-0 flex-1">
        <WorldContext value={world}>
          {size && size.w > 0 && size.h > 0 && (
            <WidgetBody
              widget={widget}
              feeds={feeds}
              w={size.w}
              h={size.h}
              origin={{ x: 0, y: 0 }}
              onShowOnMap={showOnMap}
              pick={pick}
              onPick={setPick}
              layers={layers}
              onLayers={setLayers}
              openFirst={Boolean(feedInfo(feedId)?.flight)}
              search={search}
              onSearch={setSearch}
              alone
            />
          )}
        </WorldContext>
      </div>
    </div>
  );
}

/**
 * The widget's controls, on one row: its name, its search box (for a table or map), and whether data
 * is arriving; when selected, its view and key. On a phone, with a search box, the name is left out
 * to make room (the page or the canvas names it).
 */
function WidgetHeader({
  widget,
  feeds,
  editable,
  onSetup,
  search = "",
  onSearch,
}: {
  widget: Widget;
  feeds: FeedStore;
  editable: boolean;
  onSetup: WidgetHandlers["onSetup"];
  search?: string;
  onSearch?: (query: string) => void;
}) {
  const wide = useMediaQuery(WIDE);
  const feed = useFeed(feeds, widget.feedId);
  const info = feedInfo(widget.feedId);
  const kind = info?.kind ?? "status_event";
  // Checks every couple of seconds whether data is still arriving: a feed can stop without a message.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(timer);
  }, []);
  const live = feed?.receivedAt != null && now - feed.receivedAt < pausedAfterMs(info?.everyMs ?? 1000);
  const views = viewsFor(widget.feedId);
  // A key can be chosen for charts and numbers of prices and counters.
  const keys =
    feed && (widget.view === "chart" || widget.view === "kpi") && (kind === "price_tick" || kind === "counter") ? orderedKeys(feed, info?.ranked) : [];
  const shownKey = widget.view === "kpi" ? (widget.key ?? keys[0] ?? null) : widget.key;
  const control = "h-6 cursor-pointer rounded-md border border-line bg-card px-1.5 text-xs text-fg hover:border-accent";
  // Tables and maps can be searched; charts and numbers show too little to need it.
  const searchable = !!onSearch && (widget.view === "table" || widget.view === "map");
  // The table counts the rows the search keeps (the map's own label counts its points).
  const matches = searchable && widget.view === "table" && feed && search.trim() !== "" ? searchRows(tableOrder(feed, info?.ranked), search).length : null;

  return (
    <div className={`flex items-center overflow-hidden ${wide ? "gap-2" : "gap-1.5"}`} style={{ height: HEADER - 8, marginBottom: 8 }}>
      {(wide || !searchable) && <span className="min-w-0 flex-1 truncate text-sm font-medium">{info?.name ?? "Unknown feed"}</span>}
      {searchable && (
        <SearchBox widget={widget} query={search} onQuery={onSearch} matches={matches} total={matches === null ? 0 : feed!.keys.size} short={!wide} />
      )}
      {editable ? (
        <>
          {views.length > 1 && (
            <div role="radiogroup" aria-label="Show as" className="flex shrink-0 rounded-md border border-line p-0.5">
              {views.map((v) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={widget.view === v}
                  className={`h-5 cursor-pointer rounded px-1.5 text-xs ${widget.view === v ? "bg-accent text-white" : "text-muted hover:text-fg"}`}
                  onClick={() => widget.view !== v && onSetup(widget.id, { view: v })}
                >
                  {VIEW_NAMES[v]}
                </button>
              ))}
            </div>
          )}
          {kind === "geo_point" && <UnitSwitch short={!wide} />}
          {(info?.airport || info?.centre) && <AirportButton feedId={widget.feedId} onPick={(feedId) => onSetup(widget.id, { feedId })} />}
          {keys.length > 1 && (
            <select aria-label="Which one" className={control} value={shownKey ?? ""} onChange={(e) => onSetup(widget.id, { key: e.target.value || null })}>
              {widget.view === "chart" && <option value="">All</option>}
              {keys.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          )}
        </>
      ) : (
        <span className="shrink-0 text-xs text-muted">{VIEW_NAMES[widget.view]}</span>
      )}
      {info?.polled ? (
        <Tooltip label={`Updates every ${Math.round(info.everyMs / 1000)} seconds`} detail="The timer fills until the next update" side="bottom">
          <span className={`flex shrink-0 items-center gap-1 text-xs ${live ? "text-fg" : "text-muted"}`} role="status">
            {live && feed?.receivedAt != null ? (
              <PollTimer key={feed.receivedAt} receivedAt={feed.receivedAt} everyMs={info.everyMs} />
            ) : (
              <span className="size-3 rounded-full border border-muted" aria-hidden="true" />
            )}
            {/* On a phone, the timer alone: the word is for screen readers, to keep the controls on one row. */}
            <span className={wide ? "" : "sr-only"}>{live ? "Live" : feed ? "Paused" : "Waiting"}</span>
            <span className="sr-only">, updates every {Math.round(info.everyMs / 1000)} seconds</span>
          </span>
        </Tooltip>
      ) : (
        <span className={`flex shrink-0 items-center gap-1 text-xs ${live ? "text-fg" : "text-muted"}`} role="status">
          <span className={`size-2 rounded-full ${live ? "bg-accent" : "border border-muted"}`} aria-hidden="true" />
          <span className={wide ? "" : "sr-only"}>{live ? "Live" : feed ? "Paused" : "Waiting"}</span>
        </span>
      )}
    </div>
  );
}

/**
 * Metric or imperial for distances, altitudes and the speed column (useUnitSystem()), as a switch
 * between the two words: one choice for every widget, kept in this browser. In a position widget's
 * header, after its views. `short` (on a phone): the switch, then only the unit chosen, "km" or "mi", to
 * keep the header on one row on the narrowest phones.
 */
function UnitSwitch({ short }: { short: boolean }) {
  const [system, setSystem] = useUnitSystem();
  const imperial = system === "imperial";
  return (
    <Tooltip label="Units" detail="Distances, altitudes and speeds in every widget">
      <button
        type="button"
        role="switch"
        aria-checked={imperial}
        aria-label="Imperial units"
        className={`flex h-6 shrink-0 cursor-pointer items-center rounded-md px-1 text-xs ${short ? "gap-1" : "gap-1.5"}`}
        onClick={() => setSystem(imperial ? "metric" : "imperial")}
      >
        {!short && <span className={imperial ? "text-muted" : "text-fg"}>Metric</span>}
        <span className={`relative h-3.5 w-6 rounded-full transition-colors ${imperial ? "bg-accent" : "bg-muted/50"}`} aria-hidden="true">
          <span
            className={`absolute top-0.5 left-0.5 size-2.5 rounded-full bg-card shadow-sm transition-transform motion-reduce:transition-none ${imperial ? "translate-x-2.5" : ""}`}
          />
        </span>
        {short ? (
          <span className="w-3.5 text-left text-fg" aria-hidden="true">
            {imperial ? "mi" : "km"}
          </span>
        ) : (
          <span className={imperial ? "text-fg" : "text-muted"}>Imperial</span>
        )}
      </button>
    </Tooltip>
  );
}

/**
 * A polled feed's timer: a pie that fills clockwise from the last update to when the next is due
 * (everyMs), then stays full until it arrives. Keyed by the update's time, so each update starts
 * it again; started part-way when the widget appears between updates. A CSS animation (the
 * playback countdown's), so it doesn't re-render; in steps with reduced motion.
 */
function PollTimer({ receivedAt, everyMs }: { receivedAt: number; everyMs: number }) {
  const [elapsed] = useState(() => Math.min(everyMs, Math.max(0, Date.now() - receivedAt)));
  return (
    <svg className="size-3 -rotate-90" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="5.25" fill="none" strokeWidth="1.5" className="stroke-accent" />
      <circle
        cx="6"
        cy="6"
        r="2.5"
        fill="none"
        strokeWidth="5"
        pathLength={100}
        strokeDasharray={100}
        className="stroke-accent [animation-timing-function:linear] motion-reduce:[animation-timing-function:steps(5,end)]"
        style={{ animationName: "playback-countdown", animationDuration: `${everyMs}ms`, animationDelay: `${-elapsed}ms`, animationFillMode: "forwards" }}
      />
    </svg>
  );
}

interface BodyProps {
  widget: Widget;
  feeds: FeedStore;
  w: number;
  h: number;
  /** The body's top left corner in world coordinates: pointer positions are worked out from it. */
  origin: { x: number; y: number };
  /** The canvas's comment tool is on: a click adds a comment, and doesn't open a map point's summary. */
  commenting?: boolean;
  /** A position table's row was chosen: switch to the map with that key picked. Absent: rows can't be chosen. */
  onShowOnMap?: (key: string) => void;
  /**
   * The key the map or 3D view opens with its summary open and in view: a row chosen in the table, or
   * the one open in the other view, if any.
   */
  pick?: string | null;
  /** Told the key whose summary is open (or null), so the next view opens with it. */
  onPick?: (key: string | null) => void;
  /** The weather layer an aircraft feed's map or 3D view shows, if any, and its level: kept by the frame, so both views share it. */
  layers?: LayersChoice;
  onLayers?: (choice: LayersChoice) => void;
  /** A flight's own page: its summary opens once its aircraft appears (and stays closed once closed). */
  openFirst?: boolean;
  /** The table's search, kept by the frame so it stays when the view changes. */
  search?: string;
  onSearch?: (query: string) => void;
  /**
   * The widget on its own page, not on a canvas: the wheel, a pinch and a double-click zoom its map,
   * and a drag pans it. On a canvas they move the canvas or the widget, so its map zooms with its buttons.
   */
  alone?: boolean;
}

/** How far one press of a map's zoom buttons, or a double-click, zooms: a level, twice the scale. */
const ZOOM_STEP = 1;
/** Levels a pixel of wheel zooms: a mouse wheel's notch (100 pixels) is about a third of a level. */
const WHEEL_ZOOM = 1 / 300;
/** The same for a trackpad pinch, which reports smaller steps. */
const PINCH_ZOOM = 1 / 100;
/** The zoom buttons show on a map at least this tall. */
const ZOOM_CONTROLS_MIN_H = 90;
/** A map narrower than this (CSS px) stacks **Layers** above the zoom buttons, clear of the map's credit. */
const LAYERS_BESIDE_MIN_W = 560;

function WidgetBody(props: BodyProps) {
  switch (props.widget.view) {
    case "map":
      return <MapView {...props} />;
    case "chart":
      return <ChartView {...props} />;
    case "table":
      return <TableView {...props} />;
    case "kpi":
      return <KpiView {...props} />;
    case "3d":
      return (
        <Suspense fallback={<Empty text="Loading 3D…" />}>
          <Flights3D {...props} />
        </Suspense>
      );
  }
}

/** `overMap`: on a card's colour, so it reads over the map behind it; `listening`: with a radio mast sending out waves. */
const Empty = ({ text, overMap = false, listening = false }: { text: string; overMap?: boolean; listening?: boolean }) => (
  <div className="grid size-full place-items-center p-4 text-center text-sm text-muted">
    {overMap ? (
      <span className={`flex max-w-80 items-center gap-3 rounded-md bg-card/90 px-3 py-2 shadow-sm ${listening ? "text-left" : ""}`}>
        {listening && <RadioMast />}
        <span>{text}</span>
      </span>
    ) : (
      text
    )}
  </div>
);

/** A radio mast with waves going out from its top, one after another (still for people who'd rather have less motion). */
function RadioMast() {
  const wave = "fill-none stroke-accent motion-safe:animate-[mast-wave_1.8s_ease-in-out_infinite]";
  return (
    <svg className="size-8 shrink-0" viewBox="0 0 32 32" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 12 L11 29 M16 12 L21 29 M12.5 24 H19.5 M14 18.5 H18" className="fill-none stroke-fg/70" strokeWidth={1.5} />
      <circle cx={16} cy={10} r={1.8} className="fill-accent" />
      {[0, 1, 2].map((i) => {
        const r = 4.5 + i * 3.5;
        return (
          <g key={i} className={wave} strokeWidth={1.5} style={{ animationDelay: `${i * 0.3}s` }}>
            <path d={`M${16 - r * 0.7} ${10 - r * 0.7} A${r} ${r} 0 0 0 ${16 - r * 0.7} ${10 + r * 0.7}`} />
            <path d={`M${16 + r * 0.7} ${10 - r * 0.7} A${r} ${r} 0 0 1 ${16 + r * 0.7} ${10 + r * 0.7}`} />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * A canvas for a drawn view: sized to the body at resolution(), redrawn on the next animation
 * frame after the feed, the theme, the size or `extra` change (not on every message), and
 * registered for the canvas's thumbnail.
 */
/** A position feed before its first data, for a map that draws its area anyway. */
const NO_POSITIONS: FeedData = { kind: "geo_point", keys: new Map(), receivedAt: null, version: 0, trails: new Map() };

/**
 * `empty`: drawn with this before the feed has any data, rather than left blank. `animate`: drawn
 * again every MOTION_FRAME_MS as well, for markers that move between positions (motion.ts).
 */
function useDrawing(
  feeds: FeedStore,
  feedId: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, feed: FeedData) => void,
  extra: unknown,
  empty: FeedData | null = null,
  animate = false,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  /** `width` and `height` from the effect that scheduled it; `_cause` names the other things that call for a redraw; `least`: pixels to a world unit, for a picture. */
  const paint = useEffectEvent((width: number, height: number, _cause: unknown, least = 0) => {
    const el = canvas.current;
    const feed = feeds.get(feedId);
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const scale = Math.max(resolution(), least);
    if (el.width !== Math.round(width * scale) || el.height !== Math.round(height * scale)) {
      el.width = Math.round(width * scale);
      el.height = Math.round(height * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const data = feed ?? empty;
    if (data) draw(ctx, data);
    else ctx.clearRect(0, 0, width, height);
  });
  useEffect(() => {
    let frame = 0;
    let painted = 0;
    // A change from the feed paints on the next frame; while animating, every frame paints too, at most every MOTION_FRAME_MS.
    let changed = true;
    const tick = (at: number) => {
      frame = 0;
      if (changed || at - painted >= MOTION_FRAME_MS) {
        changed = false;
        painted = at;
        paint(w, h, [theme, extra]);
      }
      if (animate) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      changed = true;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    schedule();
    const unsubscribe = feeds.subscribe(feedId, schedule);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [feeds, feedId, w, h, theme, extra, animate]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    return registerSnapshot(el, (scale) => {
      paint(w, h, null, scale);
      const url = el.toDataURL();
      if (scale) paint(w, h, null); // back to the screen's size
      return url;
    });
  }, [w, h]);
  return canvas;
}

/** Where the pointer is over a view, in its own pixels. */
/**
 * A map's zoom buttons, at its bottom left: −, + and, once the person has zoomed or panned it,
 * **Fit**, which gives the view back to the points. The colour key and caption are at the top left,
 * the credit at the bottom right.
 */
function ZoomControls({
  bottom,
  zoomed,
  alone,
  canZoomIn,
  canZoomOut,
  onZoom,
  onFit,
  stacked = false,
  children,
}: {
  bottom: number;
  zoomed: boolean;
  alone: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoom: (by: number) => void;
  onFit: () => void;
  /** More buttons beside them (an aircraft map's **Layers**), or above them when `stacked`, on a narrow map. */
  stacked?: boolean;
  children?: React.ReactNode;
}) {
  const button =
    "flex h-7 min-w-7 cursor-pointer items-center justify-center px-1.5 text-sm text-muted hover:bg-accent/10 hover:text-fg disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
  const how = alone ? "Or scroll, pinch or double-click the map" : "Then drag the map to move around it";
  return (
    <div
      className={`absolute left-2 z-10 flex gap-2 has-[[role=menu]]:z-20 motion-safe:transition-[bottom] motion-safe:duration-200 ${stacked ? "flex-col-reverse items-start" : "items-end"}`}
      style={{ bottom }}
    >
      <div role="group" aria-label="Zoom" className="flex divide-x divide-line overflow-hidden rounded-md border border-line bg-card shadow-sm">
        <Tooltip label="Zoom out" detail={how}>
          <button type="button" aria-label="Zoom out" className={button} disabled={!canZoomOut} onClick={() => onZoom(-ZOOM_STEP)}>
            <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
              <path d="M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </Tooltip>
        <Tooltip label="Zoom in" detail={how}>
          <button type="button" aria-label="Zoom in" className={button} disabled={!canZoomIn} onClick={() => onZoom(ZOOM_STEP)}>
            <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
              <path d="M2 6h8M6 2v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </Tooltip>
        {zoomed && (
          <Tooltip label="Fit" detail="Show everything again, and follow it as it moves">
            <button type="button" className={`${button} text-xs`} onClick={onFit}>
              Fit
            </button>
          </Tooltip>
        )}
      </div>
      {children}
    </div>
  );
}

function usePointer(origin: { x: number; y: number }) {
  const world = use(WorldContext);
  return (e: React.PointerEvent) => {
    const at = world.toWorld(e.clientX, e.clientY);
    return { x: at.x - origin.x, y: at.y - origin.y };
  };
}

const Tip = ({ x, y, w, children }: { x: number; y: number; w: number; children: React.ReactNode }) => (
  <div
    className="pointer-events-none absolute z-10 rounded-md border border-line bg-card px-2 py-1 text-xs whitespace-nowrap shadow-md"
    // Beside the point, on whichever side has room.
    style={{ top: y + 10, ...(x > w / 2 ? { right: w - x + 10 } : { left: x + 10 }) }}
  >
    {children}
  </div>
);

// ---------- Map ----------

/** In a map's hover tip: an aircraft's airline and type, when known ("American Airlines · Boeing 737 MAX 8"). */
function AircraftLine({ label, type }: { label: string | null; type: string | null }) {
  const airline = airlineFor(label);
  const known = aircraftType(type);
  const text = [airline?.name, known ? `${known.maker} ${known.model}` : type].filter(Boolean).join(" · ");
  return text ? <div>{text}</div> : null;
}

/** How near the window's top or bottom edge the open point may come before the window moves to it, px. */
const WINDOW_EDGE = 24;

/**
 * A position feed's map: with the widget's search box above it (when the frame keeps a search), and
 * only the points the search keeps (MapArea).
 */
function MapView(props: BodyProps) {
  return <MapArea {...props} />;
}

function MapArea({
  widget,
  feeds,
  w,
  h: bodyH,
  origin,
  commenting = false,
  pick = null,
  onPick,
  layers = NO_LAYER,
  onLayers,
  openFirst = false,
  search = "",
  onSearch,
  alone = false,
}: BodyProps) {
  // The area shown: worked out as positions arrive, in the drawing; state too, for the map image.
  const area = useRef<MapArea | null>(null);
  const [shownArea, setShownArea] = useState<MapArea | null>(null);
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  // The airport pointed at, on an aircraft map, when no aircraft is nearer: its tooltip, and on its own page a click opens it.
  const [hoverAirport, setHoverAirport] = useState<{ code: string; x: number; y: number } | null>(null);
  // The point whose summary is open, by its key: tapped or clicked.
  const [picked, setPicked] = useState<string | null>(pick);
  // The frame keeps it, for the next view.
  const tellPick = useEffectEvent((key: string | null) => onPick?.(key));
  useEffect(() => tellPick(picked), [picked]);
  // A new search closes a summary whose point it no longer keeps, so clearing it later doesn't
  // reopen it: worked out while rendering, when the search has changed (React's way to adjust state to a prop).
  const [searched, setSearched] = useState(search);
  if (searched !== search) {
    setSearched(search);
    const feedNow = feeds.get(widget.feedId);
    if (picked && feedNow && !searchRows(mapPoints(feedNow), search).some((e) => e.key === picked)) setPicked(null);
  }
  // A flight's own page opens its summary as soon as its aircraft is there, once.
  const [openedFirst, setOpenedFirst] = useState(!openFirst);
  if (!openedFirst) {
    const first = feeds.get(widget.feedId) && mapPoints(feeds.get(widget.feedId)!)[0];
    if (first) {
      setOpenedFirst(true);
      if (!picked) setPicked(first.key);
    }
  }
  // The view the person zoomed or panned to, shown instead of fitting the points until **Fit** (or
  // going to a point) gives the map back to them. This person's own: not saved, not shared.
  const [chosen, setChosen] = useState<MapArea | null>(null);
  // The point whose route the map is fitted to: set only from the summary's route map (**Show this
  // route on the map**). Going to a point (a click, the summary's ‹ ›, its slider, a table row, or
  // another view's choice) only brings it into view, at the same zoom. Cleared by **Fit**, the route map
  // again (**Show everything on the map**), and going to another point. Worked out while rendering,
  // when the open point changes (React's way to adjust state to a prop).
  const [routeFor, setRouteFor] = useState<string | null>(null);
  // The same for its track (its stored positions), from the summary's track map: one or the other.
  const [trackFor, setTrackFor] = useState<string | null>(null);
  const [wentTo, setWentTo] = useState<string | null>(null);
  if (wentTo !== picked) {
    setWentTo(picked);
    setRouteFor(null);
    setTrackFor(null);
    if (picked) setChosen(null);
  }
  // The route's view before it's moved out from under a docked summary, kept while it still fits.
  const routeArea = useRef<MapArea | null>(null);
  const showRoute = (key: string | null) => {
    setRouteFor(key);
    setTrackFor(null);
    setChosen(null);
  };
  const showTrack = (key: string | null) => {
    setTrackFor(key);
    setRouteFor(null);
    setChosen(null);
  };
  // Back to fitting every point, from scratch: fitView() would otherwise keep the chosen view while it holds them all.
  const fit = () => {
    area.current = null;
    setRouteFor(null);
    setTrackFor(null);
    setChosen(null);
  };
  // Zoom by `by` levels about `at` (in the map's pixels), or the middle, from the view shown.
  const zoom = (by: number, at?: { x: number; y: number }) =>
    setChosen((view) => {
      const from = view ?? area.current;
      return from && zoomView(from, by, w, bodyH, at?.x, at?.y);
    });
  const pan = (dx: number, dy: number) =>
    setChosen((view) => {
      const from = view ?? area.current;
      return from && panView(from, dx, dy);
    });
  const world = use(WorldContext);
  const touch = useMediaQuery(TOUCH);
  // A wide screen with a mouse and a map with room: a point's summary is a panel at the map's right.
  const wide = useMediaQuery(WIDE);
  const docked = wide && !touch && w >= DOCK_MIN_WIDTH;
  const feed = useFeed(feeds, widget.feedId);
  const info = feedInfo(widget.feedId);
  const home = homeArea(info);
  // An aircraft or flight map marks the airports the app watches (AIRPORTS), each with its own aircraft widget.
  const airports = isAircraftFeed(widget.feedId) || widget.feedId.startsWith(FLIGHT_FEED) ? AIRPORTS : null;
  const words = info?.words ?? GEO_WORDS;
  // Aircraft move on between positions (motion.ts), drawn where they should be by now; not for people who'd rather have less motion.
  const still = useMediaQuery(STILL);
  const forecasting = forecasts(widget.feedId) && !still && Boolean(info);
  const [motion, setMotion] = useState(() => ({ feedId: widget.feedId, motion: motionFor(info?.everyMs ?? 0) }));
  if (motion.feedId !== widget.feedId) setMotion({ feedId: widget.feedId, motion: motionFor(info?.everyMs ?? 0) });
  /** The points as last drawn (forecast and searched): what pointing at the map finds. */
  const drawnPoints = useRef<readonly FeedEvent<"geo_point">[] | null>(null);
  // The points in the table's order, as they are now: the summary's previous and next go through them.
  // Only while one is open: sorting them on every message isn't needed otherwise.
  const order = picked && feed ? searchRows(tableOrder(feed, info?.ranked), search).map((e) => e.key) : [];
  // Among the points drawn: once it's gone (it stopped reporting), so is its summary.
  const pickedEvent = picked && feed && order.includes(picked) ? (mapPoints(feed).find((e) => e.key === picked) ?? null) : null;
  // A transit vehicle's route, from the server once it's picked: its line is drawn under it (transitLine()).
  const transitRoute = useTransitRoute(widget.feedId, pickedEvent?.payload.transit?.route);
  // A tall, narrow map, or any map taller than wide on a narrow screen (a phone held upright): the
  // summary goes below it rather than over it, and the map gets shorter to make room, down to a
  // square, or less if the summary needs it (see mapHeight()).
  const below = !docked && (bodyH - w >= BELOW_MIN || (!wide && bodyH > w));
  const [summaryHeight, setSummaryHeight] = useState(0);
  const [keyOpen, setKeyOpen] = useState(false);
  // How much of the map shows: all of it, or with a summary below, the top part (mapHeight()). The
  // map is drawn, fitted and fetched at the body's full height either way, so opening a summary
  // doesn't refit it or fetch another image: the window onto it gets shorter, and moves to keep the
  // open point in view, both animated.
  const h = below && pickedEvent ? mapHeight(w, bodyH, summaryHeight) : bodyH;
  const pickedAt = pickedEvent && shownArea ? project(shownArea, w, bodyH, pickedEvent.payload) : null;
  // The window's offset down the map: kept while the open point is well inside it, so following a
  // moving point doesn't pan (or fetch) all the time; otherwise the point in its middle, as far as the map allows.
  const [kept, setKept] = useState<{ key: string | null; offset: number }>({ key: null, offset: 0 });
  let offset = 0;
  if (below && pickedAt && picked) {
    const most = Math.max(0, bodyH - h);
    const inside = kept.key === picked && kept.offset <= most && pickedAt.y >= kept.offset + WINDOW_EDGE && pickedAt.y <= kept.offset + h - WINDOW_EDGE;
    offset = inside ? kept.offset : Math.round(Math.max(0, Math.min(most, pickedAt.y - h / 2)));
    if (!inside && (kept.key !== picked || kept.offset !== offset)) setKept({ key: picked, offset });
  }
  // A weather layer over an aircraft map (not a flight's: it has no area): the same area and grid as its 3D view
  // (sceneArea(): an airport's or a point's circle, or round the simulated aircraft), kept while it's the
  // same (worked out while rendering, React's way to adjust state to a change).
  const layered = isAircraftFeed(widget.feedId);
  const layer = layered ? layers.layer : null;
  const [layerArea, setLayerArea] = useState<SceneArea | null>(null);
  if (layer) {
    const next = sceneArea(info, feed ? mapPoints(feed).map((e) => e.payload) : [], layerArea);
    if (next && (!layerArea || next.lat !== layerArea.lat || next.lon !== layerArea.lon || next.radiusKm !== layerArea.radiusKm)) setLayerArea(next);
  }
  const weather = useWeather(widget.feedId, layer && layerInfo(layer).set, layer ? layerArea : null);
  const theme = useTheme();
  // Whether the map's tiles have loaded: until then (or if they can't), the drawing has a grid.
  const [tiled, setTiled] = useState(false);
  const canvas = useDrawing(
    feeds,
    widget.feedId,
    w,
    bodyH,
    (ctx, data) => {
      const points = searchRows(mapPoints(data), search);
      // A flight's own map shows its whole route too: where it left and where it's going.
      // With nothing to show yet (or nothing near), the feed's own area: its point or airport, out to its radius.
      // Fitted to the point gone to instead, with its route: an aircraft's airports, or a transit vehicle's line.
      const pickedNow = transitRoute ? points.find((p) => p.key === picked) : undefined;
      const trip = pickedNow?.payload.transit;
      const line = transitRoute && trip && pickedNow && trip.route === transitRoute.id ? transitLine(transitRoute, trip, pickedNow.payload) : null;
      const fitFor = routeFor ?? trackFor;
      const focused = fitFor ? points.find((p) => p.key === fitFor) : undefined;
      const track = trackFor && focused ? (feed?.trails.get(trackFor) ?? []).map(([lat, lon]) => ({ lat, lon })) : null;
      const goneTo = picked && !info?.flight ? points.find((p) => p.key === picked) : undefined;
      const flown = focused?.payload.aircraft?.route;
      const focusRoute = !focused
        ? []
        : track
          ? track
          : flown && flown.length > 1
            ? routeNear(flown, focused.payload)
            : line && focused.key === picked
              ? [...line.behind, ...line.ahead]
              : [];
      const shown = focused
        ? [focused.payload, ...focusRoute]
        : info?.flight
          ? points.flatMap((p) => [p.payload, ...routeNear(p.payload.aircraft?.route ?? [], p.payload)])
          : points.map((p) => p.payload);
      let next: MapArea | null;
      // A route (asked for, or a flight's own map) is fitted to the part of the map a docked summary leaves showing.
      const besidePanel = docked && Boolean(pickedEvent) && (Boolean(focused) || Boolean(info?.flight));
      const covered = besidePanel ? dockedCover(Boolean(pickedEvent?.payload.aircraft), w) : 0;
      if (chosen) {
        // Where the person zoomed or panned to.
        routeArea.current = null;
        next = chosen;
      } else if ((focused && focusRoute.length === 0) || (!focused && goneTo)) {
        // The point gone to (or one asked to show its route without one): the same zoom (on a new map,
        // the one showing every point), moved only to bring it into view, not into its street. A
        // flight's own map, which shows its route anyway, isn't moved.
        routeArea.current = null;
        const base = area.current ?? fitView(points.length || !home ? points.map((p) => p.payload) : home, w, bodyH, null);
        const it = (focused ?? goneTo)!;
        next = base && centreOn(base, it.payload, w, bodyH, docked && pickedEvent ? dockedCover(Boolean(pickedEvent.payload.aircraft), w) : covered);
      } else if (focused || (besidePanel && shown.length)) {
        // And to the part of the map that shows above a summary below it (the window, `h`), moved up into it.
        const coveredBelow = below && pickedEvent ? bodyH - h : 0;
        routeArea.current = fitView(shown, w - covered, bodyH - coveredBelow, routeArea.current);
        const moved = routeArea.current && panView(shiftedLeft(routeArea.current, covered), 0, -coveredBelow / 2);
        const same = moved && area.current && moved.lat === area.current.lat && moved.lon === area.current.lon && moved.zoom === area.current.zoom;
        next = same ? area.current : moved;
      } else {
        routeArea.current = null;
        next = fitView(shown.length || !home ? shown : home, w, bodyH, area.current);
      }
      if (next !== area.current) {
        area.current = next;
        setShownArea(next);
      }
      // Fitted to the positions reported, drawn where they should be by now.
      const drawn = forecasting ? motion.motion.at(points, data.trails) : points;
      drawnPoints.current = drawn;
      drawMap(
        ctx,
        drawn,
        area.current,
        w,
        bodyH,
        widgetColors(),
        hover?.key ?? null,
        picked,
        !tiled,
        data.trails,
        Boolean(info?.flight),
        line,
        airports,
        hoverAirport?.code ?? null,
        homeRange(info),
      );
    },
    `${hover?.key}-${picked}-${tiled}-${search}-${transitRoute?.id}-${routeFor}-${trackFor}-${docked}-${below ? h : 0}-${hoverAirport?.code}-${chosen?.lat}-${chosen?.lon}-${chosen?.zoom}-${forecasting}`,
    NO_POSITIONS,
    forecasting,
  );
  const pointer = usePointer(origin);
  // How near a point the pointer must be, in the body's pixels: farther for a finger, and the same on screen at any zoom.
  const reach = () => (touch ? 22 : 12) / world.zoom();
  // `at` is in the window's pixels: the map's own are `offset` further down.
  const nearest = (at: { x: number; y: number }) =>
    feed
      ? pointNear(
          forecasting && drawnPoints.current ? drawnPoints.current : searchRows(mapPoints(feed), search),
          area.current,
          w,
          bodyH,
          at.x,
          at.y + offset,
          reach(),
        )
      : null;
  const nearAirport = (at: { x: number; y: number }) => (airports ? airportNear(airports, area.current, w, bodyH, at.x, at.y + offset, reach()) : null);
  // Selecting an airport on a widget's own page opens its aircraft (not this map's own airport); on a canvas it stays put.
  const opensAirport = (code: string) => alone && airportFeedId(code) !== widget.feedId;
  // A drag pans the map on its own page, or on a canvas once it's been zoomed or panned (before
  // that a drag moves the widget, as before); two fingers pinch it on its own page. A tap or click
  // (not a drag) opens the point's summary, or closes it.
  const pans = alone || chosen !== null;
  const toBody = (clientX: number, clientY: number) => {
    const at = world.toWorld(clientX, clientY);
    return { x: at.x - origin.x, y: at.y - origin.y };
  };
  // The gesture under way: the pointers down on the map, in the body's pixels (two make a pinch),
  // and whether it has moved, which makes it a drag rather than a tap. One set of window listeners serves it all.
  const gesture = useRef<{ fingers: Map<number, { x: number; y: number }>; dragged: boolean } | null>(null);
  // On a canvas the widget's frame sees the press too: it doesn't move the widget when the map pans (data-pans).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (commenting && !pans)) return;
    const { pointerId, clientX, clientY } = e;
    const at = pointer(e);
    if (gesture.current) {
      // A second finger: a pinch, never a tap.
      if (pans) gesture.current.fingers.set(pointerId, toBody(clientX, clientY));
      gesture.current.dragged = true;
      return;
    }
    const g = { fingers: new Map([[pointerId, toBody(clientX, clientY)]]), dragged: false };
    gesture.current = g;
    const move = (m: PointerEvent) => {
      const before = g.fingers.get(m.pointerId);
      if (!before) return;
      if (!g.dragged && Math.hypot(m.clientX - clientX, m.clientY - clientY) <= CLICK_SLOP) return;
      g.dragged = true;
      if (!pans) return;
      const now = toBody(m.clientX, m.clientY);
      if (g.fingers.size >= 2) {
        // A pinch: zoom by the change in the first two fingers' distance, about their midpoint, then follow it.
        const [a, b] = [...g.fingers.keys()];
        g.fingers.set(m.pointerId, now);
        if (m.pointerId !== a && m.pointerId !== b) return;
        const other = g.fingers.get(m.pointerId === a ? b! : a!)!;
        const d0 = Math.hypot(before.x - other.x, before.y - other.y);
        const d1 = Math.hypot(now.x - other.x, now.y - other.y);
        if (d0 < 1) return;
        zoom(Math.log2(d1 / d0), { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 + offset });
        pan((now.x - before.x) / 2, (now.y - before.y) / 2);
        return;
      }
      g.fingers.set(m.pointerId, now);
      pan(now.x - before.x, now.y - before.y);
    };
    // On window, while capturing: the widget's frame captures the pointer, so the up doesn't reach the map.
    const up = (u: PointerEvent) => {
      g.fingers.delete(u.pointerId);
      // With the comment tool a click comments (the frame does that), so it doesn't open a summary.
      if (u.pointerId === pointerId && u.type === "pointerup" && !g.dragged && !commenting) {
        const point = nearest(at);
        const airport = point ? null : nearAirport(at);
        if (airport && opensAirport(airport.code)) navigate(widgetPath(airportFeedId(airport.code), "map"));
        else setPicked(point?.key ?? null);
      }
      if (g.fingers.size > 0) return;
      gesture.current = null;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };
  // On its own page the wheel (or a trackpad pinch) zooms the map about the pointer. Not passive, so the page doesn't scroll.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? bodyH : 1;
    const dy = Math.max(-100, Math.min(100, e.deltaY * unit));
    const at = toBody(e.clientX, e.clientY);
    zoom(-dy * (e.ctrlKey ? PINCH_ZOOM : WHEEL_ZOOM), { x: at.x, y: at.y + offset });
  });
  useEffect(() => {
    const el = canvas.current;
    if (!alone || !el) return;
    const listener = (e: WheelEvent) => onWheel(e);
    el.addEventListener("wheel", listener, { passive: false });
    return () => el.removeEventListener("wheel", listener);
  }, [alone, canvas]);
  const step = (by: 1 | -1) => picked && setPicked(stepKey(order, picked, by));
  // The points either side of the open one, drawn beside its summary so a swipe slides them in.
  const neighbour = (by: 1 | -1) => {
    const key = picked && order.length > 1 ? stepKey(order, picked, by) : null;
    return (key && feed && mapPoints(feed).find((e) => e.key === key)) || null;
  };
  const hovered = hover && hover.key !== picked && feed ? feed.keys.get(hover.key)?.at(-1) : undefined;
  const pointedAirport = hoverAirport && airports ? (airports.find((a) => a.code === hoverAirport.code) ?? null) : null;
  // While searching: how many of the points the search keeps, which are all the map shows.
  const searching = search.trim() !== "";
  const allPoints = feed ? mapPoints(feed) : [];
  const shownPoints = searchRows(allPoints, search);
  const found = shownPoints.length;
  const total = searching ? allPoints.length : 0;
  // Which airlines have colours, from all the aircraft (markerGroups.ts); before anything asks for a group.
  rankGroups(
    widget.feedId,
    allPoints.map((e) => e.payload.label),
  );
  // The key to the colours (markerGroups.ts): the groups on the map, with how many of each. None for a feed without groups.
  const key = groupCounts(
    widget.feedId,
    shownPoints.map((e) => e.payload.label),
  );
  // One line a colour. They fold behind a button when they'd cover too much of the map (more of a
  // narrow one, such as on a phone), and always when they don't fit: the wheel zooms a canvas, so it can't scroll them.
  const keyHeight = key.length * KEY_LINE + KEY_CAPTION;
  const keyFolds = keyHeight > h || (key.length > KEY_ALWAYS_SHOWN && keyHeight > h * (w < KEY_NARROW ? KEY_SHARE_NARROW : KEY_SHARE));
  const keyShown = key.length > 0 && (!keyFolds || keyOpen);
  return (
    <>
      {/* The window onto the map: shorter, and moved down it, while a summary is open below. */}
      <div className="relative overflow-hidden rounded-md motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out" style={{ height: h }}>
        <div
          className="relative motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
          style={{ height: bodyH, transform: offset ? `translateY(${-offset}px)` : undefined }}
        >
          {shownArea && <MapTiles view={shownArea} w={w} h={bodyH} onReady={setTiled} />}
          {shownArea && layer && weather.grid && layerArea && (
            <MapWeather
              grid={weather.grid}
              layer={layer}
              hPa={layers.hPa}
              view={shownArea}
              w={w}
              h={bodyH}
              area={layerArea}
              dark={theme === "dark"}
              ink={widgetColors().text}
              halo={widgetColors().card}
            />
          )}
          <canvas
            ref={canvas}
            aria-hidden="true"
            className={`relative block rounded-md ${alone ? "touch-none" : ""} ${pointedAirport && opensAirport(pointedAirport.code) ? "cursor-pointer" : pans ? "cursor-grab active:cursor-grabbing" : ""}`}
            style={{ width: w, height: bodyH }}
            onPointerMove={(e) => {
              const at = pointer(e);
              const near = feed ? nearest(at) : null;
              setHover(near ? { key: near.key, ...at } : null);
              const airport = near ? null : nearAirport(at);
              setHoverAirport((was) => (airport ? (was?.code === airport.code ? was : { code: airport.code, ...at }) : null));
            }}
            onPointerLeave={() => {
              setHover(null);
              setHoverAirport(null);
            }}
            onPointerDown={onPointerDown}
            // On its own page: a double-click zooms in there (with Shift, out).
            data-pans={pans || undefined}
            onDoubleClick={
              alone
                ? (e) => {
                    const at = toBody(e.clientX, e.clientY);
                    zoom(e.shiftKey ? -ZOOM_STEP : ZOOM_STEP, { x: at.x, y: at.y + offset });
                  }
                : undefined
            }
          />
        </div>
      </div>
      {/* At the bottom of the part that shows, above a summary below it; a docked summary leaves room for it (CREDIT_ROOM). */}
      {tiled && <MapCredit bottom={bodyH - h} />}
      {(!feed?.keys.size || (searching && found === 0 && total > 0)) && (
        <div className="absolute inset-x-0 top-0" style={{ height: h }}>
          <Empty
            text={feed?.keys.size ? `Nothing matches “${search.trim()}”` : (info?.waiting ?? "Waiting for positions…")}
            overMap
            listening={!feed?.keys.size && home !== null}
          />
        </div>
      )}
      {pointedAirport && hoverAirport && (
        <Tip x={hoverAirport.x} y={hoverAirport.y} w={w}>
          <div className="font-medium">
            {pointedAirport.name} ({pointedAirport.code})
          </div>
          <div className="text-muted">{pointedAirport.city}</div>
          {opensAirport(pointedAirport.code) && <div className="text-muted">Click to see its aircraft</div>}
        </Tip>
      )}
      {hovered?.kind === "geo_point" && hover && (
        <Tip x={hover.x} y={hover.y} w={w}>
          <div className="font-medium">{hovered.payload.label ?? hovered.key}</div>
          {hovered.payload.aircraft && <AircraftLine label={hovered.payload.label} type={hovered.payload.aircraft.type} />}
          {hovered.payload.aircraft?.route && <div>{routeLabel(hovered.payload.aircraft.route)}</div>}
          <div className="text-muted">
            {hovered.key} ·{" "}
            {hovered.payload.speed === null ? "speed unknown" : hovered.payload.speed === 0 ? "stopped" : `${Math.round(hovered.payload.speed)} km/h`}
          </div>
        </Tip>
      )}
      {pickedEvent && pickedAt && (
        <PointSummary
          event={pickedEvent}
          x={pickedAt.x}
          y={below ? h + BELOW_GAP : pickedAt.y}
          w={w}
          h={below ? bodyH : h}
          one={words.one}
          topSpeed={info?.topSpeed ?? TOP_SPEED}
          placement={below ? "below" : docked ? "docked" : "beside"}
          onHeight={setSummaryHeight}
          position={{ index: order.indexOf(pickedEvent.key), count: order.length }}
          neighbours={{ prev: neighbour(-1), next: neighbour(1) }}
          onStep={step}
          onGo={(index) => order[index] && setPicked(order[index])}
          onClose={() => setPicked(null)}
          routeShown={routeFor === pickedEvent.key}
          onShowRoute={() => showRoute(routeFor === pickedEvent.key ? null : pickedEvent.key)}
          trackShown={trackFor === pickedEvent.key}
          onShowTrack={() => showTrack(trackFor === pickedEvent.key ? null : pickedEvent.key)}
          trailOf={(key) => feed?.trails.get(key)}
        />
      )}
      {shownArea && h >= ZOOM_CONTROLS_MIN_H && (
        <ZoomControls
          bottom={bodyH - h + 8}
          zoomed={chosen !== null || routeFor !== null || trackFor !== null}
          alone={alone}
          canZoomIn={(chosen ?? shownArea).zoom < MAX_MAP_ZOOM}
          canZoomOut={(chosen ?? shownArea).zoom > MIN_USER_ZOOM}
          onZoom={(by) => zoom(by, pickedAt ? { x: pickedAt.x, y: pickedAt.y } : undefined)}
          onFit={fit}
          stacked={w < LAYERS_BESIDE_MIN_W}
        >
          {layered && onLayers && <LayersControl choice={layers} onChange={onLayers} />}
        </ZoomControls>
      )}
      {/* At the top: the map's credit is at the bottom right. A weather layer's key, when shown, under it. */}
      <div className="pointer-events-none absolute top-1 left-2 flex flex-col items-start gap-1" style={{ maxWidth: w - 16 }}>
        <div className="rounded bg-card px-1.5 py-0.5 text-xs text-muted shadow-sm" style={{ maxWidth: w - 16 }}>
          <p className="flex items-center gap-1.5 whitespace-nowrap">
            {searching ? `${found} of ${total} ${words.many}` : `${found} ${found === 1 ? words.one : words.many}`} · hollow: stopped
            {keyFolds && key.length > 0 && (
              <button
                type="button"
                aria-expanded={keyOpen}
                className="pointer-events-auto -my-0.5 ml-auto flex cursor-pointer items-center gap-0.5 rounded px-1 hover:bg-accent/10 hover:text-fg"
                onClick={() => setKeyOpen((open) => !open)}
              >
                Colours
                <svg viewBox="0 0 10 10" className={`size-2.5 transition-transform ${keyOpen ? "rotate-180" : ""}`} aria-hidden="true">
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </p>
          {keyShown && (
            <ul
              aria-label="Colours"
              className={`flex flex-col gap-y-0.5 pt-0.5 pb-0.5 ${keyFolds ? "pointer-events-auto overflow-y-auto" : ""}`}
              style={keyFolds ? { maxHeight: h - KEY_CAPTION } : undefined}
            >
              {key.map(({ group, count: n }) => {
                const entry = (
                  <>
                    <span className="size-2 shrink-0 rounded-full" style={{ background: groupColor(group) }} aria-hidden="true" />
                    {group.name} <span className="ml-auto pl-3 tabular-nums">{n}</span>
                  </>
                );
                // With the widget's search: a button that searches for the group, or clears the search when it already is.
                const chosen = search.trim().toLowerCase() === group.name.toLowerCase();
                return (
                  <li key={group.name} className="flex whitespace-nowrap">
                    {onSearch ? (
                      <Tooltip
                        side="bottom"
                        label={chosen ? "Show all" : `Show only ${group.name}`}
                        detail={chosen ? "Clears the search" : `Searches for “${group.name}”`}
                      >
                        <button
                          type="button"
                          aria-pressed={chosen}
                          className={`pointer-events-auto -mx-1 flex flex-1 cursor-pointer items-center gap-1 rounded px-1 hover:bg-accent/10 hover:text-fg ${chosen ? "bg-accent/15 font-medium text-fg" : ""}`}
                          onClick={() => onSearch(chosen ? "" : group.name)}
                        >
                          {entry}
                        </button>
                      </Tooltip>
                    ) : (
                      <span className="flex flex-1 items-center gap-1">{entry}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {layer && <LayerKey layer={layer} grid={weather.grid} failed={weather.failed} hPa={layers.hPa} dark={theme === "dark"} className="" />}
      </div>
      <VisuallyHiddenTable widget={widget} feed={feed} query={search} />
    </>
  );
}

// The map's key: the height of one colour's line, and of the caption above them with the card's margins.
const KEY_LINE = 18;
const KEY_CAPTION = 40;
// It folds when taller than this share of the map's height (a smaller share on a map narrower than
// KEY_NARROW, where it also covers more of the width), unless it has only a line or two.
const KEY_SHARE = 0.4;
const KEY_SHARE_NARROW = 0.2;
const KEY_NARROW = 520;
const KEY_ALWAYS_SHOWN = 2;

// ---------- Chart ----------

function ChartView({ widget, feeds, w, h, origin }: BodyProps) {
  const [hoverX, setHoverX] = useState<number | null>(null);
  const feed = useFeed(feeds, widget.feedId);
  const ranked = feedInfo(widget.feedId)?.ranked;
  const data = feed ? chartData(feed, widget.key, ranked) : null;
  const scale = data ? chartScale(data, w, h) : null;
  const hoverT = hoverX !== null && scale && data ? Math.min(data.end, Math.max(data.start, scale.t(hoverX))) : null;
  const canvas = useDrawing(
    feeds,
    widget.feedId,
    w,
    h,
    (ctx, f) => drawChart(ctx, chartData(f, widget.key, ranked), w, h, widgetColors(), hoverT),
    `${hoverT}-${widget.key}`,
  );
  const pointer = usePointer(origin);
  const inPlot = (x: number) => data !== null && x >= CHART_MARGIN.left && x <= w - chartRight(data, w).margin;
  return (
    <>
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="size-full"
        style={{ width: w, height: h }}
        onPointerMove={(e) => {
          const { x } = pointer(e);
          setHoverX(inPlot(x) ? x : null);
        }}
        onPointerLeave={() => setHoverX(null)}
      />
      {!data?.series.length && <div className="absolute inset-0">{<Empty text="Waiting for data…" />}</div>}
      {data && hoverT !== null && hoverX !== null && (
        <Tip x={hoverX} y={CHART_MARGIN.top} w={w}>
          <div className="text-muted">{clockSeconds(hoverT, { zone: true })}</div>
          {data.series.map((s) => {
            const p = nearestPoint(s.points, hoverT);
            const raw = feed && p ? feed.keys.get(s.key)?.find((ev) => ev.ts === p[0]) : undefined;
            const value = raw ? valueOf(raw) : null;
            return (
              <div key={s.key} className="flex items-center gap-1.5 tabular-nums">
                <span className="size-2 rounded-full" style={{ background: `var(--series-${s.slot + 1})` }} aria-hidden="true" />
                <span className="font-medium">{s.key}</span>
                <span>{value !== null ? formatValue(value) : "–"}</span>
                {data.indexed && p && <span className={changeColor(p[1])}>{formatPercent(p[1])}</span>}
              </div>
            );
          })}
        </Tip>
      )}
      {data && data.hidden > 0 && (
        <p className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-xs whitespace-nowrap text-muted">
          +{data.hidden} more: choose one above
        </p>
      )}
      <VisuallyHiddenTable widget={widget} feed={feed} />
    </>
  );
}

/** The drawn views' data as a table for screen readers: the latest value of each key. */
function VisuallyHiddenTable({ widget, feed, query = "" }: { widget: Widget; feed: FeedData | undefined; query?: string }) {
  if (!feed) return null;
  return (
    <div className="sr-only">
      <DataTable widget={widget} feed={feed} rows={50} query={query} />
    </div>
  );
}

// ---------- Table ----------

const ROW = 26;
/** How wide an aircraft table must be, px, on a wide screen, for its route's columns. */
export const ROUTE_COLUMNS_MIN = 640;
/** How wide an aircraft table must be, px, on a wide screen, for Altitude and Heading after its route, and the route's progress bar. Other position tables get Heading from ROUTE_COLUMNS_MIN. */
export const DETAIL_COLUMNS_MIN = 1080;

/**
 * The widget's search box, in its header: the same search for its table and its map (searchRows()),
 * kept by the frame. It takes the room the other controls leave. While the table is searched, how
 * many rows match (`matches` of `total`) shows at its end.
 */
function SearchBox({
  widget,
  query,
  onQuery,
  matches,
  total,
  short,
}: {
  widget: Widget;
  query: string;
  onQuery: (query: string) => void;
  matches: number | null;
  total: number;
  /** On a phone: the count as "6/30", and no wider than it needs. */
  short: boolean;
}) {
  const words = feedInfo(widget.feedId)?.words ?? GEO_WORDS;
  return (
    <div data-control className={`relative h-6 flex-1 sm:max-w-72 ${short ? "min-w-20" : "min-w-24"}`}>
      <input
        type="search"
        aria-label={`Search ${widgetLabel(widget)}`}
        className={`size-full rounded-md border border-line bg-card px-2 text-xs focus:outline-2 focus:-outline-offset-1 focus:outline-accent ${matches === null ? "" : short ? "pr-10" : "pr-14"}`}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder={feedInfo(widget.feedId)?.kind === "geo_point" ? `Search ${words.many}` : "Search"}
        autoComplete="off"
        spellCheck={false}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted tabular-nums" role="status">
        {matches !== null && (short ? `${matches}/${total}` : `${matches} of ${total}`)}
      </span>
    </div>
  );
}

function TableView({ widget, feeds, w, h, onShowOnMap, search = "" }: BodyProps) {
  const feed = useFeed(feeds, widget.feedId);
  // On a wide screen, an aircraft table with room shows each flight's route in columns of its own,
  // and with more room its altitude and heading; other position tables show the heading.
  const wide = useMediaQuery(WIDE);
  const aircraft = isAircraftFeed(widget.feedId);
  if (!feed || feed.keys.size === 0) return <Empty text="Waiting for data…" />;
  return (
    <DataTable
      widget={widget}
      feed={feed}
      height={h}
      onShowOnMap={feed.kind === "geo_point" ? onShowOnMap : undefined}
      query={search}
      routeColumns={wide && w >= ROUTE_COLUMNS_MIN}
      detailColumns={wide && w >= (aircraft ? DETAIL_COLUMNS_MIN : ROUTE_COLUMNS_MIN)}
    />
  );
}

const STATUS_ICON: Record<StatusLevel, string> = { info: "ℹ", warning: "⚠", critical: "⛔" };
const STATUS_NAME: Record<StatusLevel, string> = { info: "Info", warning: "Warning", critical: "Critical" };
/** Text stays in the text colours: the icon and the word carry the level. */
const STATUS_COLOR: Record<StatusLevel, string> = { info: "text-muted", warning: "font-medium text-fg", critical: "font-medium text-danger" };

/** A change's colour: green up, red down, muted for none. Shown with ▲ or ▼ and a sign too, never colour alone. */
const changeColor = (change: number) => (change > 0 ? "text-up" : change < 0 ? "text-down" : "text-muted");

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The viewer's time zone after a column of times ("GMT"): the times in the column leave it out to save room. */
const ZoneLabel = () => <span className="font-normal text-muted">{zoneName()}</span>;

/** Rows drawn above and below those in view, so a quick scroll doesn't show blank ones. */
const OVERSCAN = 10;

/**
 * The latest of each key as rows (alerts newest first, ranked feeds largest first, others by key).
 * Every row, in a box `height` px tall that scrolls, its header staying at the top; only the rows in
 * view (and OVERSCAN either side) are drawn, so a feed of thousands stays quick. With `rows` instead
 * (the hidden table for screen readers), the first that many, unscrolled. With `onShowOnMap`, a row
 * is chosen by a click anywhere on it, or its key's button from the keyboard.
 */
function DataTable({
  widget,
  feed,
  rows,
  height,
  onShowOnMap,
  query = "",
  routeColumns = false,
  detailColumns = false,
}: {
  widget: Widget;
  feed: FeedData;
  /** Only the first this many rows, unscrolled. */
  rows?: number;
  /** The scrolling box's height, for which rows are in view. */
  height?: number;
  onShowOnMap?: (key: string) => void;
  /** The widget's search, in its header: only the rows searchRows() keeps. */
  query?: string;
  /** An aircraft table with room: From, To, Left and Lands columns from each flight's route. */
  routeColumns?: boolean;
  /** A position table with more room: Heading, and for aircraft Altitude, after the speed. */
  detailColumns?: boolean;
}) {
  const kind: FeedKind = feed.kind;
  const all = tableOrder(feed, feedInfo(widget.feedId)?.ranked);
  rankGroups(
    widget.feedId,
    all.map((e) => (e.kind === "geo_point" ? e.payload.label : null)),
  );
  const ordered = searchRows(all, query);
  // Which rows are in view: the box's scroll, kept in state so scrolling draws the rows it reaches.
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  useWheelScroll(box);
  const scrolls = rows === undefined;
  const from = scrolls ? Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN) : 0;
  const to = scrolls ? Math.min(ordered.length, Math.ceil((scrollTop + (height ?? 0)) / ROW) + OVERSCAN) : Math.min(rows, ordered.length);
  const shown = ordered.slice(from, to);
  // Each header cell sticks, with its own background: a sticky <thead> doesn't paint one in Chrome.
  const th = "sticky top-0 z-10 bg-card px-2 py-1 text-left text-xs font-medium text-muted";
  const td = "px-2 py-1 truncate";
  const first = (key: string) => feed.keys.get(key)?.[0];
  const words = feedInfo(widget.feedId)?.words ?? GEO_WORDS;
  // Aircraft around an airport: an Airline column too. Feeds of several kinds of vehicle: a Type column.
  const aircraft = isAircraftFeed(widget.feedId);
  const typed = TYPED_FEEDS.has(widget.feedId);
  const route = aircraft && routeColumns;
  const details = detailColumns;
  // The label and route columns narrow to make room for Altitude and Heading.
  const labelWidth = route ? (details ? "w-[14%]" : "w-[16%]") : "w-[34%]";
  const placeWidth = details ? "w-[13%]" : "w-[15%]";
  const searching = query.trim() !== "";
  const [chosenUnit, setUnit] = useSpeedUnit();
  const [system] = useUnitSystem();
  const unit = shownUnit(chosenUnit, aircraft);
  return (
    // A second clip around the scrolling box: on a zoomed canvas Chrome can let a few pixels of the
    // rows scrolled out of view show above the box.
    <div className="size-full overflow-hidden">
      <div
        ref={box}
        className={`flex size-full flex-col text-sm ${scrolls ? "overflow-y-auto overscroll-contain" : "overflow-hidden"}`}
        onScroll={scrolls ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
      >
        {/* The space of the rows not drawn, above and below, so the scrollbar is the whole table's. The
          top space is always scrolled past (it's OVERSCAN rows short of the view), so the header can stick. */}
        <div style={scrolls ? { paddingTop: from * ROW, paddingBottom: (ordered.length - to) * ROW } : undefined}>
          <table className="w-full table-fixed border-collapse">
            <caption className="sr-only">{widgetLabel(widget)}</caption>
            {/* The header stays at the top while the rows scroll under it. */}
            <thead>
              <tr className="border-b border-line" style={{ height: ROW }}>
                {kind === "geo_point" && (
                  <>
                    {/* An aircraft's id (its ICAO address) and when it last reported say little: its flight names it. */}
                    {!aircraft && <th className={th}>{capitalise(words.one)}</th>}
                    <th className={aircraft ? `${th} ${labelWidth}` : th}>{words.label}</th>
                    {typed && <th className={th}>Type</th>}
                    {aircraft && <th className={th}>Airline</th>}
                    {route && (
                      <>
                        <th className={`${th} ${placeWidth}`}>From</th>
                        <th className={`${th} ${placeWidth}`}>To</th>
                        <th className={`${th} ${details ? "w-36" : "w-20"} text-right`}>Left</th>
                        <th className={`${th} w-28 text-right`}>
                          Lands <ZoneLabel />
                        </th>
                      </>
                    )}
                    <th className={`${th} ${aircraft ? "w-20 " : ""}text-right`}>
                      <SpeedHeader unit={unit} onChange={() => setUnit(nextUnit(unit, aircraft))} next={nextUnit(unit, aircraft)} />
                    </th>
                    {details && aircraft && <th className={`${th} w-20 text-right`}>Altitude</th>}
                    {details && <th className={`${th} w-24`}>Heading</th>}
                    {!aircraft && (
                      <th className={`${th} text-right`}>
                        Updated <ZoneLabel />
                      </th>
                    )}
                  </>
                )}
                {kind === "price_tick" && (
                  <>
                    <th className={th}>Symbol</th>
                    <th className={`${th} text-right`}>Price</th>
                    <th className={`${th} text-right`}>Change</th>
                  </>
                )}
                {kind === "counter" && (
                  <>
                    <th className={th}>Name</th>
                    <th className={`${th} w-24 text-right`}>Value</th>
                  </>
                )}
                {kind === "status_event" && (
                  <>
                    <th className={`${th} w-24`}>Level</th>
                    <th className={th}>Message</th>
                    <th className={`${th} w-32 text-right`}>
                      Time <ZoneLabel />
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {shown.map((e) => (
                <tr
                  key={e.key}
                  className={`border-b border-line/60 ${onShowOnMap ? "cursor-pointer hover:bg-accent/10" : ""}`}
                  style={{ height: ROW }}
                  // The frame doesn't start a drag here, so the click reaches the row.
                  data-show-on-map={onShowOnMap ? "" : undefined}
                  onClick={onShowOnMap && (() => onShowOnMap(e.key))}
                >
                  <Row
                    event={e}
                    first={first(e.key)}
                    slot={slotOf(feed, e.key)}
                    td={td}
                    aircraft={aircraft}
                    typed={typed}
                    route={route}
                    details={details}
                    unit={unit}
                    system={system}
                    onShowOnMap={onShowOnMap}
                  />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {searching && ordered.length === 0 && <p className="pt-3 text-center text-muted">Nothing matches “{query.trim()}”</p>}
      </div>
    </div>
  );
}

/**
 * Feeds whose vehicles are of several kinds, whose tables have a Type column (Bus, Tram, Subway,
 * Train, Ferry; Ship, Tanker…). Fixed per feed, so the table doesn't change shape as vehicles come and go.
 */
const TYPED_FEEDS: ReadonlySet<string> = new Set(["mbta.vehicles", "digitraffic.ships"]);

/** A map marker's shape (MARKERS, nose up) as a small icon, filled with `color`: in the table, as on the map. */
function MarkerIcon({ kind, color }: { kind: MarkerKind; color: string }) {
  return (
    <svg width={14} height={14} viewBox="-1.1 -1.1 2.2 2.2" aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px]">
      <path d={MARKERS[kind]} fill={color} />
    </svg>
  );
}

/**
 * A position's label in the table, formatted like its marker: the marker's shape (an aircraft's
 * type, a bus, a train; markerFor()) in its colour group's colour (markerGroups.ts), or a dot in that
 * colour for a point drawn as a dot. The group's name is in its tooltip and for screen readers, so
 * the colour isn't the only cue. Plain for a point with neither.
 */
/** `fallback`: shown muted when it has no label, in place of "–". */
function PointLabel({ event, fallback }: { event: FeedEvent<"geo_point">; fallback?: string }) {
  const label = event.payload.label ?? (fallback ? <span className="text-muted">{fallback}</span> : "–");
  const group = groupFor(event.feedId, event.payload.label);
  const marker = markerFor(event.payload);
  if (!group && !marker) return label;
  return (
    <span title={group?.name}>
      {marker ? (
        <MarkerIcon kind={marker.kind} color={groupColor(group)} />
      ) : (
        <span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: groupColor(group) }} aria-hidden="true" />
      )}
      {group && <span className="sr-only">{group.name}: </span>}
      {label}
    </span>
  );
}

/** A cell's text as the button that shows its point on the map, for the keyboard and screen readers (the row's click does it too). */
function ShowOnMap({
  pointKey,
  name,
  onShowOnMap,
  children,
}: {
  pointKey: string;
  name: string;
  onShowOnMap?: (key: string) => void;
  children: React.ReactNode;
}) {
  if (!onShowOnMap) return children;
  return (
    <button
      type="button"
      aria-label={`Show ${name} on the map`}
      className="max-w-full cursor-pointer truncate text-left text-accent hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        onShowOnMap(pointKey);
      }}
    >
      {children}
    </button>
  );
}

/**
 * The Speed column's header: its unit, a button that steps to the next (km/h, mph, knots, and Mach
 * for aircraft). The choice is shared by every table and kept in this browser.
 */
function SpeedHeader({ unit, next, onChange }: { unit: SpeedUnit; next: SpeedUnit; onChange: () => void }) {
  return (
    <Tooltip
      label={`Speed in ${UNIT_NAMES[unit]}`}
      detail={unit === "mach" ? `Approximate: from ground speed and altitude. Click for ${UNIT_LABELS[next]}` : `Click for ${UNIT_LABELS[next]}`}
    >
      <button
        type="button"
        aria-label={`Speed in ${UNIT_NAMES[unit]}. Show in ${UNIT_NAMES[next]}`}
        className="inline-flex cursor-pointer items-center gap-0.5 rounded font-medium text-muted hover:text-fg"
        onClick={onChange}
      >
        {UNIT_LABELS[unit]}
        <svg width="8" height="10" viewBox="0 0 8 10" aria-hidden="true" className="opacity-70">
          <path d="M1 3.5 4 1l3 2.5M1 6.5 4 9l3-2.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </Tooltip>
  );
}

/** An aircraft's airline in the table, from its callsign (airlineFor()), with its tail fin; "–" when not known. */
function AirlineName({ callsign }: { callsign: string | null }) {
  const airline = airlineFor(callsign);
  if (!airline) return "–";
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 align-middle" title={airline.name}>
      <TailFin airline={airline} size={16} />
      <span className="truncate">{airline.name}</span>
    </span>
  );
}

/** An airport in a route column: its code, then its city, muted; its full name, and any stops, on hover. */
function AirportCell({ airport, via, td }: { airport: RouteAirport; via?: readonly RouteAirport[]; td: string }) {
  const stops = via?.length ? ` · via ${via.map(airportCode).join(", ")}` : "";
  return (
    <td className={td} title={`${airport.name}${stops}`}>
      <span className="font-medium">{airportCode(airport)}</span> <span className="text-muted">{airportPlace(airport)}</span>
    </td>
  );
}

/**
 * An aircraft's route in the table, as its summary shows it: where it left, where it's going, the
 * distance left and roughly when it lands (routeProgress() and minutesToArrival(), as in RouteSummary).
 * "–" in each without a route, or without an estimate.
 */
function RouteCells({
  point,
  at,
  td,
  bar = false,
  system,
}: {
  point: GeoPoint;
  /** When it reported, ms: the estimate is from then. */
  at: number;
  td: string;
  /** The distance left with the summary's bar of how far along it is, the aircraft flying along it (RouteBar). */
  bar?: boolean;
  system: UnitSystem;
}) {
  const route = point.aircraft?.route;
  if (!route || route.length < 2)
    return (
      <>
        <td className={`${td} text-muted`}>–</td>
        <td className={`${td} text-muted`}>–</td>
        <td className={`${td} text-right text-muted`}>–</td>
        <td className={`${td} text-right text-muted`}>–</td>
      </>
    );
  const { leftKm, flown } = routeProgress(route, point);
  const left = formatDistance(leftKm, system);
  const minutes = minutesToArrival(leftKm, point.speed, point.aircraft?.ground);
  return (
    <>
      <AirportCell airport={route[0]!} td={td} />
      <AirportCell airport={route.at(-1)!} via={route.slice(1, -1)} td={td} />
      <td className={`${td} text-right`}>
        {bar ? (
          <span className="flex items-center gap-2">
            <RouteBar flown={flown} at={point} size={14} className="min-w-6 flex-1" />
            <span className="shrink-0">{left}</span>
          </span>
        ) : (
          left
        )}
      </td>
      <td className={`${td} text-right`} title={minutes === null ? undefined : `In about ${duration(minutes)}`}>
        {minutes === null ? "–" : clock(at + minutes * 60_000)}
      </td>
    </>
  );
}

/** The Heading cell's arrow, pointing the way the point is heading (north up, as on the map). */
function HeadingArrow({ heading }: { heading: number }) {
  return (
    <svg width={12} height={12} viewBox="-6 -6 12 12" aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-1px] text-muted">
      <path
        d="M0 5V-4.5M-3.5 -1 0 -4.5 3.5 -1"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={`rotate(${heading})`}
      />
    </svg>
  );
}

/**
 * A position's Altitude (aircraft only: formatAltitude() in the chosen units, the other on hover; "ground"
 * on the ground) and Heading (an arrow, degrees and the compass point: "↗ 45° NE"), "–" when not known.
 */
function DetailCells({ point, aircraft, td, system }: { point: GeoPoint; aircraft: boolean; td: string; system: UnitSystem }) {
  const facts = point.aircraft;
  const metres = facts?.altitude ?? null;
  const altitude = facts?.ground ? "ground" : metres === null ? "–" : formatAltitude(metres, system);
  const heading = point.heading === null ? null : ((Math.round(point.heading) % 360) + 360) % 360;
  return (
    <>
      {aircraft && (
        <td
          className={`${td} text-right`}
          title={metres === null || facts?.ground ? undefined : formatAltitude(metres, system === "metric" ? "imperial" : "metric")}
        >
          {altitude}
        </td>
      )}
      <td className={td} title={heading === null ? undefined : `Heading ${heading} degrees`}>
        {heading === null ? (
          "–"
        ) : (
          <>
            <HeadingArrow heading={heading} />
            {heading}° <span className="text-muted">{compassPoint(heading)}</span>
          </>
        )}
      </td>
    </>
  );
}

function Row({
  event,
  first,
  slot,
  td,
  aircraft = false,
  typed = false,
  route = false,
  details = false,
  unit = "kmh",
  system = "metric",
  onShowOnMap,
}: {
  event: FeedEvent;
  first: FeedEvent | undefined;
  slot: number;
  td: string;
  /** An aircraft feed's table: an Airline cell after the label. */
  aircraft?: boolean;
  /** A Type cell after the label: the kind of vehicle (VEHICLE_NAMES). */
  typed?: boolean;
  /** From, To, Left and Lands cells after the airline (RouteCells). */
  route?: boolean;
  /** Altitude (aircraft) and Heading cells after the speed (DetailCells). */
  details?: boolean;
  /** The Speed column's unit, named in its header. */
  unit?: SpeedUnit;
  /** Metric or imperial, for the distance left and the altitude. */
  system?: UnitSystem;
  onShowOnMap?: (key: string) => void;
}) {
  switch (event.kind) {
    case "geo_point":
      return (
        <>
          {!aircraft && (
            <td className={td}>
              <ShowOnMap pointKey={event.key} name={event.key} onShowOnMap={onShowOnMap}>
                {event.key}
              </ShowOnMap>
            </td>
          )}
          <td className={td}>
            {aircraft ? (
              // An aircraft's flight is its name, and the button that shows it; without one, its id, muted.
              <ShowOnMap pointKey={event.key} name={event.payload.label ?? event.key} onShowOnMap={onShowOnMap}>
                <PointLabel event={event} fallback={event.key} />
              </ShowOnMap>
            ) : (
              <PointLabel event={event} />
            )}
          </td>
          {typed && <td className={td}>{event.payload.vehicle ? capitalise(VEHICLE_NAMES[event.payload.vehicle]) : "–"}</td>}
          {aircraft && (
            <td className={td}>
              <AirlineName callsign={event.payload.label} />
            </td>
          )}
          {route && <RouteCells point={event.payload} at={event.ts} td={td} bar={details} system={system} />}
          <td className={`${td} text-right`}>
            {event.payload.speed === null
              ? "–"
              : event.payload.speed === 0
                ? "stopped"
                : unit === "mach" && event.payload.aircraft?.ground
                  ? // Taxiing at Mach 0.01 says nothing.
                    "ground"
                  : formatSpeed(event.payload.speed, unit, event.payload.aircraft?.altitude ?? null)}
          </td>
          {details && <DetailCells point={event.payload} aircraft={aircraft} td={td} system={system} />}
          {!aircraft && <td className={`${td} text-right text-muted`}>{clockSeconds(event.ts)}</td>}
        </>
      );
    case "price_tick": {
      const base = first?.kind === "price_tick" ? first.payload.price : event.payload.price;
      const change = base ? (event.payload.price / base - 1) * 100 : 0;
      return (
        <>
          <td className={td}>
            <span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: `var(--series-${slot + 1})` }} aria-hidden="true" />
            {event.key}
          </td>
          <td className={`${td} text-right`}>{formatValue(event.payload.price)}</td>
          <td className={`${td} text-right ${changeColor(change)}`}>
            {change > 0 ? "▲ " : change < 0 ? "▼ " : ""}
            {formatPercent(change)}
          </td>
        </>
      );
    }
    case "counter":
      return (
        <>
          <td className={td} title={event.payload.label ?? event.key}>
            {event.payload.label ?? event.key}
          </td>
          <td className={`${td} text-right`}>{formatValue(event.payload.value)}</td>
        </>
      );
    case "status_event": {
      const level = STATUS_LEVELS.includes(event.payload.level) ? event.payload.level : "info";
      return (
        <>
          {/* A status is an icon and a word, never colour alone. */}
          <td className={`${td} ${STATUS_COLOR[level]}`}>
            <span aria-hidden="true">{STATUS_ICON[level]} </span>
            {STATUS_NAME[level]}
          </td>
          <td className={td} title={event.payload.text}>
            {event.payload.text}
          </td>
          <td className={`${td} text-right text-muted`}>{clockSeconds(event.ts)}</td>
        </>
      );
    }
  }
}

// ---------- Number ----------

/** One key's latest value, large, with its change over the time the page has, and a small line of it. */
function KpiView({ widget, feeds, w, h }: BodyProps) {
  const feed = useFeed(feeds, widget.feedId);
  const key = widget.key ?? (feed ? orderedKeys(feed, feedInfo(widget.feedId)?.ranked)[0] : undefined);
  const events = key ? (feed?.keys.get(key) ?? []) : [];
  const last = events.at(-1);
  const value = last ? valueOf(last) : null;
  if (!feed || !key || value === null) return <Empty text="Waiting for data…" />;
  const firstValue = valueOf(events[0]!) ?? value;
  const change = value - firstValue;
  const label = last?.kind === "counter" ? (last.payload.label ?? key) : key;
  const size = Math.max(20, Math.min(h * 0.38, w / Math.max(4, formatValue(value).length * 0.62)));

  return (
    <div className="flex size-full flex-col justify-center">
      <p className="truncate text-sm text-muted">{label}</p>
      <p className="leading-tight font-semibold" style={{ fontSize: size }}>
        {formatValue(value)}
      </p>
      <p className="text-sm text-muted tabular-nums">
        <span className={changeColor(change)}>
          {change > 0 ? "▲ " : change < 0 ? "▼ " : ""}
          {change > 0 ? "+" : change < 0 ? "−" : ""}
          {formatValue(Math.abs(change))}
          {firstValue ? ` (${formatPercent((change / firstValue) * 100)})` : ""}
        </span>{" "}
        in {durationLabel(last!.ts - events[0]!.ts)}
      </p>
    </div>
  );
}
