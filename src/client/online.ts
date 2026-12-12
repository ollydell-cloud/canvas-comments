import { useSyncExternalStore } from "react";

/** Calls `onChange` when the browser goes online or offline; returns the unsubscribe. */
function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

const getSnapshot = () => navigator.onLine;
/** Without a browser (prerendering), assume online. */
const getServerSnapshot = () => true;

/**
 * Whether the browser says it has a network (`navigator.onLine`), kept current by its `online`
 * and `offline` events. `false` is reliable: there's no network. `true` only means there is
 * some network, not that the server can be reached: the connection's pings tell that.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
