import { useEffect, useEffectEvent, useRef } from "react";
import { flushSync } from "react-dom";

/** How far the content must move before it follows the pointer, in screen px, so a tap doesn't wobble it. */
const FOLLOW_AFTER = 8;
/** How much of the panel's width a slow drag must cover to go to the next. */
export const COMMIT_SHARE = 0.25;
/** A flick this fast, px per ms, goes to the next however short it was… */
export const FLICK_SPEED = 0.4;
/** …once it has moved this far, px. */
export const FLICK_MIN = 16;
/** How far a trackpad's sideways scroll must go, in px, to go to the next when it ends. */
export const WHEEL_MIN = 60;
/** How long the wheel is quiet, in ms, before a trackpad gesture (and its momentum) has ended. */
const WHEEL_END_MS = 160;
/** How long the content takes to slide the rest of the way, or back, in ms. */
const SLIDE_MS = 220;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/**
 * Where a drag that ended `dx` px from where it began (in the panel's own pixels), moving at `vx`
 * px per ms, takes a slider `width` px wide: 1 the next (dragged left), −1 the previous (dragged
 * right), 0 back where it was. Far enough (a quarter of the width), or a quick flick.
 */
export function slideOutcome(dx: number, vx: number, width: number): -1 | 0 | 1 {
  const far = Math.abs(dx) >= width * COMMIT_SHARE;
  const flick = Math.abs(dx) >= FLICK_MIN && Math.abs(vx) >= FLICK_SPEED && Math.sign(vx) === Math.sign(dx);
  if (!far && !flick) return 0;
  return dx < 0 ? 1 : -1;
}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A panel whose content is a row of slides: the previous, the one shown, and the next, each a
 * panel's width (`gap` included) apart. Dragging it sideways moves the row with the pointer, one to
 * one, so the next slides in beside it; let go far enough (or flick it) and it slides the rest of
 * the way and calls `onStep(1)` (the next, dragged left) or `onStep(-1)`; otherwise it slides back.
 * With a finger or pen; with the mouse (left button); or with a trackpad's two-finger sideways
 * scroll, one step a gesture, momentum included. `go(by)` slides the same way, for buttons and keys.
 *
 * Put `panel` and `handlers` on the panel, which needs `touch-action: pan-y` so the browser still
 * scrolls it up and down, and `track` on the row. The click that ends a drag doesn't click what's
 * under it. A sideways scroll over the panel doesn't move the canvas behind it, or go back in the
 * browser's history. With reduced motion it doesn't follow or slide: it steps.
 */
export function useSlider(onStep: (by: 1 | -1) => void, enabled: boolean, gap: number) {
  const panel = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; scale: number; following: boolean; lastX: number; lastT: number; vx: number } | null>(null);
  const dragged = useRef(false);
  // A slide under way: finished at once if another starts.
  const sliding = useRef<{ finish: () => void } | null>(null);

  // One slide: the row's width plus the gap.
  const span = () => (track.current?.offsetWidth ?? 0) + gap;
  const place = (px: number, animate = false) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${SLIDE_MS}ms ${EASE}` : "";
    el.style.transform = px ? `translateX(${px}px)` : "";
  };
  const finishSlide = () => sliding.current?.finish();

  /** Slides from where the row is to the next (1), the previous (−1) or back (0). */
  const settle = (by: -1 | 0 | 1) => {
    finishSlide();
    const el = track.current;
    if (!el) return;
    if (still() || !el.style.transform) {
      if (by) onStep(by);
      return place(0);
    }
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      clearTimeout(timer);
      el.removeEventListener("transitionend", finish);
      sliding.current = null;
      // The neighbour becomes the one shown, in the place it has slid to: no flash between them.
      if (by) flushSync(() => onStep(by));
      place(0);
    };
    sliding.current = { finish };
    el.addEventListener("transitionend", finish);
    timer = setTimeout(finish, SLIDE_MS + 80);
    place(-by * span(), true);
  };

  /** Slides to the next or previous, as a swipe would: for buttons and keys. */
  const go = (by: 1 | -1) => {
    finishSlide();
    if (still()) return onStep(by);
    // From a little way along, so it slides.
    place(-by * 1);
    track.current?.getBoundingClientRect();
    settle(by);
  };

  // A trackpad's sideways scroll: native and not passive, to stop the canvas (and the page) taking it.
  const wheelPlace = useEffectEvent((px: number) => place(still() ? 0 : px));
  const wheelSettle = useEffectEvent((by: -1 | 0 | 1) => settle(by));
  const wheelFinish = useEffectEvent(finishSlide);
  useEffect(() => {
    const el = panel.current;
    if (!el || !enabled) return;
    let total = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(timer);
      // Quiet: the gesture (and its momentum) is over; the next one can step again.
      timer = setTimeout(() => {
        if (!done) wheelSettle(Math.abs(total) >= WHEEL_MIN ? (total > 0 ? 1 : -1) : 0);
        total = 0;
        done = false;
      }, WHEEL_END_MS);
      if (done) return;
      if (!total) wheelFinish();
      total += e.deltaX * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      const width = (el.offsetWidth || 1) * 0.5;
      // Half way across: it goes, and the rest of this gesture's momentum is ignored.
      if (Math.abs(total) >= width) {
        done = true;
        wheelSettle(total > 0 ? 1 : -1);
      } else wheelPlace(-total);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("wheel", onWheel);
    };
  }, [enabled]);

  const reset = (e: React.PointerEvent<HTMLElement>) => {
    drag.current = null;
    e.currentTarget.style.userSelect = "";
  };
  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      dragged.current = false;
      if (!enabled || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [data-no-slide]")) return;
      finishSlide();
      // The panel may be scaled with the canvas: screen pixels to its own.
      const el = e.currentTarget;
      const scale = el.offsetWidth / (el.getBoundingClientRect().width || 1);
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, scale, following: false, lastX: e.clientX, lastT: e.timeStamp, vx: 0 };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      if (!d.following) {
        if (Math.abs(dx) <= FOLLOW_AFTER && Math.abs(e.clientY - d.y) <= FOLLOW_AFTER) return;
        // Up or down first: a scroll, not a drag.
        if (Math.abs(dx) <= Math.abs(e.clientY - d.y)) return reset(e);
        d.following = true;
        window.getSelection()?.removeAllRanges();
        e.currentTarget.style.userSelect = "none";
        // Its release reaches the panel wherever the pointer is.
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
      const dt = e.timeStamp - d.lastT;
      if (dt > 0) d.vx = 0.7 * ((e.clientX - d.lastX) / dt) + 0.3 * d.vx;
      d.lastX = e.clientX;
      d.lastT = e.timeStamp;
      if (!still()) place(dx * d.scale);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      reset(e);
      if (!d.following) return;
      dragged.current = true;
      // Stopped before letting go: no flick.
      const vx = e.timeStamp - d.lastT > 80 ? 0 : d.vx * d.scale;
      settle(slideOutcome((e.clientX - d.x) * d.scale, vx, span()));
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      // The browser took the touch to scroll.
      const following = drag.current?.following;
      reset(e);
      if (following) settle(0);
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!dragged.current) return;
      dragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  return { panel, track, handlers, go };
}
