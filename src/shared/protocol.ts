// Types and limits shared by the server and the browser client.

import type { FillPart } from "./fade.js";
import type { OwnColoursPatch } from "./colours.js";
import type { Reads } from "./newForYou.js";
import { type Airport, AIRPORTS } from "./airports.js";
import { distanceKm } from "./geo.js";
import type { Finish, ModelOrientation, ModelShape } from "./modelLibrary.js";
import type { AiProvider } from "./ai.js";

export const LIMITS = {
  authorMax: 40,
  bodyMax: 4000,
  objectIdMax: 128,
  /** Threads on all canvases, and comments in one thread: stops a public demo filling its disk. */
  threadsMax: 2000,
  /** Canvases, and the length of a canvas name. */
  canvasesMax: 100,
  /** A thumbnail image, in bytes (before base64): small, since the dashboard shows many. */
  thumbnailBytesMax: 45_000,
  /** The fingerprint of the items a thumbnail shows. */
  thumbnailKeyMax: 64,
  canvasNameMax: 60,
  commentsPerThreadMax: 500,
  /** Canvas zoom range (0.1 = 10%). */
  zoomMin: 0.1,
  zoomMax: 64,
  /** A "typing" signal lasts this long unless the client repeats it. */
  typingTtlMs: 5000,
  /** A client sends its cursor position at most this often. */
  cursorIntervalMs: 50,
  /** Cursor positions beyond this far from the origin, in world units, are ignored. */
  cursorRange: 1_000_000,
  /** Robot users on one canvas, at most. */
  robotsMax: 50,
  /** The most history entries sent for a canvas: the latest. */
  historyMax: 500,
  /** How much of a comment a history entry quotes. */
  historyExcerptMax: 80,
  /** A client's request id, echoed back to it (see thread.create). */
  requestIdMax: 64,
  /** Thread ids in one threads.resolve. And the most items in one items.* message. */
  batchMax: 500,
  /** The largest message a client can send, and request to /mcp, in bytes: room for a batch of items (items.create, add_items). */
  messageBytesMax: 1_000_000,
  /** How long the server keeps a deleted comment or thread, so whoever deleted it can bring it back with undo (comment.restore). */
  trashTtlMs: 24 * 60 * 60 * 1000,
  /** Steps kept in each of a page's undo and redo lists. */
  undoMax: 100,
  /** Sticky notes on one canvas, and the length of a note's text. */
  notesMax: 500,
  noteTextMax: 400,
  /** Sticky note positions beyond this far from the origin, in world units, are refused. */
  noteRange: 1_000_000,
  /** Mermaid diagrams on one canvas, and the length of a diagram's Mermaid source. */
  diagramsMax: 200,
  diagramSourceMax: 20_000,
  /** A diagram's smallest and largest width or height, in world units. */
  diagramSizeMin: 80,
  diagramSizeMax: 4000,
  /** Checklists on one canvas, the tasks in one, and the length of a task's text and of a checklist's title. */
  checklistsMax: 200,
  checklistTasksMax: 50,
  checklistTaskMax: 200,
  checklistTitleMax: 100,
  /** A checklist's narrowest and widest, in world units; its height follows its tasks (checklistHeight()). */
  checklistWidthMin: 200,
  checklistWidthMax: 1200,
  /** Named colours on one canvas, and the characters in a name. */
  coloursMax: 50,
  colourNameMax: 40,
  /** Highlighter strokes on one canvas, the points in one (after the client simplifies it), and a stroke's thinnest and thickest, in world units. */
  strokesMax: 2000,
  strokePointsMax: 1000,
  strokeWidthMin: 0.01,
  strokeWidthMax: 4000,
  /** Live data widgets on one canvas, and a widget's smallest and largest width or height, in world units. */
  widgetsMax: 50,
  widgetSizeMin: 160,
  widgetSizeMax: 2000,
  /** 3D models from the model library on one canvas, and a model's smallest and largest width or height, in world units. */
  modelsMax: 100,
  modelSizeMin: 60,
  modelSizeMax: 2000,
  /** An uploaded 3D model's file: its largest size in bytes, and the most triangles it may have. */
  modelBytesMax: 25 * 1024 * 1024,
  modelTrianglesMax: 500_000,
  /** The name of a 3D model made to order or uploaded, and what one is asked for with, in characters. */
  modelNameMax: 80,
  modelPromptMax: 1000,
  /** Videos on one canvas, the length of a video's link, and a video's smallest and largest width or height, in world units. */
  videosMax: 100,
  videoUrlMax: 2000,
  videoSizeMin: 160,
  videoSizeMax: 4000,
  /**
   * Pictures on one canvas; an uploaded image file's largest size in bytes; the longest side a
   * browser scales a picture down to before uploading it; a picture's name (its file's name); and a
   * picture's smallest and largest width or height, in world units.
   */
  imagesMax: 200,
  imageBytesMax: 8 * 1024 * 1024,
  /** The code of a web page fetched from its address, in bytes. */
  pageBytesMax: 5 * 1024 * 1024,
  imageEdgeMax: 2560,
  imageNameMax: 200,
  imageSizeMin: 8,
  imageSizeMax: 8000,
  /**
   * Shapes and text boxes (Shape): how many on one canvas; their size, in world units (a line's
   * width or height may be 0, or negative to point the other way); text; stroke; corner radius;
   * font size.
   */
  shapesMax: 1000,
  /** A canvas as a file (shared/canvasFile.ts), in bytes: whole, and without its pictures and 3D models. */
  canvasFileBytesMax: 100 * 1024 * 1024,
  canvasDocumentBytesMax: 20 * 1024 * 1024,
  /** One sent whole, by an assistant (create_canvas_from_file): the server reads it in one go, where the app sends it in parts. */
  canvasFileWholeBytesMax: 25 * 1024 * 1024,
  /** Items in a component, its frame included, and linked copies of one: see shared/components.ts. */
  componentItemsMax: 100,
  componentCopiesMax: 50,
  shapeSizeMax: 20000,
  /** The points in one freeform shape. */
  shapePointsMax: 1000,
  shapeTextMax: 5000,
  shapeStrokeMax: 40,
  /** The least solid a shape's fill can be: with less it couldn't be found again. */
  /** How far beyond a shape a fade can start or end, in percent. */
  fadeReachMax: 1000,
  shapeOpacityMin: 0.05, // a frame's may be 0: its name and what's in it say where it is
  shapeRadiusMax: 1000,
  shapeFontMin: 8,
  shapeFontMax: 400,
  /** A frame's layout: the most its gap and padding can be. */
  layoutSpaceMax: 1000,
  /**
   * AI assistants on one canvas; a question's length; an answer's, as kept (longer ones are cut);
   * the messages a conversation keeps (older ones are dropped); and an assistant's smallest and
   * largest width or height, in world units.
   */
  assistantsMax: 20,
  assistantQuestionMax: 2000,
  assistantAnswerMax: 20_000,
  assistantMessagesMax: 40,
  assistantSizeMin: 240,
  assistantSizeMax: 2000,
  /** A widget's `key` (the one series it shows: a symbol, a counter). */
  feedKeyMax: 64,
  /** How often the server sends a feed's new events, at most: one feed.batch per feed per interval. */
  feedBatchMs: 250,
  /** A feed nobody watches is stopped this long after the last viewer leaves (a quick reload keeps it running). */
  feedIdleMs: 30_000,
  /** Keys one feed keeps (vehicles, symbols, alerts): the oldest-updated are forgotten first. */
  feedKeysMax: 1000,
  /** A connection with more than this many bytes waiting to be sent skips feed batches, then gets a fresh feed.snapshot. */
  feedBackpressureBytes: 1_000_000,
} as const;

/**
 * What a feed's events hold, tagged on every one: it decides which widget views can show the feed.
 * "geo_point": something that moves (a bus, an aircraft). "price_tick": a price. "status_event": a
 * message that happened (an alert). "counter": a number that goes up and down.
 */
