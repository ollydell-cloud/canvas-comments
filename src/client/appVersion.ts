import { useSyncExternalStore } from "react";

/**
 * Notices when the server runs a newer client than this page. The first version the page hears
 * (on its first connection) is its own; a different one later means a deploy happened while the
 * page was open. Kept for the whole page, across reconnects and moving between canvases.
 */
export function versionWatcher() {
  let mine: string | null = null;
  let state: "current" | "update" | "dismissed" = "current";
  const listeners = new Set<() => void>();
  const set = (next: typeof state) => {
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    /** A version from the server (the `version` message). */
    note(version: string) {
      if (mine === null) mine = version;
      else if (version !== mine && state === "current") set("update");
    },
    /** Hides the notice until the page is reloaded. */
    dismiss() {
      if (state === "update") set("dismissed");
    },
    /** Whether to show the notice. */
    showing: () => state === "update",
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** This page's watcher, fed by useRealtime. */
export const appVersion = versionWatcher();

/** Whether a newer version is waiting, re-rendering when that changes. */
export function useUpdateAvailable(): boolean {
  return useSyncExternalStore(appVersion.subscribe, appVersion.showing);
}
