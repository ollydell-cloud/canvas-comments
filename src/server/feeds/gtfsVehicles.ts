import { type Clock, type FeedSource, realClock } from "./hub.js";
import { GtfsDecodeError, type GtfsVehicle, decodeVehiclePositions } from "./gtfsRealtime.js";
import type { RawEvent } from "./normalize.js";

/** A feed file larger than this is refused: the MBTA's is about 70 KB with 600 vehicles. */
export const GTFS_MAX_BYTES = 5 * 1024 * 1024;
/** A request that hasn't finished by then is abandoned; the next poll tries again. */
const TIMEOUT_MS = 10_000;

export interface GtfsVehiclesOptions {
  /** The VehiclePositions file's address (a GTFS-Realtime .pb). */
  url: string;
  /** How often to fetch it. Keep within the publisher's terms. */
  everyMs: number;
  /** A vehicle's label on the map, from its route and its own label. */
  label?: (vehicle: GtfsVehicle) => string | null;
  /** Extra request headers: an API key some publishers want, read from an environment variable. */
  headers?: Record<string, string>;
  clock?: Clock;
  fetch?: typeof globalThis.fetch;
  log?: (message: string, error: unknown) => void;
}

/** The route as a label: "Route 66" for a bus number, the name as it is otherwise ("Red", "CR-Worcester"). */
export const routeLabel = (vehicle: GtfsVehicle): string | null =>
  vehicle.routeId ? (/^\d/.test(vehicle.routeId) ? `Route ${vehicle.routeId}` : vehicle.routeId) : vehicle.label;

/** km/h from the feed's m/s; a vehicle at a stop with no speed given is stopped. */
function speedOf(vehicle: GtfsVehicle): number | null {
  if (vehicle.speed !== null && Number.isFinite(vehicle.speed)) return vehicle.speed * 3.6;
  return vehicle.stopped ? 0 : null;
}

/**
 * Vehicles (geo_point) from a GTFS-Realtime VehiclePositions file, polled: GTFS-Realtime is a file
 * fetched over HTTP, not a stream. Each poll sends only the vehicles that changed since the last,
 * and asks with If-None-Match, so an unchanged file costs neither side anything. Errors are logged
 * once until a poll succeeds again; polling goes on.
 */
export function gtfsVehicles({
  url,
  everyMs,
  label = routeLabel,
  headers = {},
  clock = realClock,
  fetch = globalThis.fetch,
  log = () => {},
}: GtfsVehiclesOptions): FeedSource {
  return {
    start(emit) {
      let stopped = false;
      let etag: string | null = null;
      let failing = false;
      let inFlight: AbortController | null = null;
      /** Each vehicle's last position and time as sent: what "changed" is measured against. */
      const sent = new Map<string, string>();

      const poll = async () => {
        if (inFlight) return; // the previous poll is still going
        const controller = new AbortController();
        inFlight = controller;
        const timer = clock.after(TIMEOUT_MS, () => controller.abort());
        try {
          const response = await fetch(url, {
            headers: { ...headers, ...(etag ? { "If-None-Match": etag } : {}) },
            signal: controller.signal,
          });
          if (response.status === 304) return;
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const length = Number(response.headers.get("content-length"));
          if (length > GTFS_MAX_BYTES) throw new Error(`feed too large: ${length} bytes`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length > GTFS_MAX_BYTES) throw new Error(`feed too large: ${bytes.length} bytes`);
          if (stopped) return;
          const feed = decodeVehiclePositions(bytes);
          etag = response.headers.get("etag");
          const events: RawEvent[] = [];
          for (const v of feed.vehicles) {
            const key = v.vehicleId ?? v.entityId;
            if (!key) continue;
            const ts = (v.timestamp ?? feed.timestamp ?? 0) * 1000 || undefined;
            const speed = speedOf(v);
            const fingerprint = `${v.lat},${v.lon},${v.bearing},${speed},${ts}`;
            if (sent.get(key) === fingerprint) continue;
            sent.set(key, fingerprint);
            events.push({ key, ts, payload: { lat: v.lat, lon: v.lon, heading: v.bearing, speed, label: label(v) } });
          }
          if (events.length) emit(events);
          if (failing) log(`Feed ${url} is working again`, null);
          failing = false;
        } catch (err) {
          if (stopped) return;
          if (!failing) log(`Feed ${url} failed${err instanceof GtfsDecodeError ? " to decode" : ""}`, err);
          failing = true;
        } finally {
          timer();
          inFlight = null;
        }
      };

      void poll();
      const stopPolling = clock.every(everyMs, () => void poll());
      return () => {
        stopped = true;
        stopPolling();
        inFlight?.abort();
      };
    },
  };
}
