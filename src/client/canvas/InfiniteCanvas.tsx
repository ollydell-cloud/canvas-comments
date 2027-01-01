import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Camera, MAX_ZOOM, MIN_ZOOM, type Rect, boundsOf, clampZoom, fitBounds, interpolate, revealBounds, zoomAt } from "./camera.js";
import { type CanvasItem, ItemsLayer, shownBox } from "./items.js";
import { subscribeTheme } from "../theme.js";
import { captureFrame, captureItems, type Pace } from "./thumbnail.js";
import { SettledZoomContext, type World, WorldContext, snapPoint, snapSize } from "./world.js";
import { CANVAS_BACKGROUNDS, type CanvasBackground, type CanvasGrid, type CanvasWallpaperChoice, GRID_SIZE } from "../../shared/protocol.js";
import { useWallpaperDark, wallpaperUrl } from "./wallpaper.js";
import { useDragCursor } from "../dragCursor.js";
import { Tooltip } from "../Tooltip.js";
import {
  type MapColors,
  type MapLayout,
  type MapMarker,
  centredOn,
  contentBounds,
  drawContent,
  layoutFor,
  nextFrame,
  toWorld,
  viewBox,
  viewInWorld,
} from "./minimap.js";

/** The map's size in CSS pixels, and where its shown/hidden choice is kept. */
const MAP_W = 176;
const MAP_H = 112;
const MAP_KEY = "canvas-comments:minimap";

/** The page's colours for the map, from the CSS variables in styles.css. */
function readMapColors(): MapColors {
  const css = getComputedStyle(document.documentElement);
  const get = (name: string) => css.getPropertyValue(name).trim();
  return { card: get("--card"), line: get("--border"), muted: get("--muted"), accent: get("--accent") };
}

/** What "fit" shows on a blank canvas, which has no items: 400 × 300 around the origin (100% on most screens). */
const BLANK_BOUNDS = { x: -200, y: -150, w: 400, h: 300 };
/** The bounds of each item set, worked out once: the sets are fixed arrays. */
const boundsCache = new WeakMap<CanvasItem[], Rect>();
function boundsFor(items: CanvasItem[]): Rect {
  if (items.length === 0) return BLANK_BOUNDS;
  let bounds = boundsCache.get(items);
  if (!bounds) boundsCache.set(items, (bounds = boundsOf(items.map(shownBox))));
  return bounds;
}
const NO_MARKERS: readonly MapMarker[] = [];

/** Grid spacing in world pixels: what items snap to. */
const GRID = GRID_SIZE;
/**
 * The dot grid is drawn once as a tile of this many pixels on its own layer, then
 * moved and scaled with a transform (scale 1–2×), so the GPU composites it instead
 * of the page repainting a background every frame.
 */
const GRID_TILE = 24;
/** After this long without camera movement, re-render content sharply at the new zoom. */
const SETTLE_MS = 150;

/**
 * How full the zoom indicator's background is, from 0 at 100% (or less) to 1 at the maximum
 * zoom. Logarithmic, so each doubling of the zoom fills the same amount.
 */
const backgroundOf = (id: CanvasBackground) => CANVAS_BACKGROUNDS.find((b) => b.id === id) ?? CANVAS_BACKGROUNDS[0];

/**
 * What the grid and captions are drawn to suit: with a picture, the picture (light or dark, as
 * useWallpaperDark() says), over whatever colour is chosen; else the colour.
 */
function surfaceOf(background: CanvasBackground, wallpaper: CanvasWallpaperChoice | null, dark: boolean): (typeof CANVAS_BACKGROUNDS)[number] {
  if (!wallpaper) return backgroundOf(background);
  return dark ? backgroundOf("black") : backgroundOf("white");
}

/**
 * The viewport's colour, and `--on-canvas`: the colour of captions drawn straight on the canvas
 * (an item's label above it), readable on a chosen background. Unset on the default, where they're `--muted`.
 */
function backgroundStyle(
  background: (typeof CANVAS_BACKGROUNDS)[number],
  cursor: string | undefined,
  /** With a picture: the colour it's treated as (surfaceOf()), which captions suit instead, in either theme. */
  picture: (typeof CANVAS_BACKGROUNDS)[number] | null,
): CSSProperties {
  const style: CSSProperties = { cursor };
  if (background.hex !== null) style.backgroundColor = background.hex;
  const under = picture ?? background;
  if (under.hex !== null)
    (style as Record<string, string>)["--on-canvas"] = picture ? (under.dark ? "#e2e5e9" : "#3f4348") : under.dark ? "#c9ccd1" : "#5c6066";
  return style;
}

/**
 * The grid layer's tile: a dot at each corner, or a line along its top and left. Grey from the
 * theme on the default background; on a chosen colour, black or white, faint, to suit it.
 */
function gridStyle(kind: CanvasGrid, background: (typeof CANVAS_BACKGROUNDS)[number]): CSSProperties {
  const ink = background.hex === null ? "var(--muted)" : background.dark ? "#ffffff" : "#000000";
  const dots = background.hex === null ? 45 : background.dark ? 35 : 25;
  const color = `color-mix(in srgb, ${ink} ${kind === "lines" ? Math.round(dots * 0.45) : dots}%, transparent)`;
  const image =
    kind === "lines"
      ? `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`
      : `radial-gradient(circle at 1px 1px, ${color} 0.8px, transparent 0)`;
  return { backgroundImage: image, backgroundSize: `${GRID_TILE}px ${GRID_TILE}px` };
}

const zoomFill = (zoom: number) => Math.min(1, Math.max(0, Math.log(zoom) / Math.log(MAX_ZOOM)));
const ANIMATION_MS = 220;
const BUTTON_ZOOM_STEP = 1.25;
/** Elements that keep their own pointer behaviour instead of panning the canvas. */
const INTERACTIVE = "button, input, textarea, select, a, label, [data-no-pan]";
/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** Width of content shown beside a pin (`anchored`), used to choose its side. */
export const ANCHORED_WIDTH = 340;
/** Gap between a pin and content beside it, and the margins kept when revealing it. */
const ANCHORED_GAP = 12;
const PIN_SIZE = 32;
// Top clears the rolled-up comments panel (Pinned view); bottom the zoom and playback controls; left the tools.
const REVEAL_MARGIN = { top: 64, right: 16, bottom: 72, left: 72 };
/** The left margin: on a phone on its side the tools are in two columns (`short` in styles.css). */
const leftMargin = () => (window.innerHeight <= 500 ? 98 : REVEAL_MARGIN.left);