export const FEED_KINDS = ["geo_point", "price_tick", "status_event", "counter"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

/** How a widget shows its feed. */
export const WIDGET_VIEWS = ["map", "chart", "table", "kpi", "3d"] as const;
export type WidgetView = (typeof WIDGET_VIEWS)[number];

/** The views that can show each kind of feed; the first is a new widget's. The server refuses any other. */
export const VIEWS_FOR_KIND: Record<FeedKind, readonly WidgetView[]> = {
  geo_point: ["map", "table"],
  price_tick: ["chart", "kpi", "table"],
  status_event: ["table"],
  counter: ["kpi", "chart", "table"],
};

/**
 * The views that can show a feed: its kind's (VIEWS_FOR_KIND), and for aircraft in an area
 * (isAircraftFeed()), "3d" too: their positions and altitudes in 3D. The first is a new widget's.
 */
export function viewsFor(feedId: string): readonly WidgetView[] {
  const views = VIEWS_FOR_KIND[feedInfo(feedId)?.kind ?? "status_event"];
  return isAircraftFeed(feedId) ? [...views, "3d"] : views;
}

/** A feed the server offers: live data from elsewhere, normalised into FeedEvents. */
export interface FeedInfo {
  id: string;
  name: string;
  kind: FeedKind;
  /** One line about it, for the widget's feed menu. */
  about: string;
  /** How often it usually sends (ms): a widget says Paused after a few times this without data. */
  everyMs: number;
  /**
   * Fetched every everyMs rather than streamed: the widget shows a timer filling until the next
   * update, so a still map reads as waiting, not stuck.
   */
  polled?: boolean;
  /** The keys it has, when they're always the same: an assistant's widget can show one of them (list_feeds). Others' come and go. */
  keys?: readonly string[];
  /** For positions: what each key is, one and several, and what its label is. Default GEO_WORDS. */
  words?: GeoWords;
  /**
   * Its keys count the same thing and are compared (people on each canvas): tables, the key menu
   * and a chart's lines put the largest first, a number shows the largest unless one is chosen, and
   * a chart of several keeps their own units instead of % change.
   */
  ranked?: boolean;
  /**
   * For aircraft: the airport (IATA code) it's centred on. Every airport in AIRPORTS is its own
   * feed, `aircraft.<code>`, and a widget changes airport by changing feed (airportFeedId()).
   */
  airport?: string;
  /** For one flight followed wherever it is (`flight.<callsign>`): its callsign, such as RAM270. */
  flight?: string;
  /** For aircraft around a chosen point (`aircraft.at.<lat>,<lon>`, pointFeedId()): the point. */
  centre?: { lat: number; lon: number };
  /** For positions: what a map says before the first one arrives. Default "Waiting for positions…". */
  waiting?: string;
  /**
   * For positions: the fastest it usually goes, km/h, the end of the speed gauge in a point's
   * summary. Default TOP_SPEED.
   */
  topSpeed?: number;
  /**
   * The environment variable holding the key its service needs, when it needs one. Without it the
   * server has no source for the feed, and the app doesn't list it (ClientConfig's `keyedFeeds`).
   */
  needsKey?: string;
}

/** A position feed's top speed when it doesn't say: a bus or a train in town, km/h. */
export const TOP_SPEED = 120;

/** How a map or table names a feed's positions: "607 vehicles", the Vehicle and Route columns. */
export interface GeoWords {
  one: string;
  many: string;
  label: string;
}

export const GEO_WORDS: GeoWords = { one: "vehicle", many: "vehicles", label: "Route" };

/**
 * The end of an aircraft's speed gauge, km/h: a little above an airliner's cruise (about 850 to
 * 950 km/h through the air), which a tailwind in the jet stream can push past 1,000 over the ground.
 */
export const AIRCRAFT_TOP_SPEED = 1000;

/** Aircraft feeds' ids start with this, then the airport's IATA code: `aircraft.LHR`. */
export const AIRCRAFT_FEED = "aircraft.";
/** The airport a new aircraft widget is centred on, and the one listed in FEEDS. */
export const DEFAULT_AIRPORT = "LHR";
/** How far from its airport an aircraft feed looks, in nautical miles: its approaches and nearby airports. */
export const AIRCRAFT_RADIUS_NM = 60;

export const airportByCode = (code: string): Airport | undefined => AIRPORTS.find((a) => a.code === code);
export const airportFeedId = (code: string) => `${AIRCRAFT_FEED}${code}`;
/** The simulated aircraft (src/server/feeds/simulated.ts): shown as aircraft, like `aircraft.<code>`, without adsb.lol. */
export const SIM_AIRCRAFT_FEED = "sim.aircraft";
/**
 * Whether a feed is aircraft in an area: an airport's, a point's or the simulated ones. Its map and
 * table show airlines (by colour and in an Airline column) and the airports; a flight's feed is not one.
 */
export const isAircraftFeed = (feedId: string): boolean => feedId.startsWith(AIRCRAFT_FEED) || feedId === SIM_AIRCRAFT_FEED;

/** What an aircraft area's map says while it has none: the map shows the area anyway. */
const AIRCRAFT_WAITING = `No aircraft within ${AIRCRAFT_RADIUS_NM} nautical miles yet. They appear as soon as a receiver hears one.`;

/** The aircraft feed around one airport. */
export function airportFeed(airport: Airport): FeedInfo {
  return {
    id: airportFeedId(airport.code),
    name: `Aircraft near ${airport.city} (${airport.code})`,
    kind: "geo_point",
    about: `Aircraft within ${AIRCRAFT_RADIUS_NM} nautical miles of ${airport.name}, from adsb.lol's open ADS-B data, every 15 seconds`,
    everyMs: 15_000,
    polled: true,
    words: { one: "aircraft", many: "aircraft", label: "Flight" },
    airport: airport.code,
    topSpeed: AIRCRAFT_TOP_SPEED,
    waiting: AIRCRAFT_WAITING,
  };
}

/**
 * Feeds renamed since widgets were saved, and their addresses shared: the old id stands for the new
 * one when a widget is loaded (upgradeWidget() in src/server/widgets.ts) and on a widget's page.
 * OpenSky refused connections from Railway, so aircraft come from adsb.lol; London's became
 * Heathrow's when any airport could be chosen.
 */
export const RENAMED_FEEDS: Readonly<Record<string, string>> = {
  "opensky.london": airportFeedId("LHR"),
  "aircraft.london": airportFeedId("LHR"),
};

/**
 * Every feed, in menu order. The "sim." ones are made up by the server (src/server/feeds/simulated.ts),
 * so widgets work without any outside service or key; the others come from public services
 * (src/server/feeds/sources.ts, listed there).
 */
export const FEEDS: readonly FeedInfo[] = [
  { id: "sim.vehicles", name: "Buses (simulated)", kind: "geo_point", about: "Buses moving along five routes, every second", everyMs: 1000 },
  {
    id: "sim.prices",
    name: "Prices (simulated)",
    kind: "price_tick",
    about: "Four made-up share prices, several times a second",
    everyMs: 250,
    keys: ["NORD", "KITE", "OPAL", "VEGA"],
  },
  { id: "sim.alerts", name: "Service alerts (simulated)", kind: "status_event", about: "Made-up service messages, every few seconds", everyMs: 8000 },
  { id: "sim.riders", name: "Riders (simulated)", kind: "counter", about: "Riders today and buses in service", everyMs: 1000, keys: ["riders", "vehicles"] },
  {
    id: "sim.aircraft",
    name: "Aircraft (simulated)",
    kind: "geo_point",
    about: "Made-up flights between European airports, with their routes, taking off, cruising and landing, every second",
    everyMs: 1000,
    words: { one: "aircraft", many: "aircraft", label: "Flight" },
    topSpeed: AIRCRAFT_TOP_SPEED,
  },
  {
    id: "mbta.vehicles",
    name: "Boston buses and trains (MBTA)",
    kind: "geo_point",
    about: "Every MBTA bus, train and ferry in service, from the MBTA's public GTFS-Realtime feed, every 15 seconds",
    everyMs: 15_000,
    polled: true,
    topSpeed: 130, // commuter rail, up to 80 mph
  },
  {
    id: "digitraffic.ships",
    name: "Ships off Finland (Digitraffic)",
    kind: "geo_point",
    about: "Ships in Finnish waters and the northern Baltic, from Fintraffic's open AIS data (Digitraffic, CC BY 4.0), every 30 seconds",
    everyMs: 30_000,
    polled: true,
    words: { one: "ship", many: "ships", label: "Name" },
    topSpeed: 70, // a fast ferry, about 38 knots
  },
  {
    id: "digitraffic.trains",
    name: "Trains in Finland (Digitraffic)",
    kind: "geo_point",
    about: "Passenger, commuter and freight trains running in Finland, from Fintraffic's open data (Digitraffic, CC BY 4.0), every 15 seconds",
    everyMs: 15_000,
    polled: true,
    words: { one: "train", many: "trains", label: "Train" },
    topSpeed: 220, // the Pendolino's top speed
  },
  {
    id: "oxyfi.trains",
    name: "Trains in Sweden (Oxyfi)",
    kind: "geo_point",
    about: "Regional trains in Värmland, Bergslagen, Norrland, Blekinge and Kalmar with Oxyfi's onboard routers, streamed every second through Trafiklab",
    everyMs: 1000,
    words: { one: "train", many: "trains", label: "Train" },
    topSpeed: 200, // regional trains, up to 200 km/h
    needsKey: "OXYFI_API_KEY",
  },
  airportFeed(airportByCode(DEFAULT_AIRPORT)!),
  {
    id: "app.online",
    name: "People online (this app)",
    kind: "counter",
    about: "People and robot users online now: on each canvas, on the dashboard, and everyone, every 2 seconds",
    everyMs: 2000,
    ranked: true,
  },
  {
    id: "coinbase.crypto",
    name: "Crypto prices (Coinbase)",
    kind: "price_tick",
    about: "Bitcoin, Ether, Solana and Dogecoin in US dollars, streamed from Coinbase with every trade",
    everyMs: 1000,
    keys: ["BTC-USD", "ETH-USD", "SOL-USD", "DOGE-USD"],
  },
];

/**
 * Aircraft feeds around a chosen point (a device's location, or its network's) start with this,
 * then the point: `aircraft.at.51.5074,-0.1278`. Not an airport code, which is three letters.
 */
export const AIRCRAFT_AT_FEED = "aircraft.at.";
/** Decimal places a point's feed keeps: about 11 m, as precise as a phone's location usually is. */
const POINT_PLACES = 4;
const POINT_ID = /^(-?\d{1,2}(?:\.\d{1,4})?),(-?\d{1,3}(?:\.\d{1,4})?)$/;

/** A coordinate as a point's feed id writes it: rounded to POINT_PLACES, no trailing zeros, no "-0". */
const coordinate = (n: number) => String(Number(n.toFixed(POINT_PLACES)) + 0);

/** The feed of aircraft around a point, its coordinates rounded (POINT_PLACES); null if it isn't on the Earth. */
export function pointFeedId(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return `${AIRCRAFT_AT_FEED}${coordinate(lat)},${coordinate(lon)}`;
}

/** A point's feed id's point, or null unless it's written exactly as pointFeedId() writes it. */
export function pointOfFeed(feedId: string): { lat: number; lon: number } | null {
  if (!feedId.startsWith(AIRCRAFT_AT_FEED)) return null;
  const match = POINT_ID.exec(feedId.slice(AIRCRAFT_AT_FEED.length));
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return pointFeedId(lat, lon) === feedId ? { lat, lon } : null;
}

/** A point as people read it: 51.507°N 0.128°W. */
export function pointName({ lat, lon }: { lat: number; lon: number }): string {
  const part = (n: number, plus: string, minus: string) => `${Math.abs(n).toFixed(3)}°${n < 0 ? minus : plus}`;
  return `${part(lat, "N", "S")} ${part(lon, "E", "W")}`;
}

/** The airport in AIRPORTS nearest a point, and how far it is (km). */
export function nearestAirport(p: { lat: number; lon: number }): { airport: Airport; km: number } {
  let best = { airport: AIRPORTS[0]!, km: Infinity };
  for (const airport of AIRPORTS) {
    const km = distanceKm(p, airport);
    if (km < best.km) best = { airport, km };
  }
  return best;
}

/** The aircraft feed around a chosen point: named by the point, and the nearest airport if it's close. */
function pointFeed(feedId: string, centre: { lat: number; lon: number }): FeedInfo {
  const near = nearestAirport(centre);
  const by = near.km <= 100 ? `, ${Math.round(near.km)} km from ${near.airport.name}` : "";
  return {
    id: feedId,
    name: near.km <= 100 ? `Aircraft near ${near.airport.city} (${pointName(centre)})` : `Aircraft near ${pointName(centre)}`,
    kind: "geo_point",
    about: `Aircraft within ${AIRCRAFT_RADIUS_NM} nautical miles of a chosen point${by}, from adsb.lol's open ADS-B data, every 15 seconds`,
    everyMs: 15_000,
    polled: true,
    words: { one: "aircraft", many: "aircraft", label: "Flight" },
    centre,
    topSpeed: AIRCRAFT_TOP_SPEED,
    waiting: AIRCRAFT_WAITING,
  };
}

const pointFeeds = new Map<string, FeedInfo>();

/** Airport feeds made so far, so each id always gives the same object (React compares them). */
const airportFeeds = new Map<string, FeedInfo>();

/** One flight's feed id starts with this, then its callsign: `flight.RAM270`. */
export const FLIGHT_FEED = "flight.";
/** How often a flight's feed asks where it is: a plane crosses a world-scale map slowly. */
export const FLIGHT_EVERY_MS = 30_000;
/**
 * An airline flight's callsign, as routes are kept: the airline's three-letter ICAO code and a
 * number of up to four characters, digits first, the last one or two maybe letters, no leading
 * zero (RAM270, BAW12K, EZY1AB).
 */
export const CALLSIGN = /^[A-Z]{3}(?:[1-9]\d{0,3}|[1-9]\d{0,2}[A-Z]|[1-9]\d?[A-Z]{2}|0)$/;
export const flightFeedId = (callsign: string) => `${FLIGHT_FEED}${callsign}`;

const flightFeeds = new Map<string, FeedInfo>();

/** The feed following one flight, by its callsign, wherever it is. */
function flightFeed(callsign: string): FeedInfo {
  return {
    id: flightFeedId(callsign),
    name: `Flight ${callsign}`,
    kind: "geo_point",
    about: `Flight ${callsign} wherever it is, from adsb.lol's open ADS-B data, every 30 seconds, with its route from the VRS standing data`,
    everyMs: FLIGHT_EVERY_MS,
    polled: true,
    words: { one: "aircraft", many: "aircraft", label: "Flight" },
    flight: callsign,
    waiting: `${callsign} isn't in the air right now, or no receiver can hear it. This map shows it as soon as one does.`,
    topSpeed: AIRCRAFT_TOP_SPEED,
  };
}

/**
 * A feed by its id: one of FEEDS, aircraft around any airport in AIRPORTS (`aircraft.JFK`) or any
 * point (`aircraft.at.51.5074,-0.1278`), or one flight (`flight.RAM270`), which aren't listed one by one.
 */
export function feedInfo(feedId: string): FeedInfo | undefined {
  const listed = FEEDS.find((f) => f.id === feedId);
  if (listed) return listed;
  const centre = pointOfFeed(feedId);
  if (centre) {
    let info = pointFeeds.get(feedId);
    if (!info) {
      // Kept for a while, not for ever: anyone can ask for any point.
      if (pointFeeds.size >= 1000) pointFeeds.delete(pointFeeds.keys().next().value!);
      pointFeeds.set(feedId, (info = pointFeed(feedId, centre)));
    }
    return info;
  }
  if (feedId.startsWith(FLIGHT_FEED)) {
    const callsign = feedId.slice(FLIGHT_FEED.length);
    if (!CALLSIGN.test(callsign)) return undefined;
    let info = flightFeeds.get(callsign);
    if (!info) flightFeeds.set(callsign, (info = flightFeed(callsign)));
    return info;
  }
  const airport = feedId.startsWith(AIRCRAFT_FEED) ? airportByCode(feedId.slice(AIRCRAFT_FEED.length)) : undefined;
  if (!airport) return undefined;
  let info = airportFeeds.get(airport.code);
  if (!info) airportFeeds.set(airport.code, (info = airportFeed(airport)));
  return info;
}

/** A position: degrees, with an optional heading (degrees clockwise from north) and speed (km/h). */
export interface GeoPoint {
  lat: number;
  lon: number;
  heading: number | null;
  speed: number | null;
  /** What to call it ("Route 4"); the key is its id. */
  label: string | null;
  /**
   * For aircraft, what its transponder and adsb.lol's database say, each only when known: its type
   * (ICAO designator, "B738"), registration ("N327VP"), ADS-B category ("A3": A1 light to A5 heavy,
   * A7 rotorcraft), altitude (metres, barometric) and whether it's on the ground.
   */
  aircraft?: AircraftFacts;
  /** What kind of vehicle it is, when the feed knows: its marker on the map and its name in a summary. */
  vehicle?: VehicleKind;
  /** For a public transport vehicle, what its GTFS-Realtime trip says (TransitTrip). */
  transit?: TransitTrip;
}

/**
 * A public transport vehicle's trip, from GTFS-Realtime: its route's id ("Orange", "66", "Boat-F1"),
 * its direction (0 or 1, as the timetable numbers them), and the stop it's at (`at`) or going to
 * next, by the stop's id. Each null when the feed doesn't say. The route's details (its name, shape
 * and stops) come from `GET /api/transit/route` when the feed has them (TRANSIT_ROUTE_FEEDS).
 */
export interface TransitTrip {
  route: string;
  direction: 0 | 1 | null;
  stop: string | null;
  at: boolean;
}

/** A transit route or stop id: letters, digits and a few separators, as the MBTA's are ("CR-Worcester", "place-ogmnl", "70036"). */
export const TRANSIT_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,47}$/;

