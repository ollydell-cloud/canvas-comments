import { useSyncExternalStore } from "react";

/**
 * Metric or imperial: how distances (km or miles), altitudes (metres or feet) and the speed
 * column's unit (km/h or mph) show in aircraft and vehicle widgets. Chosen with the switch in a
 * position widget's header (UnitSwitch); one choice for every widget, kept in this browser.
 */
export type UnitSystem = "metric" | "imperial";

const KM_PER_MILE = 1.609344;
const M_PER_FOOT = 0.3048;

/** A distance in km as the widgets show it: "2,510 km" or "1,560 mi", whole numbers. `round` rounds to that many units. */
export function formatDistance(km: number, system: UnitSystem, round = 1): string {
  const n = system === "imperial" ? km / KM_PER_MILE : km;
  return `${(Math.round(n / round) * round).toLocaleString("en")} ${system === "imperial" ? "mi" : "km"}`;
}

/** An altitude in metres as the widgets show it: feet to the nearest 100 ("36,100 ft"), metres to the nearest 10 ("11,000 m"). */
export function formatAltitude(metres: number, system: UnitSystem): string {
  const m = Math.max(0, metres);
  return system === "imperial" ? `${(Math.round(m / M_PER_FOOT / 100) * 100).toLocaleString("en")} ft` : `${(Math.round(m / 10) * 10).toLocaleString("en")} m`;
}

/** A speed in km/h in the system's road unit: km/h, or mph. */
export const speedIn = (kmh: number, system: UnitSystem): number => (system === "imperial" ? kmh / KM_PER_MILE : kmh);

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
      return String(Math.round(kmh / KM_PER_MILE));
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

/**
 * A choice kept in localStorage and shared by every component that reads it (useSyncExternalStore),
 * `fallback` when nothing (or something unknown) is saved.
 */
function savedChoice<T extends string>(key: string, values: readonly T[], fallback: T) {
  const listeners = new Set<() => void>();
  let current: T | null = null;
  const read = (): T => {
    try {
      const saved = localStorage.getItem(key);
      return (values as readonly string[]).includes(saved ?? "") ? (saved as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const set = (value: T) => {
    current = value;
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private browsing: it's kept until the page closes.
    }
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const get = () => (current ??= read());
  return { set, subscribe, get, fallback };
}

const units = savedChoice<UnitSystem>("canvas-comments:units", ["metric", "imperial"], "metric");

/** Metric or imperial, shared by every widget and kept in this browser. Choosing one also sets the speed column to km/h or mph. */
export function useUnitSystem(): [UnitSystem, (system: UnitSystem) => void] {
  const system = useSyncExternalStore(units.subscribe, units.get, () => units.fallback);
  return [system, setUnitSystem];
}

function setUnitSystem(system: UnitSystem) {
  units.set(system);
  setSpeedUnit(system === "imperial" ? "mph" : "kmh");
}

const speedUnit = savedChoice<SpeedUnit>("canvas-comments:speed-unit", SPEED_UNITS, "kmh");

/** The chosen unit, shared by every table and kept in this browser. */
export function useSpeedUnit(): [SpeedUnit, (unit: SpeedUnit) => void] {
  const unit = useSyncExternalStore(speedUnit.subscribe, speedUnit.get, () => speedUnit.fallback);
  return [unit, setSpeedUnit];
}

function setSpeedUnit(unit: SpeedUnit) {
  speedUnit.set(unit);
}