/**
 * How far to pan so a rectangle (in viewport coordinates) is inside the viewport's margins:
 * 0 when it already is, otherwise just enough. Too big to fit: align its top or left edge.
 */
const sizeOf = (rect: { width: number; height: number }) => ({ w: rect.width, h: rect.height });

function revealShift(left: number, top: number, width: number, height: number, view: { width: number; height: number }) {
  const shift = (start: number, size: number, min: number, max: number) =>
    start < min || size > max - min ? min - start : start + size > max ? max - (start + size) : 0;
  return {
    dx: shift(left, width, leftMargin(), view.width - REVEAL_MARGIN.right),
    dy: shift(top, height, REVEAL_MARGIN.top, view.height - REVEAL_MARGIN.bottom),
  };
}

type Point = { x: number; y: number };
type ViewRect = { left: number; top: number; width: number; height: number };

// Safari reports trackpad pinches as non-standard gesture events.
type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

export interface CanvasHandle {
  /** Moves so the world point is in the centre of the view, at `zoom` if given (else the current zoom). */
  focus(x: number, y: number, zoom?: number | null): void;
  /** Pans just enough to bring a screen rectangle fully into view; doesn't move if it already is. */
  revealRect(rect: DOMRect): void;
  /** What revealRect() was for has closed. `back`: to where the canvas was before, unless it has been moved since. */
  endReveal(back: boolean): void;
  /** Brings a world rectangle fully into view: doesn't move if it already is, pans if it fits, else zooms out to fit it (revealBounds()). */
  reveal(bounds: Rect): void;
  /** A picture of the items, without comments, as a data URL (see thumbnail.ts). Null on a blank canvas, or if it fails. */
  captureItems(pace?: Pace): Promise<string | null>;
  /** A frame, with the elements of what's in it, as a PNG (captureFrame()). */
  captureFrame(frame: Parameters<typeof captureFrame>[1], elements: readonly HTMLElement[]): Promise<Blob>;
  /** The world point in the centre of the view, and the zoom. */
  centre(): { x: number; y: number; zoom: number };
  /** The world point under a client point, and the zoom; null outside the view. */
  pointAt(clientX: number, clientY: number): { x: number; y: number; zoom: number } | null;
}

/** Drawing with the Highlighter, Eraser or Pen tool: a press draws instead of panning. */
export interface DrawHandler {
  /** A press starts a line at a world point; `zoom` is the camera's then, `touch` whether it's a finger's. */
  start(at: Point, zoom: number, touch: boolean): void;
  /** The pointer moved on, to a world point. */
  move(at: Point): void;
  /** The press ended; `cancel` when it was cut short, or a second finger made it a pinch. */
  end(cancel: boolean): void;
  /** A mouse or pen moved over the canvas without a press, to a world point, or left it (null). */
  hover?(at: Point | null, zoom: number): void;
  /** The pointer over the canvas, as CSS `cursor` (the Eraser's circle); a crosshair if none. */
  cursor?: string;
}

/**
 * Choosing several items with Shift (the Select tool): Shift + click on an item adds it to the
 * selection or takes it out; Shift + drag on the canvas draws a rectangle that selects what it touches.
 */
export interface SelectHandler {
  /** Shift + press on an item: its id, from its `data-note`, `data-shape`… attribute. */
  toggle(id: string): void;
  /** Shift + drag ended: the rectangle dragged, in world coordinates. */
  marquee(rect: Rect): void;
}

/** The attributes the items' elements carry their ids in. */
const ITEM_ATTRIBUTES = ["note", "diagram", "widget", "model", "checklist", "stroke", "video", "image", "shape"].map((k) => `data-${k}`);
const ITEM_SELECTOR = ITEM_ATTRIBUTES.map((a) => `[${a}]`).join(", ");
/** What a finger does something else with than pan, in an item: writing, a player, a map that pans, and what opened over an item. */
const OWN_FINGER = "input, textarea, select, iframe, video, [data-pans]";
/** Whether a finger here, on an item or a pin, can pan the canvas (`itemsPan`). */
function pansFrom(target: Element): boolean {
  const el = target.closest(`${ITEM_SELECTOR}, [data-pin], [data-no-pan]`);
  return !!el && el.matches(`${ITEM_SELECTOR}, [data-pin]`) && !target.closest(OWN_FINGER);
}
/** The id of the item an element is in, if any. */
function itemIdOf(target: Element): string | null {
  const el = target.closest(ITEM_SELECTOR);
  if (!el) return null;
  for (const a of ITEM_ATTRIBUTES) {
    const id = el.getAttribute(a);
    if (id) return id;
  }
  return null;
}
/** The item at a client point, looking through the box round several selected items (`Selection.tsx`), which covers them. */
function itemAtPoint(clientX: number, clientY: number): string | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (el.closest("[data-selection]")) continue;
    const id = itemIdOf(el);
    if (id) return id;
  }
  return null;
}

interface Props {
  ref?: Ref<CanvasHandle>;
  /** Drawn in world space above the items, in a layer where `var(--zoom)` holds the current zoom. */
  children?: ReactNode;
  /** A click (not a drag) on the canvas or an item, in world coordinates, with the zoom at the time. */
  onCanvasClick?: (click: Point & { zoom: number }) => void;
  /**
   * Content shown beside the pin at world point `anchor`, in screen space: it follows the pin
   * while panning and zooming but isn't scaled, so text stays sharp. It opens on the pin's
   * right, or its left if there's no room, and the canvas pans just enough to show it.
   */
  anchored?: ReactNode;
  anchor?: Point | null;
  /** The canvas's items (none on a blank canvas): one of the fixed sets in TEMPLATE_ITEMS. Fixed for the component's life. */
  items: CanvasItem[];
  /** False on a read-only canvas: no C key, and the pointer isn't a crosshair. Clicks still reach onCanvasClick. */
  canComment?: boolean;
  /** On a phone, where items can't be changed: a finger that moves on an item or a pin pans the canvas too. A tap is still the item's. */
  itemsPan?: boolean;
  /**
   * The mouse or pen pointer's position in world coordinates, whenever it or the camera moves;
   * null when it leaves the canvas or the page is hidden. Not called for touch.
   */
  onCursor?: (at: Point | null) => void;
  /** Comment pins, for the minimap. */
  markers?: readonly MapMarker[];
  /** Sticky notes: drawn above the items (and in the thumbnail), below `children`. */
  notes?: ReactNode;
  /** The notes as items, for the map, "fit" and the thumbnail. */
  noteItems?: CanvasItem[];
  /** Whether a click adds something (comment or note): a crosshair pointer. Defaults to `canComment`. */
  crosshair?: boolean;
  /**
   * Set while the Highlighter tool is chosen: one pointer drawing on the canvas, over items too,
   * draws a line instead of panning. Two fingers still pinch and pan; the wheel still zooms.
   */
  draw?: DrawHandler | null;
  /** Set while the Select tool is chosen: Shift + click and Shift + drag choose several items (mouse and pen). */
  select?: SelectHandler | null;
  /** The canvas's background colour, picture, grid, and whether dragged items snap to the grid (`World.place`). */
  background?: CanvasBackground;
  wallpaper?: CanvasWallpaperChoice | null;
  grid?: CanvasGrid;
  snap?: boolean;
  /** More buttons at the end of the zoom controls. */
  controls?: ReactNode;
}
const NO_ITEMS: CanvasItem[] = [];

