import { type ReactNode, type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { type Camera, MAX_ZOOM, MIN_ZOOM, boundsOf, clampZoom, fitBounds, interpolate, zoomAt } from "./camera.js";
import { ITEMS, ItemsLayer } from "./items.js";

const BOUNDS = boundsOf(ITEMS);
/** Grid spacing in world pixels. */
const GRID = 24;
/** After this long without camera movement, re-render content sharply at the new zoom. */
const SETTLE_MS = 150;
const ANIMATION_MS = 220;
const BUTTON_ZOOM_STEP = 1.25;
/** Elements that keep their own pointer behaviour instead of panning the canvas. */
const INTERACTIVE = "button, input, textarea, select, a, label, [data-no-pan]";
/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;

type Point = { x: number; y: number };

// Safari reports trackpad pinches as non-standard gesture events.
type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

export interface CanvasHandle {
  /** Moves so the world point is in the centre of the view, at `zoom` if given (else the current zoom). */
  focus(x: number, y: number, zoom?: number | null): void;
  /** Pans so a screen rectangle sits in the centre of the canvas area. */
  centerRect(rect: DOMRect): void;
}

interface Props {
  ref?: Ref<CanvasHandle>;
  /** Drawn in world space above the items. `var(--zoom)` holds the current zoom. */
  children?: ReactNode;
  /** A click (not a drag) on the canvas or an item, in world coordinates, with the zoom at the time. */
  onCanvasClick?: (click: Point & { zoom: number }) => void;
}

export function InfiniteCanvas({ ref, children, onCanvasClick }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const camera = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const pointers = useRef(new Map<number, Point>());
  /** The current press, to tell a click from a drag or pinch. */
  const press = useRef<{ start: Point; moved: boolean; multi: boolean } | null>(null);
  const animation = useRef<{ frame: number; target: Camera } | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [zoom, setZoom] = useState(1); // live value, for the indicator
  const [settledZoom, setSettledZoom] = useState(1); // for sharp 3D rendering
  const [dragging, setDragging] = useState(false);

  /** Moves the camera. Writes styles directly so panning never re-renders React. */
  const apply = useCallback((next: Camera) => {
    camera.current = next;
    const world = worldRef.current;
    const view = viewportRef.current;
    if (!world || !view) return;

    world.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.zoom})`;
    world.style.setProperty("--zoom", String(next.zoom));
    // Promote the layer only while moving: a promoted layer is rasterised once,
    // so text would stay blurry after zooming in.
    world.style.willChange = "transform";

    // Keep the dot grid between 12 and 96 screen pixels apart at every zoom.
    let step = GRID * next.zoom;
    while (step < 12) step *= 4;
    while (step > 96) step /= 4;
    view.style.backgroundSize = `${step}px ${step}px`;
    view.style.backgroundPosition = `${next.x}px ${next.y}px`;

    setZoom(next.zoom);
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      world.style.willChange = "auto";
      setSettledZoom(next.zoom);
    }, SETTLE_MS);
  }, []);

  const stopAnimation = useCallback(() => {
    if (animation.current) cancelAnimationFrame(animation.current.frame);
    animation.current = null;
  }, []);

  const animateTo = useCallback(
    (target: Camera) => {
      stopAnimation();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply(target);
      const from = camera.current;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / ANIMATION_MS);
        const eased = 1 - (1 - t) ** 3;
        apply(interpolate(from, target, eased));
        if (t < 1) animation.current = { frame: requestAnimationFrame(step), target };
        else animation.current = null;
      };
      animation.current = { frame: requestAnimationFrame(step), target };
    },
    [apply, stopAnimation],
  );

  const viewportSize = () => {
    const r = viewportRef.current!.getBoundingClientRect();
    return { w: r.width, h: r.height };
  };

  /** Zooms about the viewport centre. Repeated presses build on the zoom being animated to. */
  const zoomBy = useCallback(
    (factor: number) => {
      const { w, h } = viewportSize();
      const base = animation.current?.target ?? camera.current;
      animateTo(zoomAt(base, factor, w / 2, h / 2));
    },
    [animateTo],
  );

  const resetZoom = useCallback(() => {
    const { w, h } = viewportSize();
    const base = camera.current;
    animateTo(zoomAt(base, 1 / base.zoom, w / 2, h / 2));
  }, [animateTo]);

  const fit = useCallback(() => {
    const { w, h } = viewportSize();
    animateTo(fitBounds(BOUNDS, w, h));
  }, [animateTo]);

  useImperativeHandle(
    ref,
    () => ({
      focus(x, y, target) {
        const { w, h } = viewportSize();
        const zoom = clampZoom(target ?? camera.current.zoom);
        animateTo({ zoom, x: w / 2 - x * zoom, y: h / 2 - y * zoom });
      },
      centerRect(rect) {
        const v = viewportRef.current!.getBoundingClientRect();
        const dx = v.left + v.width / 2 - (rect.left + rect.width / 2);
        const dy = v.top + v.height / 2 - (rect.top + rect.height / 2);
        const c = camera.current;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) animateTo({ ...c, x: c.x + dx, y: c.y + dy });
      },
    }),
    [animateTo],
  );

  // Start with every item in view.
  useLayoutEffect(() => {
    const { w, h } = viewportSize();
    if (w && h) apply(fitBounds(BOUNDS, w, h));
    return () => clearTimeout(settleTimer.current);
  }, [apply]);

  // Wheel and Safari gesture listeners must be non-passive to stop the browser scrolling or zooming the page.
  useEffect(() => {
    const view = viewportRef.current!;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stopAnimation();
      const r = view.getBoundingClientRect();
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
      const r = view.getBoundingClientRect();
      apply(zoomAt(camera.current, g.scale / lastScale, g.clientX - r.left, g.clientY - r.top));
      lastScale = g.scale;
    };
    const prevent = (e: Event) => e.preventDefault();

    view.addEventListener("wheel", onWheel, { passive: false });
    view.addEventListener("gesturestart", onGestureStart);
    view.addEventListener("gesturechange", onGestureChange);
    view.addEventListener("gestureend", prevent);
    return () => {
      view.removeEventListener("wheel", onWheel);
      view.removeEventListener("gesturestart", onGestureStart);
      view.removeEventListener("gesturechange", onGestureChange);
      view.removeEventListener("gestureend", prevent);
    };
  }, [apply, stopAnimation]);

  // Keyboard: + / - zoom, 0 resets to 100%, 1 fits everything. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "+" || e.key === "=") zoomBy(BUTTON_ZOOM_STEP);
      else if (e.key === "-" || e.key === "_") zoomBy(1 / BUTTON_ZOOM_STEP);
      else if (e.key === "0") resetZoom();
      else if (e.key === "1") fit();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomBy, resetZoom, fit]);

  // ---------- Pointer: drag to pan (mouse, pen, one finger), two-finger pinch to zoom ----------

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    if (e.button === 0 && (e.target as Element).closest(INTERACTIVE)) return;
    if (e.button === 1) e.preventDefault(); // no middle-click autoscroll
    stopAnimation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size === 0) press.current = { start: { x: e.clientX, y: e.clientY }, moved: false, multi: false };
    else if (press.current) press.current.multi = true;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = pointers.current;
    const prev = map.get(e.pointerId);
    if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    const c = camera.current;
    const p = press.current;
    if (p && !p.moved && Math.hypot(now.x - p.start.x, now.y - p.start.y) > CLICK_SLOP) {
      p.moved = true;
      setDragging(true);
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
    const r = viewportRef.current!.getBoundingClientRect();
    const m0 = mid(before);
    const m1 = mid(after);
    const d0 = dist(before);
    if (d0 < 1) return;

    const zoomed = zoomAt(c, dist(after) / d0, m0.x - r.left, m0.y - r.top);
    apply({ ...zoomed, x: zoomed.x + m1.x - m0.x, y: zoomed.y + m1.y - m0.y });
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size > 0) return;
    setDragging(false);
    const p = press.current;
    press.current = null;
    if (!p || p.moved || p.multi || e.type !== "pointerup" || e.button !== 0) return;
    const r = viewportRef.current!.getBoundingClientRect();
    const c = camera.current;
    onCanvasClick?.({ x: (e.clientX - r.left - c.x) / c.zoom, y: (e.clientY - r.top - c.y) / c.zoom, zoom: c.zoom });
  };

  const control = "grid h-8 place-items-center px-2.5 hover:bg-bg disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default";

  return (
    <div className="relative size-full overflow-hidden" onScroll={(e) => e.currentTarget.scrollTo(0, 0)}>
      <div
        ref={viewportRef}
        className={`absolute inset-0 touch-none overflow-hidden bg-bg select-none bg-[radial-gradient(circle_at_1px_1px,color-mix(in_srgb,var(--muted)_45%,transparent)_1px,transparent_0)] ${dragging ? "cursor-grabbing" : onCanvasClick ? "cursor-crosshair" : "cursor-grab"}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        // The camera does all movement; undo any scrolling the browser does on its own (e.g. to show a focused field).
        onScroll={(e) => e.currentTarget.scrollTo(0, 0)}
        aria-label="Canvas"
        role="application"
      >
        <div ref={worldRef} className="absolute top-0 left-0 origin-top-left">
          <ItemsLayer zoom={settledZoom} />
          {children}
        </div>
      </div>

      <div className="absolute bottom-4 left-4 flex items-center overflow-hidden rounded-lg border border-line bg-card text-sm shadow-sm">
        <button className={control} onClick={() => zoomBy(1 / BUTTON_ZOOM_STEP)} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out (−)">
          −
        </button>
        <button
          className={`${control} w-16 tabular-nums`}
          onClick={resetZoom}
          aria-label={`Zoom ${Math.round(zoom * 100)}%. Reset to 100%`}
          title="Reset to 100% (0)"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button className={control} onClick={() => zoomBy(BUTTON_ZOOM_STEP)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (+)">
          +
        </button>
        <span className="h-5 w-px bg-line" />
        <button className={control} onClick={fit} title="Zoom to fit (1)">
          Fit
        </button>
      </div>
    </div>
  );
}
