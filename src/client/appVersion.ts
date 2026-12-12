import { useSyncExternalStore } from "react";
import type { Release } from "../shared/protocol.js";

/**
 * Notices when the server runs a newer client than this page. The first version the page hears
 * (on its first connection) is its own; a different one later means a deploy happened while the
 * page was open. Kept for the whole page, across reconnects and moving between canvases.
 */
export function versionWatcher() {
  let mine: string | null = null;
  let state: "current" | "update" | "dismissed" = "current";
  let release: Release | null = null;
  const listeners = new Set<() => void>();
  const set = (next: typeof state) => {
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    /**
     * A version from the server (the `version` message). Its release is kept while the version is
     * the page's own: a newer server's release isn't what this page runs.
     */
    note(version: string, from: Release | null = null) {
      if (mine === null) mine = version;
      if (version === mine) {
        if (from && JSON.stringify(from) !== JSON.stringify(release)) {
          release = from;
          for (const listener of listeners) listener();
        }
      } else if (state === "current") set("update");
    },
    /** The release this page runs, as its server reported it; null before connecting. */
    release: () => release,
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

/** The release this page runs (shown on the dashboard), re-rendering when it becomes known. */
export function useRelease(): Release | null {
  return useSyncExternalStore(appVersion.subscribe, appVersion.release);
}

/** Whether a newer version is waiting, re-rendering when that changes. */
export function useUpdateAvailable(): boolean {
  return useSyncExternalStore(appVersion.subscribe, appVersion.showing);
}