export function InfiniteCanvas({
  ref,
  children,
  onCanvasClick,
  anchored,
  anchor = null,
  items: templateItems,
  canComment = true,
  itemsPan = false,
  onCursor,
  markers = NO_MARKERS,
  notes,
  noteItems = NO_ITEMS,
  crosshair = canComment,
  draw = null,
  select = null,
  background = "default",
  wallpaper = null,
  grid: gridKind = "dots",
  snap = false,
  controls,
}: Props) {
  // The template's items and the notes: everything "fit", the map and the thumbnail show.
  const items = useMemo(() => (noteItems.length ? [...templateItems, ...noteItems] : templateItems), [templateItems, noteItems]);
  const bounds = boundsFor(items);
  const wallpaperDark = useWallpaperDark(wallpaper);
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const zoomLabelRef = useRef<HTMLButtonElement>(null);
  const anchoredRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  /** The world point the anchored layer follows. */
  const anchorPoint = useRef<Point | null>(null);
  const camera = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  /** Viewport position and size, kept by a ResizeObserver so input handlers never force a layout. */
  const viewRect = useRef<ViewRect>({ left: 0, top: 0, width: 0, height: 0 });
  /** Pending requestAnimationFrame for the next render, so input faster than the display is batched. */
  const frame = useRef(0);
  /** The zoom last written to the page, and the zoom the content was last rasterised at. */
  const shownZoom = useRef(NaN);
  const rasterZoom = useRef(NaN);
  const pointers = useRef(new Map<number, Point>());
  const dragCursor = useDragCursor();
  /** The current press, to tell a click from a drag or pinch. */
  const press = useRef<{ start: Point; moved: boolean; multi: boolean; onItem?: boolean } | null>(null);
  const animation = useRef<{ frame: number; target: Camera } | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Where the mouse or pen is over the canvas, in client coordinates; null when it isn't. */
  const pointerAt = useRef<Point | null>(null);
  const onCursorRef = useRef(onCursor);
  useEffect(() => {
    onCursorRef.current = onCursor;
  }, [onCursor]);

  // ---------- Minimap: drawn on a small canvas from render(), so the camera never re-renders React ----------

  const [showMap, setShowMap] = useState(() => {
    const saved = localStorage.getItem(MAP_KEY);
    // Shown by default where there's room for it: not on phones, either way up.
    return saved ? saved === "1" : window.matchMedia("(min-width: 640px) and (min-height: 501px)").matches;
  });
  const mapRef = useRef<HTMLCanvasElement>(null);
  const markersRef = useRef(markers);
  const mapColors = useRef<MapColors | null>(null);
  /** The map's layout as last drawn, to turn a press on it into a world point. */
  const mapLayout = useRef<MapLayout | null>(null);
  /** What the map's canvas was last drawn for: it's drawn again only when one of these changes, not every frame. */
  const mapDrawn = useRef<{
    canvas: HTMLCanvasElement;
    layout: MapLayout;
    markers: readonly MapMarker[];
    colors: MapColors;
    width: number;
    items: CanvasItem[];
  } | null>(null);
  /** The view's rectangle on the map: an element moved with a transform, so panning doesn't repaint the canvas. */
  const mapViewRef = useRef<HTMLDivElement>(null);
  const mapViewSize = useRef({ w: NaN, h: NaN });
  /** While dragging on the map: the layout when the press began (kept still, or it would shift under the pointer), and the map's position. */
  const mapDrag = useRef<{ layout: MapLayout; left: number; top: number } | null>(null);

  const drawMap = useCallback(() => {
    const canvas = mapRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    mapColors.current ??= readMapColors();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== MAP_W * dpr) {
      canvas.width = MAP_W * dpr;
      canvas.height = MAP_H * dpr;
    }
    const { w, h } = sizeOf(viewRect.current);
    const view = viewInWorld(camera.current, w, h);
    const markers = markersRef.current;
    const colors = mapColors.current;
    let layout = mapDrag.current?.layout;
    if (!layout) {
      // The same frame object while it still fits, so the layout, and the content drawn for it, are reused.
      const frame = nextFrame(mapLayout.current?.frame ?? null, contentBounds(bounds, markers), view);
      layout = frame === mapLayout.current?.frame ? mapLayout.current : layoutFor(frame, MAP_W, MAP_H);
    }
    mapLayout.current = layout;
    const drawn = mapDrawn.current;
    // A new canvas element (the map hidden and shown again) or pixel ratio also needs drawing.
    if (
      !drawn ||
      drawn.canvas !== canvas ||
      drawn.width !== canvas.width ||
      drawn.layout !== layout ||
      drawn.markers !== markers ||
      drawn.colors !== colors ||
      drawn.items !== items
    ) {
      drawContent(ctx, MAP_W, MAP_H, dpr, layout, items, markers, colors);
      mapDrawn.current = { canvas, layout, markers, colors, width: canvas.width, items };
    }
    const box = viewBox(layout, view);
    const el = mapViewRef.current;
    if (el) {
      // Size only when it changes (zooming, or a new frame); a pan is just a transform.
      const size = mapViewSize.current;
      // Written as "not close", so the first draw (NaN) sets it too.
      if (!(Math.abs(size.w - box.w) <= 0.05 && Math.abs(size.h - box.h) <= 0.05)) {
        el.style.width = `${box.w}px`;
        el.style.height = `${box.h}px`;
        mapViewSize.current = { w: box.w, h: box.h };
      }
      el.style.transform = `translate(${box.x}px, ${box.y}px)`;
    }
  }, [bounds, items]);

  // New pins, the map being shown (its canvas is new), or the colour scheme changing: draw again.
  useEffect(() => {
    markersRef.current = markers;
    drawMap();
  }, [markers, drawMap]);
  const drawShownMap = useEffectEvent((shown: boolean) => {
    if (shown) drawMap();
  });
  useEffect(() => {
    drawShownMap(showMap);
  }, [showMap]);
  useEffect(
    () =>
      subscribeTheme(() => {
        mapColors.current = readMapColors();
        drawMap();
      }),
    [drawMap],
  );

  const toggleMap = useCallback(() => {
    setShowMap((shown) => {
      localStorage.setItem(MAP_KEY, shown ? "0" : "1");
      return !shown;
    });
  }, []);

  /** Reports the pointer's world position: called when the pointer moves, and when the camera moves under it. */
  const emitCursor = useCallback(() => {
    const send = onCursorRef.current;
    if (!send) return;
    const p = pointerAt.current;
    if (!p) return send(null);
    const r = viewRect.current;
    const c = camera.current;
    send({ x: (p.x - r.left - c.x) / c.zoom, y: (p.y - r.top - c.y) / c.zoom });
  }, []);

  // React state changes only when the zoom crosses a limit or settles, never per frame.
  const [atMin, setAtMin] = useState(false);
  const [atMax, setAtMax] = useState(false);
  const [settledZoom, setSettledZoom] = useState(1); // for sharp 3D rendering

  /** Writes the current camera to the page. Only transforms change while panning. */
  const render = useCallback(() => {
    const next = camera.current;
    const world = worldRef.current;
    const grid = gridRef.current;
    if (!world || !grid) return;

    world.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.zoom})`;

    // Dot grid: screen spacing kept between 24 and 48 px by doubling or halving the
    // world spacing; the rest is a transform of the pre-drawn tile.
    let step = GRID * next.zoom;
    while (step < GRID_TILE) step *= 2;
    while (step >= GRID_TILE * 2) step /= 2;
    const offset = (v: number) => (((v % step) + step) % step) - step;
    grid.style.transform = `translate3d(${offset(next.x)}px, ${offset(next.y)}px, 0) scale(${step / GRID_TILE})`;

    // Content beside a pin: moved to the pin's screen position, never scaled.
    const a = anchorPoint.current;
    const layer = anchoredRef.current;
    if (a && layer) layer.style.transform = `translate3d(${a.x * next.zoom + next.x}px, ${a.y * next.zoom + next.y}px, 0)`;

    // Panning or zooming moves the world under a still pointer (e.g. a trackpad scroll).
    if (pointerAt.current) emitCursor();
    drawMap();

    if (next.zoom === shownZoom.current) return; // a pure pan: nothing else changes
    shownZoom.current = next.zoom;
    // Only the pins read --zoom, so set it on their layer, not on everything in the world.
    overlayRef.current?.style.setProperty("--zoom", String(next.zoom));
    const label = zoomLabelRef.current;
    if (label) {
      label.textContent = `${Math.round(next.zoom * 100)}%`;
      label.setAttribute("aria-label", `Zoom ${Math.round(next.zoom * 100)}%. Reset to 100%`);
      label.style.setProperty("--zoom-fill", `${zoomFill(next.zoom) * 100}%`);
    }
    setAtMin(next.zoom <= MIN_ZOOM);
    setAtMax(next.zoom >= MAX_ZOOM);

    // The world layer (will-change: transform) is rasterised once at its scale, so after
    // the zoom settles, drop and re-create the layer to redraw text sharply at the new zoom.
    // Pans don't change the scale, so they keep the layer and never re-rasterise.
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      const zoom = camera.current.zoom;
      if (zoom === rasterZoom.current) return;
      rasterZoom.current = zoom;
      // Pins and pointers are layers of their own inside the world, drawn at the scale they had
      // when made: drop theirs too (they read --layer-hint), or their text stays blurred after a
      // big zoom, worst with many of them, when Chrome reuses old drawings to save memory.
      const overlay = overlayRef.current;
      world.style.willChange = "auto";
      overlay?.style.setProperty("--layer-hint", "auto");
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          world.style.willChange = "transform";
          overlay?.style.removeProperty("--layer-hint");
        }),
      );
      setSettledZoom(zoom);
    }, SETTLE_MS);
  }, [emitCursor, drawMap]);

  /**
   * Moves the camera. Input can arrive faster than the display refreshes, so the page is
   * updated at most once per frame; `now` renders immediately (from inside an animation frame).
   */
  const apply = useCallback(
    (next: Camera, now = false) => {
      camera.current = next;
      if (now) {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        return render();
      }
      if (!frame.current) {
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          render();
        });
      }
    },
    [render],
  );

  const stopAnimation = useCallback(() => {
    if (animation.current) cancelAnimationFrame(animation.current.frame);
    animation.current = null;
  }, []);

  const animateTo = useCallback(
    (target: Camera) => {
      stopAnimation();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply(target, true);
      const from = camera.current;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / ANIMATION_MS);
        const eased = 1 - (1 - t) ** 3;
        apply(interpolate(from, target, eased), true); // already inside a frame
        if (t < 1) animation.current = { frame: requestAnimationFrame(step), target };
        else animation.current = null;
      };
      animation.current = { frame: requestAnimationFrame(step), target };
    },
    [apply, stopAnimation],
  );

  /** Zooms about the viewport centre. Repeated presses build on the zoom being animated to. */
  const zoomBy = useCallback(
    (factor: number) => {
      const { w, h } = sizeOf(viewRect.current);
      const base = animation.current?.target ?? camera.current;
      animateTo(zoomAt(base, factor, w / 2, h / 2));
    },
    [animateTo],
  );

  const resetZoom = useCallback(() => {
    const { w, h } = sizeOf(viewRect.current);
    const base = camera.current;
    animateTo(zoomAt(base, 1 / base.zoom, w / 2, h / 2));
  }, [animateTo]);

  const fit = useCallback(() => {
    const { w, h } = sizeOf(viewRect.current);
    animateTo(fitBounds(bounds, w, h));
  }, [animateTo, bounds]);

  /** World coordinates for notes being dragged: read from the camera, so they never re-render on a pan. */
  // Read when an item is dropped, so the world object (and every item using it) stays the same when it changes.
  const snapping = useRef(snap);
  useEffect(() => {
    snapping.current = snap;
  }, [snap]);
  const world = useMemo<World>(
    () => ({
      toWorld(clientX, clientY) {
        const r = viewRect.current;
        const c = camera.current;
        return { x: (clientX - r.left - c.x) / c.zoom, y: (clientY - r.top - c.y) / c.zoom };
      },
      zoom: () => camera.current.zoom,
      place: (x, y) => snapPoint(x, y, snapping.current),
      size: (value, min, max) => snapSize(value, min, max, snapping.current),
    }),
    [],
  );

  /** Where revealRect() moved the canvas, and from where. */
  const revealed = useRef<{ from: Camera; to: Camera } | null>(null);
  /** Whether the canvas is there, or on its way. */
  const isAt = useCallback((place: Camera) => {
    const { x, y, zoom } = animation.current?.target ?? camera.current;
    return Math.abs(x - place.x) < 1 && Math.abs(y - place.y) < 1 && Math.abs(zoom - place.zoom) < 0.001;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      focus(x, y, target) {
        const { w, h } = sizeOf(viewRect.current);
        const zoom = clampZoom(target ?? camera.current.zoom);
        animateTo({ zoom, x: w / 2 - x * zoom, y: h / 2 - y * zoom });
      },
      revealRect(rect) {
        const v = viewRect.current;
        const { dx, dy } = revealShift(rect.left - v.left, rect.top - v.top, rect.width, rect.height, v);
        const c = camera.current;
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return;
        const to = { ...c, x: c.x + dx, y: c.y + dy };
        // Moved again, as the box was: still from the first place, if nobody has moved the canvas in between.
        revealed.current = { from: revealed.current && isAt(revealed.current.to) ? revealed.current.from : c, to };
        animateTo(to);
      },
      endReveal(back) {
        const was = revealed.current;
        revealed.current = null;
        if (back && was && isAt(was.to)) animateTo(was.from);
      },
      reveal(bounds) {
        const { w, h } = sizeOf(viewRect.current);
        const to = w && h ? revealBounds(camera.current, bounds, w, h) : null;
        if (to) animateTo(to);
      },
      async captureItems(pace) {
        return itemsRef.current ? captureItems(itemsRef.current, items, pace) : null;
      },
      async captureFrame(frame, elements) {
        if (!itemsRef.current) throw new Error("The canvas isn't ready yet.");
        return captureFrame(itemsRef.current, frame, elements);
      },
      pointAt(clientX, clientY) {
        const v = viewRect.current;
        if (clientX < v.left || clientY < v.top || clientX > v.left + v.width || clientY > v.top + v.height) return null;
        return { ...world.toWorld(clientX, clientY), zoom: camera.current.zoom };
      },
      centre() {
        const c = camera.current;
        const v = viewRect.current;
        return { x: (v.width / 2 - c.x) / c.zoom, y: (v.height / 2 - c.y) / c.zoom, zoom: c.zoom };
      },
    }),
    [animateTo, isAt, items, world],
  );

  // Start with every item in view: once, not each time a note is added or moved (adding one
  // changes the items, so `apply` and the effect below run again).
  const fitted = useRef(false);
  const fitAtStart = useEffectEvent(() => {
    const { w, h } = sizeOf(viewRect.current);
    if (fitted.current || !w || !h) return;
    fitted.current = true;
    apply(fitBounds(bounds, w, h), true);
  });

  // Track the viewport's position and size, and size the grid layer to cover it.
  useLayoutEffect(() => {
    const view = viewportRef.current!;
    const measure = () => {
      const r = view.getBoundingClientRect();
      viewRect.current = { left: r.left, top: r.top, width: r.width, height: r.height };
      const grid = gridRef.current!;
      // Local size: covers the viewport plus one tile of offset at the smallest scale (1×).
      grid.style.width = `${r.width + GRID_TILE * 4}px`;
      grid.style.height = `${r.height + GRID_TILE * 4}px`;
      apply(camera.current); // the view's size changed: the map's rectangle with it
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    window.addEventListener("resize", measure);
    fitAtStart();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      clearTimeout(settleTimer.current);
      cancelAnimationFrame(frame.current);
    };
  }, [apply]);

  // When content opens beside a pin: position it, choose its side, and pan just enough to show
  // it. If the camera is already moving (e.g. to the pin from the list), adjust where it lands.
  // Only when it opens at a new pin (its position is the trigger), not on every re-render of its contents.
  const placeAnchored = useEffectEvent((_x?: number, _y?: number) => {
    anchorPoint.current = anchor ? { x: anchor.x, y: anchor.y } : null;
    const layer = anchoredRef.current;
    if (!anchor || !layer) return;
    const v = viewRect.current;
    const now = camera.current;
    const target = animation.current?.target ?? now;
    const pinX = anchor.x * target.zoom + target.x; // where the pin will be, in the viewport
    const pinY = anchor.y * target.zoom + target.y;
    const fitsRight = pinX + PIN_SIZE + ANCHORED_GAP + ANCHORED_WIDTH <= v.width - REVEAL_MARGIN.right;
    const fitsLeft = pinX - ANCHORED_GAP - ANCHORED_WIDTH >= REVEAL_MARGIN.left;
    layer.dataset.side = !fitsRight && fitsLeft ? "left" : "right";
    render();

    const content = layer.firstElementChild?.getBoundingClientRect();
    if (!content) return;
    // The content's rectangle once the camera arrives: it moves with the pin, unscaled.
    const left = content.left - v.left + pinX - (anchor.x * now.zoom + now.x);
    const top = content.top - v.top + pinY - (anchor.y * now.zoom + now.y);
    const { dx, dy } = revealShift(left, top, content.width, content.height, v);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) animateTo({ ...target, x: target.x + dx, y: target.y + dy });
  });
  const anchorX = anchor?.x;
  const anchorY = anchor?.y;
  useLayoutEffect(() => placeAnchored(anchorX, anchorY), [anchorX, anchorY]);

  // Wheel and Safari gesture listeners must be non-passive to stop the browser scrolling or zooming the page.
  useEffect(() => {
    const view = viewportRef.current!;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stopAnimation();
      const r = viewRect.current;
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? r.height : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const c = camera.current;

      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch (reported with ctrlKey) or ⌘/Ctrl + scroll wheel.
        const factor = Math.exp(-Math.max(-30, Math.min(30, dy)) * 0.01);
        apply(zoomAt(c, factor, e.clientX - r.left, e.clientY - r.top));
      } else if (e.shiftKey && dx === 0) {
        apply({ ...c, x: c.x - dy }); // Shift + mouse wheel scrolls sideways
      } else {
        apply({ ...c, x: c.x - dx, y: c.y - dy });
      }
    };

    let lastScale = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      stopAnimation();
      lastScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      // Touch pinches are handled with pointer events; this is only for trackpads.
      if (pointers.current.size > 0) return;
      const g = e as GestureEvent;
      const r = viewRect.current;
      apply(zoomAt(camera.current, g.scale / lastScale, g.clientX - r.left, g.clientY - r.top));
      lastScale = g.scale;
    };
    const prevent = (e: Event) => e.preventDefault();

    // Over content beside a pin, the wheel scrolls it; only stop ⌘/Ctrl + wheel zooming the page.
    const anchoredLayer = anchoredRef.current!;
    const onAnchoredWheel = (e: WheelEvent) => (e.ctrlKey || e.metaKey) && e.preventDefault();
    anchoredLayer.addEventListener("wheel", onAnchoredWheel, { passive: false });

    view.addEventListener("wheel", onWheel, { passive: false });
    view.addEventListener("gesturestart", onGestureStart);
    view.addEventListener("gesturechange", onGestureChange);
    view.addEventListener("gestureend", prevent);
    return () => {
      anchoredLayer.removeEventListener("wheel", onAnchoredWheel);
      view.removeEventListener("wheel", onWheel);
      view.removeEventListener("gesturestart", onGestureStart);
      view.removeEventListener("gesturechange", onGestureChange);
      view.removeEventListener("gestureend", prevent);
    };
  }, [apply, stopAnimation]);

  /** Adds a comment at the centre of the view: the keyboard way to do what a click does. */
  const commentAtCentre = useCallback(() => {
    const c = camera.current;
    const v = viewRect.current;
    onCanvasClick?.({ x: (v.width / 2 - c.x) / c.zoom, y: (v.height / 2 - c.y) / c.zoom, zoom: c.zoom });
  }, [onCanvasClick]);

  // Keyboard: + / - zoom, 0 resets to 100%, 1 fits everything, C comments. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return; // the page used the key (e.g. a note colour)
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable]")) return;
      if ((e.key === "c" || e.key === "C") && onCanvasClick && canComment) commentAtCentre();
      else if (e.key === "+" || e.key === "=") zoomBy(BUTTON_ZOOM_STEP);
      else if (e.key === "-" || e.key === "_") zoomBy(1 / BUTTON_ZOOM_STEP);
      else if (e.key === "0") resetZoom();
      else if (e.key === "1") fit();
      else if (e.key === "m" || e.key === "M") toggleMap();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomBy, resetZoom, fit, commentAtCentre, onCanvasClick, canComment, toggleMap]);

  // ---------- Pointer: drag to pan (mouse, pen, one finger), two-finger pinch to zoom ----------

  /** The pointer drawing a line with the Highlighter tool, if any. */
  const drawing = useRef<number | null>(null);

  /** A Shift + drag drawing a selection rectangle: its pointer and where it started, in client coordinates. */
  const marquee = useRef<{ pointerId: number; start: Point; now: Point; frame: string | null } | null>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);
  /** Shows the rectangle between the press and the pointer, in the viewport's coordinates; hides it with null. */
  const showMarquee = (m: { start: Point; now: Point } | null) => {
    const el = marqueeRef.current;
    if (!el) return;
    el.hidden = !m;
    if (!m) return;
    const r = viewRect.current;
    el.style.left = `${Math.min(m.start.x, m.now.x) - r.left}px`;
    el.style.top = `${Math.min(m.start.y, m.now.y) - r.top}px`;
    el.style.width = `${Math.abs(m.now.x - m.start.x)}px`;
    el.style.height = `${Math.abs(m.now.y - m.start.y)}px`;
  };

  /** Shift with the Select tool: a press on an item adds or removes it; elsewhere it starts a selection rectangle. True if it did either. */
  const pressToSelect = (e: React.PointerEvent<HTMLDivElement>): boolean => {
    if (!select || draw || !e.shiftKey || e.button !== 0 || e.pointerType === "touch" || pointers.current.size > 0 || marquee.current) return false;
    const target = e.target as Element;
    const id = target.closest("[data-selection]") ? itemAtPoint(e.clientX, e.clientY) : itemIdOf(target);
    if (!id && target.closest(INTERACTIVE)) return false;
    e.stopPropagation();
    e.preventDefault();
    // A frame is something to draw the rectangle in, round what it holds: only a click selects it.
    const frame = id && !target.closest("[data-selection]") && target.closest("[data-frame]") ? id : null;
    if (id && !frame) {
      select.toggle(id);
      return true;
    }
    stopAnimation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = { x: e.clientX, y: e.clientY };
    marquee.current = { pointerId: e.pointerId, start: at, now: at, frame };
    return true;
  };

  // Before the items see it (they'd select or drag): with the Highlighter tool, a press draws.
  const onPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pressToSelect(e)) return;
    if (drawing.current !== null) {
      // A second finger: a pinch, not a line. The first pointer is already in `pointers`, so this one makes a pinch.
      if (e.pointerType === "touch" && draw) {
        drawing.current = null;
        draw.end(true);
      }
      return;
    }
    if (!draw || e.button !== 0 || pointers.current.size > 0) return;
    e.stopPropagation();
    e.preventDefault();
    stopAnimation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = e.pointerId;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Moved already: lifting it isn't a click.
    press.current = { start: { x: e.clientX, y: e.clientY }, moved: true, multi: false };
    draw.start(world.toWorld(e.clientX, e.clientY), camera.current.zoom, e.pointerType === "touch");
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    const onItem = itemsPan && e.pointerType === "touch" && pansFrom(e.target as Element);
    if (e.button === 0 && !onItem && (e.target as Element).closest(INTERACTIVE)) return;
    if (e.button === 1) e.preventDefault(); // no middle-click autoscroll
    stopAnimation();
    // On an item it's the item's until the finger moves, so that a tap is too, or until there's a second finger.
    if (!onItem) e.currentTarget.setPointerCapture(e.pointerId);
    else if (pointers.current.size > 0) for (const id of [...pointers.current.keys(), e.pointerId]) e.currentTarget.setPointerCapture(id);
    if (pointers.current.size === 0) press.current = { start: { x: e.clientX, y: e.clientY }, moved: false, multi: false, onItem };
    else if (press.current) press.current.multi = true;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") {
      pointerAt.current = { x: e.clientX, y: e.clientY };
      emitCursor();
    }
    const m = marquee.current;
    if (m?.pointerId === e.pointerId) {
      m.now = { x: e.clientX, y: e.clientY };
      showMarquee(Math.hypot(m.now.x - m.start.x, m.now.y - m.start.y) > CLICK_SLOP ? m : null);
      return;
    }
    if (drawing.current === e.pointerId) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Every position since the last event, for a smooth line however fast it's drawn.
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e.nativeEvent]) draw?.move(world.toWorld(ev.clientX, ev.clientY));
      return;
    }
    const map = pointers.current;
    if (draw?.hover && map.size === 0 && e.pointerType !== "touch") draw.hover(world.toWorld(e.clientX, e.clientY), camera.current.zoom);
    const prev = map.get(e.pointerId);
    if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    const c = camera.current;
    const p = press.current;
    if (p && !p.moved && Math.hypot(now.x - p.start.x, now.y - p.start.y) > CLICK_SLOP) {
      p.moved = true;
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
      // Set on the page directly: drag state stays out of React.
      dragCursor("grabbing");
    }

    if (map.size === 1) {
      map.set(e.pointerId, now);
      apply({ ...c, x: c.x + now.x - prev.x, y: c.y + now.y - prev.y });
      return;
    }

    // Pinch: use the first two pointers. Zoom by the change in their distance
    // about their old midpoint, then pan by how far the midpoint moved.
    const [a, b] = [...map.keys()];
    if (e.pointerId !== a && e.pointerId !== b) return void map.set(e.pointerId, now);
    const before = [map.get(a!)!, map.get(b!)!] as const;
    map.set(e.pointerId, now);
    const after = [map.get(a!)!, map.get(b!)!] as const;

    const mid = (p: readonly [Point, Point]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
    const dist = (p: readonly [Point, Point]) => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    const r = viewRect.current;
    const m0 = mid(before);
    const m1 = mid(after);
    const d0 = dist(before);
    if (d0 < 1) return;

    const zoomed = zoomAt(c, dist(after) / d0, m0.x - r.left, m0.y - r.top);
    apply({ ...zoomed, x: zoomed.x + m1.x - m0.x, y: zoomed.y + m1.y - m0.y });
  };

  const onPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") draw?.hover?.(null, camera.current.zoom);
    if (e.pointerType === "touch" || !pointerAt.current) return;
    pointerAt.current = null;
    emitCursor();
  };

  // A hidden page (another tab, a minimised window) has no pointer on the canvas.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden" || !pointerAt.current) return;
      pointerAt.current = null;
      emitCursor();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [emitCursor]);

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    // Also when it's an item's tap, which can open a new comment's box too.
    tapped.current = e.pointerType === "touch" && e.type === "pointerup" ? { focused: document.activeElement } : null;
    const m = marquee.current;
    if (m?.pointerId === e.pointerId) {
      marquee.current = null;
      showMarquee(null);
      // A Shift + click on empty canvas, or a cancelled drag, selects nothing new; one on a frame selects the frame.
      const clicked = Math.hypot(e.clientX - m.start.x, e.clientY - m.start.y) <= CLICK_SLOP;
      if (e.type === "pointerup" && clicked && m.frame) select?.toggle(m.frame);
      if (e.type !== "pointerup" || clicked) return;
      const a = world.toWorld(m.start.x, m.start.y);
      const b = world.toWorld(e.clientX, e.clientY);
      select?.marquee({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
      return;
    }
    if (drawing.current === e.pointerId) {
      drawing.current = null;
      pointers.current.delete(e.pointerId);
      press.current = null;
      draw?.end(e.type !== "pointerup");
      return;
    }
    if (!pointers.current.delete(e.pointerId) || pointers.current.size > 0) return;
    dragCursor(null);
    const p = press.current;
    press.current = null;
    if (!p || p.moved || p.multi || p.onItem || e.type !== "pointerup" || e.button !== 0) return;
    const r = viewRect.current;
    const c = camera.current;
    onCanvasClick?.({ x: (e.clientX - r.left - c.x) / c.zoom, y: (e.clientY - r.top - c.y) / c.zoom, zoom: c.zoom });
  };

  /** A tap on the canvas, or an item on it, that hasn't ended yet, with what had the focus before it did anything. */
  const tapped = useRef<{ focused: Element | null } | null>(null);
  /** After a tap, browsers also send a mouse press there. If the tap opened a box to write in, it would take the focus back, or press a button of the box that's under the finger by now. */
  const onTouchEnd = (e: React.TouchEvent) => {
    const now = document.activeElement;
    if (tapped.current && now !== tapped.current.focused && now instanceof HTMLTextAreaElement && e.cancelable) e.preventDefault();
    tapped.current = null;
  };

  // ---------- Minimap input: press to go there (animated), drag to pan ----------

  /** The world point under a press on the map, centred on screen. */
  const centreOnMapPoint = (e: React.PointerEvent<HTMLCanvasElement>, animate: boolean) => {
    const drag = mapDrag.current;
    if (!drag) return;
    const world = toWorld(drag.layout, e.clientX - drag.left, e.clientY - drag.top);
    const { w, h } = sizeOf(viewRect.current);
    const next = centredOn(camera.current, world.x, world.y, w, h);
    if (animate) animateTo(next);
    else apply(next);
  };

  const onMapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !mapLayout.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    stopAnimation();
    // Measured once per press, not on every move.
    const r = e.currentTarget.getBoundingClientRect();
    mapDrag.current = { layout: mapLayout.current, left: r.left, top: r.top };
    centreOnMapPoint(e, true);
  };

  const onMapPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!mapDrag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (e.buttons) dragCursor("grabbing");
    stopAnimation();
    centreOnMapPoint(e, false);
  };

  const onMapPointerEnd = () => {
    dragCursor(null);
    if (!mapDrag.current) return;
    mapDrag.current = null;
    drawMap(); // let the frame fit the view again
  };

  const control = "grid h-8 place-items-center px-2.5 hover:bg-bg disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default";

  return (
    <div className="relative size-full overflow-hidden" onScroll={(e) => e.currentTarget.scrollTo(0, 0)}>
      <div
        ref={viewportRef}
        className={`absolute inset-0 touch-none overflow-hidden bg-bg select-none ${(onCanvasClick && crosshair) || draw ? "cursor-crosshair" : "cursor-grab"}`}
        style={backgroundStyle(backgroundOf(background), draw?.cursor, wallpaper ? surfaceOf(background, wallpaper, wallpaperDark) : null)}
        data-background={background}
        data-wallpaper={wallpaper ?? undefined}
        data-drawing={draw ? "" : undefined}
        onPointerDownCapture={onPointerDownCapture}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onTouchEnd={onTouchEnd}
        onPointerLeave={onPointerLeave}
        // The camera does all movement; undo any scrolling the browser does on its own (e.g. to show a focused field).
        onScroll={(e) => e.currentTarget.scrollTo(0, 0)}
        // A labelled region, not role="application", so screen readers can still read the pins and items in it.
        role="region"
        aria-label="Canvas"
        aria-describedby={helpId}
      >
        <p id={helpId} className="sr-only">
          Comment pins and items are listed in order. To add a comment, press C, or choose Comment in the canvas tools with Enter: it goes in the centre of the
          view. N, or Sticky note in the tools, adds a sticky note the same way. Plus and minus zoom, 0 goes to 100%, 1 fits everything, question mark lists
          every shortcut. Drag or scroll to move.
        </p>
        {wallpaper && (
          // The picture stays put while the canvas pans and zooms, like a desktop's, so it's never redrawn while moving.
          <div
            key={wallpaper}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${wallpaperUrl(wallpaper)})` }}
          />
        )}
        <div
          ref={gridRef}
          aria-hidden="true"
          hidden={gridKind === "none"}
          className="pointer-events-none absolute top-0 left-0 origin-top-left will-change-transform"
          style={gridStyle(gridKind, surfaceOf(background, wallpaper, wallpaperDark))}
        />
        <div ref={marqueeRef} hidden aria-hidden="true" className="pointer-events-none absolute z-10 rounded-sm border border-accent bg-accent/10" />
        <WorldContext value={world}>
          <div ref={worldRef} className="absolute top-0 left-0 origin-top-left will-change-transform">
            {/* isolate: notes' and diagrams' z-index (their layer order) stays below the pins. */}
            <div ref={itemsRef} className="absolute top-0 left-0 isolate">
              {templateItems.length > 0 && <ItemsLayer items={templateItems} zoom={settledZoom} />}
              <SettledZoomContext value={settledZoom}>{notes}</SettledZoomContext>
            </div>
            <div ref={overlayRef} className="absolute top-0 left-0">
              <SettledZoomContext value={settledZoom}>{children}</SettledZoomContext>
            </div>
          </div>
        </WorldContext>
      </div>

      {/* Outside the viewport, so pointer and wheel events on it don't pan or zoom the canvas. */}
      <div ref={anchoredRef} className="group/anchored pointer-events-none absolute top-0 left-0 size-0 will-change-transform" hidden={!anchor}>
        {anchor && anchored}
      </div>

      {showMap && (
        // On all but tall windows, beside undo and redo, which reach down to it at the left.
        <div className="absolute bottom-[58px] left-4 overflow-hidden rounded-lg border border-line bg-card shadow-sm beside-tools:left-[4.5rem]">
          {/* The rectangle is positioned relative to the canvas: both start at the inner top left. */}
          <canvas
            ref={mapRef}
            role="img"
            aria-label="Map of the canvas: the items, comment pins and the part on screen. Click or drag to move the view."
            className="block cursor-pointer touch-none"
            style={{ width: MAP_W, height: MAP_H }}
            onPointerDown={onMapPointerDown}
            onPointerMove={onMapPointerMove}
            onPointerUp={onMapPointerEnd}
            onPointerCancel={onMapPointerEnd}
          />
          {/* The part of the canvas on screen. Placed by drawMap(); clicks go through to the map. */}
          <div
            ref={mapViewRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 rounded-[2px] border-[1.5px] border-accent bg-accent/12 will-change-transform"
          />
        </div>
      )}

      <div
        role="group"
        aria-label="Canvas controls"
        className="absolute bottom-4 left-4 flex items-center overflow-hidden rounded-lg border border-line bg-card text-sm shadow-sm"
      >
        {/* Not on phones, which zoom with two fingers. */}
        <div className="flex items-center compact:hidden">
          <Tooltip label="Zoom out" keys={["−"]}>
            <button className={control} onClick={() => zoomBy(1 / BUTTON_ZOOM_STEP)} disabled={atMin} aria-label="Zoom out">
              −
            </button>
          </Tooltip>
          {/* Text and label are written by render(), so zooming doesn't re-render React. */}
          <Tooltip label="Reset to 100%" keys={["0"]}>
            <button
              ref={zoomLabelRef}
              className={`${control} w-16 tabular-nums bg-[linear-gradient(to_right,color-mix(in_srgb,var(--accent)_22%,transparent)_var(--zoom-fill,0%),transparent_0)]`}
              onClick={resetZoom}
            />
          </Tooltip>
          <Tooltip label="Zoom in" keys={["+"]}>
            <button className={control} onClick={() => zoomBy(BUTTON_ZOOM_STEP)} disabled={atMax} aria-label="Zoom in">
              +
            </button>
          </Tooltip>
          <span className="h-5 w-px bg-line" />
        </div>
        <Tooltip label="Zoom to fit" keys={["1"]} detail="Show everything on the canvas">
          <button className={control} onClick={fit} aria-label="Zoom to fit">
            Fit
          </button>
        </Tooltip>
        <span className="h-5 w-px bg-line" />
        <Tooltip label={showMap ? "Hide the map" : "Show the map"} keys={["M"]}>
          <button className={`${control} aria-pressed:text-accent`} onClick={toggleMap} aria-pressed={showMap} aria-label="Map">
            Map
          </button>
        </Tooltip>
        {controls}
      </div>
    </div>
  );
}