/** Feeds whose routes' details the server can look up, `GET /api/transit/route?feed=…&id=…`. */
export const TRANSIT_ROUTE_FEEDS: readonly string[] = ["mbta.vehicles", "digitraffic.trains", "oxyfi.trains"];

/** A Finnish or Swedish train's journey, as its `transit.route`: its departure date and number, "2026-12-16_27". */
export const TRAIN_JOURNEY = /^\d{4}-\d{2}-\d{2}_\d{1,6}$/;

/**
 * When a train is due at a stop, from its timetable: scheduled, actual once it has been, and the
 * live estimate until then (ISO times), and how late it is or was, minutes (negative early; null unknown).
 */
export interface StopTime {
  scheduled: string;
  actual: string | null;
  estimate: string | null;
  late: number | null;
}

/**
 * A route's details for drawing it and naming where a vehicle is: its name ("Orange Line", "Route 66"),
 * colour, where each direction goes (`destinations[direction]`), its usual patterns (each a direction,
 * a name, how typical it is, 1 the most, its shape as an encoded polyline and its stops in order, by id),
 * and its stops' names and positions.
 */
export interface TransitRoute {
  id: string;
  name: string;
  color: string | null;
  destinations: [string, string] | null;
  patterns: { direction: 0 | 1; name: string; typicality: number; shape: string; stops: string[] }[];
  stops: Record<string, TransitStop>;
  /**
   * For one journey with a timetable (a Finnish or Swedish train): the stop it's at (`at`) or going to next,
   * by id, worked out from the timetable (null once it has arrived); the time zone its times are
   * read in; and how often to ask again, ms, for fresh estimates.
   */
  next?: string | null;
  at?: boolean;
  timeZone?: string;
  refreshMs?: number;
}

/** A stop on a route: its name and position, and for a journey with a timetable, its times, platform and whether it's cancelled. */
export interface TransitStop {
  name: string;
  lat: number;
  lon: number;
  arrival?: StopTime | null;
  departure?: StopTime | null;
  track?: string | null;
  cancelled?: boolean;
}

/**
 * Kinds of vehicle a position can be, each with its own marker on the map (aircraft have theirs,
 * from `aircraft`). Subway and train are both trains: a subway's cars are shorter and blunt-ended.
 */
export const VEHICLE_KINDS = ["car", "truck", "bus", "tram", "subway", "train", "boat", "ferry", "ship", "tanker"] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];
export interface AircraftFacts {
  type: string | null;
  reg: string | null;
  category: string | null;
  altitude: number | null;
  ground: boolean;
  /**
   * How far it's banked, degrees, positive with its right wing down: from the aircraft's own Mode S
   * replies when a radar has asked for them (readsb's `roll`), or else worked out from how fast its
   * track turns (bankAngle()). Null when neither is known, and on the ground.
   */
  roll: number | null;
  /** How fast it climbs, metres a second, negative coming down; null when not known, and on the ground. */
  climb: number | null;
  /**
   * Where the flight goes, by its callsign, from the VRS standing data: its airports in order, the
   * first where it left and the last where it's going, any between them stops. Only when known and
   * the aircraft is near the way between them, since the data is crowd-sourced and can be out of date.
   */
  route?: RouteAirport[];
}

/** An airport on a flight's route. */
export interface RouteAirport {
  /** ICAO code (GMMN), or IATA when it has none. */
  code: string;
  /** IATA code (CMN), shown to people: the one on tickets and departure boards. */
  iata: string | null;
  name: string;
  /** The city or town it serves. */
  city: string | null;
  /** ISO 3166 country code. */
  country: string | null;
  lat: number;
  lon: number;
}

/** The most airports a route has: a few stops at most. */
export const ROUTE_MAX_AIRPORTS = 8;
export interface PriceTick {
  price: number;
}
export const STATUS_LEVELS = ["info", "warning", "critical"] as const;
export type StatusLevel = (typeof STATUS_LEVELS)[number];
export interface StatusEvent {
  level: StatusLevel;
  text: string;
}
export interface Counter {
  value: number;
  /** What it counts ("riders today"). */
  label: string | null;
}
export interface FeedPayloads {
  geo_point: GeoPoint;
  price_tick: PriceTick;
  status_event: StatusEvent;
  counter: Counter;
}

/**
 * One piece of live data, as every feed sends it whatever its source: which feed, what kind, the
 * thing it's about (`key`: a vehicle, a symbol, an alert), when (ms since 1970), and the data.
 */
export type FeedEvent<K extends FeedKind = FeedKind> = K extends FeedKind
  ? { feedId: string; kind: K; key: string; ts: number; payload: FeedPayloads[K] }
  : never;

/** A new widget's size, in world units. */
export const WIDGET_DEFAULT_SIZE: Record<WidgetView, { w: number; h: number }> = {
  map: { w: 480, h: 360 },
  chart: { w: 480, h: 280 },
  table: { w: 420, h: 300 },
  kpi: { w: 260, h: 180 },
  "3d": { w: 480, h: 360 },
};

/**
 * A live data widget on a canvas: a feed, shown one way. The widget is saved; the feed's data
 * isn't (the server keeps recent data in memory, and sends it with feed.snapshot and feed.batch).
 */
