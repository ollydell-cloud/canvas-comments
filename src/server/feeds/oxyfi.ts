import { TRAIN_JOURNEY } from "../../shared/protocol.js";
import type { SocketLike } from "./coinbase.js";
import { type Clock, type FeedSource, realClock } from "./hub.js";
import type { RawEvent } from "./normalize.js";

/**
 * Oxyfi's train positions, through Trafiklab (https://www.trafiklab.se/api/our-apis/oxyfi/): GPS
 * positions from the routers on board regional trains, each train once a second, over a WebSocket.
 * It needs a free key from Trafiklab, in the address. A key serves one connection: a new one with
 * the same key closes the old, so only one server may use it.
 */
export const OXYFI_URL = "wss://api.oxyfi.com/trainpos/listen";

/**
 * Nothing for this long: the connection is taken as dead and replaced. Trains send every second,
 * but none may be running at night, so it's long.
 */
const SILENCE_MS = 10 * 60_000;
/** Waits before reconnecting: doubling from 5 s to at most 10 minutes, back to 5 s once data flows. */
const RETRY_MIN_MS = 5000;
const RETRY_MAX_MS = 10 * 60_000;
/** A message larger than this is ignored: one is about 150 bytes. */
const MESSAGE_MAX = 4096;
const KNOTS_TO_KMH = 1.852;

/** An NMEA position, ddmm.mmmm or dddmm.mmmm with its hemisphere, in degrees; null if it isn't one. */
function degrees(value: string, hemisphere: string, negative: string): number | null {
  const m = /^(\d{2,3})(\d{2}(?:\.\d+)?)$/.exec(value);
  if (!m) return null;
  const d = Number(m[1]) + Number(m[2]) / 60;
  return hemisphere === negative ? -d : d;
}

/**
 * One Oxyfi message as a position, or null. A message is NMEA 2.2's `$GPRMC` sentence (UTC time,
 * A for a fix, latitude, longitude, speed in knots, track in degrees, date, magnetic variation,
 * then `*` and a checksum), followed by Oxyfi's fields: one not used, the vehicle
 * (`1421.trains.se`), one not used, its train numbers (`8955.public.trains.se@2012-12-10`, several
 * separated by `;`, public or internal, each with the date its journey left) and the data's origin.
 * Keyed by the vehicle, which keeps its number for life; labelled with its first public train
 * number, the one on timetables. With `journeys`, that train's journey is its `transit.route`
 * ("2012-12-10_8955"), for its timetable from Trafikverket (trafikverket.ts).
 */
export function oxyfiEvent(raw: string, journeys = false): RawEvent | null {
  const message = raw.trim();
  const star = message.indexOf("*");
  if (!message.startsWith("$GPRMC,") || star < 0) return null;
  const sentence = message.slice(0, star);
  // The checksum isn't checked: Trafiklab's own sample has a wrong one. Each field is checked instead.
  const extra = message
    .slice(star + 1)
    .split(",")
    .slice(1);
  const f = sentence.split(",");
  if (f[2] !== "A") return null; // V: no fix
  const lat = degrees(f[3] ?? "", f[4] ?? "", "S");
  const lon = degrees(f[5] ?? "", f[6] ?? "", "W");
  const vehicle = /^(\d+)\.trains\.se$/.exec(extra[1] ?? "")?.[1];
  if (lat === null || lon === null || !vehicle) return null;
  const knots = f[7] ? Number(f[7]) : NaN;
  const track = f[8] ? Number(f[8]) : NaN;
  const time = /^(\d{2})(\d{2})(\d{2}(?:\.\d+)?)$/.exec(f[1] ?? "");
  const date = /^(\d{2})(\d{2})(\d{2})$/.exec(f[9] ?? "");
  const ts =
    time && date
      ? Date.UTC(2000 + Number(date[3]), Number(date[2]) - 1, Number(date[1]), Number(time[1]), Number(time[2])) + Number(time[3]) * 1000
      : undefined;
  const publicTrain = (extra[3] ?? "")
    .split(";")
    .map((t) => /^(\d+)\.public\.trains\.se(?:@(\d{4}-\d{2}-\d{2}))?/.exec(t.trim()))
    .find(Boolean);
  const train = publicTrain?.[1];
  const journey = publicTrain?.[2] ? `${publicTrain[2]}_${train}` : "";
  return {
    key: vehicle,
    ts,
    payload: {
      lat,
      lon,
      heading: Number.isFinite(track) ? track : null,
      speed: Number.isFinite(knots) ? knots * KNOTS_TO_KMH : null,
      label: train ? `Train ${train}` : null,
      vehicle: "train",
      ...(journeys && TRAIN_JOURNEY.test(journey) ? { transit: { route: journey, direction: null, stop: null, at: false } } : {}),
    },
  };
}

