import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useSlider } from "./slider.js";
import { CALLSIGN, type FeedEvent, type GeoPoint } from "../../shared/protocol.js";
import { type AircraftType, aircraftType, airlineFor, crewLabel, enginesLabel, flyingFor, seatsLabel, shapeForCategory } from "../aircraft.js";
import { countryName } from "../airports.js";
import { flagUrl } from "../flags.js";
import { registrationCountry } from "../registration.js";
import { WIDE, useMediaQuery } from "../media.js";
import { Tooltip } from "../Tooltip.js";
import { AircraftSide } from "./AircraftSide.js";
import { RoutePlaceholder, RouteSummary } from "./FlightRoute.js";
import { TrailMap } from "./TrailMap.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { TransitSummary } from "./TransitSummary.js";
import { MARKERS, VEHICLE_NAMES, markerFor } from "./markers.js";
import { groupColor, groupFor } from "./markerGroups.js";
import { TailFin } from "./TailFin.js";
import { compassPoint } from "./widgetDraw.js";
import { speedIn, useUnitSystem } from "../speedUnits.js";

const WIDTH = 224;
const AIRCRAFT_WIDTH = 288;
/** How much of a map `w` wide a docked summary covers, from its right edge, with a little room. */
export const dockedCover = (aircraft: boolean, w: number) => Math.min(aircraft ? AIRCRAFT_WIDTH : WIDTH, w - 8) + 12;
/** The aircraft drawn beside the title: two fifths of the panel, at most 160 px wide, and as tall as three lines. */
const SIDE_BESIDE_H = 44;
const sideWidth = (panel: number) => Math.min(160, Math.round((panel - 24) * 0.4));
const M_TO_FEET = 1 / 0.3048;
/** Room a docked panel leaves at the bottom of the map, for the map's credit (OpenStreetMap and CARTO), which must stay visible. */
const CREDIT_ROOM = 22;
/** The card's padding and border, around what it shows: p-3 and a 1 px border, top and bottom. */
const FRAME = 2 * 12 + 2;

/** The time now, every second, for the estimated arrival. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * How long after a summary opens on an aircraft its route may still come, ms: the server fetches an
 * airline's routes when first needed, and they arrive with the aircraft's next update (every 15 s).
 */
const ROUTE_WAIT_MS = 20_000;

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const number = (n: number) => Math.round(n).toLocaleString("en");

/** Between one slide and the next: the summary's padding on both sides, so each slides in as a page. */
const SLIDE_GAP = 24;

/**
 * A map point's summary, opened by tapping or clicking it: what it is, a speed gauge up to the
 * feed's top speed and a compass with its heading. An aircraft's also has its airline (from its callsign),
 * its type drawn from the side with its tail fin in the airline's colours, the type's typical seats, crew,
 * engines and length, and an altitude gauge. Beside the point, on the side with room, and
 * following it as it moves; or `docked` as a panel at the map's right; or `below` the map, the
 * widget's width (the map is made shorter to leave room). Scrolls if the widget is too short.
 *
 * A slider through the points in the table's order: the bar at its top has ‹ and › and a rail to
 * drag along (`SliderBar`), and dragging or swiping the summary itself slides the next or previous
 * point in beside it (`useSlider()`: its `neighbours` are drawn either side, out of view), as do ←
 * and → while it has focus. A tap on the map away from the points closes it, as does Escape.
 */
