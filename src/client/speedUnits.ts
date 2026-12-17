import { useSyncExternalStore } from "react";

/** The units a table's Speed column can show, in the order its header steps through them. */
export const SPEED_UNITS = ["kmh", "mph", "kn", "mach"] as const;
export type SpeedUnit = (typeof SPEED_UNITS)[number];

/** Each unit's short name, the column's header. */
export const UNIT_LABELS: Record<SpeedUnit, string> = { kmh: "km/h", mph: "mph", kn: "kn", mach: "Mach" };
/** Each unit's name in words, for screen readers and tooltips. */
export const UNIT_NAMES: Record<SpeedUnit, string> = {
  kmh: "kilometres per hour",
  mph: "miles per hour",
  kn: "knots",
  mach: "Mach number",
};

/**
 * The speed of sound at an altitude in metres, km/h, in the International Standard Atmosphere: the
 * air cools 6.5 °C a kilometre up to 11 km, then stays at −56.5 °C. Unknown altitude: sea level.
 */
export function speedOfSound(altitude: number | null): number {
  const h = Math.max(0, altitude ?? 0);
  const kelvin = h < 11_000 ? 288.15 - 0.0065 * h : 216.65;
  return Math.sqrt(1.4 * 287.05 * kelvin) * 3.6;
}

/**
 * A speed in km/h in a unit, as the table shows it: whole numbers, Mach to two places. Mach is the
 * ground speed over the speed of sound at the altitude, so an approximation: wind changes it.
 */
export function formatSpeed(kmh: number, unit: SpeedUnit, altitude: number | null = null): string {
  switch (unit) {
    case "kmh":
      return String(Math.round(kmh));
    case "mph":
      return String(Math.round(kmh / 1.609344));
    case "kn":
      return String(Math.round(kmh / 1.852));
    case "mach":
      return (kmh / speedOfSound(altitude)).toFixed(2);
  }
}

/** The units a table offers: Mach only for aircraft. */
export function unitsFor(aircraft: boolean): readonly SpeedUnit[] {
  return aircraft ? SPEED_UNITS : SPEED_UNITS.filter((u) => u !== "mach");
}

/** The unit shown, from the one chosen: a table without Mach shows km/h instead. */
export function shownUnit(chosen: SpeedUnit, aircraft: boolean): SpeedUnit {
  return unitsFor(aircraft).includes(chosen) ? chosen : "kmh";
}

/** The unit after `unit` in the table's list, back to the first after the last. */
export function nextUnit(unit: SpeedUnit, aircraft: boolean): SpeedUnit {
  const units = unitsFor(aircraft);
  return units[(units.indexOf(unit) + 1) % units.length] ?? "kmh";
}

const KEY = "canvas-comments:speed-unit";
const listeners = new Set<() => void>();

function read(): SpeedUnit {
  try {
    const saved = localStorage.getItem(KEY);
    return (SPEED_UNITS as readonly string[]).includes(saved ?? "") ? (saved as SpeedUnit) : "kmh";
  } catch {
    return "kmh";
  }
}

let current: SpeedUnit | null = null;

/** The chosen unit, shared by every table and kept in this browser. */
export function useSpeedUnit(): [SpeedUnit, (unit: SpeedUnit) => void] {
  const unit = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (current ??= read()),
    () => "kmh" as SpeedUnit,
  );
  return [unit, setSpeedUnit];
}

function setSpeedUnit(unit: SpeedUnit) {
  current = unit;
  try {
    localStorage.setItem(KEY, unit);
  } catch {
    // Private browsing: it's kept until the page closes.
  }
  for (const listener of listeners) listener();
}
