import { useSyncExternalStore } from "react";

/** At least this wide, the comments panel sits beside the canvas; narrower, it covers it. */
export const WIDE = "(min-width: 768px)";
/** A touch screen is the main input: no hover, a finger rather than a mouse (phones, most tablets). */
export const TOUCH = "(hover: none) and (pointer: coarse)";

/** The person would rather have less motion: things that would move on their own stay still. */
export const STILL = "(prefers-reduced-motion: reduce)";

/** Whether a media query matches, kept up to date as it changes (rotating a phone, resizing a window). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

/** A phone, either way up: narrow, or short on its side. The same as `compact` in styles.css. */
export const PHONE = "(max-width: 639px), (max-height: 500px)";
/**
 * A phone that's used with a finger, either way up: a canvas is for reading and commenting there, not for changing (DECISIONS.md, 192).
 * Not a small window on a computer, or a tablet.
 */
export const READING = "(hover: none) and (pointer: coarse) and (max-width: 639px), (hover: none) and (pointer: coarse) and (max-height: 500px)";
/** Whether this is a phone: the canvas page shows only what's used most, with the rest behind **More** and ⋯. */
export const usePhone = (): boolean => useMediaQuery(PHONE);
