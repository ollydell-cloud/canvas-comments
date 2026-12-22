// The weather layers' controls, key and data, shared by an aircraft feed's map (MapWeather.tsx) and
// its 3D view (Flights3D.tsx). What's drawn, and how, is in weatherLayer.ts. See DECISIONS.md, 113 and 114.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_LEVEL, WEATHER_LEVELS, type WeatherGrid, type WeatherSet, levelOf, reachKm } from "../../shared/weather.js";
import { clock } from "../time.js";
import { Tooltip } from "../Tooltip.js";
import { useWheelScroll } from "./wheelScroll.js";
import { LAYERS, type LayerArea, type LayerId, layerGradient, layerInfo, layerKey } from "./weatherLayer.js";

/** The layer shown, if any, and the flight level for those at one (hPa): kept by the widget's frame, so the map and 3D view share it. */
export interface LayersChoice {
  layer: LayerId | null;
  hPa: number;
  /** The 3D view shows a layer with heights at every one at once, not only at `hPa` (a map is flat, so it always shows one). */
  allHeights: boolean;
}

export const NO_LAYER: LayersChoice = { layer: null, hPa: DEFAULT_LEVEL, allHeights: true };

/** The level the 3D view draws a choice at, hPa, or null for every height at once. */
export const levelIn3D = (choice: LayersChoice): number | null => (choice.layer && layerInfo(choice.layer).byLevel && choice.allHeights ? null : choice.hPa);

/** The flight level menu's value for every height. */
const ALL_HEIGHTS = "all";

/** The weather is asked for again this often while shown: the server keeps it for the model hour. */
const REFRESH_MS = 20 * 60_000;

/**
 * One set of weather over `area` from GET /api/weather (which asks Open-Meteo, or makes it up for the
 * simulated aircraft), while both are given: asked again every REFRESH_MS, keeping what was shown if
 * a refresh fails. The grid reaches reachKm() from the centre, rounded, so the map and the 3D view of
 * the same area ask for the same grid, which the server keeps once for both.
 */
export function useWeather(feedId: string, set: WeatherSet | null, area: LayerArea | null): { grid: WeatherGrid | null; failed: boolean } {
  const query =
    set && area
      ? new URLSearchParams({ set, lat: area.lat.toFixed(2), lon: area.lon.toFixed(2), reach: String(reachKm(area.radiusKm)), feed: feedId }).toString()
      : null;
  const [known, setKnown] = useState<{ query: string; grid: WeatherGrid | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!query) return;
    let stop = false;
    const controller = new AbortController();
    const ask = async () => {
      let grid: WeatherGrid | null = null;
      try {
        const res = await fetch(`/api/weather?${query}`, { signal: controller.signal });
        grid = res.ok ? ((await res.json()) as WeatherGrid) : null;
      } catch {
        grid = null;
      }
      if (stop) return;
      setKnown((was) => (grid ? { query, grid, failed: false } : { query, grid: was?.query === query ? was.grid : null, failed: true }));
    };
    void ask();
    const timer = setInterval(() => void ask(), REFRESH_MS);
    return () => {
      stop = true;
      controller.abort();
      clearInterval(timer);
    };
  }, [query]);
  return known && known.query === query ? { grid: known.grid, failed: known.failed } : { grid: null, failed: false };
}

/** The menu's gap above its button (mb-2) and the least it keeps from the top of what's around it, px; and the shortest it gets. */
const MENU_GAP = 8;
const MENU_MARGIN = 8;
const MENU_MIN_HEIGHT = 96;

/** What's round `el` that cuts off what overflows it, such as the widget's body: a menu can't be seen past these. */
function clippers(el: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let up = el.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowY !== "visible") found.push(up);
  return found;
}

/** How tall a menu opening upwards from `el` can be, in its own pixels (a canvas may have zoomed it), before the window or one of `within` would hide its top. */
function roomAbove(el: HTMLElement, within: readonly HTMLElement[]): number {
  const box = el.getBoundingClientRect();
  const top = Math.max(0, ...within.map((c) => c.getBoundingClientRect().top));
  const zoom = box.height / el.offsetHeight || 1;
  return Math.max(MENU_MIN_HEIGHT, (box.top - top) / zoom - MENU_GAP - MENU_MARGIN);
}

const BUTTON =
  "flex h-7 min-w-7 cursor-pointer items-center justify-center gap-1 px-1.5 text-xs text-muted hover:bg-accent/10 hover:text-fg disabled:cursor-default";

/**
 * **Layers**, beside the view's zoom buttons: a stack of layers, and the name of the one shown. It
 * opens a menu, upwards, of **None** and the weather layers, one shown at a time; and while one at a
 * flight level is shown, a menu of the levels beside it, with **All heights** first in the
 * 3D view (`in3D`). Opening the menu focuses the layer shown;
 * the arrow keys move through it, and it scrolls where there's no room for all of it (roomAbove());
 * Escape or a press outside closes it.
 */
