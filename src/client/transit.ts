import { useEffect, useSyncExternalStore } from "react";
import { TRANSIT_ROUTE_FEEDS, type TransitRoute } from "../shared/protocol.js";

/** After a failed lookup, how long before asking again. */
const RETRY_MS = 60_000;

type Entry = { route: TransitRoute | null } | { failedAt: number } | "loading";
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Asks the server for a route's details, once (again a minute after a failure). */
function load(feedId: string, id: string): void {
  const key = `${feedId} ${id}`;
  const known = entries.get(key);
  if (known === "loading" || (known && "route" in known) || (known && Date.now() - known.failedAt < RETRY_MS)) return;
  entries.set(key, "loading");
  fetch(`/api/transit/route?${new URLSearchParams({ feed: feedId, id })}`)
    .then(async (r) => {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as TransitRoute;
    })
    .then(
      (route) => entries.set(key, { route }),
      () => entries.set(key, { failedAt: Date.now() }),
    )
    .finally(() => listeners.forEach((l) => l()));
}

function read(feedId: string, id: string): TransitRoute | null | undefined {
  const entry = entries.get(`${feedId} ${id}`);
  return entry && entry !== "loading" && "route" in entry ? entry.route : undefined;
}

/**
 * A transit route's details (TransitRoute: its name, shape and stops) from `GET /api/transit/route`,
 * for feeds the server can look them up for (TRANSIT_ROUTE_FEEDS): undefined while asking or after
 * a failure, null when there's no such route or no route to ask about. Kept for the page's life,
 * shared by every map on it.
 */
export function useTransitRoute(feedId: string, routeId: string | null | undefined): TransitRoute | null | undefined {
  const id = routeId && TRANSIT_ROUTE_FEEDS.includes(feedId) ? routeId : null;
  useEffect(() => {
    if (id) load(feedId, id);
  }, [feedId, id]);
  return useSyncExternalStore(subscribe, () => (id ? read(feedId, id) : null));
}