export interface Widget {
  id: string;
  canvasId: string;
  /** Top left corner and size, in world coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  feedId: string;
  view: WidgetView;
  /** The one key it shows (a symbol, for a KPI or chart), or null for all of them. */
  key: string | null;
  /** Stacking order among the canvas's notes, diagrams and widgets: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** A new 3D model's width and height, in world units. */
export const MODEL_DEFAULT_SIZE = 280;

/** A model being made by an AI service, or that was (the assistant's create_3d_model tool). */
export interface ModelGeneration {
  /** What the service was asked for. */
  prompt: string;
  status: "working" | "ready" | "failed";
  /** How far along it is while working, 0 to 100, as the service says. */
  progress: number;
  /** Why it couldn't be made, when failed. */
  error: string | null;
}

/**
 * A 3D model on a canvas: a shape from the model library (MODEL_ASSETS in shared/modelLibrary.ts,
 * a glTF file each), in a colour and finish, and reshaped. Anyone who can comment can change or
 * delete it.
 */
export interface CanvasModel {
  id: string;
  canvasId: string;
  /** Top left corner and size, in world coordinates. The model is fitted inside. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its shape in the library (modelAsset()), one someone uploaded (uploadedAssetId()), or one made to order: generatedAssetId() when it's ready, PENDING_ASSET before. */
  assetId: string;
  /** The name of one made to order ("Elephant teapot") or uploaded (its file's name); null for a library model. */
  name: string | null;
  /** How a model made to order was asked for and is coming along; null for a library model, or a copy of a made one. */
  generation: ModelGeneration | null;
  /**
   * The one part of the library model it shows (a part id in the library's `parts`: a bar stool's
   * seat), taken out of a whole one with model.extract; null for the whole model. It's drawn on its
   * own, fitted to its frame, and reshaped and pulled apart on its own.
   */
  part: string | null;
  /**
   * The one piece of its part it shows (a stool's legs' third), numbered from 0 as findPieces() finds
   * them (the library's `pieces` for the part), taken out of a part model with model.extract; null
   * for the whole part (or a whole model).
   */
  piece: number | null;
  /** "#rrggbb". Not used for a model with parts (furniture), which has `materials` instead. */
  color: string;
  finish: Finish;
  /**
   * What each of its parts is made of, for a model with parts (furniture): part id (the library's
   * `parts`) to material id (MODEL_MATERIALS), one for every part. Empty for a model without parts.
   */
  materials: Record<string, string>;
  /** Drawn as a wireframe: the edges of its triangles only, in its colour (or each part's material's). New ones false. */
  wireframe: boolean;
  /**
   * How far its pieces are pulled apart, 0 (together; new ones) to 1 (EXPLODE_LIMITS): each part, and
   * each piece of a part that doesn't touch the rest, moves away from the centre.
   */
  explode: number;
  /** How it's stretched, pinched, twisted and bulged (DEFAULT_SHAPE for none). */
  shape: ModelShape;
  /** Which way it faces (DEFAULT_ORIENTATION for a new one). It doesn't turn by itself. */
  orientation: ModelOrientation;
  /** Stacking order among the canvas's notes, diagrams, widgets and models: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** A new checklist's width, in world units. */
export const CHECKLIST_DEFAULT_WIDTH = 280;

/** One task of a checklist. Its id is made by the client that adds it, unique within the checklist. */
export interface ChecklistTask {
  id: string;
  text: string;
  done: boolean;
}

/**
 * A checklist on a canvas: a title and tasks, each with a checkbox. Anyone who can comment can
 * tick its tasks, change them, move or delete it. Its height follows its tasks (checklistHeight()
 * in shared/checklist.ts).
 */
export interface Checklist {
  id: string;
  canvasId: string;
  /** Top left corner and width, in world coordinates. */
  x: number;
  y: number;
  w: number;
  title: string;
  tasks: ChecklistTask[];
  /** Stacking order among the canvas's notes, diagrams, widgets, models and checklists: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** The highlighter's colours. Drawn see-through (Strokes.tsx), so what's under them still shows. */
export const HIGHLIGHTER_COLORS = ["yellow", "green", "pink", "blue", "orange", "purple"] as const;
export type HighlighterColor = (typeof HIGHLIGHTER_COLORS)[number];
/** The highlighter's sizes: a stroke's thickness on screen when it's drawn, in pixels. Saved in world units (size ÷ zoom). */
export const HIGHLIGHTER_SIZES = [6, 12, 24, 40] as const;
/** The eraser's sizes: its width on screen, in pixels. Sent in world units (radius: size ÷ 2 ÷ zoom). */
export const ERASER_SIZES = [16, 32, 64] as const;

/**
 * A highlighter stroke on a canvas: a freehand line, drawn see-through. Anyone who can comment can
 * recolour, move or delete it. Its points are fixed once drawn.
 */
export interface Stroke {
  id: string;
  canvasId: string;
  /** Top left corner and size of the box around the line and its thickness, in world coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The line's points, relative to (x, y): x0, y0, x1, y1, … At least one point (a dot). */
  points: number[];
  color: HighlighterColor;
  /** Its thickness, in world units. */
  width: number;
  /** Stacking order among the canvas's notes, diagrams, widgets, models, checklists and strokes: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** A new video's size, in world units: a 16:9 picture under its title bar (VIDEO_HEADER in Videos.tsx). */
/** A new AI assistant's size, in world units. */
export const ASSISTANT_DEFAULT_SIZE = { w: 420, h: 480 } as const;

/** One message in an AI assistant's conversation: a question someone asked, or the answer to it. */
export interface AssistantMessage {
  id: string;
  role: "question" | "answer";
  text: string;
  /** Who asked: for an answer, the person whose API key paid for it. */
  author: string;
  /** An answer's provider and model, as the provider named it. */
  provider?: AiProvider;
  model?: string;
  /** An answer that is a problem instead ("Your OpenAI key was refused…"): shown as one. */
  error?: boolean;
  at: string;
}

/**
 * A canvas's AI assistant, shown in a panel of the app's, not on the canvas (its x, y, w, h and z are
 * from when it was an item, and unused): a conversation everyone on the canvas sees, about the canvas's
 * comments, notes, checklists and diagrams. Each question is answered by `provider` with the API
 * key of the signed-in person who asked it (src/server/apiKeys.ts), never the server's. One
 * question at a time: `pending` while it's being answered.
 */
export interface Assistant {
  id: string;
  canvasId: string;
  /** Top left corner and size, in world coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  provider: AiProvider;
  /** Oldest first, at most LIMITS.assistantMessagesMax. */
  messages: AssistantMessage[];
  /** Being answered: who asked, and when. */
  pending: { by: string; at: string } | null;
  /** Stacking order among the canvas's items: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export const VIDEO_DEFAULT_SIZE = { w: 480, h: 302 } as const;

/**
 * A video on a canvas: a link to a video on YouTube, Vimeo, Loom or Google Drive, or to a video
 * file, played from there by each browser (shared/video.ts). Nothing is uploaded. Playing isn't
 * shared: each person plays it on their own. Anyone who can comment can change or delete it.
 */
export interface Video {
  id: string;
  canvasId: string;
  /** Top left corner and size, in world coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The link, in its canonical form (parseVideoLink()'s `url`). */
  url: string;
  /** Stacking order among the canvas's items: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** The kinds of image file the server keeps: what an uploaded file must be (by its first bytes, not its name). Anything else a browser can open, it converts to WebP first. */
export const IMAGE_FILE_TYPES = ["png", "jpeg", "gif", "webp"] as const;
export type ImageFileType = (typeof IMAGE_FILE_TYPES)[number];

/** An uploaded image file's name, as the server gives it: its SHA-256 and its type. Served at /api/images/<file>. */
export const IMAGE_FILE = /^[0-9a-f]{64}\.(png|jpeg|gif|webp)$/;
/** The name of the file of a 3D model made to order or uploaded, a binary glTF, kept with the uploaded pictures and served at /api/models/<file>. */
export const GLB_FILE = /^[0-9a-f]{64}\.glb$/;
/** Any file kept with the uploads. */
export const UPLOAD_FILE = /^[0-9a-f]{64}\.(png|jpeg|gif|webp|glb)$/;

/** A new picture's longest side, in world units, at most: a bigger one is scaled down to it, keeping its shape. */
export const IMAGE_DEFAULT_EDGE = 480;

/**
 * A picture on a canvas: an image file someone uploaded (from a file, by pasting or by dropping
 * it), stored once by its content (`file`) however many canvases show it. Anyone who can comment
 * can move, resize or delete it.
 */
export interface CanvasImage {
  id: string;
  canvasId: string;
  /** Top left corner and size, in world coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The uploaded file (IMAGE_FILE), served at /api/images/<file>. */
  file: string;
  /** The file's name when it was added ("Pasted image" when it had none): its label, and its text for screen readers. */
  name: string;
  /** Stacking order among the canvas's items: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** The kinds of shape: a rectangle, an ellipse, a straight line, or a text box with no box drawn. */
/** `frame`: a named box that holds the items inside it (shared/frames.ts); it can't be turned, or become another type.
 * `path`: a freeform shape or line through points (shared/path.ts); it can't become another type either. */
export const SHAPE_TYPES = ["rect", "ellipse", "line", "text", "frame", "path"] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];
/** A colour a shape is drawn with: `#rrggbb`. */
export const SHAPE_COLOR = /^#[0-9a-f]{6}$/;
export const SHAPE_FONT_WEIGHTS = [400, 600, 700] as const;
export const SHAPE_ALIGNS = ["left", "center", "right"] as const;

/**
 * A shape or text box on a canvas (shapes.ts). One item kind for every type, so a new type is a
 * new `type`, not a new store. See DECISIONS.md (129) and docs-site/docs/technical/data-model.md, Shapes.
 */
/** How a frame arranges what's in it (auto-layout, shared/autoLayout.ts): one after the other, `gap` apart, `padding` from its edges. */
export interface FrameLayout {
  direction: (typeof LAYOUT_DIRECTIONS)[number];
  gap: number;
  padding: number;
  /** Across the row or column: at its top or left, in its middle, at its bottom or right, or stretched from one side to the other. */
  align: (typeof LAYOUT_ALIGNS)[number];
  /** Along it: as long as what's in it needs (`fit`), or as long as the frame's been made, and longer only if it has to be (`fixed`). */
  length: (typeof LAYOUT_LENGTHS)[number];
  /** Along a fixed length: where the items stand, `between` with the room to spare shared between them, or `stretch`ed to fill it evenly. */
  justify: (typeof LAYOUT_JUSTIFIES)[number];
  /** Goes on in a new line when there's no more room; always with a fixed length. The frame is then as big across as its lines. */
  wrap: boolean;
}
/** The size an item had before a frame's layout stretched it, by its id: only the side that's stretched. */
export type OwnSizes = Record<string, { w?: number; h?: number }>;
/**
 * What an item of a linked copy can have of its own, by its kind: its words and colours. The rest comes from the
 * component. Pictures, videos, widgets and 3D models have nothing of their own.
 */
export const OWN_FIELDS = {
  shape: ["text", "fill", "stroke", "textColor"],
  note: ["text", "color"],
  checklist: ["title", "tasks"],
  diagram: ["source"],
  stroke: ["color"],
  image: [],
  video: [],
  widget: [],
  model: [],
} as const satisfies Record<AddedItem["kind"], readonly string[]>;
/** `w`: the copy itself can have a width of its own, if its component is laid out so that it can. */
export type OwnField = (typeof OWN_FIELDS)[AddedItem["kind"]][number] | "w" | "ownColours";
/** Values for some of them. */
export type OwnValues = Partial<
  Pick<Shape, "text" | "fill" | "stroke" | "textColor" | "fillName" | "strokeName" | "textColorName" | "w" | FillPart> &
    Pick<Checklist, "title" | "tasks"> &
    Pick<Diagram, "source"> & { color: string; ownColours: OwnColoursPatch }
>;
/**
 * A linked copy's items by the component's item each stands for, both frames included, and what each has of its own. `w`: on the
 * copy's frame, the width it was given, though what's in it may need more.
 */
export type CopyParts = Record<string, { id: string; own: OwnField[]; w?: number }>;
/** Changes to what some of a linked copy's items have of their own: values to have, and fields to follow the component in again. */
export type OwnChange = { id: string; own?: OwnValues; follow?: OwnField[] };
export const LAYOUT_DIRECTIONS = ["row", "column"] as const;
export const LAYOUT_ALIGNS = ["start", "center", "end", "stretch"] as const;
export const LAYOUT_LENGTHS = ["fit", "fixed"] as const;
export const LAYOUT_JUSTIFIES = ["start", "center", "end", "between", "stretch"] as const;

export interface Shape {
  id: string;
  canvasId: string;
  type: ShapeType;
  /** Top left corner and size, in world units. A line goes from (x, y) to (x + w, y + h), so w and h may be 0 or negative. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Turned about its middle, in whole degrees, 0 to 359. */
  rotation: number;
  /** `#rrggbb`, or null for none (a frame's: the theme's card colour). */
  fill: string | null;
  /**
   * How solid its fill is, or the colour of a line or open path: from LIMITS.shapeOpacityMin to 1. Its text and a box's outline are
   * always solid, and so is a frame without a fill. It goes with the fill: in a linked copy the two are one thing.
   */
  fillOpacity: number;
  /**
   * The colour its fill fades to, `#rrggbb`, or null for none (shared/fade.ts); only seen on what has a fill and an inside. With the
   * named colour it comes from, if any; how solid it is, 0 to 1; the way it goes, in degrees, 0 up and 90 to the right; and
   * where it starts and ends, in percent of the way over the shape. All go with the fill, as `fillOpacity` does.
   */
  fade: string | null;
  fadeName: string | null;
  fadeOpacity: number;
  fadeAngle: number;
  fadeFrom: number;
  fadeTo: number;
  /** `#rrggbb`, or null: none for a box or closed path, the theme's text colour for a line or open path. */
  stroke: string | null;
  strokeWidth: number;
  /** A rectangle's corners, in world units. */
  radius: number;
  /** Text inside the shape; a text box's whole content; a frame's name, shown above it; a path's name, not drawn. Plain text. */
  text: string;
  fontSize: number;
  fontWeight: (typeof SHAPE_FONT_WEIGHTS)[number];
  align: (typeof SHAPE_ALIGNS)[number];
  /** `#rrggbb`, or null for the theme's text colour. */
  textColor: string | null;
  /**
   * The named colours its fill, stroke and textColor come from (Canvas.colours), by their ids; null for ordinary colours.
   * One that isn't on the canvas any more counts for nothing (shared/colours.ts).
   */
  fillName: string | null;
  strokeName: string | null;
  textColorName: string | null;
  /** A frame's own values for the canvas's named colours, by their ids: what's in it takes these. Null for none, and other types. */
  ownColours: Record<string, string> | null;
  /** A frame's auto-layout, or null: what's in it stays where it's put. Always null for other types. */
  layout: FrameLayout | null;
  /**
   * The items a frame's layout stretches, with the size each gets back when it's taken out. Without a size, those it keeps where
   * another frame lies too, or itself when it lies in one but isn't in it (shared/frames.ts). Worked out by the server; null for none.
   */
  ownSizes: OwnSizes | null;
  /**
   * A path's points, x0, y0, x1, y1, …, the leftmost at x 0 and the topmost at y 0, drawn stretched to w × h
   * (shared/path.ts): resizing doesn't change them. Null for other types.
   */
  points: number[] | null;
  /**
   * A path's curves: each point's two handles, as steps from it, in x, in y, out x, out y (shared/path.ts), 0, 0 for
   * none, in the same measure as `points`. Null when every side is straight, and for other types.
   */
  curves: number[] | null;
  /**
   * Where a closed path's other outlines start, by the place in the list of their first point: a hole when it goes round the
   * other way from the outline it's in (shared/path.ts). Null when there's only one, and for other types.
   */
  starts: number[] | null;
  /** Whether a path goes back to its first point, and so has an inside, for its fill. False for other types. */
  closed: boolean;
  /** Whether resizing a frame by hand resizes what's in it too, as a drawing (shared/scaleFrame.ts). False for other types. */
  scales: boolean;
  /** Whether a frame cuts off what sticks out of it (client/canvas/cuts.ts). False for other types. */
  clips: boolean;
  /** A frame that's a component: its linked copies follow it (shared/components.ts). Set by the server. False for other types. */
  component: boolean;
  /** A linked copy's component, by its id, though that may be deleted; null for others. Set by the server. */
  copyOf: string | null;
  /** A linked copy's items; also a detached one's, to link it again. Set by the server; null for others. */
  parts: CopyParts | null;
  /** Stacking order among the canvas's items: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** A shape's fields that only the server sets. */
export type ShapeServerField = "id" | "canvasId" | "ownSizes" | "component" | "copyOf" | "parts" | "createdBy" | "createdAt" | "updatedBy" | "updatedAt";

/** The fields a shape.create or shape.update can set: everything but its id, canvas and who and when. */
export type ShapeFieldsInput = Partial<Omit<Shape, ShapeServerField | "ownColours">> & {
  /** Changes to a frame's own values: those given, where null takes one away. Null takes them all away. */
  ownColours?: OwnColoursPatch;
};

/** A new diagram's size, in world units, until its first drawing sets its own. */
export const DIAGRAM_DEFAULT_SIZE = { w: 480, h: 320 } as const;

/**
 * A Mermaid diagram on a canvas: its source, in Mermaid's text format (what a .mmd file holds),
 * drawn by each browser. Anyone who can comment can change or delete it.
 */
export interface Diagram {
  id: string;
  canvasId: string;
  /** Top left corner and size, in world coordinates. The drawing is fitted inside. */
  x: number;
  y: number;
  w: number;
  h: number;
  source: string;
  /** Stacking order among the canvas's notes and diagrams: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** Sticky note colours, in toolbar order: keys 1 to 6 pick them. */
export const NOTE_COLORS = ["yellow", "orange", "pink", "purple", "blue", "green"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

/** A sticky note's width and height, in world units: a fixed square. */
export const NOTE_SIZE = 200;

/** A sticky note someone added to a canvas. Anyone who can comment can change or delete it. */
export interface Note {
  id: string;
  canvasId: string;
  /** Top left corner, in world coordinates; the note is NOTE_SIZE square. */
  x: number;
  y: number;
  text: string;
  color: NoteColor;
  /** Stacking order among the canvas's notes and diagrams: higher is on top (see shared/layers.ts). */
  z: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/**
 * Where a thread is pinned, in canvas (world) coordinates, so the pin stays put
 * however the canvas is panned or zoomed. `objectId` names the canvas item the
 * pin was dropped on, or is null for empty canvas.
 */
export interface Anchor {
  objectId: string | null;
  x: number;
  y: number;
  /**
   * The commenter's zoom when they placed the pin, so others can open the
   * comment at the same zoom. Null for pins placed before zoom was saved.
   */
  zoom: number | null;
}

/** A point in world coordinates (the canvas at 100%), the same for everyone whatever their pan and zoom. */
export interface Point {
  x: number;
  y: number;
}

/** Someone else's mouse pointer on the canvas. `id` is per connection, so two tabs with the same name are two cursors. */
export interface RemoteCursor extends Point {
  id: string;
  author: string;
  /** What an AI assistant's pointer is doing ("adding a note"), shown after its name for a few seconds. People's pointers have none. */
  status?: string;
}

/** Marks an AI assistant's name, before it: "✨ Ada's assistant" (server/agents.ts). Its pointer glides to what it changes. */
export const AGENT_MARK = "✨";

/** The name an AI assistant acting for `owner` is shown with: "✨ Ada's assistant". */
export const agentNameFor = (owner: string) => `${AGENT_MARK} ${owner}'s assistant`;

/** Whether a name is an AI assistant's, shown on a canvas while it works there through the MCP endpoint. */
export const isAgentName = (author: string) => author.startsWith(`${AGENT_MARK} `);

/** Marks a robot user's name, before the first name: "🤖 Ada". */
export const ROBOT_MARK = "🤖";

/** How long the outline around items an assistant just changed shows, in ms. */
export const AGENT_FLASH_MS = 1500;

/** An item an AI assistant is working on, and the assistant's name: other assistants can't change it meanwhile. */
export interface ItemClaim {
  itemId: string;
  by: string;
}

/** A box on the canvas, in world coordinates: its top left corner and size. */
export interface WorldBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Comment {
  id: string;
  /** null for a top-level comment in the thread; otherwise the comment replied to. */
  parentId: string | null;
  author: string;
  body: string;
  createdAt: string;
  /** Set when the author edits the text. */
  editedAt: string | null;
  /** Usernames that liked this comment. */
  likes: string[];
  /** Soft-deleted: kept as a placeholder because it still has replies. */
  deleted: boolean;
}

/** Something that happened to a thread, shown in its conversation. Not a comment: it can't be replied to, liked or deleted. */
export interface ThreadEvent {
  /** "moved": its pin was moved (a new anchor). */
  type: "resolved" | "reopened" | "moved";
  /** Who did it. */
  by: string;
  at: string;
}

/**
 * What a canvas starts with: "blank" only the grid, for comments; the others a set of items
 * (TEMPLATE_ITEMS in src/client/canvas/items.tsx). "demo" is the original placeholder set.
 */
export const CANVAS_TEMPLATES = ["blank", "demo", "shapes", "planets", "ceramics", "workshop"] as const;
export type CanvasTemplate = (typeof CANVAS_TEMPLATES)[number];

/** The canvas that existed before there could be several. Threads saved before then belong to it. */
export const DEFAULT_CANVAS_ID = "demo";

/**
 * A canvas's background colours, for **Background and grid…** in its ⋯ menu. "default" follows the
 * light or dark theme (`--bg`); the others are fixed colours, the same in both themes. `dark` marks
 * those that need a light grid.
 */
export const CANVAS_BACKGROUNDS = [
  { id: "default", name: "Default", hex: null, dark: false },
  { id: "white", name: "White", hex: "#ffffff", dark: false },
  { id: "grey-1", name: "Light grey", hex: "#f1f3f5", dark: false },
  { id: "grey-2", name: "Grey", hex: "#dee2e6", dark: false },
  { id: "grey-3", name: "Mid grey", hex: "#adb5bd", dark: false },
  { id: "grey-4", name: "Dark grey", hex: "#495057", dark: true },
  { id: "grey-5", name: "Charcoal", hex: "#25282c", dark: true },
  { id: "black", name: "Black", hex: "#000000", dark: true },
  { id: "cream", name: "Cream", hex: "#fdf6e3", dark: false },
  { id: "peach", name: "Peach", hex: "#fdebdc", dark: false },
  { id: "pink", name: "Pink", hex: "#fce8ee", dark: false },
  { id: "lavender", name: "Lavender", hex: "#eee9fb", dark: false },
  { id: "sky", name: "Sky", hex: "#e3f0fb", dark: false },
  { id: "mint", name: "Mint", hex: "#e3f5ea", dark: false },
] as const;
export type CanvasBackground = (typeof CANVAS_BACKGROUNDS)[number]["id"];
export const CANVAS_BACKGROUND_IDS: readonly CanvasBackground[] = CANVAS_BACKGROUNDS.map((b) => b.id);

/**
 * Pictures that can fill a canvas's background, behind its grid and items, for **Background and
 * grid…**: drawn for the app (public/wallpapers/<id>.svg, by `npm run wallpapers`), the same in both
 * themes. The picture stays put while the canvas pans and zooms, as a desktop's does. `dark` marks
 * those that need a light grid and captions.
 */
export const CANVAS_WALLPAPERS = [
  { id: "dawn", name: "Mountain dawn", dark: false },
  { id: "ocean", name: "Ocean sunset", dark: false },
  { id: "dunes", name: "Desert dunes", dark: false },
  { id: "forest", name: "Misty forest", dark: false },
  { id: "lake", name: "Still lake", dark: false },
  { id: "bloom", name: "Bloom", dark: false },
  { id: "aurora", name: "Aurora", dark: true },
  { id: "cosmos", name: "Cosmos", dark: true },
] as const;
export type CanvasWallpaper = (typeof CANVAS_WALLPAPERS)[number]["id"];
export const CANVAS_WALLPAPER_IDS: readonly CanvasWallpaper[] = CANVAS_WALLPAPERS.map((w) => w.id);
/**
 * A canvas's background picture: one drawn for the app (CANVAS_WALLPAPERS), or a picture of its
 * own, an uploaded image file's name (IMAGE_FILE, served at /api/images/<file>).
 */
export type CanvasWallpaperChoice = CanvasWallpaper | (string & {});
/** Whether a background picture is an uploaded file rather than one of CANVAS_WALLPAPERS. */
export const isWallpaperFile = (wallpaper: string | null): wallpaper is string => wallpaper !== null && IMAGE_FILE.test(wallpaper);

/** A canvas's grid: dots (the default), lines, or none. */
export const CANVAS_GRIDS = ["dots", "lines", "none"] as const;
export type CanvasGrid = (typeof CANVAS_GRIDS)[number];
export const CANVAS_GRID_NAMES: Record<CanvasGrid, string> = { dots: "Dots", lines: "Lines", none: "None" };

/** The grid's spacing in world pixels: what items snap to with snap to grid on. */
export const GRID_SIZE = 24;

/** A canvas's look and snapping, set with canvas.options. */
export type CanvasOptions = Pick<Canvas, "background" | "wallpaper" | "grid" | "snap">;
export const DEFAULT_CANVAS_OPTIONS: CanvasOptions = { background: "default", wallpaper: null, grid: "dots", snap: false };

export interface Canvas {
  id: string;
  name: string;
  template: CanvasTemplate;
  createdAt: string;
  /** The owner, who can lock and delete it. Null for the default canvas, which nobody created. */
  createdBy: string | null;
  /** Read-only for everyone but the owner. */
  locked: boolean;
  /** A picture of the canvas's items, without comments, served at /thumbnails/<id>. Null until captured. */
  thumbnail: CanvasThumbnail | null;
  /** Robot users (0 to LIMITS.robotsMax): pretend people whose pointers move around while someone has the canvas open. */
  robots: number;
  /** Its background colour (CANVAS_BACKGROUNDS). */
  background: CanvasBackground;
  /** A picture over the background colour: one of CANVAS_WALLPAPERS, an uploaded file's name (isWallpaperFile()), or none. */
  wallpaper: CanvasWallpaperChoice | null;
  grid: CanvasGrid;
  /** Whether items dragged or placed on it snap to the grid (GRID_SIZE), whether the grid shows or not. */
  snap: boolean;
  /** Items not shown, for everyone, by id (items.flags). Only the layers panel lists them. */
  hiddenItems: string[];
  /** Items nobody can change, move or delete until they're unlocked, by id (items.flags). Their layer can still change. */
  lockedItems: string[];
  /** Its named colours, which shapes can take theirs from (colour.put). */
  colours: NamedColour[];
}

/** A colour with a name: change it, and all that uses it changes (shared/colours.ts). */
export interface NamedColour {
  id: string;
  /** At most LIMITS.colourNameMax characters; no two on a canvas have the same. */
  name: string;
  /** `#rrggbb`. */
  value: string;
}

export const THUMBNAIL_TYPES = ["webp", "png", "jpeg"] as const;
export type ThumbnailType = (typeof THUMBNAIL_TYPES)[number];

export interface CanvasThumbnail {
  /** Fingerprint of the items it shows: a client captures a new one when its items' fingerprint differs. */
  key: string;
  /** When it was saved; also makes its address change, so browsers don't show an old one. */
  at: string;
  type: ThumbnailType;
}

/** Where a canvas's thumbnail is served. */
export const thumbnailUrl = (canvasId: string, t: CanvasThumbnail) => `/thumbnails/${encodeURIComponent(canvasId)}?v=${encodeURIComponent(t.at)}`;

/** A canvas as listed on the index: with its thread counts and when anything last changed. */
export interface CanvasSummary extends Omit<Canvas, "hiddenItems" | "lockedItems" | "colours"> {
  threads: number;
  open: number;
  /** The latest of the canvas's creation and its threads' updates. */
  updatedAt: string;
  /** Who has the canvas open now, by name, sorted. */
  online: string[];
}

export interface Thread {
  id: string;
  /** The canvas it's pinned on. */
  canvasId: string;
  createdAt: string;
  updatedAt: string;
  /** Where the thread is pinned. Every thread has one. */
  anchor: Anchor;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  comments: Comment[];
  /** Resolving and reopening, oldest first. */
  events: ThreadEvent[];
}

/** Colours offered when choosing a username. Each has ≥4.5:1 contrast with its letter colour. */
export const AVATAR_COLORS = [
  { name: "Red", value: "#d93636" },
  { name: "Orange", value: "#e8590c" },
  { name: "Amber", value: "#f5b301" },
  { name: "Lime", value: "#82c91e" },
  { name: "Green", value: "#237032" },
  { name: "Teal", value: "#0b7285" },
  { name: "Sky", value: "#4dabf7" },
  { name: "Blue", value: "#3a5bd9" },
  { name: "Violet", value: "#7048e8" },
  { name: "Pink", value: "#d6336c" },
  { name: "Brown", value: "#8d5a3b" },
  { name: "Slate", value: "#495057" },
] as const;

/** Avatar colours are 6-digit hex, e.g. "#3a5bd9". */
export const AVATAR_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

/** Username → avatar colour, for everyone who has chosen one. */
export type Avatars = Record<string, string>;

/**
 * A personal access token, as its owner sees it in the **AI access** dialog (GET /api/tokens):
 * never the token itself, which is shown once when it's made (src/server/tokens.ts).
 */
/**
 * What an access token lets an AI assistant do, as its owner: `comment` adds comments and replies,
 * resolves threads and adds sticky notes; `edit` also adds, changes, moves, deletes and restores
 * notes, checklists, diagrams, shapes and 3D models, moves, resizes, layers, deletes and restores every other item, and undoes them. Tokens made before scopes existed are `comment`.
 */
export const TOKEN_SCOPES = ["comment", "edit"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export interface AccessToken {
  id: string;
  /** What it's for, such as "Claude Code on my laptop". */
  name: string;
  /**
   * The one word its owner mentions it by in a comment, "@Cursor" for "Cursor", so an agent using this
   * token hears about it (get_mentions); null if it has none. Unique among the owner's tokens.
   */
  handle: string | null;
  /** What it lets an assistant do (TOKEN_SCOPES). */
  scope: TokenScope;
  /** The token's last 4 characters, to tell tokens apart. */
  hint: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

/** Where someone signed in from. */
export type AuthProvider = "google" | "github";
/** A signed-in person's provider and picture (an https URL from Google or GitHub, or null). */
export interface AccountInfo {
  provider: AuthProvider;
  picture: string | null;
}
/** Name → account, for everyone who has signed in. Their names are theirs alone. */
export type Accounts = Record<string, AccountInfo>;

/** Thread id → names of the people writing a comment in it now. Not stored. */
export type Typing = Record<string, string[]>;

/** What a history entry records. */
export type HistoryType =
  | "canvas.created"
  | "canvas.copied"
  | "canvas.opened"
  | "canvas.renamed"
  | "canvas.locked"
  | "canvas.unlocked"
  | "canvas.background"
  | "canvas.wallpaper"
  | "canvas.grid"
  | "canvas.snap"
  | "thread.created"
  | "thread.moved"
  | "thread.resolved"
  | "thread.reopened"
  | "threads.resolved"
  | "threads.reopened"
  | "thread.deleted"
  | "thread.restored"
  | "comment.added"
  | "comment.edited"
  | "comment.deleted"
  | "comment.restored"
  | "note.added"
  | "note.edited"
  | "note.recoloured"
  | "note.moved"
  | "note.deleted"
  | "note.restored"
  | "diagram.added"
  | "diagram.edited"
  | "diagram.moved"
  | "diagram.deleted"
  | "diagram.restored"
  | "widget.added"
  | "widget.edited"
  | "widget.moved"
  | "widget.resized"
  | "widget.deleted"
  | "widget.restored"
  | "model.added"
  | "model.generated"
  | "model.edited"
  | "model.reshaped"
  | "model.turned"
  | "model.moved"
  | "model.resized"
  | "model.deleted"
  | "model.restored"
  | "model.extracted"
  | "checklist.added"
  | "checklist.edited"
  | "checklist.ticked"
  | "checklist.unticked"
  | "checklist.moved"
  | "checklist.deleted"
  | "checklist.restored"
  | "stroke.added"
  | "stroke.recoloured"
  | "stroke.moved"
  | "stroke.deleted"
  | "stroke.restored"
  | "video.added"
  | "video.changed"
  | "video.moved"
  | "video.resized"
  | "video.deleted"
  | "video.restored"
  | "image.added"
  | "image.moved"
  | "image.resized"
  | "image.deleted"
  | "image.restored"
  | "shape.added"
  | "shape.edited"
  | "shape.moved"
  | "shape.resized"
  | "shape.deleted"
  | "shape.restored"
  | "component.made"
  | "component.unmade"
  | "component.copied"
  | "component.reset"
  | "component.detached"
  | "component.attached"
  | "assistant.added"
  | "assistant.changed"
  | "assistant.moved"
  | "assistant.resized"
  | "assistant.deleted"
  | "assistant.restored"
  | "assistant.asked"
  | "assistant.cleared"
  | "stroke.erased"
  | "items.added"
  | "items.hidden"
  | "items.shown"
  | "items.locked"
  | "items.unlocked"
  | "colour.added"
  | "colour.changed"
  | "colour.renamed"
  | "colour.deleted";

/** Which release the server runs (src/server/release.ts). */
export interface Release {
  /** "v1.2.3", or null until GitHub has the release (or in development). */
  version: string | null;
  /** The release's page on GitHub, or null. */
  url: string | null;
  /** The deployed commit, short; null in development. */
  commit: string | null;
}

/** A canvas, by id and name. */
export interface CanvasRef {
  id: string;
  name: string;
}

/** A history entry in a person's activity, with the canvas it happened on. */
export interface PersonEntry extends HistoryEntry {
  canvasId: string;
  canvasName: string;
}

/** One change to a canvas, for its history. */
export interface HistoryEntry {
  id: string;
  type: HistoryType;
  at: string;
  /** Who did it; null for the default canvas's creation, which nobody did. */
  by: string | null;
  /** The thread it's about, if any (it may since have been deleted). */
  threadId?: string;
  /** The sticky note it's about, if any (note.*). `subject` is then the note's first words. */
  noteId?: string;
  /** The diagram it's about, if any (diagram.*). `subject` is then its title, or its first line. */
  diagramId?: string;
  /** The widget it's about, if any (widget.*). `subject` is then its feed's name and view. */
  widgetId?: string;
  /** The 3D model it's about, if any (model.*). `subject` is then its library name ("Torus knot"). */
  modelId?: string;
  /** The checklist it's about, if any (checklist.*). `subject` is then its title; for checklist.ticked and unticked, `to` is the task. */
  checklistId?: string;
  /** The highlighter stroke it's about, if any (stroke.*). Strokes one person draws in a row are one stroke.added entry, about the first. */
  strokeId?: string;
  /** The video it's about, if any (video.*). `subject` is then its name ("YouTube video"). */
  videoId?: string;
  /** The picture it's about, if any (image.*). `subject` is then its name. */
  imageId?: string;
  /** The shape or text box it's about, if any (shape.*). `subject` is then its text's first words, or its type. */
  shapeId?: string;
  /** The AI assistant it's about, if any (assistant.*). assistant.asked: the question's first words, in `to`; assistant.changed: the old and new provider. */
  assistantId?: string;
  /** The thread's first words when it happened, to recognise it. */
  subject?: string;
  /** canvas.renamed: the old and new names. canvas.background, canvas.wallpaper and canvas.grid: the old and new names ("None" for no picture) ("Default", "Sky"; "Dots", "Lines"). canvas.snap: "on" or "off", in `to`. comment.added and comment.edited: the comment's first words, in `to`. */
  from?: string;
  to?: string;
  /** threads.resolved, threads.reopened, and items.added, hidden, shown, locked and unlocked: how many. `subject` is then the item's words, if it's one. */
  count?: number;
  /**
   * False for entries rebuilt from the threads, for the time before the canvas's changes were
   * recorded: what threads keep (comments, replies, edits, resolves, moves), without renames,
   * locks or deleted threads.
   */
  recorded: boolean;
}

/** A new item in items.create: its kind's own create message, without a request id. AI assistants aren't added this way. */
export type NewItemMessage = ClientMessage extends infer M ? (M extends { type: `${ItemsKind}.create` } ? Omit<M, "requestId"> : never) : never;
type ItemsKind = "note" | "diagram" | "widget" | "model" | "checklist" | "stroke" | "video" | "image" | "shape";

/** An item of any kind with its kind, as items.added carries them. */
export type AddedItem =
  | { kind: "note"; item: Note }
  | { kind: "checklist"; item: Checklist }
  | { kind: "diagram"; item: Diagram }
  | { kind: "shape"; item: Shape }
  | { kind: "image"; item: CanvasImage }
  | { kind: "video"; item: Video }
  | { kind: "widget"; item: Widget }
  | { kind: "model"; item: CanvasModel }
  | { kind: "stroke"; item: Stroke };

/** One item's new place or layer in items.update: `x` and `y` together, `z`, or both. */
export interface ItemPlacementChange {
  id: string;
  x?: number;
  y?: number;
  z?: number;
}

/** One item in frame.scale: where it goes, and the measures of its own that change with its size (all but x and y only for what has them). */
export interface ScaledItem {
  id: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  strokeWidth?: number;
  radius?: number;
  fontSize?: number;
  layout?: FrameLayout;
}

/** Whether one item is hidden or locked, in items.flags: either or both. */
export interface ItemFlagChange {
  id: string;
  hidden?: boolean;
  locked?: boolean;
}

export type ClientMessage =
  /**
   * `canvasId`: the canvas to join, for its threads, presence and typing. Without it the
   * connection is on the index, and gets the list of canvases instead.
   */
  | { type: "hello"; author: string; color?: string; canvasId?: string }
  /** `requestId` is echoed on the `canvas.upsert` (or `error`) to the sender, as for thread.create. */
  | { type: "canvas.create"; name: string; template: CanvasTemplate; robots?: number; requestId?: string }
  /** A copy of a canvas, owned by the sender: its type, robots, sticky notes, diagrams, widgets, models, checklists, highlighter strokes, videos and pictures, not its comments. Answered with canvas.upsert. */
  | { type: "canvas.copy"; canvasId: string; requestId?: string }
  /**
   * A new canvas from a file, owned by the sender. `openId` is the answer to POST /api/canvas-files, which was sent the file: it
   * can be used once, within 5 minutes. Answered with canvas.upsert. See shared/canvasFile.ts.
   */
  | { type: "canvas.open"; openId: string; requestId?: string }
  | { type: "canvas.rename"; canvasId: string; name: string; requestId?: string }
  /**
   * Changes a canvas's background colour, its picture (wallpaper: null for none), grid or snapping
   * (any of them). Anyone, unless it's locked. Answered with canvas.upsert (or ok, when nothing changed).
   */
  | {
      type: "canvas.options";
      canvasId: string;
      background?: CanvasBackground;
      wallpaper?: CanvasWallpaperChoice | null;
      grid?: CanvasGrid;
      snap?: boolean;
      requestId?: string;
    }
  /** Owner only. */
  | { type: "canvas.lock"; canvasId: string; locked: boolean; requestId?: string }
  /** Owner only: deletes the canvas and all its threads. */
  | { type: "canvas.delete"; canvasId: string }
  /**
   * A picture of the canvas's items: a `data:image/(webp|png|jpeg);base64,` URL, at most
   * LIMITS.thumbnailBytesMax bytes. `key` fingerprints the items it shows. On a locked canvas, owner only.
   */
  | { type: "canvas.thumbnail"; canvasId: string; key: string; image: string }
  /**
   * `requestId` is optional and chosen by the client. The server echoes it, to the sender only,
   * on the resulting `thread.upsert` or `error`, so the client can tell which thread is its own.
   */
  | { type: "thread.create"; body: string; anchor: Anchor; requestId?: string }
  | { type: "comment.add"; threadId: string; parentId: string | null; body: string; requestId?: string }
  | { type: "comment.edit"; threadId: string; commentId: string; body: string; requestId?: string }
  | { type: "comment.like"; threadId: string; commentId: string; requestId?: string }
  | { type: "comment.delete"; threadId: string; commentId: string; requestId?: string }
  /**
   * Brings back a comment its sender deleted, within LIMITS.trashTtlMs: the server keeps a copy
   * (with the whole thread, if deleting it removed the thread). Used by undo.
   */
  | { type: "comment.restore"; threadId: string; commentId: string; requestId?: string }
  | { type: "thread.resolve"; threadId: string; resolved: boolean; requestId?: string }
  /**
   * Resolves many threads in one request (or reopens them, with `resolved: false`, to undo it):
   * those that change are changed, missing ones and ones already that way are skipped. Answered
   * with one threads.upsert (the sender's carries `requestId`).
   */
  | { type: "threads.resolve"; threadIds: string[]; resolved?: boolean; requestId?: string }
  /**
   * Moves a thread's pin: a new anchor (position, item and zoom). Its starter or the canvas's
   * owner only. Answered with thread.upsert, which carries `requestId` to the sender.
   */
  | { type: "thread.move"; threadId: string; anchor: Anchor; requestId?: string }
  /** A new sticky note, top left at (x, y), empty. Answered with note.upsert. */
  /** `text`: only for a pasted copy, so it arrives with its words instead of empty and then filled. */
  | { type: "note.create"; x: number; y: number; color: NoteColor; text?: string; requestId?: string }
  /** Changes a note's text, colour or position (any of them). Answered with note.upsert. Comments pinned to the note move with it. */
  | { type: "note.update"; noteId: string; text?: string; color?: NoteColor; x?: number; y?: number; z?: number; requestId?: string }
  /** Deletes a note; the server keeps it for LIMITS.trashTtlMs, for note.restore. Answered with note.remove. */
  | { type: "note.delete"; noteId: string; requestId?: string }
  /** Brings back a note deleted in the last LIMITS.trashTtlMs (undo). Answered with note.upsert. */
  | { type: "note.restore"; noteId: string; requestId?: string }
  /**
   * A new Mermaid diagram, top left at (x, y), from its source (a .mmd file's text). `w` and `h`
   * default to DIAGRAM_DEFAULT_SIZE. Answered with diagram.upsert.
   */
  | { type: "diagram.create"; x: number; y: number; source: string; w?: number; h?: number; requestId?: string }
  /** Changes a diagram's source, position or size (any of them). Answered with diagram.upsert. Comments pinned to it move with it. */
  | { type: "diagram.update"; diagramId: string; source?: string; x?: number; y?: number; w?: number; h?: number; z?: number; requestId?: string }
  /** Deletes a diagram; the server keeps it for LIMITS.trashTtlMs, for diagram.restore. Answered with diagram.remove. */
  | { type: "diagram.delete"; diagramId: string; requestId?: string }
  /** Brings back a diagram deleted in the last LIMITS.trashTtlMs (undo). Answered with diagram.upsert. */
  | { type: "diagram.restore"; diagramId: string; requestId?: string }
  /**
   * A new live data widget, top left at (x, y). `view` must suit the feed's kind (VIEWS_FOR_KIND);
   * `w` and `h` default to WIDGET_DEFAULT_SIZE. Answered with widget.upsert, then feed.snapshot if
   * the canvas had no widget on that feed.
   */
  | { type: "widget.create"; x: number; y: number; feedId: string; view: WidgetView; key?: string | null; w?: number; h?: number; requestId?: string }
  /** Changes a widget's feed, view, key, position, size or layer (any of them). Answered with widget.upsert. Comments pinned to it move with it. */
  | {
      type: "widget.update";
      widgetId: string;
      feedId?: string;
      view?: WidgetView;
      key?: string | null;
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      z?: number;
      requestId?: string;
    }
  /** Deletes a widget; the server keeps it for LIMITS.trashTtlMs, for widget.restore. Answered with widget.remove. */
  | { type: "widget.delete"; widgetId: string; requestId?: string }
  /** Brings back a widget deleted in the last LIMITS.trashTtlMs (undo). Answered with widget.upsert. */
  | { type: "widget.restore"; widgetId: string; requestId?: string }
  /**
   * A new 3D model from the model library, top left at (x, y). `color`, `finish` and each part's
   * material (`materials`) default to the library's, `shape` to DEFAULT_SHAPE, `orientation` to
   * DEFAULT_ORIENTATION, `w` and `h` to MODEL_DEFAULT_SIZE. Answered with model.upsert.
   */
  | {
      type: "model.create";
      x: number;
      y: number;
      assetId: string;
      color?: string;
      finish?: Finish;
      materials?: Record<string, string>;
      wireframe?: boolean;
      explode?: number;
      shape?: ModelShape;
      orientation?: ModelOrientation;
      w?: number;
      h?: number;
      /** Only this part of the library model (a pasted copy of an extracted part); none or null for the whole. */
      part?: string | null;
      /** Only this piece of that part (a pasted copy of an extracted piece); none or null for the whole part. */
      piece?: number | null;
      /** The name of one uploaded, or a pasted copy of one made to order. */
      name?: string | null;
      requestId?: string;
    }
  /**
   * Changes a model's shape in the library, colour, finish, parts' materials, wireframe, explosion, reshaping, orientation,
   * position, size or layer (any of them; `shape` and `orientation` whole). `materials` may name only
   * some parts: the others keep theirs, or take the library's when `assetId` changes. Answered with
   * model.upsert. Comments pinned to it move with it.
   */
  | {
      type: "model.update";
      modelId: string;
      assetId?: string;
      color?: string;
      finish?: Finish;
      materials?: Record<string, string>;
      wireframe?: boolean;
      explode?: number;
      shape?: ModelShape;
      orientation?: ModelOrientation;
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      z?: number;
      /** The one part of the library model it shows, or null for the whole; null if left out when `assetId` changes (undoing a part's replacement gives it). */
      part?: string | null;
      /** The one piece of that part, or null for the whole part. */
      piece?: number | null;
      /** The name of one uploaded, when it takes the model's place. */
      name?: string | null;
      requestId?: string;
    }
  /** Deletes a model; the server keeps it for LIMITS.trashTtlMs, for model.restore. Answered with model.remove. */
  | { type: "model.delete"; modelId: string; requestId?: string }
  /** Brings back a model deleted in the last LIMITS.trashTtlMs (undo). Answered with model.upsert. */
  | { type: "model.restore"; modelId: string; requestId?: string }
  /**
   * Takes a model apart: a whole model with parts (furniture) into a new model for each of its
   * parts, or a part model whose part has several pieces into a new model for each piece (`piece`
   * given), each in its frame (`size` wide and high, top left at x, y), with the model's look, shape,
   * explosion and orientation, and deletes the model (kept for LIMITS.trashTtlMs, for models.swap).
   * Every part, or every piece, once each. Answered with models.change.
   */
  | { type: "model.extract"; modelId: string; parts: { part: string; piece?: number; x: number; y: number; size: number }[]; requestId?: string }
  /**
   * Brings back the models `restore` (deleted in the last LIMITS.trashTtlMs) and deletes the models
   * `remove`, together: undoing an extraction, and redoing it. Ids already so, or gone, are skipped.
   * At most LIMITS.batchMax ids each. Answered with models.change, or `ok` if there was nothing to do.
   */
  | { type: "models.swap"; restore: string[]; remove: string[]; requestId?: string }
  /**
   * A new checklist, top left at (x, y), `w` wide (CHECKLIST_DEFAULT_WIDTH if left out). `title`
   * defaults to "Checklist"; `tasks` (a pasted copy's) to none: the server gives them ids. Answered with checklist.upsert.
   */
  | { type: "checklist.create"; x: number; y: number; w?: number; title?: string; tasks?: { text: string; done?: boolean }[]; requestId?: string }
  /**
   * Changes a checklist's title, tasks, position, width or layer (any of them). `tasks` is the whole
   * list, in order: tasks left out are removed, new ids are added. A task's `done` is kept as it
   * is for tasks still there (checklist.tick changes it), and taken from the message only for ones
   * coming back (undo). Answered with checklist.upsert. Comments pinned to it move with it.
   */
  | {
      type: "checklist.update";
      checklistId: string;
      title?: string;
      tasks?: { id: string; text: string; done?: boolean }[];
      x?: number;
      y?: number;
      w?: number;
      z?: number;
      requestId?: string;
    }
  /** Ticks or unticks one task. Answered with checklist.upsert. */
  | { type: "checklist.tick"; checklistId: string; taskId: string; done: boolean; requestId?: string }
  /** Deletes a checklist; the server keeps it for LIMITS.trashTtlMs, for checklist.restore. Answered with checklist.remove. */
  | { type: "checklist.delete"; checklistId: string; requestId?: string }
  /** Brings back a checklist deleted in the last LIMITS.trashTtlMs (undo). Answered with checklist.upsert. */
  | { type: "checklist.restore"; checklistId: string; requestId?: string }
  /**
   * A new highlighter stroke through `points` (world coordinates, x0, y0, x1, y1, …, at most
   * LIMITS.strokePointsMax points), `width` thick in world units. The server places it (its box,
   * points relative to it) and puts it on top. Answered with stroke.upsert.
   */
  | { type: "stroke.create"; points: number[]; color: HighlighterColor; width: number; requestId?: string }
  /** Recolours, moves (x, y: its box's new top left) or restacks a stroke. Answered with stroke.upsert. */
  | { type: "stroke.update"; strokeId: string; color?: HighlighterColor; x?: number; y?: number; z?: number; requestId?: string }
  /** Deletes a stroke; the server keeps it for LIMITS.trashTtlMs, for stroke.restore. Answered with stroke.remove. */
  | { type: "stroke.delete"; strokeId: string; requestId?: string }
  /** Brings back a stroke deleted in the last LIMITS.trashTtlMs (undo). Answered with stroke.upsert. */
  | { type: "stroke.restore"; strokeId: string; requestId?: string }
  /**
   * A new video, top left at (x, y), from a link (parseVideoLink() must accept it). `w` and `h`
   * default to VIDEO_DEFAULT_SIZE. Answered with video.upsert.
   */
  | { type: "video.create"; x: number; y: number; url: string; w?: number; h?: number; requestId?: string }
  /** Changes a video's link, position, size or layer (any of them). Answered with video.upsert. Comments pinned to it move with it. */
  | { type: "video.update"; videoId: string; url?: string; x?: number; y?: number; w?: number; h?: number; z?: number; requestId?: string }
  /** Deletes a video; the server keeps it for LIMITS.trashTtlMs, for video.restore. Answered with video.remove. */
  | { type: "video.delete"; videoId: string; requestId?: string }
  /** Brings back a video deleted in the last LIMITS.trashTtlMs (undo). Answered with video.upsert. */
  | { type: "video.restore"; videoId: string; requestId?: string }
  /**
   * A new picture, top left at (x, y), w by h, showing an image file uploaded first with
   * POST /api/images (`file`, the name it answered with). Answered with image.upsert.
   */
  | { type: "image.create"; x: number; y: number; w: number; h: number; file: string; name: string; requestId?: string }
  /** Moves, resizes or restacks a picture (any of them). Answered with image.upsert. Comments pinned to it move with it. */
  | { type: "image.update"; imageId: string; x?: number; y?: number; w?: number; h?: number; z?: number; requestId?: string }
  /** Deletes a picture; the server keeps it for LIMITS.trashTtlMs, for image.restore. Answered with image.remove. */
  | { type: "image.delete"; imageId: string; requestId?: string }
  /** Brings back a picture deleted in the last LIMITS.trashTtlMs (undo). Answered with image.upsert. */
  | { type: "image.restore"; imageId: string; requestId?: string }
  /** A new shape or text box of `type`, top left at (x, y), w by h; other fields default by type. Answered with shape.upsert. */
  | ({ type: "shape.create"; shapeType: ShapeType; x: number; y: number; w: number; h: number; requestId?: string } & Omit<
      ShapeFieldsInput,
      "type" | "x" | "y" | "w" | "h"
    >)
  /** Changes any of a shape's fields (its type too). Answered with shape.upsert. Comments pinned to it move with it. */
  | ({ type: "shape.update"; shapeId: string; shapeType?: ShapeType; requestId?: string } & Omit<ShapeFieldsInput, "type">)
  /**
   * Gives a frame an auto-layout, changes it, or takes it away (null). `w`, `h` and `items` (places of what's in the
   * frame) are for undo: they're put back first, then a layout given arranges them. Answered with shape.upsert.
   */
  | { type: "frame.layout"; shapeId: string; layout: FrameLayout | null; w?: number; h?: number; items?: ItemPlacementChange[]; requestId?: string }
  /**
   * Resizes a frame together with what's in it: `items` has each one's new place and measures (scaledFrame() in
   * shared/scaleFrame.ts), the frame's own too. All or none. Those that aren't in the frame any more are left alone.
   * Answered with the frame's shape.upsert.
   */
  | { type: "frame.scale"; shapeId: string; items: ScaledItem[]; requestId?: string }
  /** Makes a frame a component, for linked copies that follow it. Answered with shape.upsert, as unmake, detach and attach are. */
  | { type: "component.make"; shapeId: string; requestId?: string }
  /** Makes a component an ordinary frame again (undo). Its copies stop following, until it's made one again. */
  | { type: "component.unmake"; shapeId: string; requestId?: string }
  /**
   * Adds linked copies, each of a component or like another linked copy (with what that has of its own), its top left
   * corner at (x, y). All or none. At most LIMITS.componentCopiesMax. Answered with items.added: each frame before its items.
   */
  | { type: "component.copy"; copies: { shapeId: string; x: number; y: number }[]; requestId?: string }
  /** Makes a linked copy an ordinary frame, as it looks now. */
  | { type: "component.detach"; shapeId: string; requestId?: string }
  /** Links a detached copy to its component again (undo). Refused if someone else has changed what's in it since. */
  | { type: "component.attach"; shapeId: string; requestId?: string }
  /** Changes what a linked copy's items have of their own: **Reset**, and undoing a change to them. `shapeId`: the copy. Answered with `ok`. */
  | { type: "component.own"; shapeId: string; parts: OwnChange[]; requestId?: string }
  /** Deletes a shape; the server keeps it for LIMITS.trashTtlMs, for shape.restore. Answered with shape.remove. */
  | { type: "shape.delete"; shapeId: string; requestId?: string }
  /** Brings back a shape deleted in the last LIMITS.trashTtlMs (undo). Answered with shape.upsert. */
  | { type: "shape.restore"; shapeId: string; requestId?: string }
  /**
   * Adds several items of any kinds at once (a pasted selection): each its kind's own create message, the first lowest.
   * All or none: if one is refused, nothing is added. At most LIMITS.batchMax. Answered with items.added.
   * `colours`: named colours that come with them, as a web page's do. One whose name the canvas has by now is left out.
   */
  | { type: "items.create"; items: NewItemMessage[]; colours?: NamedColour[]; requestId?: string }
  /**
   * Moves or re-layers several items of any kinds at once (a selection being dragged, aligned or
   * brought to the front): each by its id, with any of its `x` and `y` (together) and `z`. Done as
   * each kind's own update, so its rules, pinned comments and history apply; items gone or not on
   * this canvas are skipped. At most LIMITS.batchMax. Answered with `ok`, after each item's upsert.
   */
  | { type: "items.update"; items: ItemPlacementChange[]; requestId?: string }
  /**
   * Deletes several items of any kinds at once, as each kind's own delete does. At most LIMITS.batchMax. Answered with `ok`.
   * `colourIds`: named colours that came with them, which go too if nothing else uses them (undo).
   */
  | { type: "items.delete"; itemIds: string[]; colourIds?: string[]; requestId?: string }
  /**
   * Brings back several items deleted in the last LIMITS.trashTtlMs (undo), as each kind's own restore does, with the named
   * `colours` that went with them. At most LIMITS.batchMax. Answered with `ok`.
   */
  | { type: "items.restore"; itemIds: string[]; colours?: NamedColour[]; requestId?: string }
  /**
   * Hides, shows, locks or unlocks items of any kinds, for everyone (the layers panel). Anyone, unless the canvas is
   * locked. Ids not on the canvas are skipped. At most LIMITS.batchMax. Answered with canvas.upsert, or `ok` when nothing changed.
   */
  | { type: "items.flags"; items: ItemFlagChange[]; requestId?: string }
  /**
   * Adds a named colour to the canvas they're on, with an id of the sender's making, or changes the one with that id: all
   * that uses it follows. `use`, for a new one: what takes it at once, being that colour already: every shape on the
   * canvas ("everywhere"), or one colour of one shape. Answered with canvas.upsert.
   */
  | { type: "colour.put"; colour: NamedColour; use?: "everywhere" | { shapeId: string; field: "fill" | "stroke" | "textColor" | "fade" }; requestId?: string }
  /** Takes a named colour away: what used it keeps the colour it has, and takes the name again if colour.put brings it back. Answered with canvas.upsert. */
  | { type: "colour.delete"; colourId: string; requestId?: string }
  /** A new AI assistant, top left at (x, y). `provider` defaults to "anthropic"; `w` and `h` to ASSISTANT_DEFAULT_SIZE. Answered with assistant.upsert. */
  | { type: "assistant.create"; x: number; y: number; provider?: AiProvider; w?: number; h?: number; requestId?: string }
  /** Changes an assistant's provider, position, size or layer (any of them). Answered with assistant.upsert. Comments pinned to it move with it. */
  | { type: "assistant.update"; assistantId: string; provider?: AiProvider; x?: number; y?: number; w?: number; h?: number; z?: number; requestId?: string }
  /** Deletes an assistant; the server keeps it for LIMITS.trashTtlMs, for assistant.restore. Answered with assistant.remove. */
  | { type: "assistant.delete"; assistantId: string; requestId?: string }
  /** Brings back an assistant deleted in the last LIMITS.trashTtlMs (undo). Answered with assistant.upsert. */
  | { type: "assistant.restore"; assistantId: string; requestId?: string }
  /**
   * Asks an assistant a question, answered with the sender's own API key for its provider: they
   * must be signed in and have one. Answered with assistant.upsert, the question added and
   * `pending` set; another assistant.upsert brings the answer, or the problem, when it arrives.
   * Not undoable.
   */
  | { type: "assistant.ask"; assistantId: string; question: string; requestId?: string }
  /** Empties an assistant's conversation. Not undoable. Answered with assistant.upsert. */
  | { type: "assistant.clear"; assistantId: string; requestId?: string }
  /**
   * Stops the assistants answering the sender's mentions in a thread ("Claude (for Ada)"): the answer
   * still coming is dropped, and so are the sender's assistants waiting for their turn there; changes
   * already made stay, and can be undone. Only whoever mentioned them.
   * Answered with ok, whether or not one was still working.
   */
  | { type: "mention.stop"; threadId: string; requestId?: string }
  /**
   * The eraser moved along `path` (world coordinates, x0, y0, x1, y1, …, at most
   * LIMITS.strokePointsMax points), `radius` world units wide either side: every stroke it touched
   * is cut (eraseStroke() in shared/stroke.ts). A cut stroke is deleted (kept a day, like any) and
   * the pieces left are new strokes. Answered with strokes.change, or `ok` if it touched none.
   */
  | { type: "stroke.erase"; path: number[]; radius: number; requestId?: string }
  /**
   * Brings back the deleted strokes `restore` and deletes the strokes `remove`, together: undoing an
   * erase (back come the whole strokes, away go the pieces) and redoing it. Ids that are already
   * so, or gone, are skipped. At most LIMITS.batchMax ids each. Answered with strokes.change.
   */
  | { type: "strokes.swap"; restore: string[]; remove: string[]; requestId?: string }
  /**
   * Watch one feed without a canvas (a widget's own page), or stop with null; one feed at a time per
   * connection, and a new hello stops it. Answered with feed.snapshot, then feed.batch as it updates.
   */
  | { type: "feed.watch"; feedId: string | null; requestId?: string }
  /** The canvas's history, latest first; answered with `history`. */
  | { type: "history.get"; requestId?: string }
  /** One person: where they're online, and what they did (on a canvas, there; on the dashboard, everywhere); answered with `person`. */
  | { type: "person.get"; name: string; requestId?: string }
  /**
   * Undoes the last change on this canvas (one MCP tool call, within 30 minutes, once) by one of your AI
   * assistants: `name`, as it's shown ("Claude (for Ada)", "✨ Ada's assistant"), or without it, whichever changed
   * something last. Or, with `commentId`, everything one of your assistants changed for that reply in a thread. Only
   * your own. What others changed since stays. Answered with `agent.undone`.
   */
  | { type: "agent.undo"; name?: string; commentId?: string; requestId?: string }
  /**
   * Threads the sender has read (thread id → when the last comment they've seen was written), kept with their account. Only from
   * someone who signed in; others keep it in their browser. All their connections get `reads`, if that changed anything.
   */
  | { type: "threads.read"; read: Record<string, string>; requestId?: string }
  /**
   * On the index: asks how many comments on each canvas are new for the sender, now and whenever that changes (`news`), until they
   * leave it. `reads`: what they've read, from someone who only typed a name; with an account the server knows. Again when that changes.
   */
  | { type: "news.watch"; reads?: Reads; requestId?: string }
  /** Writing in a thread (repeat every few seconds while typing), or null when stopped. */
  | { type: "typing"; threadId: string | null }
  /** Is the connection still alive? Answered with `ok` (or a rate-limit `error`): any answer proves it is. */
  | { type: "ping"; requestId: string }
  /**
   * Where the sender's mouse pointer is on the canvas, in world coordinates; null when it leaves
   * the canvas. At most every LIMITS.cursorIntervalMs. Not saved. Invalid points count as null.
   */
  | { type: "cursor"; at: Point | null };

export type ServerMessage =
  /** After a hello with a canvas: that canvas and its threads. */
  | {
      type: "snapshot";
      canvas: Canvas;
      threads: Thread[];
      notes: Note[];
      diagrams: Diagram[];
      widgets: Widget[];
      models: CanvasModel[];
      checklists: Checklist[];
      strokes: Stroke[];
      videos: Video[];
      images: CanvasImage[];
      assistants: Assistant[];
      shapes: Shape[];
    }
  /** A 3D model was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "model.upsert"; model: CanvasModel; requestId?: string }
  /** A 3D model was deleted, by `by`. */
  | { type: "model.remove"; modelId: string; by: string; requestId?: string }
  /** A model was taken apart, or that was undone or redone (model.extract, models.swap), by `by`: the models added or back, and the ids removed, together. */
  | { type: "models.change"; models: CanvasModel[]; removed: string[]; by: string; requestId?: string }
  /** A widget was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "widget.upsert"; widget: Widget; requestId?: string }
  /** A widget was deleted, by `by`. */
  | { type: "widget.remove"; widgetId: string; by: string; requestId?: string }
  /**
   * What a feed has now, replacing whatever the client had: the latest event for each key, with
   * recent history for kinds that draw it (prices, counters), oldest first. After the canvas's
   * snapshot for each feed its widgets use, when a widget brings a new feed onto the canvas, after
   * feed.watch, and after a slow connection skipped batches. `updatedMsAgo`: how long ago, by the server's clock,
   * the feed last had new data (null before any), so a page that joins between updates knows when
   * the next is due without its clock matching the server's.
   */
  | {
      type: "feed.snapshot";
      feedId: string;
      kind: FeedKind;
      events: FeedEvent[];
      updatedMsAgo: number | null;
      /**
       * A position feed's trails: each key's earlier places as [lat, lon, ts], with a fourth,
       * altitude in metres, for an aircraft whose altitude is known (trailPoint()), oldest first, at
       * most TRAIL_POINTS, kept while the feed runs (extendTrail() in shared/feeds.ts). Left out
       * when there are none.
       */
      trails?: Record<string, [lat: number, lon: number, ts: number, altitude?: number][]>;
    }
  /** A feed's new events since the last batch, oldest first: at most one per key, except status events. Not saved. */
  | { type: "feed.batch"; feedId: string; events: FeedEvent[] }
  /** A diagram was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "diagram.upsert"; diagram: Diagram; requestId?: string }
  /** A checklist was added, changed (a tick too) or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "checklist.upsert"; checklist: Checklist; requestId?: string }
  /** A checklist was deleted, by `by`. */
  | { type: "checklist.remove"; checklistId: string; by: string; requestId?: string }
  /** A highlighter stroke was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "stroke.upsert"; stroke: Stroke; requestId?: string }
  /** A highlighter stroke was deleted, by `by`. */
  | { type: "stroke.remove"; strokeId: string; by: string; requestId?: string }
  /** Strokes erased, or an erase undone or redone (stroke.erase, strokes.swap), by `by`: the strokes added or back, and the ids removed. */
  | { type: "strokes.change"; strokes: Stroke[]; removed: string[]; by: string; requestId?: string }
  /** A video was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "video.upsert"; video: Video; requestId?: string }
  /** A video was deleted, by `by`. */
  | { type: "video.remove"; videoId: string; by: string; requestId?: string }
  /** A picture was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "image.upsert"; image: CanvasImage; requestId?: string }
  /** A picture was deleted, by `by`. */
  | { type: "image.remove"; imageId: string; by: string; requestId?: string }
  /** A shape was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "shape.upsert"; shape: Shape; requestId?: string }
  /** A shape was deleted, by `by`. */
  | { type: "shape.remove"; shapeId: string; by: string; requestId?: string }
  /** An AI assistant was added, changed, restored, asked or answered. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "assistant.upsert"; assistant: Assistant; requestId?: string }
  /** An AI assistant was deleted, by `by`. */
  | { type: "assistant.remove"; assistantId: string; by: string; requestId?: string }
  /** Several items were added at once (items.create, add_items), in the order given. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "items.added"; items: AddedItem[]; requestId?: string }
  /**
   * Linked copies followed their components (shared/components.ts) after a change by `by`: the items added, changed or
   * back, and the ids removed, together. Never answers a request: that change's own message does.
   */
  | { type: "items.change"; items: AddedItem[]; removed: string[]; by: string }
  /** A diagram was deleted, by `by`. */
  | { type: "diagram.remove"; diagramId: string; by: string; requestId?: string }
  /** A sticky note was added, changed or restored. To the canvas's clients; the sender's copy carries `requestId`. */
  | { type: "note.upsert"; note: Note; requestId?: string }
  /** A sticky note was deleted, by `by`. */
  | { type: "note.remove"; noteId: string; by: string; requestId?: string }
  /** After a hello without a canvas, and whenever the list changes: every canvas, oldest first. */
  | { type: "canvases"; canvases: CanvasSummary[] }
  /** A canvas was created or renamed. To the canvas's own clients; the creator's copy carries `requestId`. */
  | { type: "canvas.upsert"; canvas: Canvas; requestId?: string }
  /** To everyone on a canvas that was deleted; they're then on no canvas. */
  | { type: "canvas.remove"; canvasId: string; by: string }
  /** `requestId`: only to the sender, when its message carried one (see thread.create). */
  | { type: "thread.upsert"; thread: Thread; requestId?: string }
  /** Several changed threads at once (threads.resolve). Empty only in the sender's reply. */
  | { type: "threads.upsert"; threads: Thread[]; requestId?: string }
  /** `by`: who deleted its last comment, so their own client can tell it was them. */
  | { type: "thread.remove"; threadId: string; by: string; requestId?: string }
  /** The canvas's history, latest first, at most LIMITS.historyMax entries. `since`: when recording began (null: nothing recorded yet). */
  | { type: "history"; entries: HistoryEntry[]; since: string | null; requestId?: string }
  /** A change was just recorded, to everyone on the canvas. */
  | { type: "history.add"; entry: HistoryEntry }
  /**
   * One person (`person.get`). `online`: the canvases they have open now, robots included.
   * `entries`: what they did, latest first, at most LIMITS.historyMax; from a canvas, only there.
   */
  | { type: "person"; name: string; online: CanvasRef[]; entries: PersonEntry[]; requestId?: string }
  /**
   * The assistants' replies whose changes can be undone now (`agent.undo` with `commentId`), all of them each time: when
   * that changes, and after hello if there are any. Each only by the person the reply is for.
   */
  | { type: "agent.undoable"; commentIds: string[] }
  /** After `agent.undo`: how many items were put back, and how many were left, wholly or partly, because they were changed again since. */
  | { type: "agent.undone"; undone: number; skipped: number; requestId?: string }
  | { type: "presence"; authors: string[] }
  | { type: "avatars"; avatars: Avatars }
  /** Signed-in accounts by name, after hello and whenever someone signs in for the first time or changes picture. */
  | { type: "accounts"; accounts: Accounts }
  /** What the receiver has read, for what's new for them (shared/newForYou.ts): after hello, and when it changes. Only to someone who signed in, and only theirs. */
  | { type: "reads"; reads: Reads; requestId?: string }
  /** How many comments on each canvas are new for the receiver, by canvas id, those with any: after news.watch, and when it changes. */
  | { type: "news"; news: Record<string, number>; requestId?: string }
  /**
   * The client version the server serves, first on every connection (a hash of index.html; "dev"
   * without a build), and its release. Sent again to everyone once the release becomes known.
   */
  | { type: "version"; version: string; release: Release }
  /** Who's writing in each thread; `waiting`: the assistants whose turn comes next there, next first ("ChatGPT (for Ada)"), if any. */
  | { type: "typing"; typing: Typing; waiting?: Typing }
  /** Everyone else's cursors on the canvas, to a client after its hello. */
  | { type: "cursors"; cursors: RemoteCursor[] }
  /** One cursor moved, or left (`at` null), to everyone else on the canvas. */
  | { type: "cursor"; id: string; author: string; at: Point | null }
  /**
   * Several cursors moved or left at once: robot users, every LIMITS.cursorIntervalMs, so 50 robots are one message;
   * and AI assistants' pointers, with `status` while they work (server/agents.ts).
   */
  | { type: "cursors.move"; cursors: { id: string; author: string; at: Point | null; status?: string }[] }
  /** An AI assistant (`by`, its name) just changed the items in these boxes: outlined for AGENT_FLASH_MS, in its colour. */
  | { type: "items.flash"; by: string; boxes: WorldBox[] }
  /** Every item AI assistants are working on now, when that changes, and after hello if there are any. People can still change them. */
  | { type: "claims"; claims: ItemClaim[] }
  /**
   * The sender's request was handled and changed nothing that has its own answer (e.g. an edit
   * to the same text). Any message with a `requestId` gets exactly one answer: a message carrying
   * it, this, or an `error`.
   */
  | { type: "ok"; requestId: string }
  /** `code` marks errors the client acts on, beyond showing the message. */
  | { type: "error"; message: string; requestId?: string; code?: "canvas-not-found" | "hello-too-soon" };
