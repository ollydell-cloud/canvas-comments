import type { FeedSource } from "./hub.js";
import { gtfsVehicles } from "./gtfsVehicles.js";
import { simulatedSources } from "./simulated.js";

/** The MBTA's public vehicle positions: no key needed (https://www.mbta.com/developers/gtfs-realtime). */
export const MBTA_VEHICLES_URL = "https://cdn.mbta.com/realtime/VehiclePositions.pb";

/**
 * Every feed the server can run, by feed id (FEEDS in shared/protocol.ts): the simulated ones and
 * those from public services. A source only connects while a canvas using it is open (FeedHub).
 */
export function feedSources(log?: (message: string, error: unknown) => void): Record<string, FeedSource> {
  return {
    ...simulatedSources(),
    "mbta.vehicles": gtfsVehicles({ url: MBTA_VEHICLES_URL, everyMs: 15_000, log }),
  };
}
