import { AIRCRAFT_RADIUS_NM, airportByCode, feedInfo } from "../../shared/protocol.js";
import { adsbLolAircraft } from "./adsbLol.js";
import { coinbasePrices } from "./coinbase.js";
import type { FeedSource } from "./hub.js";
import { gtfsVehicles, mbtaVehicleKind } from "./gtfsVehicles.js";
import { type Presence, presenceSource } from "./presence.js";
import { simulatedSources } from "./simulated.js";

/** The MBTA's public vehicle positions: no key needed (https://www.mbta.com/developers/gtfs-realtime). */
export const MBTA_VEHICLES_URL = "https://cdn.mbta.com/realtime/VehiclePositions.pb";

/**
 * Every feed the server can run, by feed id (feedInfo() in shared/protocol.ts): the simulated ones,
 * those from public services, none of which needs a key, the app's own people online, read with
 * `presence`, and aircraft around any airport in AIRPORTS, made when first asked for. A source only
 * runs while someone watches it (FeedHub). Polling intervals match `everyMs` in FEEDS.
 */
export function feedSources(
  log?: (message: string, error: unknown) => void,
  presence: () => Presence = () => ({ canvases: [], elsewhere: [] }),
): (feedId: string) => FeedSource | undefined {
  const listed: Record<string, FeedSource> = {
    ...simulatedSources(),
    "app.online": presenceSource(presence),
    "mbta.vehicles": gtfsVehicles({ url: MBTA_VEHICLES_URL, everyMs: 15_000, kind: mbtaVehicleKind, log }),
    "coinbase.crypto": coinbasePrices({ log }),
  };
  return (feedId) => (Object.hasOwn(listed, feedId) ? listed[feedId] : aircraftSource(feedId, log));
}

/** Aircraft around an airport, from adsb.lol: for `aircraft.<code>` with a code in AIRPORTS. */
function aircraftSource(feedId: string, log?: (message: string, error: unknown) => void): FeedSource | undefined {
  const code = feedInfo(feedId)?.airport;
  const airport = code ? airportByCode(code) : undefined;
  if (!airport) return undefined;
  return adsbLolAircraft({ area: { lat: airport.lat, lon: airport.lon, radiusNm: AIRCRAFT_RADIUS_NM }, everyMs: 15_000, log });
}
