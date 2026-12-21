import path from "node:path";
import { SIM_AIRCRAFT_FEED, TRANSIT_ID, TRANSIT_ROUTE_FEEDS, isAircraftFeed } from "../../shared/protocol.js";
import { REACH_MAX_KM, REACH_MIN_KM, WEATHER_SETS, type WeatherSet } from "../../shared/weather.js";
import { WeatherBook } from "../weather.js";
import { type FlightStatus, fetchFlightStatus } from "./adsbLol.js";
import { RouteBook } from "./routes.js";
import type { Env } from "./sources.js";
import { TrainTimetables } from "./trainTimetables.js";
import { trafikverketLookup } from "./trafikverket.js";
import { TransitRouteBook } from "./transitRoutes.js";

/** The live-data lookups a browser asks for over HTTP, besides the feeds themselves. */
export const FEED_API_PATHS = ["/api/flight", "/api/flight/status", "/api/transit/route", "/api/weather"] as const;

export const isFeedApiPath = (pathname: string): boolean => (FEED_API_PATHS as readonly string[]).includes(pathname);

/** An answer to one of FEED_API_PATHS: what the server sends back. */
export interface FeedApiAnswer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

const error = (status: number, message: string, headers?: Record<string, string>): FeedApiAnswer => ({
  status,
  body: { error: message },
  ...(headers ? { headers } : {}),
});

export interface FeedApisOptions {
  env?: Env;
  /** Where the flight routes' files are kept between restarts, or null for memory only. */
  cacheDir?: string | null;
  log?: (message: string, err: unknown) => void;
}

/**
 * Everything behind FEED_API_PATHS, and the flight routes the aircraft feeds share with the flight
 * search: run by whichever server runs the feeds (the canvas server on its own, or the feeds
 * service, feeds/service.ts). Rate limits are the caller's: the canvas server counts them by visitor.
 */
export class FeedApis {
  readonly routeBook: RouteBook;
  private readonly weatherBook: WeatherBook;
  private readonly trainTimetables: TrainTimetables;
  private readonly swedishTimetables: TrainTimetables | null;
  private readonly transitRoutes: TransitRouteBook;
  private readonly adsbLolKey: string | null;
  /** Flight statuses by callsign, kept 30 s so searches don't spend adsb.lol's daily allowance. */
  private readonly flightStatuses = new Map<string, { at: number; status: Promise<FlightStatus | null> }>();

  constructor({ env = process.env, cacheDir = null, log }: FeedApisOptions = {}) {
    this.weatherBook = new WeatherBook({ log });
    this.routeBook = new RouteBook({ log, dir: cacheDir ? path.join(cacheDir, "routes") : null });
    this.trainTimetables = new TrainTimetables({ log });
    // Sweden's, for Oxyfi's trains, only with a Trafikverket key.
    const trafikverketKey = env.TRAFIKVERKET_API_KEY?.trim();
    this.swedishTimetables = trafikverketKey
      ? new TrainTimetables({ lookup: trafikverketLookup({ apiKey: trafikverketKey }), service: "Trafikverket", log })
      : null;
    this.transitRoutes = new TransitRouteBook({ apiKey: env.MBTA_API_KEY?.trim() || null, log });
    this.adsbLolKey = env.ADSBLOL_API_KEY?.trim() || null;
  }

  private flightStatusFor(callsign: string): Promise<FlightStatus | null> {
    const now = Date.now();
    const kept = this.flightStatuses.get(callsign);
    if (kept && now - kept.at < 30_000) return kept.status;
    for (const [k, v] of this.flightStatuses) if (now - v.at >= 30_000) this.flightStatuses.delete(k);
    const status = fetchFlightStatus(callsign, this.adsbLolKey);
    this.flightStatuses.set(callsign, { at: now, status });
    return status;
  }

  /** The answer to one of FEED_API_PATHS, or null for any other path. */
  async answer(pathname: string, params: URLSearchParams): Promise<FeedApiAnswer | null> {
    switch (pathname) {
      // The flight search: a flight number or callsign to the callsign to follow, its airline and route.
      case "/api/flight": {
        const match = await this.routeBook.resolve((params.get("q") ?? "").slice(0, 16));
        return match ? { status: 200, body: match } : error(404, "Not a flight number.");
      }
      // A flight's status now (airborne, on the ground, not seen), asked after the search card is shown: it waits on adsb.lol.
      case "/api/flight/status": {
        const callsign = (params.get("callsign") ?? "").toUpperCase();
        if (!/^[A-Z0-9]{2,8}$/.test(callsign)) return error(400, "Not a callsign.");
        return { status: 200, body: { status: await this.flightStatusFor(callsign) }, headers: { "cache-control": "no-store" } };
      }
      // A transit route's details (name, shape, stops), for drawing a vehicle's route: TransitRouteBook.
      case "/api/transit/route": {
        const feed = params.get("feed") ?? "";
        const id = params.get("id") ?? "";
        if (!TRANSIT_ROUTE_FEEDS.includes(feed) || !TRANSIT_ID.test(id)) return error(400, "Not a route this server can look up.");
        try {
          const route =
            feed === "digitraffic.trains"
              ? await this.trainTimetables.get(id)
              : feed === "oxyfi.trains"
                ? await (this.swedishTimetables?.get(id) ?? null)
                : await this.transitRoutes.get(id);
          if (!route) return error(404, "No such route.");
          return { status: 200, body: route, headers: { "cache-control": route.refreshMs ? "no-cache" : "public, max-age=3600" } };
        } catch {
          return error(503, "The timetable service didn't answer. Try again in a minute.", { "retry-after": "60" });
        }
      }
      // Weather over an aircraft feed's map or 3D view (WeatherBook): one set (`set`: winds, air or surface),
      // `reach` km each way from `lat`, `lon`; made up for the simulated aircraft.
      case "/api/weather": {
        const set = params.get("set") as WeatherSet;
        const lat = Number(params.get("lat"));
        const lon = Number(params.get("lon"));
        const reach = Number(params.get("reach"));
        const feed = params.get("feed") ?? "";
        if (
          !WEATHER_SETS.includes(set) ||
          !isAircraftFeed(feed) ||
          !(Math.abs(lat) <= 85) ||
          !(Math.abs(lon) <= 180) ||
          !(reach >= REACH_MIN_KM && reach <= REACH_MAX_KM)
        )
          return error(400, "Not weather this server can give.");
        const grid = await this.weatherBook.get(set, lat, lon, Math.round(reach), feed === SIM_AIRCRAFT_FEED);
        if (grid === "busy" || grid === null)
          return error(503, "The weather isn't available just now. Try again later.", { "retry-after": grid === "busy" ? "600" : "60" });
        return { status: 200, body: grid, headers: { "cache-control": "public, max-age=600" } };
      }
      default:
        return null;
    }
  }
}
