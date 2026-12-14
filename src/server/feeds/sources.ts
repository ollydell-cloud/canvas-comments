import { coinbasePrices } from "./coinbase.js";
import type { FeedSource } from "./hub.js";
import { gtfsVehicles } from "./gtfsVehicles.js";
import { LONDON, type OpenSkyCredentials, openSkyAircraft } from "./opensky.js";
import { simulatedSources } from "./simulated.js";

/** The MBTA's public vehicle positions: no key needed (https://www.mbta.com/developers/gtfs-realtime). */
export const MBTA_VEHICLES_URL = "https://cdn.mbta.com/realtime/VehiclePositions.pb";

/**
 * An OpenSky API client from OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET, both or neither: OpenSky
 * may refuse anonymous requests from cloud hosts, so the deployed server needs one.
 */
export function openSkyCredentials(env: NodeJS.ProcessEnv, log?: (message: string, error: unknown) => void): OpenSkyCredentials | undefined {
  const clientId = env.OPENSKY_CLIENT_ID?.trim();
  const clientSecret = env.OPENSKY_CLIENT_SECRET?.trim();
  if (clientId && clientSecret) return { clientId, clientSecret };
  if (clientId || clientSecret) log?.("OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET must be set together: asking OpenSky anonymously", null);
  return undefined;
}

/**
 * Every feed the server can run, by feed id (FEEDS in shared/protocol.ts): the simulated ones and
 * those from public services. Only OpenSky can use a key (see openSkyCredentials). A source only
 * connects while a canvas using it is open (FeedHub). Polling intervals match `everyMs` in FEEDS.
 */
export function feedSources(log?: (message: string, error: unknown) => void, env: NodeJS.ProcessEnv = process.env): Record<string, FeedSource> {
  return {
    ...simulatedSources(),
    "mbta.vehicles": gtfsVehicles({ url: MBTA_VEHICLES_URL, everyMs: 15_000, log }),
    "opensky.london": openSkyAircraft({ box: LONDON, everyMs: 60_000, credentials: openSkyCredentials(env, log), log }),
    "coinbase.crypto": coinbasePrices({ log }),
  };
}
