import { useEffect } from "react";

/**
 * Over a scrolling box on the canvas, where the wheel pans: while the box can still scroll the way
 * the wheel goes, the wheel scrolls it (the canvas doesn't hear it); at either end it pans the canvas
 * again. ⌘ or Ctrl with the wheel still zooms. Off a canvas the browser does this by itself.
 * `shown` is false while a box that comes and goes, such as a menu, isn't there.
 */
export function useWheelScroll(box: React.RefObject<HTMLElement | null>, shown = true) {
  useEffect(() => {
    const el = box.current;
    if (!shown || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      const up = e.deltaY < 0;
      const canScroll = up ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      if (canScroll) e.stopPropagation();
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => el.removeEventListener("wheel", onWheel);
  }, [box, shown]);
}
