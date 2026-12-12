import { useEffect, useState } from "react";
import { SHOW_DISCONNECTED_AFTER_MS, sinceLabel } from "./connection.js";
import { btn, btnSecondary } from "./ui.js";
import type { Realtime } from "./useRealtime.js";

/** How long "You're back online" stays. */
const BACK_FOR_MS = 4_000;

type Props = Pick<Realtime, "status" | "disconnectedAt" | "resynced" | "needsReload" | "reconnect">;

/**
 * Says when the page has lost its connection, and when it has caught up again. Short drops (a
 * deploy's restart) pass unnoticed; longer ones say since when, and whether the browser is
 * offline or the server can't be reached. Reloading is offered only when the page can't get
 * back in sync by itself. Fixed below the top bar, so it covers little and moves nothing.
 */
export function ConnectionBanner({ status, disconnectedAt, resynced, needsReload, reconnect }: Props) {
  // Which disconnection and which catch-up have been shown long enough; changed only from timers.
  const [shownSince, setShownSince] = useState<number | null>(null);
  const [backHidden, setBackHidden] = useState<number | null>(null);

  useEffect(() => {
    if (disconnectedAt === null) return;
    const timer = setTimeout(() => setShownSince(disconnectedAt), Math.max(0, disconnectedAt + SHOW_DISCONNECTED_AFTER_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [disconnectedAt]);

  const backAt = resynced?.at ?? null;
  useEffect(() => {
    if (backAt === null) return;
    const timer = setTimeout(() => setBackHidden(backAt), BACK_FOR_MS);
    return () => clearTimeout(timer);
  }, [backAt]);

  const lost = disconnectedAt !== null && shownSince === disconnectedAt;
  // "Back online" only after a disconnection long enough to have been shown: a quick blip needs no news.
  const back = !lost && resynced !== null && resynced.lostFor >= SHOW_DISCONNECTED_AFTER_MS && backHidden !== resynced.at;

  let content = null;
  if (needsReload) {
    content = (
      <>
        <span>This page can't get back in sync with the server. Reload it to carry on; anything you haven't sent will be lost.</span>
        <button className={btn} onClick={() => location.reload()}>
          Reload
        </button>
      </>
    );
  } else if (lost) {
    const since = sinceLabel(disconnectedAt);
    content =
      status === "offline" ? (
        <span>
          You're offline (since {since}). You can keep reading and writing; sending works again when you're back online.
        </span>
      ) : (
        <>
          <span>Can't reach the server (since {since}). Trying again…</span>
          <button className={btnSecondary} onClick={reconnect} disabled={status === "connecting"}>
            Try now
          </button>
        </>
      );
  } else if (back) {
    content = <span>You're back online. Everything is up to date.</span>;
  }

  return (
    <div role={needsReload ? "alert" : "status"} className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-4">
      {content && (
        <div
          className="pointer-events-auto flex max-w-[min(36rem,100%)] flex-wrap items-center gap-3 rounded-lg border border-line bg-card px-4 py-2.5 text-[13px] text-fg shadow-xl"
          data-no-pan
        >
          {content}
        </div>
      )}
    </div>
  );
}
