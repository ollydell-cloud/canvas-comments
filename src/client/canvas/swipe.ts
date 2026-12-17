import { useEffect, useEffectEvent, useRef } from "react";

/** How far a finger must move sideways, in screen pixels, for a swipe. */
export const SWIPE_MIN = 48;
/** How much more sideways than up or down it must move: less, and it's a scroll. */
const SIDEWAYS = 1.5;
/** How far it must move before the content follows it, so a tap doesn't wobble it. */
const FOLLOW_AFTER = 8;
/** How much of the finger's movement the content follows while dragged. */
const FOLLOW = 0.6;
/** How far the next content slides in from, in px. */
const SLIDE = 40;
/** How far a trackpad's sideways scroll must go, in px, for a swipe. */
export const WHEEL_MIN = 80;
/** How long the wheel is quiet, in ms, before a trackpad gesture (and its momentum) has ended. */
const WHEEL_END_MS = 250;

/**
 * What a finger that moved `dx`, `dy` screen pixels means: −1 swiped left (show the next), 1
 * swiped right (show the previous), 0 neither (too short, or mostly up or down: a scroll).
 */
export function swipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * SIDEWAYS) return 0;
  return dx < 0 ? -1 : 1;
}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Swiping a panel sideways: left calls `onStep(1)` (the next), right `onStep(-1)` (the previous).
 * With a finger or pen; by dragging it with the mouse; or with a trackpad's two-finger sideways
 * scroll, one step a gesture, momentum included. The panel's content (its first child) follows
 * while it moves sideways, then slides in from the side it came from, or back when the swipe was
 * too short. Put `ref` on the panel and spread `handlers` on it, and give it `touch-action: pan-y`
 * so the browser still scrolls it up and down but leaves sideways movement to it. The click that
 * ends a swipe doesn't click what's under it. A sideways scroll over the panel doesn't move the
 * canvas behind it, or go back in the browser's history.
 */
export function useSwipe(onStep: (by: 1 | -1) => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: number; x: number; y: number; scale: number; following: boolean } | null>(null);
  const swiped = useRef(false);
  const move = (px: number) => {
    const content = ref.current?.firstElementChild as HTMLElement | null | undefined;
    if (content) content.style.transform = px ? `translateX(${px}px)` : "";
  };
  const settle = (from: number, opacity = 1) => {
    move(0);
    const content = ref.current?.firstElementChild;
    if (!still() && from && content)
      content.animate(
        [
          { transform: `translateX(${from}px)`, opacity },
          { transform: "none", opacity: 1 },
        ],
        { duration: 180, easing: "ease-out" },
      );
  };
  // Steps, and the next comes in from the side it's in: the right for the next.
  const step = (by: 1 | -1) => {
    onStep(by);
    settle(by * SLIDE, 0.3);
  };

  // A trackpad's sideways scroll: native and not passive, to stop the canvas (and the page) taking it.
  const wheelStep = useEffectEvent((by: 1 | -1) => step(by));
  const wheelMove = useEffectEvent((px: number) => move(px));
  const wheelSettle = useEffectEvent((from: number) => settle(from));
  useEffect(() => {
    const panel = ref.current;
    if (!panel || !enabled) return;
    let total = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!done && total) wheelSettle(still() ? 0 : -total * FOLLOW);
        total = 0;
        done = false;
      }, WHEEL_END_MS);
      if (done) return;
      total += e.deltaX * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      if (Math.abs(total) >= WHEEL_MIN) {
        done = true;
        wheelStep(total > 0 ? 1 : -1);
      } else if (!still()) wheelMove(-total * FOLLOW);
    };
    panel.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(timer);
      panel.removeEventListener("wheel", onWheel);
    };
  }, [enabled]);

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      swiped.current = false;
      if (!enabled || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      // The panel may be scaled with the canvas: screen pixels to its own.
      const el = e.currentTarget;
      const scale = el.offsetWidth / (el.getBoundingClientRect().width || 1);
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, scale, following: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x;
      if (!s.following && Math.abs(dx) > FOLLOW_AFTER && Math.abs(dx) > Math.abs(e.clientY - s.y)) {
        s.following = true;
        if (e.pointerType === "mouse") {
          // A drag, not a text selection; and its release reaches the panel wherever it is.
          window.getSelection()?.removeAllRanges();
          e.currentTarget.style.userSelect = "none";
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }
      if (s.following) {
        if (e.pointerType === "mouse") e.preventDefault();
        if (!still()) move(dx * FOLLOW * s.scale);
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || e.pointerId !== s.id) return;
      start.current = null;
      e.currentTarget.style.userSelect = "";
      const dx = e.clientX - s.x;
      const direction = swipeDirection(dx, e.clientY - s.y);
      if (direction === 0) return settle(dx * FOLLOW * s.scale);
      swiped.current = true;
      step(direction === -1 ? 1 : -1);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      // The browser took the touch to scroll.
      start.current = null;
      e.currentTarget.style.userSelect = "";
      move(0);
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  return { ref, handlers };
}