/**
 * Text from Oxyfi made safe for a log line: one line, at most 120 characters, and never the key
 * (in case a reply quotes the address).
 */
export function loggable(text: string, apiKey: string): string {
  const printable = Array.from(text, (c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c)).join("");
  const line = printable.replace(/ {2,}/g, " ").trim();
  const safe = apiKey ? line.split(apiKey).join("…") : line;
  return safe.length > 120 ? `${safe.slice(0, 119)}…` : safe;
}

export interface OxyfiOptions {
  /** The Trafiklab key for Oxyfi's API (OXYFI_API_KEY). Never logged. */
  apiKey: string;
  /** Whether trains carry their journey, for timetables: only when Trafikverket can be asked (TRAFIKVERKET_API_KEY). */
  journeys?: boolean;
  url?: string;
  connect?: (url: string) => SocketLike;
  clock?: Clock;
  log?: (message: string, error: unknown) => void;
}

/**
 * Trains in Sweden (geo_point) streamed from Oxyfi's WebSocket: every message is a train's
 * position; the hub keeps each train's latest per batch. The connection is replaced when it
 * closes, or after 10 minutes of silence, waiting longer after each failure: Oxyfi closes a
 * connection when another opens with the same key, and the two would otherwise take turns.
 */
export function oxyfiTrains({
  apiKey,
  journeys = false,
  url = OXYFI_URL,
  connect = (u) => new WebSocket(u) as unknown as SocketLike,
  clock = realClock,
  log = () => {},
}: OxyfiOptions): FeedSource {
  const address = `${url}?v=1&key=${encodeURIComponent(apiKey)}`;
  return {
    start(emit) {
      let stopped = false;
      let socket: SocketLike | null = null;
      let lastMessage = clock.now();
      let retryMs = RETRY_MIN_MS;
      let failing = false;
      let cancelRetry: (() => void) | null = null;
      /** Oxyfi's last reply that wasn't a position, such as "authincorrect" for a wrong key: logged when it closes. */
      let reply = "";
      /** Whether a position that couldn't be read has been logged since this start: once is enough. */
      let unreadLogged = false;

      let failedWith = "";
      /** Logs a failure once, and again only when the reason changes, so a retry every few minutes doesn't fill the log. */
      const fail = (why: string) => {
        if (!failing || why !== failedWith) log(`Feed Oxyfi ${why}`, new Error(why));
        failing = true;
        failedWith = why;
      };
      let connectedLogged = false;

      const retry = () => {
        if (stopped || cancelRetry) return;
        cancelRetry = clock.after(retryMs, open);
        retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
      };

      function open() {
        cancelRetry = null;
        if (stopped) return;
        lastMessage = clock.now();
        let s: SocketLike;
        try {
          s = connect(address);
        } catch {
          fail("couldn't connect"); // the error would include the address, and so the key
          return retry();
        }
        socket = s;
        reply = "";
        s.onopen = () => {
          if (socket !== s || connectedLogged) return;
          connectedLogged = true; // once per start: a connection that opens but sends nothing shows as this alone
          log("Feed Oxyfi connected", null);
        };
        s.onmessage = ({ data }) => {
          if (socket !== s || typeof data !== "string" || data.length > MESSAGE_MAX) return;
          lastMessage = clock.now();
          const event = oxyfiEvent(data, journeys);
          if (!event) {
            if (!data.startsWith("$GP")) reply = loggable(data, apiKey);
            else if (!unreadLogged) {
              unreadLogged = true;
              log(`Feed Oxyfi sent a position it couldn't read: ${loggable(data, apiKey)}`, null);
            }
            return;
          }
          if (failing) log("Feed Oxyfi is working again", null);
          failing = false;
          retryMs = RETRY_MIN_MS;
          emit([event]);
        };
        s.onerror = () => {}; // followed by onclose
        s.onclose = (closed) => {
          if (socket !== s || stopped) return;
          socket = null;
          const code = closed?.code ? ` (code ${closed.code}${closed.reason ? `, ${loggable(closed.reason, apiKey)}` : ""})` : "";
          fail(`closed the connection${code}${reply ? `; Oxyfi said "${reply}"` : ""}${reply === "authincorrect" ? ": check OXYFI_API_KEY" : ""}`);
          retry();
        };
      }

      open();
      const stopWatching = clock.every(SILENCE_MS / 5, () => {
        if (socket && clock.now() - lastMessage > SILENCE_MS) {
          fail("went quiet");
          const s = socket;
          socket = null;
          s.close();
          retry();
        }
      });
      return () => {
        stopped = true;
        stopWatching();
        cancelRetry?.();
        const s = socket;
        socket = null;
        s?.close();
      };
    },
  };
}
