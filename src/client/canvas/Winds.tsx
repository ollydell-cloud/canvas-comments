// The winds layer's controls, key and data, shared by an aircraft feed's map (MapWinds.tsx) and its
// 3D view (Flights3D.tsx). What's drawn, and how, is in windLayer.ts. See DECISIONS.md, 113.
import { useEffect, useState } from "react";
import { DEFAULT_WIND_LEVEL, WIND_LEVELS, type WindGrid, windReachKm } from "../../shared/winds.js";
import { clock } from "../time.js";
import { Tooltip } from "../Tooltip.js";
import { WIND_RAMP, WIND_TOP_KMH, type WindArea } from "./windLayer.js";

/** Whether winds are shown, and at which level (hPa): kept by the widget's frame, so the map and 3D view share it. */
export interface WindsChoice {
  on: boolean;
  hPa: number;
}

export const NO_WINDS: WindsChoice = { on: false, hPa: DEFAULT_WIND_LEVEL };

/** The winds are asked for again this often while shown: the server keeps them for the model hour. */
const WINDS_REFRESH_MS = 20 * 60_000;

/**
 * The winds over `area` from GET /api/winds (which asks Open-Meteo, or makes them up for the
 * simulated aircraft), while it's given: asked again every WINDS_REFRESH_MS, keeping what was shown
 * if a refresh fails. The grid reaches windReachKm() from the centre, rounded, so the map and the 3D
 * view of the same area ask for the same grid, which the server keeps once for both.
 */
export function useWinds(feedId: string, area: WindArea | null): { grid: WindGrid | null; failed: boolean } {
  const query = area
    ? new URLSearchParams({ lat: area.lat.toFixed(2), lon: area.lon.toFixed(2), reach: String(windReachKm(area.radiusKm)), feed: feedId }).toString()
    : null;
  const [known, setKnown] = useState<{ query: string; grid: WindGrid | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!query) return;
    let stop = false;
    const controller = new AbortController();
    const ask = async () => {
      let grid: WindGrid | null = null;
      try {
        const res = await fetch(`/api/winds?${query}`, { signal: controller.signal });
        grid = res.ok ? ((await res.json()) as WindGrid) : null;
      } catch {
        grid = null;
      }
      if (stop) return;
      setKnown((was) => (grid ? { query, grid, failed: false } : { query, grid: was?.query === query ? was.grid : null, failed: true }));
    };
    void ask();
    const timer = setInterval(() => void ask(), WINDS_REFRESH_MS);
    return () => {
      stop = true;
      controller.abort();
      clearInterval(timer);
    };
  }, [query]);
  return known && known.query === query ? { grid: known.grid, failed: known.failed } : { grid: null, failed: false };
}

/** **Winds** and, while they're on, the level: a group of buttons like the views' zoom buttons, beside them. */
export function WindsControls({ choice, onChange }: { choice: WindsChoice; onChange: (choice: WindsChoice) => void }) {
  const button =
    "flex h-7 min-w-7 cursor-pointer items-center justify-center gap-1 px-1.5 text-xs text-muted hover:bg-accent/10 hover:text-fg disabled:cursor-default";
  return (
    <div role="group" aria-label="Winds" className="flex divide-x divide-line overflow-hidden rounded-md border border-line bg-card shadow-sm">
      <Tooltip label={choice.on ? "Hide winds" : "Show winds"} detail="The wind at a flight level, from a weather model, updated hourly">
        <button
          type="button"
          aria-pressed={choice.on}
          className={`${button} ${choice.on ? "bg-accent/10 text-fg" : ""}`}
          onClick={() => onChange({ ...choice, on: !choice.on })}
        >
          <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
            <path d="M1.5 4.5h6a1.5 1.5 0 1 0-1.5-1.5M1.5 7.5h8a1.5 1.5 0 1 1-1.5 1.5" />
          </svg>
          Winds
        </button>
      </Tooltip>
      {choice.on && (
        <select
          aria-label="Winds' flight level"
          value={choice.hPa}
          onChange={(e) => onChange({ ...choice, hPa: Number(e.target.value) })}
          className="h-7 cursor-pointer bg-card px-1 text-xs text-fg outline-none"
        >
          {[...WIND_LEVELS].reverse().map((l) => (
            <option key={l.hPa} value={l.hPa}>
              FL{l.flightLevel}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/**
 * The winds key: the level and the model's hour, the colours' speeds, and the credit Open-Meteo's
 * licence (CC BY 4.0) asks for. Says so while the winds load, or when they can't be had, in the same
 * space, so nothing jumps. At the 3D view's top left; on the map, under its caption (`className`).
 */
export function WindsLegend({
  grid,
  failed,
  level,
  dark,
  className = "absolute top-2 left-2 z-10",
}: {
  grid: WindGrid | null;
  failed: boolean;
  level: number;
  dark: boolean;
  className?: string;
}) {
  const fl = WIND_LEVELS.find((l) => l.hPa === level)?.flightLevel;
  const ramp = WIND_RAMP[dark ? "dark" : "light"];
  return (
    <div
      className={`pointer-events-auto w-52 rounded-md border border-line bg-card/90 px-2 py-1.5 text-xs shadow-sm ${className}`}
      data-no-pan
      aria-live="polite"
    >
      <div className="font-medium">
        Winds at FL{fl}
        {grid && !grid.simulated && <span className="font-normal text-muted"> · {clock(grid.time, { zone: true })}</span>}
      </div>
      {grid ? (
        <>
          <div className="mt-1 h-2 rounded-sm" style={{ background: `linear-gradient(to right, ${ramp.join(", ")})` }} aria-hidden="true" />
          <div className="mt-0.5 flex justify-between text-muted tabular-nums">
            <span>0</span>
            <span>{WIND_TOP_KMH / 2}</span>
            <span>{WIND_TOP_KMH}+ km/h</span>
          </div>
          <div className="mt-0.5 text-[10px] whitespace-nowrap text-muted">
            {grid.simulated ? (
              "Simulated winds"
            ) : (
              <>
                Weather data by{" "}
                <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="hover:text-fg hover:underline">
                  Open-Meteo.com
                </a>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="mt-1 flex h-[2.6rem] items-center text-muted">{failed ? "Winds aren't available just now." : "Loading winds…"}</div>
      )}
    </div>
  );
}
