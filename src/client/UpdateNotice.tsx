import { appVersion, useUpdateAvailable } from "./appVersion.js";
import { btn, btnSecondary } from "./ui.js";

/**
 * "A new version is available": shown when the server was updated while the page was open
 * (appVersion). **Reload** loads it; **Later** hides the notice until the next reload. Fixed
 * above the bottom controls, so it covers nothing and moves nothing.
 */
export function UpdateNotice() {
  const available = useUpdateAvailable();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4">
      {available && (
        <div
          className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border border-line bg-card px-4 py-2.5 text-[13px] text-fg shadow-xl"
          data-no-pan
        >
          <span>A new version of Canvas Comments is available.</span>
          <span className="flex gap-2">
            <button className={btn} onClick={() => location.reload()}>
              Reload
            </button>
            <button className={btnSecondary} onClick={() => appVersion.dismiss()}>
              Later
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
