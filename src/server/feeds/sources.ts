import { AIRCRAFT_RADIUS_NM, FEEDS, FLIGHT_EVERY_MS, airportByCode, feedInfo } from "../../shared/protocol.js";
import { type RouteLookup, adsbLolAircraft, adsbLolFlight } from "./adsbLol.js";
import { coinbasePrices } from "./coinbase.js";
import { digitrafficShips, digitrafficTrains } from "./digitraffic.js";
import type { FeedSource } from "./hub.js";
import { gtfsVehicles, mbtaVehicleKind } from "./gtfsVehicles.js";
import { oxyfiTrains } from "./oxyfi.js";
import { type Presence, presenceSource } from "./presence.js";
import type { RouteBook } from "./routes.js";
import { simulatedSources } from "./simulated.js";

/** The MBTA's public vehicle positions: no key needed (https://www.mbta.com/developers/gtfs-realtime). */
export const MBTA_VEHICLES_URL = "https://cdn.mbta.com/realtime/VehiclePositions.pb";

/** Environment variables, for the keys some feeds need. */
export type Env = Readonly<Record<string, string | undefined>>;

const keyIn = (env: Env, name: string | undefined): string | null => (name ? env[name]?.trim() || null : null);

/** The feeds that need a key (`needsKey` in FEEDS) and have it in `env`: listed in the app (ClientConfig). */
export function keyedFeeds(env: Env): string[] {
  return FEEDS.filter((f) => keyIn(env, f.needsKey)).map((f) => f.id);
}

/**
 * Every feed the server can run, by feed id (feedInfo() in shared/protocol.ts): the simulated ones,
 * those from public services, the app's own people online, read with `presence`, and aircraft
 * around any airport in AIRPORTS and single flights (`flight.<callsign>`), made when first asked
 * for, with routes from `routes` when given. A feed that needs a key has a source
 * only when `env` has it. A source only runs while someone watches it (FeedHub). Polling intervals
 * match `everyMs` in FEEDS.
 */
export function feedSources(
  log?: (message: string, error: unknown) => void,
  presence: () => Presence = () => ({ canvases: [], elsewhere: [] }),
  env: Env = process.env,
  routes?: RouteBook,
): (feedId: string) => FeedSource | undefined {
  const oxyfiKey = keyIn(env, "OXYFI_API_KEY");
  const listed: Record<string, FeedSource> = {
    ...simulatedSources(),
    "app.online": presenceSource(presence),
    "mbta.vehicles": gtfsVehicles({ url: MBTA_VEHICLES_URL, everyMs: 15_000, kind: mbtaVehicleKind, log }),
    "digitraffic.ships": digitrafficShips({ everyMs: 30_000, log }),
    "digitraffic.trains": digitrafficTrains({ everyMs: 15_000, log }),
    ...(oxyfiKey ? { "oxyfi.trains": oxyfiTrains({ apiKey: oxyfiKey, journeys: Boolean(keyIn(env, "TRAFIKVERKET_API_KEY")), log }) } : {}),
    "coinbase.crypto": coinbasePrices({ log }),
  };
  const adsbLol = {
    apiKey: keyIn(env, "ADSBLOL_API_KEY"),
    routes: routes && (((callsign, at) => routes.routeNow(callsign, at)) satisfies RouteLookup | undefined),
    log,
    points: { running: 0 },
  };
  return (feedId) => (Object.hasOwn(listed, feedId) ? listed[feedId] : aircraftSource(feedId, adsbLol));
}

/**
 * Point feeds (`aircraft.at.<lat>,<lon>`) that may run at once. Anyone can ask for any point, and
 * each polls adsb.lol every 15 seconds while watched, so past this a new one stays waiting until
 * another stops.
 */
export const POINT_FEEDS_MAX = 25;

/** A point feed's source, counted in `points`: it starts only while fewer than POINT_FEEDS_MAX run. */
export function cappedPointSource(source: FeedSource, points: { running: number }, log?: (message: string, error: unknown) => void): FeedSource {
  return {
    start(emit) {
      if (points.running >= POINT_FEEDS_MAX) {
        log?.(`Not starting another point feed: ${POINT_FEEDS_MAX} are running`, null);
        return () => {};
      }
      points.running++;
      const stop = source.start(emit);
      return () => {
        points.running--;
        stop();
      };
    },
  };
}

/**
 * Aircraft from adsb.lol: around an airport for `aircraft.<code>` with a code in AIRPORTS, around
 * a point for `aircraft.at.<lat>,<lon>` (at most POINT_FEEDS_MAX at once), or one flight for
 * `flight.<callsign>`. With `apiKey` (ADSBLOL_API_KEY), its requests count against the key's quota.
 */
function aircraftSource(
  feedId: string,
  { points, ...options }: { apiKey: string | null; routes?: RouteLookup; log?: (message: string, error: unknown) => void; points: { running: number } },
): FeedSource | undefined {
  const info = feedInfo(feedId);
  if (info?.centre) {
    const area = { lat: info.centre.lat, lon: info.centre.lon, radiusNm: AIRCRAFT_RADIUS_NM };
    return cappedPointSource(adsbLolAircraft({ area, feedId, everyMs: 15_000, ...options }), points, options.log);
  }
  if (info?.flight) {
    // Starts fetching its route's files now, the answer ignored, so the route is there from its first
    // update rather than the one after (a lookup is undefined while they load).
    options.routes?.(info.flight, { lat: 0, lon: 0 });
    return adsbLolFlight({ callsign: info.flight, feedId, everyMs: FLIGHT_EVERY_MS, ...options });
  }
  const airport = info?.airport ? airportByCode(info.airport) : undefined;
  if (!airport) return undefined;
  return adsbLolAircraft({ area: { lat: airport.lat, lon: airport.lon, radiusNm: AIRCRAFT_RADIUS_NM }, feedId, everyMs: 15_000, ...options });
}
