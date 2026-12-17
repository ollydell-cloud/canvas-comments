const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

export function timeAgo(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** "1 h 20 min", "45 min": a duration in minutes, to the nearest 5 past the first hour. */
export function duration(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const rounded = Math.round(minutes / 5) * 5;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/**
 * Clock times as the app shows them: always on the 24-hour clock ("14:05", never "2:05 PM"), whatever
 * the browser's language prefers, with the time zone named ("14:05 GMT") wherever a time stands alone.
 * Times are in the viewer's own time zone unless a `timeZone` is given (a transit route's, say).
 * Formatters are cached by zone: making one is slow, and lists format many times a frame.
 */

type Style = "clock" | "seconds" | "full";

const OPTIONS: Record<Style, Intl.DateTimeFormatOptions> = {
  clock: { hour: "2-digit", minute: "2-digit" },
  seconds: { hour: "2-digit", minute: "2-digit", second: "2-digit" },
  full: { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" },
};

const formats = new Map<string, Intl.DateTimeFormat>();

function format(style: Style, timeZone: string | undefined, zoneName: boolean): Intl.DateTimeFormat {
  const key = `${style} ${timeZone ?? ""} ${zoneName}`;
  let f = formats.get(key);
  if (!f) {
    // hourCycle "h23" rather than hour12: false, which some browsers turn into "24:05" after midnight.
    f = new Intl.DateTimeFormat(undefined, { ...OPTIONS[style], hourCycle: "h23", timeZone, ...(zoneName ? { timeZoneName: "short" } : {}) });
    formats.set(key, f);
  }
  return f;
}

type At = number | string | Date;
const date = (at: At) => (at instanceof Date ? at : new Date(at));

/** "14:05", or "14:05 GMT" with `zone`. */
export const clock = (at: At, { zone = false, timeZone }: { zone?: boolean; timeZone?: string } = {}) => format("clock", timeZone, zone).format(date(at));

/** "14:05:09", or "14:05:09 GMT" with `zone`. */
export const clockSeconds = (at: At, { zone = false, timeZone }: { zone?: boolean; timeZone?: string } = {}) =>
  format("seconds", timeZone, zone).format(date(at));

/** "17 Dec 2026, 14:05:09 GMT": a full timestamp, for tooltips and history. */
export const dateTime = (at: At, timeZone?: string) => format("full", timeZone, true).format(date(at));

/** The short name of a time zone at a moment: "GMT", "CET", "EST", or "GMT+5:30" where there's no common one. */
export function zoneName(timeZone?: string, at: At = Date.now()): string {
  return (
    format("clock", timeZone, true)
      .formatToParts(date(at))
      .find((p) => p.type === "timeZoneName")?.value ?? ""
  );
}
