import { useEffect, useSyncExternalStore } from "react";
import { TRANSIT_ROUTE_FEEDS, type TransitRoute } from "../shared/protocol.js";

/** After a failed lookup, how long before asking again. */
const RETRY_MS = 60_000;

interface Entry {
  /** The last answer: undefined until there is one. */
  route?: TransitRoute | null;
  at: number;
  loading: boolean;
  failedAt?: number;
}
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Asks the server for a route's details: once, or again when the answer says how soon it goes stale
 * (`refreshMs`, a train's timetable), and a minute after a failure. The last answer stays meanwhile.
 */
function load(feedId: string, id: string): void {
  const key = `${feedId} ${id}`;
  const known = entries.get(key);
  const now = Date.now();
  if (known?.loading) return;
  if (known?.failedAt !== undefined && now - known.failedAt < RETRY_MS) return;
  if (known && known.route !== undefined && !(known.route?.refreshMs && now - known.at >= known.route.refreshMs)) return;
  entries.set(key, { ...known, at: known?.at ?? 0, loading: true });
  fetch(`/api/transit/route?${new URLSearchParams({ feed: feedId, id })}`)
    .then(async (r) => {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as TransitRoute;
    })
    .then(
      (route) => entries.set(key, { route, at: Date.now(), loading: false }),
      () => entries.set(key, { ...entries.get(key), at: entries.get(key)?.at ?? 0, loading: false, failedAt: Date.now() }),
    )
    .finally(() => listeners.forEach((l) => l()));
}

const read = (feedId: string, id: string): TransitRoute | null | undefined => entries.get(`${feedId} ${id}`)?.route;

/**
 * A transit route's details (TransitRoute: its name, shape and stops, and for a train its timetable)
 * from `GET /api/transit/route`, for feeds the server can look them up for (TRANSIT_ROUTE_FEEDS):
 * undefined while asking or after a failure, null when there's no such route or no route to ask about.
 * Kept for the page's life and shared by every map on it; asked for again while shown if it says how
 * soon it goes stale (`refreshMs`).
 */
export function useTransitRoute(feedId: string, routeId: string | null | undefined): TransitRoute | null | undefined {
  const id = routeId && TRANSIT_ROUTE_FEEDS.includes(feedId) ? routeId : null;
  const route = useSyncExternalStore(subscribe, () => (id ? read(feedId, id) : null));
  const refreshMs = route?.refreshMs;
  useEffect(() => {
    if (!id) return;
    load(feedId, id);
    if (!refreshMs) return;
    const timer = setInterval(() => load(feedId, id), refreshMs);
    return () => clearInterval(timer);
  }, [feedId, id, refreshMs]);
  return route;
}
