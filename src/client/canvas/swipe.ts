import { useRef } from "react";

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
 * Swiping a panel sideways with a finger or pen: left calls `onStep(1)` (the next), right
 * `onStep(-1)` (the previous). the panel's content (its first child) follows the finger while it moves sideways, then slides in
 * from the side it came from, or back when the swipe was too short. Spread the handlers on the
 * panel, and give it `touch-action: pan-y` so the browser still scrolls it up and down but leaves
 * sideways movement to it. A mouse doesn't swipe: it has the panel's buttons. The tap that ends a
 * swipe doesn't click what's under it.
 */
export function useSwipe(onStep: (by: 1 | -1) => void, enabled: boolean) {
  const start = useRef<{ id: number; x: number; y: number; scale: number } | null>(null);
  const swiped = useRef(false);
  const contentOf = (panel: HTMLElement) => panel.firstElementChild as HTMLElement | null;
  const move = (panel: HTMLElement, px: number) => {
    const content = contentOf(panel);
    if (content) content.style.transform = px ? `translateX(${px}px)` : "";
  };
  const settle = (panel: HTMLElement, from: number, opacity = 1) => {
    move(panel, 0);
    if (!still() && from)
      contentOf(panel)?.animate(
        [
          { transform: `translateX(${from}px)`, opacity },
          { transform: "none", opacity: 1 },
        ],
        { duration: 180, easing: "ease-out" },
      );
  };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      swiped.current = false;
      if (!enabled || e.pointerType === "mouse" || !e.isPrimary) return;
      // The panel may be scaled with the canvas: screen pixels to its own.
      const el = e.currentTarget;
      const scale = el.offsetWidth / (el.getBoundingClientRect().width || 1);
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, scale };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x;
      if (Math.abs(dx) > FOLLOW_AFTER && Math.abs(dx) > Math.abs(e.clientY - s.y) && !still()) move(e.currentTarget, dx * FOLLOW * s.scale);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || e.pointerId !== s.id) return;
      start.current = null;
      const dx = e.clientX - s.x;
      const direction = swipeDirection(dx, e.clientY - s.y);
      if (direction === 0) return settle(e.currentTarget, dx * FOLLOW * s.scale);
      swiped.current = true;
      onStep(direction === -1 ? 1 : -1);
      // The next one comes in from the side the finger left.
      settle(e.currentTarget, -direction * SLIDE, 0.3);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      // The browser took the touch to scroll.
      start.current = null;
      move(e.currentTarget, 0);
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
