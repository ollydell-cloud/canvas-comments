import { appVersion, useUpdateAvailable } from "./appVersion.js";
import { btn } from "./ui.js";
import { CloseButton } from "./CloseButton.js";

/**
 * "New version ready": shown when the server was updated while the page was open (appVersion).
 * One short line, so it covers little of a phone's screen: **Reload** loads it; its × hides the
 * notice until the next reload. Fixed above the bottom controls, so it moves nothing.
 */
export function UpdateNotice() {
  const available = useUpdateAvailable();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4">
      {available && (
        <div
          className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-card py-1 pr-1 pl-3.5 text-[13px] whitespace-nowrap text-fg shadow-lg"
          data-no-pan
        >
          <svg className="size-4 shrink-0 text-accent" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>
            New version ready<span className="sr-only"> of Canvas Comments</span>
          </span>
          <button className={`${btn} rounded-full px-3 py-1`} onClick={() => location.reload()}>
            Reload
          </button>
          <CloseButton label="Hide until the next reload" tip="Later" onClick={() => appVersion.dismiss()} className="size-7 rounded-full" />
        </div>
      )}
    </div>
  );
}
