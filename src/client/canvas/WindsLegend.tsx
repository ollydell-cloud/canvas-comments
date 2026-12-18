import { WIND_LEVELS, type WindGrid } from "../../shared/winds.js";
import { clock } from "../time.js";
import { WIND_RAMP, WIND_TOP_KMH } from "./flightScene.js";

/**
 * The 3D view's winds key, at its top left while winds are shown: the level and the model's hour,
 * the colours' speeds, and the credit Open-Meteo's licence (CC BY 4.0) asks for. Says so while the
 * winds load, or when they can't be had. Kept the same size throughout, so the view doesn't jump.
 */
export function WindsLegend({ grid, failed, level, dark }: { grid: WindGrid | null; failed: boolean; level: number; dark: boolean }) {
  const fl = WIND_LEVELS.find((l) => l.hPa === level)?.flightLevel;
  const ramp = WIND_RAMP[dark ? "dark" : "light"];
  return (
    <div
      className="pointer-events-auto absolute top-2 left-2 z-10 w-52 rounded-md border border-line bg-card/90 px-2 py-1.5 text-xs shadow-sm"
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
        // The same height as the key, so it doesn't jump when the winds arrive.
        <div className="mt-1 flex h-[2.6rem] items-center text-muted">{failed ? "Winds aren't available just now." : "Loading winds…"}</div>
      )}
    </div>
  );
}