export function PointSummary({
  event,
  x,
  y,
  w,
  h,
  one,
  topSpeed,
  placement = "beside",
  onHeight,
  position,
  neighbours,
  onStep,
  onGo,
  onClose,
  routeShown = false,
  onShowRoute,
  trailOf,
  trackShown = false,
  onShowTrack,
}: {
  event: FeedEvent<"geo_point">;
  /** The point, in the body's pixels; `below`, `y` is the summary's top and `x` isn't used. */
  x: number;
  y: number;
  /** The widget's body, which the summary stays inside. */
  w: number;
  h: number;
  one: string;
  /** The end of the speed gauge, km/h. */
  topSpeed: number;
  /**
   * `beside` the point. `docked`: a panel at the map's right, its full height, on wide screens with
   * a mouse, so it covers the edge of the map rather than what's around the point. `below`: under
   * the map, from `y` to the bottom of the body, on tall narrow maps (a phone held upright).
   */
  placement?: "beside" | "docked" | "below";
  /** Told the height it needs to show everything without scrolling, as that changes. */
  onHeight?: (height: number) => void;
  /** Where it is among the points in the table's order (index from 0), for "3 of 41". */
  position: { index: number; count: number };
  /** The points before and after it in the table's order, slid in by a swipe. */
  neighbours: { prev: FeedEvent<"geo_point"> | null; next: FeedEvent<"geo_point"> | null };
  /** Opens the point before (−1) or after (1) it in the table's order. */
  onStep: (by: 1 | -1) => void;
  /** Opens the point at this index in the table's order, from the slider's rail. */
  onGo: (index: number) => void;
  onClose: () => void;
  /** The main map is fitted to this point's route (a click on its route's map toggles it). */
  routeShown?: boolean;
  onShowRoute?: () => void;
  /** A point's stored positions (its trail, oldest first), for the track map before its route; none: no track map. */
  trailOf?: (key: string) => readonly TrailPoint[] | undefined;
  /** The main view is fitted to this point's track (a click on the track map toggles it). */
  trackShown?: boolean;
  onShowTrack?: () => void;
}) {
  const now = useNow();
  // When the summary began showing this point: its route may come a little later.
  const [since, setSince] = useState(() => ({ key: event.key, at: Date.now() }));
  if (since.key !== event.key) setSince({ key: event.key, at: now });
  const title = event.payload.label ?? event.key;
  const wide = useMediaQuery(WIDE);
  // The type's seats, crew, engines and length, opened from its name (on every slide).
  const [specsOpen, setSpecsOpen] = useState(false);
  const docked = placement === "docked";
  const below = placement === "below";
  const width = below ? w : Math.min(event.payload.aircraft ? AIRCRAFT_WIDTH : WIDTH, w - 8);
  const left = below ? 0 : docked ? w - width - 4 : Math.max(4, Math.min(w - width - 4, x > w / 2 ? x - 14 - width : x + 14));

  // The height it needs for everything, measured inside its scrolling box: to centre it on the point
  // as far as the widget allows, and for a map that makes room below itself (onHeight).
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = content.current!;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight + FRAME));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const tellHeight = useEffectEvent((needed: number) => onHeight?.(needed));
  useEffect(() => {
    if (height) tellHeight(height);
  }, [height]);
  const panelHeight = Math.max(0, h - 8 - CREDIT_ROOM);
  const top = below ? y : docked ? 4 : Math.max(4, Math.min(h - 4 - height, y - height / 2));
  const maxHeight = below ? Math.max(0, h - y) : docked ? panelHeight : h - 8;

  // Escape closes it, as it does other panels.
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const many = position.count > 1;
  const slider = useSlider(onStep, many, SLIDE_GAP);
  const slide = (e: FeedEvent<"geo_point">) => (
    <SummaryBody
      event={e}
      one={one}
      topSpeed={topSpeed}
      width={width}
      wide={wide}
      now={now}
      waiting={e.key === since.key && now - since.at < ROUTE_WAIT_MS}
      specsOpen={specsOpen}
      onSpecs={setSpecsOpen}
      routeShown={routeShown}
      onShowRoute={onShowRoute}
      trailOf={trailOf}
      trackShown={trackShown}
      onShowTrack={onShowTrack}
    />
  );
  // Either side of the one shown, a slide's width away and no taller: out of view until dragged in.
  const beside = (e: FeedEvent<"geo_point"> | null, side: -1 | 1) =>
    e && (
      <div
        aria-hidden="true"
        inert
        className="pointer-events-none absolute inset-y-0 w-full overflow-hidden"
        style={{ left: `calc(${side * 100}% + ${side * SLIDE_GAP}px)` }}
      >
        {slide(e)}
      </div>
    );

  return (
    <div
      ref={slider.panel}
      data-no-pan
      role="dialog"
      aria-label={`${title}: details`}
      aria-roledescription="slide"
      // Reached with Tab, for ← and → (and Escape).
      tabIndex={0}
      aria-keyshortcuts="ArrowLeft ArrowRight Escape"
      className={`absolute z-20 cursor-default touch-pan-y outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent overflow-x-hidden overflow-y-auto overscroll-contain border border-line bg-card p-3 text-xs ${below ? "rounded-md motion-safe:transition-[top] motion-safe:duration-200 motion-safe:ease-out" : "rounded-lg shadow-lg"}`}
      style={{ width, left, top, maxHeight, height: docked ? panelHeight : undefined, visibility: height ? "visible" : "hidden" }}
      // Not a press on the widget: it doesn't select, move or comment on it.
      onPointerDown={(e) => {
        e.stopPropagation();
        slider.handlers.onPointerDown(e);
      }}
      onPointerMove={slider.handlers.onPointerMove}
      onPointerUp={slider.handlers.onPointerUp}
      onPointerCancel={slider.handlers.onPointerCancel}
      onClickCapture={slider.handlers.onClickCapture}
      // ← and → step through the points while it has focus: not on window, where they step through playback.
      onKeyDown={(e) => {
        if (!many || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        e.preventDefault();
        slider.go(e.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <div ref={content}>
        <SliderBar index={position.index} count={position.count} onStep={slider.go} onGo={onGo} />
        <div ref={slider.track} className="relative mt-1.5 will-change-transform">
          {beside(neighbours.prev, -1)}
          {slide(event)}
          {beside(neighbours.next, 1)}
        </div>
      </div>
    </div>
  );
}

/** One point's details: a slide of the summary. */
function SummaryBody({
  event,
  one,
  topSpeed,
  width,
  wide,
  now,
  waiting,
  specsOpen,
  onSpecs,
  routeShown,
  onShowRoute,
  trailOf,
  trackShown,
  onShowTrack,
}: {
  event: FeedEvent<"geo_point">;
  one: string;
  topSpeed: number;
  width: number;
  wide: boolean;
  now: number;
  /** Its route may still come: its place shows it's on its way. */
  waiting: boolean;
  /** The type's figures are open (on every slide, so they stay open from one aircraft to the next). */
  specsOpen: boolean;
  onSpecs: (open: boolean) => void;
  routeShown: boolean;
  onShowRoute?: () => void;
  trailOf?: (key: string) => readonly TrailPoint[] | undefined;
  trackShown: boolean;
  onShowTrack?: () => void;
}) {
  const p = event.payload;
  const trail = trailOf?.(event.key);
  const title = p.label ?? event.key;
  const facts = p.aircraft;
  const airline = facts ? airlineFor(p.label) : null;
  const type = facts ? aircraftType(facts.type) : null;
  // A type the app doesn't know is drawn from its category, as a generic aircraft of that size.
  const drawn = facts ? (type ?? shapeForCategory(facts.category)) : null;
  // The drawing sits beside the name, on every screen, so the details take less of the height.
  const besideTitle = !!drawn;
  // Its colour group on the map (a train's type, a line), named here so the colour isn't the only cue.
  const group = groupFor(event.feedId, p.label);
  // The airline, whom it flies as and its group, beside the tail fin or the drawing.
  // On a phone they sit beside the drawing, so they're short and wrap: the country as its code,
  // whom it flies for by the main airlines' names, and the group's dot beside the airline when the group is the airline.
  const lines = besideTitle ? "text-xs text-muted" : "truncate text-muted";
  const dot = group && <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: groupColor(group) }} aria-hidden="true" />;
  const groupIsAirline = besideTitle && !!group && !!airline && group.name === airline.name;
  const details = (
    <>
      <div className={groupIsAirline ? `flex items-baseline gap-1.5 ${lines}` : lines}>
        {groupIsAirline && dot}
        <span>
          {airline
            ? `${airline.name}, ${besideTitle ? airline.country : countryName(airline.country)}`
            : `${capitalise(p.vehicle ? VEHICLE_NAMES[p.vehicle] : one)} ${event.key}`}
        </span>
      </div>
      {airline?.flies && <div className={lines}>{besideTitle ? `For ${flyingFor(airline.flies)}` : `Flies as ${airline.flies}`}</div>}
      {group && !groupIsAirline && (
        <div className={`flex items-center gap-1.5 ${lines}`}>
          {dot}
          {group.name}
        </div>
      )}
    </>
  );
  return (
    <div>
      <div className="flex items-start gap-2">
        {/* The drawing has the airline's fin: the small one only when there's no drawing. */}
        {airline && !drawn && <TailFin airline={airline} />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{title}</div>
          {details}
        </div>
        {besideTitle && (
          <div className="shrink-0 py-1">
            <AircraftSide shape={drawn.shape} length={drawn.length} w={sideWidth(width)} h={SIDE_BESIDE_H} tail={airline?.tail ?? null} />
          </div>
        )}
      </div>
      {p.transit && <TransitSummary feedId={event.feedId} trip={p.transit} at={p} color={group ? groupColor(group) : "var(--accent)"} />}
      {/* The same order on every screen: what it is, its type (which opens to the type's figures), the gauges,
          then its route (which can arrive later, so last: nothing above it moves). */}
      {facts && (
        <AircraftFacts type={type} code={facts.type} reg={facts.reg} drawn={!!drawn} open={specsOpen} onOpen={onSpecs}>
          {type && <AircraftSpecs type={type} freighter={airline?.cargo ?? false} />}
        </AircraftFacts>
      )}
      <div className="mt-2 flex items-start justify-around gap-2 border-t border-line pt-2">
        <SpeedGauge speed={p.speed} top={topSpeed} cruise={type?.cruise ?? null} />
        <HeadingDial heading={p.heading} point={p} />
        {facts && <AltitudeGauge altitude={facts.altitude} ground={facts.ground} />}
      </div>
      {/* Where it has been, before its route. Its place is kept from the start (the map's own placeholder
          until there are positions), so the route under it doesn't move when the first arrive. Keyed by the point, so each fits its own. */}
      {trailOf && (
        <TrailMap
          key={event.key}
          trail={trail ?? []}
          at={p}
          now={now}
          w={width - 24}
          color={group ? groupColor(group) : "var(--accent)"}
          shown={trackShown}
          onShow={onShowTrack}
        />
      )}
      {facts?.route ? (
        <RouteSummary
          route={facts.route}
          at={p}
          now={now}
          width={width - 24}
          color={group ? groupColor(group) : "var(--accent)"}
          collapsible={!wide}
          onShowRoute={onShowRoute}
          routeShown={routeShown}
        />
      ) : (
        // An airline's flight may have a route: its place is kept, so nothing moves when it comes or as you go
        // from one flight to the next. Registrations and other callsigns never have one.
        facts && p.label && CALLSIGN.test(p.label) && <RoutePlaceholder width={width - 24} collapsible={!wide} waiting={waiting} />
      )}
    </div>
  );
}

const chevron = (by: 1 | -1) => (
  <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
    <path d={by === 1 ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The slider's bar, at the top of the summary and not sliding with it: ‹ and ›, a rail whose thumb
 * shows where the point is among the others (as wide as one point's share, but never too small to
 * grab), which can be clicked or dragged along to go straight to one, and "3 of 41". The same height
 * with one point or many, so nothing moves when a second arrives.
 */
function SliderBar({ index, count, onStep, onGo }: { index: number; count: number; onStep: (by: 1 | -1) => void; onGo: (index: number) => void }) {
  const rail = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const label = useId();
  const share = Math.max(1 / Math.max(count, 1), 0.12);
  const along = count > 1 ? index / (count - 1) : 0;
  // The point under the pointer on the rail: the thumb's centre follows it.
  const at = (clientX: number) => {
    const r = rail.current!.getBoundingClientRect();
    const t = (clientX - r.left - (share * r.width) / 2) / (r.width * (1 - share) || 1);
    return Math.round(Math.max(0, Math.min(1, t)) * (count - 1));
  };
  const go = (clientX: number) => {
    const i = at(clientX);
    if (i !== index) onGo(i);
  };
  const button = "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-bg hover:text-fg";
  if (count < 2) return <div className="h-6" />;
  return (
    // A drag here moves along the rail, not the slides.
    <div data-no-slide className="flex h-6 items-center gap-1.5">
      <Tooltip label="Previous" keys={["←"]}>
        <button type="button" className={button} aria-label="Previous" onClick={() => onStep(-1)}>
          {chevron(-1)}
        </button>
      </Tooltip>
      <div
        ref={rail}
        role="slider"
        tabIndex={-1}
        aria-labelledby={label}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={index + 1}
        aria-valuetext={`${index + 1} of ${count}`}
        className="group relative h-6 min-w-0 flex-1 cursor-pointer touch-none"
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          scrubbing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          go(e.clientX);
        }}
        onPointerMove={(e) => scrubbing.current && go(e.clientX)}
        onPointerUp={() => (scrubbing.current = false)}
        onPointerCancel={() => (scrubbing.current = false)}
      >
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-accent transition-[left] duration-150 ease-out group-active:transition-none motion-reduce:transition-none"
          style={{ width: `${share * 100}%`, left: `${along * (1 - share) * 100}%` }}
        />
      </div>
      <span id={label} className="shrink-0 text-muted tabular-nums" style={{ minWidth: `${String(count).length * 2 + 4}ch` }}>
        {index + 1} of {count}
      </span>
      <Tooltip label="Next" keys={["→"]}>
        <button type="button" className={button} aria-label="Next" onClick={() => onStep(1)}>
          {chevron(1)}
        </button>
      </Tooltip>
    </div>
  );
}

/**
 * An aircraft's type, named, and its registration with the flag of its country. When the type is
 * known, its name is a button that opens the type's figures (`children`) in an expanding container
 * under it, which grows smoothly (not with reduced motion) so what's below moves down rather than jumps.
 */
function AircraftFacts({
  type,
  code,
  reg,
  drawn,
  open,
  onOpen,
  children,
}: {
  type: AircraftType | null;
  code: string | null;
  reg: string | null;
  /** Drawn beside the title: worth the note that it's a typical aircraft when the type isn't known. */
  drawn: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  children: ReactNode;
}) {
  const name = type ? `${type.maker} ${type.model}` : code ? `Type ${code}` : "Type unknown";
  const panel = useId();
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between gap-2">
        {type ? (
          <button
            type="button"
            className="-mx-1 flex min-w-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-left font-medium hover:bg-bg"
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => onOpen(!open)}
          >
            <span className="min-w-0 truncate">{name}</span>
            <svg className={`size-3.5 shrink-0 text-muted motion-safe:transition-transform ${open ? "rotate-180" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : (
          <span className="min-w-0 truncate py-0.5 font-medium">{name}</span>
        )}
        {reg && <Registration reg={reg} />}
      </div>
      {!type && drawn && <p className="mt-1 text-muted">Drawn as a typical aircraft of its size.</p>}
      {type && (
        <div
          id={panel}
          className={`grid motion-safe:transition-[grid-template-rows] motion-safe:duration-200 motion-safe:ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
          inert={!open}
        >
          <div className="min-h-0 overflow-hidden">{children}</div>
        </div>
      )}
    </div>
  );
}

/** A type's typical seats, crew, engines and length, opened from its name. */
function AircraftSpecs({ type, freighter }: { type: AircraftType; /** Flown by a cargo airline: its seats and cabin crew don't apply. */ freighter: boolean }) {
  const rows: [string, string][] = [
    ["Seats", freighter ? "None: a freighter" : type.seats ? `${seatsLabel(type.seats)} typically` : "Freight or military"],
    ["Crew", crewLabel(type, freighter)],
    ["Engines", enginesLabel(type)],
    ["Length", `${type.length.toLocaleString("en")} m`],
  ];
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line pt-2">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const GAUGE_W = 104;
const GAUGE_H = 60;
const R = 42;
const CX = GAUGE_W / 2;
const CY = 50;

/** A point on the gauge's arc for a share from 0 (left) to 1 (right). */
const onArc = (share: number, r = R) => {
  const a = Math.PI * (1 - Math.min(1, Math.max(0, share)));
  return { x: CX + r * Math.cos(a), y: CY - r * Math.sin(a) };
};

/**
 * Speed on a half-circle gauge from 0 to `top`, km/h, with a mark at the type's usual cruising
 * speed when known. Faster than `top` fills it, and the number says how fast: in km/h, or mph with
 * imperial units (useUnitSystem()).
 */
function SpeedGauge({ speed: kmh, top: topKmh, cruise: cruiseKmh }: { speed: number | null; top: number; cruise: number | null }) {
  const [system] = useUnitSystem();
  const unit = system === "imperial" ? "mph" : "km/h";
  const speed = kmh === null ? null : speedIn(kmh, system);
  const top = speedIn(topKmh, system);
  const cruise = cruiseKmh === null ? null : speedIn(cruiseKmh, system);
  const share = speed === null ? 0 : speed / top;
  const end = onArc(share);
  const label = speed === null ? "Speed unknown" : speed === 0 ? "Stopped" : `${number(speed)} ${unit}`;
  const cruiseIn = cruise !== null && cruise < top ? [onArc(cruise / top, R - 7), onArc(cruise / top, R + 6)] : null;
  return (
    <figure className="m-0 flex flex-col items-center">
      <svg width={GAUGE_W} height={GAUGE_H} viewBox={`0 0 ${GAUGE_W} ${GAUGE_H}`} role="img" aria-label={`${label}, of up to ${number(top)} ${unit}`}>
        <path d={`M${CX - R},${CY}A${R},${R} 0 0 1 ${CX + R},${CY}`} fill="none" strokeWidth={7} strokeLinecap="round" className="stroke-line" />
        {speed !== null && share > 0 && (
          <path d={`M${CX - R},${CY}A${R},${R} 0 0 1 ${end.x},${end.y}`} fill="none" strokeWidth={7} strokeLinecap="round" className="stroke-accent" />
        )}
        {cruiseIn && (
          <line x1={cruiseIn[0]!.x} y1={cruiseIn[0]!.y} x2={cruiseIn[1]!.x} y2={cruiseIn[1]!.y} strokeWidth={1.5} className="stroke-fg/60">
            <title>{`Usual cruising speed, ${number(cruise!)} ${unit}`}</title>
          </line>
        )}
        <text x={CX} y={CY - 6} textAnchor="middle" className="fill-fg text-[15px] font-semibold tabular-nums">
          {speed === null ? "–" : number(speed)}
        </text>
        <text x={CX} y={CY + 6} textAnchor="middle" className="fill-muted text-[9px]">
          {unit}
        </text>
      </svg>
      <figcaption className="flex w-full justify-between px-0.5 text-[10px] text-muted tabular-nums">
        <span>0</span>
        <span className="text-xs text-fg">{speed === 0 ? "Stopped" : "Speed"}</span>
        <span>{number(top)}</span>
      </figcaption>
    </figure>
  );
}

/** The altitude gauge's height and top: 45,000 ft, above most airliners' ceilings. */
const ALT_H = 60;
const ALT_TOP_FT = 45_000;

/**
 * Altitude as a column filling from the ground up to ALT_TOP_FT, with ticks every 10,000 ft, and
 * the altitude beside it: in feet (metres on hover), or with metric units (useUnitSystem()) in metres
 * (feet on hover). Both for screen readers. Beside the speed gauge and the compass.
 */
function AltitudeGauge({ altitude, ground }: { altitude: number | null; ground: boolean }) {
  const clip = useId();
  const [system] = useUnitSystem();
  const metric = system === "metric";
  const feet = ground ? 0 : altitude === null ? null : Math.round((altitude * M_TO_FEET) / 10) * 10;
  const share = feet === null ? 0 : Math.min(1, Math.max(0, feet / ALT_TOP_FT));
  const top = 4;
  const bottom = ALT_H - 4;
  const fill = (bottom - top) * share;
  const label = ground
    ? "On the ground"
    : altitude === null || feet === null
      ? "Altitude unknown"
      : `Altitude ${number(feet)} feet, ${number(altitude)} metres`;
  return (
    <figure className="m-0 flex flex-col items-center">
      <svg width={80} height={ALT_H} viewBox={`0 0 80 ${ALT_H}`} role="img" aria-label={label}>
        <clipPath id={clip}>
          <rect x={6} y={top} width={8} height={bottom - top} rx={4} />
        </clipPath>
        <rect x={6} y={top} width={8} height={bottom - top} rx={4} className="fill-line" />
        {fill > 0 && <rect x={6} y={bottom - fill} width={8} height={fill} clipPath={`url(#${clip})`} className="fill-accent" />}
        {[10_000, 20_000, 30_000, 40_000].map((ft) => {
          const y = bottom - ((bottom - top) * ft) / ALT_TOP_FT;
          return <line key={ft} x1={16} y1={y} x2={19} y2={y} strokeWidth={1} className="stroke-muted" />;
        })}
        <text x={23} y={ALT_H / 2 - 2} className="fill-fg text-[14px] font-semibold tabular-nums">
          {ground ? "0" : feet === null || altitude === null ? "–" : metric ? number(Math.round(altitude / 10) * 10) : number(feet)}
        </text>
        <text x={23} y={ALT_H / 2 + 10} className="fill-muted text-[9px]">
          {metric ? "m" : "ft"}
        </text>
        {altitude !== null && feet !== null && !ground && <title>{metric ? `${number(feet)} ft` : `${number(altitude)} m`}</title>}
      </svg>
      <figcaption className="text-xs text-fg">{ground ? "On the ground" : "Altitude"}</figcaption>
    </figure>
  );
}

const DIAL = 64;

/**
 * Heading on a compass: north at the top, and the point's own marker (markerFor(): an aircraft or a
 * vehicle, else an arrow) turned the way it's going, with the compass point and degrees under it.
 */
function HeadingDial({ heading, point }: { heading: number | null; point: GeoPoint }) {
  const c = DIAL / 2;
  const r = c - 3;
  const kind = markerFor(point)?.kind ?? null;
  const label = heading === null ? "Heading unknown" : `Heading ${compassPoint(heading)}, ${Math.round(heading)} degrees`;
  return (
    <figure className="m-0 flex flex-col items-center">
      <svg width={DIAL} height={DIAL} viewBox={`0 0 ${DIAL} ${DIAL}`} role="img" aria-label={label}>
        <circle cx={c} cy={c} r={r} strokeWidth={1.5} className="fill-bg stroke-line" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
          const t = (a * Math.PI) / 180;
          const inner = a % 90 === 0 ? r - 5 : r - 3;
          return (
            <line
              key={a}
              x1={c + Math.sin(t) * inner}
              y1={c - Math.cos(t) * inner}
              x2={c + Math.sin(t) * r}
              y2={c - Math.cos(t) * r}
              strokeWidth={1}
              className="stroke-muted"
            />
          );
        })}
        {(["N", "E", "S", "W"] as const).map((letter, i) => {
          const t = (i * Math.PI) / 2;
          return (
            <text
              key={letter}
              x={c + Math.sin(t) * (r - 11)}
              y={c - Math.cos(t) * (r - 11) + 3}
              textAnchor="middle"
              className={`text-[8px] ${letter === "N" ? "fill-fg font-semibold" : "fill-muted"}`}
            >
              {letter}
            </text>
          );
        })}
        {heading !== null && (
          <g transform={`translate(${c} ${c}) rotate(${heading})`}>
            {kind ? (
              <path d={MARKERS[kind]} transform="scale(14)" strokeWidth={0.1} className="fill-accent stroke-card" />
            ) : (
              <path d="M0,-15L6,6L0,2L-6,6Z" strokeLinejoin="round" className="fill-accent" />
            )}
          </g>
        )}
      </svg>
      <figcaption className="mt-[3px] text-xs tabular-nums">{heading === null ? "Unknown" : `${compassPoint(heading)} · ${Math.round(heading)}°`}</figcaption>
    </figure>
  );
}

/** An aircraft's registration, after the flat flag of the country it's registered in (registration.ts, flags.ts), as tall as the text. */
function Registration({ reg }: { reg: string }) {
  const country = registrationCountry(reg);
  const flag = country ? flagUrl(country) : null;
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-muted tabular-nums">
      {country && flag && (
        <Tooltip label={`Registered in ${countryName(country)}`}>
          {/* A hairline ring, so white in a flag stands off the card. */}
          <img
            src={flag}
            alt={`Registered in ${countryName(country)}:`}
            width={21}
            height={14}
            draggable={false}
            className="h-[1em] w-auto rounded-[2px] ring-1 ring-line"
          />
        </Tooltip>
      )}
      {reg}
    </span>
  );
}
