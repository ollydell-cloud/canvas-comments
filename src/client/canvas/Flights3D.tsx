import { use, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { AIRCRAFT_TOP_SPEED, type Widget, feedInfo } from "../../shared/protocol.js";
import { Tooltip } from "../Tooltip.js";
import { airlineFor, aircraftType } from "../aircraft.js";
import type { FeedStore } from "../feeds.js";
import { type TrailPoint, trailPoint } from "../../shared/feeds.js";
import { useTheme } from "../theme.js";
import { STILL, TOUCH, WIDE, useMediaQuery } from "../media.js";
import { MOTION_FRAME_MS, forecasts, motionFor } from "./motion.js";
import { PointSummary } from "./PointSummary.js";
import { routeLabel } from "./FlightRoute.js";
import { routeNear } from "../../shared/geo.js";
import {
  type Orbit,
  type SceneArea,
  HOME_ORBIT,
  aheadOrbit,
  headingChange,
  frameOn,
  groundKm,
  sceneHeight,
  altitudeLabel,
  clampOrbit,
  panOrbit,
  extendLongTrail,
  groundPicture,
  worldPicture,
  sceneArea,
} from "./flight3d.js";
import { useConfig } from "../config.js";
import { speedIn, useUnitSystem } from "../speedUnits.js";
import { styleUrl } from "./basemap.js";
import { MapCredit } from "./MapTiles.js";
import { cancelMap, renderMap } from "./vectorMap.js";
import { FlightScene, type Plane3D, type SceneColors, type ScreenPoint } from "./flightScene.js";
import { groupDrawColor, groupFor, rankGroups } from "./markerGroups.js";
import { registerSnapshot } from "./thumbnail.js";
import { BELOW_GAP, BELOW_MIN, mapHeight, mapPoints, stepKey, tableOrder, widgetColors } from "./widgetDraw.js";
import { WorldContext } from "./world.js";
import { LayerKey, LayersControl, type LayersChoice, NO_LAYER, levelIn3D, useWeather } from "./Weather.js";
import { layerInfo } from "./weatherLayer.js";

interface Props {
  widget: Widget;
  feeds: FeedStore;
  w: number;
  h: number;
  /** The body's top left corner in world coordinates: pointer positions are worked out from it. */
  origin: { x: number; y: number };
  /** The canvas's comment tool is on: a click comments, so a drag doesn't turn the view. */
  commenting?: boolean;
  /**
   * On its own page: a drag turns the view, a right-drag or Shift + drag pans it, two fingers pan and
   * pinch it, and the wheel zooms it. On a canvas, the buttons do, and then the drags.
   */
  alone?: boolean;
  /** The aircraft to open with, its summary open and the view on it: chosen in the map or table before. */
  pick?: string | null;
  /** Told the aircraft whose summary is open (or null), so the next view opens with it. */
  onPick?: (key: string | null) => void;
  /** The weather layer shown, if any, and its level: the frame's, shared with the map. */
  layers?: LayersChoice;
  onLayers?: (choice: LayersChoice) => void;
}

/** How far away the camera starts, in scene radii, when the view opens on a chosen aircraft. */
const FOCUS_DISTANCE = 1;
/** Degrees one press of Turn left or Turn right turns the view; how much one press of the zoom buttons zooms. */
const TURN_STEP = 30;
const ZOOM_STEP = 1.3;
/** Degrees a pixel of dragging turns and tilts the view. */
const DRAG_TURN = 0.4;
const DRAG_TILT = 0.3;
/** A body at least this wide (CSS pixels), on a wide screen with a mouse, shows an aircraft's summary as a panel at its right, as the map does. */
const DOCK_MIN_WIDTH = 560;
/** How near the pointer must come to an aircraft for its tip, px. */
const HOVER_REACH = 18;
/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
const NO_TRAIL: readonly TrailPoint[] = [];
/** A body narrower than this (CSS px) stacks **Layers** above the turn and zoom buttons, clear of the map's credit. */
const NARROW_CONTROLS = 560;
const resolution = () => Math.min(3, (window.devicePixelRatio || 1) * 1.5);

/**
 * An aircraft feed in 3D: each aircraft as a simple model at its position and altitude, over the
 * ground round its airport (flightScene.ts), with its trail behind it. Heights are drawn taller than
 * life (heightScale()). Turned and zoomed with its buttons, and on its own page by dragging and the
 * wheel. A click on an aircraft opens its summary (PointSummary), as on the map.
 * Loaded lazily, so three.js stays out of the main bundle.
 */
export default function Flights3D({ widget, feeds, w, h, origin, commenting = false, alone = false, pick = null, onPick, layers = NO_LAYER, onLayers }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<FlightScene | null>(null);
  const area = useRef<SceneArea | null>(null);
  const placed = useRef<ScreenPoint[]>([]);
  /** Each aircraft's long trail (extendLongTrail()), kept while the view is open. */
  const trails = useRef(new Map<string, TrailPoint[]>());
  // Opened on an aircraft chosen in another view: closer, round it (the camera's target follows it).
  const [orbit, setOrbit] = useState<Orbit>(() => (pick ? { ...HOME_ORBIT, distance: FOCUS_DISTANCE } : HOME_ORBIT));
  // On a canvas a drag moves the widget, until the view has been turned or zoomed with its buttons.
  const [turned, setTurned] = useState(false);
  // Metric or imperial, for the hover label's speed and altitude.
  const [system] = useUnitSystem();
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [count, setCount] = useState<number | null>(null);
  /** The area shown, as state: the ground's basemap is fetched for it. */
  const [shownArea, setShownArea] = useState<SceneArea | null>(null);
  const exaggeration = shownArea?.exaggeration ?? null;
  /** Whether the basemap is on the ground: then its credit shows. Goes up with each new picture, to redraw. */
  const [groundDrawn, setGroundDrawn] = useState(0);
  const { mapKey } = useConfig();
  const [picked, setPicked] = useState<string | null>(pick);
  // The frame keeps it, for the next view.
  const tellPick = useEffectEvent((key: string | null) => onPick?.(key));
  useEffect(() => tellPick(picked), [picked]);
  // The open aircraft's route or track the view is turned to take in, from its summary's maps; another aircraft clears it
  // (worked out while rendering, React's way to adjust state to a change).
  // The orbit's last turn came from following the open aircraft, so it's eased into (FlightScene.glideTurn), not a person's own.
  const [turnGlides, setTurnGlides] = useState(false);
  const [fit, setFit] = useState<{ kind: "route" | "track"; key: string } | null>(null);
  const [fitPicked, setFitPicked] = useState(picked);
  if (fitPicked !== picked) {
    setFitPicked(picked);
    setFit(null);
    // Centred on the newly open aircraft (or the scene), not moved off it by an earlier pan.
    setOrbit((o) => (o.pan ? { ...o, pan: undefined } : o));
  }
  /** Where the open aircraft was last drawn, for its summary beside it. */
  const [pickedAt, setPickedAt] = useState<{ x: number; y: number } | null>(null);
  const hoverKey = hover?.key ?? null;
  const touch = useMediaQuery(TOUCH);
  const wide = useMediaQuery(WIDE);
  const docked = wide && !touch && w >= DOCK_MIN_WIDTH;
  // Re-rendered as data arrives, so the open summary follows its aircraft.
  useSyncExternalStore(
    (cb) => feeds.subscribe(widget.feedId, cb),
    () => feeds.versionOf(widget.feedId),
  );
  const theme = useTheme();
  const world = use(WorldContext);
  const info = feedInfo(widget.feedId);
  // Aircraft move on between positions (motion.ts), as on the map; not for people who'd rather have less motion.
  const still = useMediaQuery(STILL);
  const forecasting = forecasts(widget.feedId) && !still && Boolean(info);
  const [motion, setMotion] = useState(() => ({ feedId: widget.feedId, motion: motionFor(info?.everyMs ?? 0) }));
  if (motion.feedId !== widget.feedId) setMotion({ feedId: widget.feedId, motion: motionFor(info?.everyMs ?? 0) });
  const colors = useRef<{ theme: unknown; scene: SceneColors; series: ReturnType<typeof widgetColors> } | null>(null);
  // A tall, narrow view, or any view taller than wide on a narrow screen (a phone held upright): the
  // summary goes below the scene rather than over it, as on the map, and the scene gets shorter to
  // make room, down to a square, or less if the summary needs it (mapHeight()).
  const below = !docked && (h - w >= BELOW_MIN || (!wide && h > w));
  const [summaryHeight, setSummaryHeight] = useState(0);
  /** The scene's height: the body's, or with a summary below, the part above it. */
  const shownH = below && picked !== null && feeds.get(widget.feedId)?.keys.has(picked) ? mapHeight(w, h, summaryHeight) : h;

  /**
   * `_cause` names what called for the redraw: the effect's dependencies. "moving" while the camera
   * is still gliding or the winds blow (every frame), "forecast" while aircraft move on between
   * positions (every MOTION_FRAME_MS), false when nothing changes until something else does.
   */
  const paint = useEffectEvent((_cause: unknown): "moving" | "forecast" | false => {
    const view = scene.current;
    if (!view) return false;
    if (colors.current?.theme !== theme) {
      const c = widgetColors();
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      colors.current = { theme, series: c, scene: { bg, card: c.card, text: c.text, muted: c.muted, line: c.line, accent: c.accent, dark: c.dark } };
    }
    const feed = feeds.get(widget.feedId);
    const points = feed ? mapPoints(feed) : [];
    area.current = sceneArea(
      info,
      points.map((e) => e.payload),
      area.current,
    );
    const next = area.current;
    setShownArea((was) =>
      was && next && was.lat === next.lat && was.lon === next.lon && was.radiusKm === next.radiusKm && was.exaggeration === next.exaggeration ? was : next,
    );
    if (!area.current) {
      setCount(feed ? points.length : null);
      return false;
    }
    view.setArea(area.current, colors.current.scene);
    // The airlines with the most aircraft get colours, as on the map; the rest are grey.
    rankGroups(
      widget.feedId,
      points.map((e) => e.payload.label),
    );
    const series = colors.current.series;
    const long = trails.current;
    for (const e of points) long.set(e.key, extendLongTrail(long.get(e.key), trailPoint(e), feed?.trails.get(e.key)));
    // Aircraft that have gone are forgotten.
    if (long.size > points.length * 2) {
      const now = new Set(points.map((e) => e.key));
      for (const key of long.keys()) if (!now.has(key)) long.delete(key);
    }
    // Where each should be by now; the area and long trails go by the positions reported.
    const drawn = forecasting ? motion.motion.at(points, feed?.trails ?? null) : points;
    view.setPlanes(
      drawn.map((e): Plane3D => ({
        key: e.key,
        label: e.payload.label,
        lat: e.payload.lat,
        lon: e.payload.lon,
        heading: e.payload.heading,
        altitude: e.payload.aircraft?.altitude ?? null,
        ground: e.payload.aircraft?.ground ?? false,
        speed: e.payload.speed,
        roll: e.payload.aircraft?.roll ?? null,
        climb: e.payload.aircraft?.climb ?? null,
        color: groupDrawColor(groupFor(e.feedId, e.payload.label), series),
        trail: long.get(e.key) ?? NO_TRAIL,
      })),
      picked,
    );
    view.glideTurn = turnGlides;
    placed.current = view.draw(w, shownH, resolution(), orbit, hoverKey);
    // The winds' streaks blow on, frame by frame, while they're shown.
    const moving = view.moving || view.blowing;
    const at = picked ? placed.current.find((p) => p.key === picked) : undefined;
    setPickedAt((was) => (!at ? null : was && Math.abs(was.x - at.x) < 0.5 && Math.abs(was.y - at.y) < 0.5 ? was : { x: at.x, y: at.y }));
    setCount(feed ? points.length : null);
    return moving ? "moving" : forecasting && drawn.length ? "forecast" : false;
  });

  useEffect(() => {
    const el = canvas.current!;
    const view = new FlightScene(el);
    scene.current = view;
    const unregister = registerSnapshot(el, () => {
      paint(null);
      return el.toDataURL();
    });
    return () => {
      unregister();
      view.dispose();
      scene.current = null;
    };
  }, []);

  // The route (drawn on the ground) or track asked for: the camera orbits its middle, far enough back to take it all in.
  const fitScene = useEffectEvent((f: typeof fit, _area: SceneArea | null) => {
    const view = scene.current;
    const a = area.current;
    if (!view || !a) return;
    const event = f ? feeds.get(widget.feedId)?.keys.get(f.key)?.at(-1) : undefined;
    const p = event?.kind === "geo_point" ? event.payload : null;
    const route = f?.kind === "route" && p?.aircraft?.route ? routeNear(p.aircraft.route, p) : null;
    const color = p && colors.current ? groupDrawColor(groupFor(widget.feedId, p.label), colors.current.series) : "#888888";
    view.setRoute(route, p && { lat: p.lat, lon: p.lon, altitude: p.aircraft?.altitude ?? null, ground: p.aircraft?.ground }, color);
    // Airports on the ground; the aircraft and its track at their drawn heights.
    const height = (altitude: number | null | undefined, ground = false) => sceneHeight(altitude ?? null, a.exaggeration, ground);
    const places = !p
      ? []
      : [
          ...(route ?? []).map((q) => ({ ...groundKm(a, q), y: 0 })),
          ...(f?.kind === "track" ? (trails.current.get(f.key) ?? []) : []).map(([lat, lon, , altitude]) => ({
            ...groundKm(a, { lat, lon }),
            // A position without a height is drawn at the aircraft's (FlightScene.setTrails()).
            y: height(altitude ?? p.aircraft?.altitude),
          })),
          { ...groundKm(a, p), y: height(p.aircraft?.altitude, p.aircraft?.ground) },
        ];
    if (places.length > 1) {
      const framed = frameOn(places, a.radiusKm);
      view.frameCentre = framed.centre;
      // A track is seen from ahead of the aircraft, looking back over it; a route from where the camera is.
      setOrbit((o) =>
        f?.kind === "track"
          ? aheadOrbit(p?.heading ?? null, framed.distance, o, a.radiusKm)
          : clampOrbit({ ...o, distance: framed.distance, pan: undefined }, a.radiusKm),
      );
    } else view.frameCentre = null;
  });
  // Again when the area changes: its ground km move.
  useEffect(() => fitScene(fit, shownArea), [fit, shownArea]);

  // The ground's basemap: CARTO's, in the theme's style, as the Map view has it, drawn once for the
  // area by the shared map renderer (vectorMap.ts) and laid on the ground. None without CARTO's key.
  const dark = theme === "dark";
  useEffect(() => {
    const view = scene.current;
    if (!view || !shownArea || !mapKey) return;
    const frame = groundPicture(shownArea);
    const ratio = 2;
    renderMap(view, {
      style: styleUrl(dark, mapKey),
      key: mapKey,
      view: { lat: frame.lat, lon: frame.lon, zoom: frame.zoom },
      w: frame.size,
      h: frame.size,
      ratio,
      draw: (picture) => {
        // A copy: the map's canvas draws every map in turn.
        const copy = document.createElement("canvas");
        copy.width = copy.height = frame.size * ratio;
        copy.getContext("2d")?.drawImage(picture, 0, 0, copy.width, copy.height);
        view.setGround(copy, frame);
        setGroundDrawn((n) => n + 1);
      },
    });
    return () => {
      cancelMap(view);
      // Not once the scene itself has gone (its own cleanup runs first when the view closes).
      if (scene.current === view) view.setGround(null, null);
      setGroundDrawn(0);
    };
  }, [shownArea, dark, mapKey]);

  // The whole world's map under it, for what's beyond the ground's own: long-haul routes, and the view
  // zoomed right out. Drawn once per scene longitude and theme, after the ground's (one renderer queue, keyed by target).
  const worldTarget = useRef({});
  const worldLon = shownArea ? Math.round(shownArea.lon) : null;
  useEffect(() => {
    const view = scene.current;
    const target = worldTarget.current;
    if (!view || worldLon === null || !mapKey) return;
    const frame = worldPicture({ lon: worldLon });
    renderMap(target, {
      style: styleUrl(dark, mapKey),
      key: mapKey,
      view: { lat: frame.lat, lon: frame.lon, zoom: frame.zoom },
      w: frame.size,
      h: frame.size,
      ratio: 1,
      draw: (picture) => {
        const copy = document.createElement("canvas");
        copy.width = copy.height = frame.size;
        copy.getContext("2d")?.drawImage(picture, 0, 0, copy.width, copy.height);
        view.setWorld(copy, frame);
        setGroundDrawn((n) => n + 1);
      },
    });
    return () => {
      cancelMap(target);
      if (scene.current === view) view.setWorld(null, null);
    };
  }, [worldLon, dark, mapKey]);

  // The weather layer over the area, while one is shown (useWeather()), laid in the scene at the level chosen, or at every height.
  const layer = layers.layer;
  const level = levelIn3D(layers);
  const weather = useWeather(widget.feedId, layer && layerInfo(layer).set, layer ? shownArea : null);
  const weatherGrid = weather.grid;
  const weatherShown = weatherGrid !== null;
  useEffect(() => {
    scene.current?.setWeather(weatherGrid, layer, level);
  }, [weatherGrid, layer, level]);

  // Drawn again on the next frame when the feed, the size, the theme, the view, the hovered aircraft or the ground's map changes.
  useEffect(() => {
    let frame = 0;
    let painted = 0;
    // Whether to paint on the next frame whatever the time: something changed, or the camera is gliding.
    let now = true;
    const tick = (at: number) => {
      frame = 0;
      if (!now && at - painted < MOTION_FRAME_MS) {
        frame = requestAnimationFrame(tick);
        return;
      }
      painted = at;
      const next = paint([w, shownH, theme, orbit, hoverKey, picked, groundDrawn, fit, weatherShown, layer, level, forecasting]);
      // Again next frame while the camera glides to (or from) the open aircraft; a little later while aircraft only move on.
      now = next === "moving";
      if (next) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      now = true;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    schedule();
    const unsubscribe = feeds.subscribe(widget.feedId, schedule);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [feeds, widget.feedId, w, shownH, theme, orbit, hoverKey, picked, groundDrawn, fit, weatherShown, layer, level, forecasting]);

  // A person's own turn is drawn at once; following an aircraft's turn glides (FlightScene.glideTurn).
  const steer = () => setTurnGlides(false);
  const change = (next: Partial<Orbit>) => {
    steer();
    setOrbit((o) => clampOrbit({ ...o, ...next }, area.current?.radiusKm));
    setTurned(true);
  };
  const orbits = alone || turned;
  const toBody = (clientX: number, clientY: number) => {
    const at = world.toWorld(clientX, clientY);
    return { x: at.x - origin.x, y: at.y - origin.y };
  };
  const nearest = (at: { x: number; y: number }) => {
    let best: ScreenPoint | null = null;
    let bestD = HOVER_REACH;
    for (const p of placed.current) {
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d < bestD) [best, bestD] = [p, d];
    }
    return best;
  };

  // The gesture under way: the pointers down on the view (two make a pinch), whether it has moved, which
  // makes it a drag rather than a click, and whether it pans rather than turns. One set of window listeners serves it all.
  const gesture = useRef<{ fingers: Map<number, { x: number; y: number }>; dragged: boolean; pans: boolean } | null>(null);
  // A drag turns the view (sideways) and tilts it (up and down); a right-drag or Shift + drag pans it
  // over the ground; two fingers pan it and pinch to zoom. A click (not a drag) opens the aircraft
  // under it, or closes the open one. On a canvas the frame captures the pointer, so the moves and
  // the release are heard on the window.
  const onPointerDown = (e: React.PointerEvent) => {
    if (commenting) return;
    if (e.button !== 0 && !(e.button === 2 && orbits)) return;
    const { pointerId, clientX, clientY } = e;
    if (gesture.current) {
      // A second finger: a pinch, never a click.
      if (orbits) gesture.current.fingers.set(pointerId, { x: clientX, y: clientY });
      gesture.current.dragged = true;
      return;
    }
    const at = toBody(clientX, clientY);
    const g = { fingers: new Map([[pointerId, { x: clientX, y: clientY }]]), dragged: false, pans: e.button === 2 || e.shiftKey };
    gesture.current = g;
    const move = (m: PointerEvent) => {
      const before = g.fingers.get(m.pointerId);
      if (!before) return;
      if (!g.dragged && Math.hypot(m.clientX - clientX, m.clientY - clientY) <= CLICK_SLOP) return;
      g.dragged = true;
      if (!orbits) return;
      const now = { x: m.clientX, y: m.clientY };
      g.fingers.set(m.pointerId, now);
      const zoom = world.zoom();
      const dx = (now.x - before.x) / zoom;
      const dy = (now.y - before.y) / zoom;
      const r = area.current?.radiusKm;
      setHover(null);
      steer();
      if (g.fingers.size >= 2) {
        // A pinch: zoom by the change in the first two fingers' distance, and pan with their midpoint.
        const [a, b] = [...g.fingers.keys()];
        if (!r || (m.pointerId !== a && m.pointerId !== b)) return;
        const other = g.fingers.get(m.pointerId === a ? b! : a!)!;
        const d0 = Math.hypot(before.x - other.x, before.y - other.y);
        const d1 = Math.hypot(now.x - other.x, now.y - other.y);
        if (d0 < 1 || d1 < 1) return;
        setOrbit((o) => panOrbit(clampOrbit({ ...o, distance: (o.distance * d0) / d1 }, r), dx / 2, dy / 2, w, shownH, r));
        return;
      }
      if (g.pans) {
        if (r) setOrbit((o) => panOrbit(o, dx, dy, w, shownH, r));
      } else setOrbit((o) => clampOrbit({ ...o, turn: o.turn - dx * DRAG_TURN, tilt: o.tilt + dy * DRAG_TILT }, r));
    };
    const up = (u: PointerEvent) => {
      g.fingers.delete(u.pointerId);
      if (u.pointerId === pointerId && u.type === "pointerup" && !g.dragged) setPicked(nearest(at)?.key ?? null);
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
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.buttons) return;
    const at = toBody(e.clientX, e.clientY);
    const point = nearest(at);
    setHover(point ? { key: point.key, x: at.x, y: at.y } : null);
  };

  // On its own page the wheel (or a trackpad pinch) zooms. Not passive, so the page doesn't scroll.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? h : 1;
    const dy = Math.max(-100, Math.min(100, e.deltaY * unit));
    setOrbit((o) => clampOrbit({ ...o, distance: o.distance * Math.exp(dy * (e.ctrlKey ? 0.01 : 0.002)) }, area.current?.radiusKm));
  });
  useEffect(() => {
    const el = canvas.current;
    if (!alone || !el) return;
    const listener = (e: WheelEvent) => onWheel(e);
    el.addEventListener("wheel", listener, { passive: false });
    return () => el.removeEventListener("wheel", listener);
  }, [alone]);

  const feed = feeds.get(widget.feedId);
  const hovered = hover && hover.key !== picked ? feed?.keys.get(hover.key)?.at(-1) : undefined;
  // The aircraft in the table's order: the summary's previous and next go through them. Only while one is open.
  const order = picked && feed ? tableOrder(feed, info?.ranked).map((e) => e.key) : [];
  const pickedEvent = picked && feed && order.includes(picked) ? (mapPoints(feed).find((e) => e.key === picked) ?? null) : null;
  // The view turns with the open aircraft: when its heading changes, the camera turns by as much, so it
  // keeps the angle it had to it (worked out while rendering, React's way to adjust state to a change).
  const heading = pickedEvent?.payload.heading ?? null;
  const [followed, setFollowed] = useState<{ key: string | null; heading: number | null }>({ key: null, heading: null });
  if (followed.key !== picked || followed.heading !== heading) {
    setFollowed({ key: picked, heading });
    if (followed.key === picked && followed.heading !== null && heading !== null) {
      const by = headingChange(followed.heading, heading);
      setTurnGlides(true);
      setOrbit((o) => clampOrbit({ ...o, turn: o.turn + by }, area.current?.radiusKm));
    }
  }
  // The view's own long trails (extendLongTrail()), read when the summary renders.
  const trailOf = (key: string) => trails.current.get(key);
  const neighbour = (by: 1 | -1) => {
    const key = picked && order.length > 1 ? stepKey(order, picked, by) : null;
    return (key && feed && mapPoints(feed).find((e) => e.key === key)) || null;
  };
  const point = hovered?.kind === "geo_point" ? hovered.payload : null;
  const home = orbit.turn === HOME_ORBIT.turn && orbit.tilt === HOME_ORBIT.tilt && orbit.distance === HOME_ORBIT.distance && !orbit.pan;
  const button =
    "flex h-7 min-w-7 cursor-pointer items-center justify-center px-1.5 text-sm text-muted hover:bg-accent/10 hover:text-fg disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
  const how = !alone
    ? "Then drag to turn and tilt it, and right-drag or Shift + drag to move it"
    : touch
      ? "Or drag to turn and tilt it, and use two fingers to move it and pinch to zoom"
      : "Or drag to turn and tilt it, right-drag or Shift + drag to move it, and scroll to zoom";
  const words = info?.words ?? { one: "aircraft", many: "aircraft" };

  return (
    <div className="relative size-full overflow-hidden rounded-md">
      {/* The scene: the body's height, or the part above a summary below it. */}
      <div className="relative overflow-hidden rounded-md" style={{ height: shownH }}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={count === null ? "Aircraft in 3D, waiting for data" : `${count} ${count === 1 ? words.one : words.many} in 3D, at their altitudes`}
          className={`block size-full ${alone ? "touch-none" : ""} ${orbits && !commenting ? "cursor-grab active:cursor-grabbing" : ""}`}
          data-pans={orbits && !commenting ? "" : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHover(null)}
          // A right-drag pans the view, so no menu.
          onContextMenu={orbits && !commenting ? (e) => e.preventDefault() : undefined}
        />
        {count === null || count === 0 ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted">
            <span className="max-w-80 rounded-md bg-card/90 px-3 py-2 shadow-sm">
              {count === 0 ? (info?.waiting ?? "No aircraft yet.") : "Waiting for aircraft…"}
            </span>
          </div>
        ) : null}
        {hover && point && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-line bg-card px-2 py-1 text-xs whitespace-nowrap shadow-md"
            style={{ top: hover.y + 10, ...(hover.x > w / 2 ? { right: w - hover.x + 10 } : { left: hover.x + 10 }) }}
          >
            <div className="font-medium">{point.label ?? hover.key}</div>
            <PlaneLine label={point.label} type={point.aircraft?.type ?? null} />
            {point.aircraft?.route && <div>{routeLabel(point.aircraft.route)}</div>}
            <div className="text-muted">
              {hover.key} ·{" "}
              {point.speed === null
                ? "speed unknown"
                : point.speed === 0
                  ? "stopped"
                  : `${Math.round(speedIn(point.speed, system))} ${system === "imperial" ? "mph" : "km/h"}`}{" "}
              · {altitudeLabel(point.aircraft?.altitude ?? null, point.aircraft?.ground, system) ?? "altitude unknown"}
            </div>
          </div>
        )}
        {shownH >= 90 && (
          <div
            className={`absolute bottom-2 left-2 z-10 flex gap-2 has-[[role=menu]]:z-20 ${w < NARROW_CONTROLS ? "flex-col-reverse items-start" : "items-end"}`}
          >
            <div role="group" aria-label="Turn and zoom" className="flex divide-x divide-line overflow-hidden rounded-md border border-line bg-card shadow-sm">
              <Tooltip label="Turn left" detail={how}>
                <button type="button" aria-label="Turn left" className={button} onClick={() => change({ turn: orbit.turn - TURN_STEP })}>
                  <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M3 4.5A4 4 0 1 1 2.5 8" />
                    <path d="M2.5 1.5v3h3" />
                  </svg>
                </button>
              </Tooltip>
              <Tooltip label="Turn right" detail={how}>
                <button type="button" aria-label="Turn right" className={button} onClick={() => change({ turn: orbit.turn + TURN_STEP })}>
                  <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M9 4.5A4 4 0 1 0 9.5 8" />
                    <path d="M9.5 1.5v3h-3" />
                  </svg>
                </button>
              </Tooltip>
              <Tooltip label="Zoom out" detail={how}>
                <button type="button" aria-label="Zoom out" className={button} onClick={() => change({ distance: orbit.distance * ZOOM_STEP })}>
                  <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
                    <path d="M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </Tooltip>
              <Tooltip label="Zoom in" detail={how}>
                <button type="button" aria-label="Zoom in" className={button} onClick={() => change({ distance: orbit.distance / ZOOM_STEP })}>
                  <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
                    <path d="M2 6h8M6 2v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </Tooltip>
              {!home && (
                <Tooltip label="Reset" detail="Look from the south again, as at first">
                  <button
                    type="button"
                    className={`${button} text-xs`}
                    onClick={() => {
                      setOrbit(HOME_ORBIT);
                      setFit(null);
                      if (!alone) setTurned(false);
                    }}
                  >
                    Reset
                  </button>
                </Tooltip>
              )}
            </div>
            {onLayers && <LayersControl choice={layers} onChange={onLayers} in3D />}
          </div>
        )}
        {layer && <LayerKey layer={layer} grid={weatherGrid} failed={weather.failed} hPa={level} dark={dark} />}
        {groundDrawn > 0 && <MapCredit />}
        {exaggeration !== null && exaggeration > 1 && (
          <Tooltip label={`Heights ×${exaggeration}`} detail="Altitudes are drawn taller than life, so climbing and cruising can be told apart">
            <span className={`absolute right-2 z-10 rounded bg-card/80 px-1.5 py-0.5 text-xs text-muted ${groundDrawn > 0 ? "bottom-6" : "bottom-2"}`}>
              Heights ×{exaggeration}
            </span>
          </Tooltip>
        )}
      </div>
      {/* Docked or below, it stays open while its aircraft is out of view; beside it, it needs where the aircraft is. */}
      {pickedEvent && (pickedAt || docked || below) && (
        <PointSummary
          event={pickedEvent}
          x={pickedAt?.x ?? w}
          y={below ? shownH + BELOW_GAP : (pickedAt?.y ?? 0)}
          w={w}
          h={h}
          one={words.one}
          topSpeed={info?.topSpeed ?? AIRCRAFT_TOP_SPEED}
          placement={below ? "below" : docked ? "docked" : "beside"}
          onHeight={setSummaryHeight}
          position={{ index: order.indexOf(pickedEvent.key), count: order.length }}
          neighbours={{ prev: neighbour(-1), next: neighbour(1) }}
          onStep={(by) => picked && setPicked(stepKey(order, picked, by))}
          onGo={(index) => order[index] && setPicked(order[index])}
          onClose={() => setPicked(null)}
          trailOf={trailOf}
          routeShown={fit?.kind === "route" && fit.key === pickedEvent.key}
          onShowRoute={() => setFit(fit?.kind === "route" && fit.key === pickedEvent.key ? null : { kind: "route", key: pickedEvent.key })}
          trackShown={fit?.kind === "track" && fit.key === pickedEvent.key}
          onShowTrack={() => setFit(fit?.kind === "track" && fit.key === pickedEvent.key ? null : { kind: "track", key: pickedEvent.key })}
        />
      )}
    </div>
  );
}

/** An aircraft's airline and type, when known ("Aegean Airlines · Airbus A320neo"). */
function PlaneLine({ label, type }: { label: string | null; type: string | null }) {
  const airline = airlineFor(label);
  const known = aircraftType(type);
  const text = [airline?.name, known ? `${known.maker} ${known.model}` : type].filter(Boolean).join(" · ");
  return text ? <div>{text}</div> : null;
}
