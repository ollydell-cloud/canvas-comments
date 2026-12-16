import type { Clock, FeedSource } from "./hub.js";
import { type GtfsVehicle, decodeVehiclePositions } from "./gtfsRealtime.js";
import type { VehicleKind } from "../../shared/protocol.js";
import type { RawEvent } from "./normalize.js";
import { ChangeFilter, boundedBody, pollingSource } from "./poll.js";

/** A feed file larger than this is refused: the MBTA's is about 70 KB with 600 vehicles. */
export const GTFS_MAX_BYTES = 5 * 1024 * 1024;

export interface GtfsVehiclesOptions {
  /** The VehiclePositions file's address (a GTFS-Realtime .pb). */
  url: string;
  /** How often to fetch it. Keep within the publisher's terms. */
  everyMs: number;
  /** A vehicle's label on the map, from its route and its own label. */
  label?: (vehicle: GtfsVehicle) => string | null;
  /**
   * What kind of vehicle it is, for its marker: VehiclePositions doesn't say (the static GTFS's
   * route types do), so each publisher's route ids are read by a function of its own.
   */
  kind?: (vehicle: GtfsVehicle) => VehicleKind | null;
  /** Extra request headers: an API key some publishers want, read from an environment variable. */
  headers?: Record<string, string>;
  clock?: Clock;
  fetch?: typeof globalThis.fetch;
  log?: (message: string, error: unknown) => void;
}

/** The route as a label: "Route 66" for a bus number, the name as it is otherwise ("Red", "CR-Worcester"). */
export const routeLabel = (vehicle: GtfsVehicle): string | null =>
  vehicle.routeId ? (/^\d/.test(vehicle.routeId) ? `Route ${vehicle.routeId}` : vehicle.routeId) : vehicle.label;

/**
 * The MBTA's vehicles by their route id: subway lines by colour (Red, Orange, Blue), the Green Line
 * and Mattapan's trolleys as trams, commuter rail (CR-), ferries (Boat-), and buses otherwise
 * (numbers, Silver Line SL, crosstown CT, and rail replacement shuttles).
 */
export function mbtaVehicleKind(vehicle: GtfsVehicle): VehicleKind | null {
  const route = vehicle.routeId;
  if (!route) return null;
  if (route === "Red" || route === "Orange" || route === "Blue") return "subway";
  if (route.startsWith("Green") || route === "Mattapan") return "tram";
  if (route.startsWith("CR-")) return "train";
  if (route.startsWith("Boat-")) return "ferry";
  return "bus";
}

/** km/h from the feed's m/s; a vehicle at a stop with no speed given is stopped. */
function speedOf(vehicle: GtfsVehicle): number | null {
  if (vehicle.speed !== null && Number.isFinite(vehicle.speed)) return vehicle.speed * 3.6;
  return vehicle.stopped ? 0 : null;
}

/**
 * Vehicles (geo_point) from a GTFS-Realtime VehiclePositions file, polled (pollingSource):
 * GTFS-Realtime is a file fetched over HTTP, not a stream. Each poll sends only the vehicles that
 * changed since the last, and asks with If-None-Match, so an unchanged file costs neither side
 * anything.
 */
export function gtfsVehicles({ url, everyMs, label = routeLabel, kind, headers = {}, clock, fetch = globalThis.fetch, log }: GtfsVehiclesOptions): FeedSource {
  return pollingSource({
    name: url,
    everyMs,
    clock,
    log,
    poller() {
      let etag: string | null = null;
      const filter = new ChangeFilter();
      return async (signal) => {
        const response = await fetch(url, { headers: { ...headers, ...(etag ? { "If-None-Match": etag } : {}) }, signal });
        if (response.status === 304) return [];
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const feed = decodeVehiclePositions(await boundedBody(response, GTFS_MAX_BYTES));
        etag = response.headers.get("etag");
        const events: RawEvent[] = [];
        for (const v of feed.vehicles) {
          const key = v.vehicleId ?? v.entityId;
          if (!key) continue;
          const ts = (v.timestamp ?? feed.timestamp ?? 0) * 1000 || undefined;
          const speed = speedOf(v);
          if (!filter.changed(key, `${v.lat},${v.lon},${v.bearing},${speed},${ts},${v.stopId},${v.stopped}`)) continue;
          const vehicle = kind?.(v);
          const transit = v.routeId ? { route: v.routeId, direction: v.directionId, stop: v.stopId, at: v.stopped } : null;
          events.push({
            key,
            ts,
            payload: { lat: v.lat, lon: v.lon, heading: v.bearing, speed, label: label(v), ...(vehicle ? { vehicle } : {}), ...(transit ? { transit } : {}) },
          });
        }
        return events;
      };
    },
  });
}