export function LayersControl({ choice, onChange, in3D = false }: { choice: LayersChoice; onChange: (choice: LayersChoice) => void; in3D?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const shown = choice.layer && layerInfo(choice.layer);

  useWheelScroll(menu, open);
  // Before it's seen: as tall as there's room for, with the layer shown in view.
  useLayoutEffect(() => {
    const el = menu.current;
    const from = root.current;
    if (!open || !el || !from) return;
    const within = clippers(from);
    const fit = () => {
      el.style.maxHeight = `${roomAbove(from, within)}px`;
      const item = el.querySelector<HTMLButtonElement>("[role=menuitemradio][aria-checked=true]");
      if (item) el.scrollTop = item.offsetTop - (el.clientHeight - item.offsetHeight) / 2;
    };
    fit();
    // Again when the widget or the window changes size, as when a phone is turned.
    const sizes = new ResizeObserver(fit);
    for (const c of within) sizes.observe(c);
    return () => sizes.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>("[role=menuitemradio][aria-checked=true]")?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const pick = (layer: LayerId | null) => {
    onChange({ ...choice, layer });
    close();
  };
  const item = "flex w-full cursor-pointer items-start gap-2 px-3 py-1.5 text-left hover:bg-fg/5 focus:bg-fg/5 focus:outline-none";

  return (
    <div ref={root} className="relative" data-no-pan>
      <div className="flex divide-x divide-line overflow-hidden rounded-md border border-line bg-card shadow-sm">
        <Tooltip label="Layers" detail="Show winds, turbulence, temperature, clouds, precipitation or pressure">
          <button
            ref={trigger}
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            aria-label={shown ? `Layers: ${shown.name}` : "Layers"}
            className={`${BUTTON} ${shown ? "bg-accent/10 text-fg" : ""}`}
            onClick={() => setOpen(!open)}
          >
            <svg className="size-3.5" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 8l8-4 8 4-8 4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M4 12l8 4 8-4M4 16l8 4 8-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {shown && <span>{shown.name}</span>}
          </button>
        </Tooltip>
        {shown?.byLevel && (
          <select
            aria-label="Flight level"
            value={(in3D ? levelIn3D(choice) : choice.hPa) ?? ALL_HEIGHTS}
            onChange={(e) => {
              const { value } = e.target;
              if (value === ALL_HEIGHTS) onChange({ ...choice, allHeights: true });
              // Only the 3D view can show every height: a level chosen on the map leaves that choice be.
              else onChange({ ...choice, hPa: Number(value), allHeights: in3D ? false : choice.allHeights });
            }}
            className="h-7 cursor-pointer bg-card px-1 text-xs text-fg outline-none"
          >
            {in3D && <option value={ALL_HEIGHTS}>All heights</option>}
            {[...WEATHER_LEVELS].reverse().map((l) => (
              <option key={l.hPa} value={l.hPa}>
                FL{l.flightLevel}
              </option>
            ))}
          </select>
        )}
      </div>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label="Layers"
          className="absolute bottom-full left-0 z-20 mb-2 w-64 touch-pan-y overflow-y-auto overscroll-contain rounded-md border border-line bg-card py-1 text-[13px] shadow-lg"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]")];
              const i = items.indexOf(document.activeElement as HTMLButtonElement);
              items.at((i + (e.key === "ArrowDown" ? 1 : -1)) % items.length)?.focus();
            }
          }}
        >
          <button type="button" role="menuitemradio" aria-checked={choice.layer === null} className={item} onClick={() => pick(null)}>
            <Check on={choice.layer === null} />
            <span>None</span>
          </button>
          {LAYERS.map((l) => (
            <button key={l.id} type="button" role="menuitemradio" aria-checked={choice.layer === l.id} className={item} onClick={() => pick(l.id)}>
              <Check on={choice.layer === l.id} />
              <span>
                <span className="block">{l.name}</span>
                <span className="block text-xs text-muted">{l.about}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The menu's mark for the layer shown, with room kept for it beside the others. */
const Check = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 12 12" className={`mt-0.5 size-3 shrink-0 ${on ? "text-accent" : "invisible"}`} aria-hidden="true">
    <path d="M2.5 6.5 5 9l4.5-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The layer's key: its name and height and the model's hour, its colours with what they stand for, a
 * line about it, and the credit Open-Meteo's licence (CC BY 4.0) asks for. Says so while the weather
 * loads, or when it can't be had, in the same space, so nothing jumps. At the 3D view's top left; on
 * the map, under its caption (`className`).
 */
export function LayerKey({
  layer,
  grid,
  failed,
  hPa,
  dark,
  className = "absolute top-2 left-2 z-10",
}: {
  layer: LayerId;
  grid: WeatherGrid | null;
  failed: boolean;
  /** The level, or null for every height at once. */
  hPa: number | null;
  dark: boolean;
  className?: string;
}) {
  const info = layerInfo(layer);
  const at = hPa === null ? `, FL${WEATHER_LEVELS[0]!.flightLevel}–FL${WEATHER_LEVELS.at(-1)!.flightLevel}` : ` at FL${levelOf(hPa)?.flightLevel}`;
  const { ticks, note } = layerKey(layer, hPa);
  return (
    <div
      className={`pointer-events-auto w-56 rounded-md border border-line bg-card/90 px-2 py-1.5 text-xs shadow-sm ${className}`}
      data-no-pan
      aria-live="polite"
    >
      <div className="font-medium">
        {info.byLevel ? info.name + at : info.name}
        {grid && !grid.simulated && <span className="font-normal text-muted"> · {clock(grid.time, { zone: true })}</span>}
      </div>
      {grid ? (
        <>
          <div className="mt-1 h-2 rounded-sm" style={{ background: layerGradient(layer, dark) }} aria-hidden="true" />
          <div className="relative mt-0.5 h-4 text-muted tabular-nums">
            {ticks.map((t) => (
              <span
                key={t.at}
                className="absolute whitespace-nowrap"
                style={t.at === 0 ? { left: 0 } : t.at === 1 ? { right: 0 } : { left: `${t.at * 100}%`, transform: "translateX(-50%)" }}
              >
                {t.label}
              </span>
            ))}
          </div>
          {note && <div className="mt-0.5 text-[10px] whitespace-nowrap text-muted">{note}</div>}
          <div className="text-[10px] whitespace-nowrap text-muted">
            {grid.simulated ? (
              "Simulated weather"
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
        <div className="mt-1 flex h-[2.6rem] items-center text-muted">{failed ? "Not available just now." : "Loading…"}</div>
      )}
    </div>
  );
}
