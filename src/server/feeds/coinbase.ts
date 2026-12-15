import { type Clock, type FeedSource, realClock } from "./hub.js";
import type { RawEvent } from "./normalize.js";

/** Coinbase Exchange's public market data: no account or key (https://docs.cdp.coinbase.com/exchange/websocket-feed/overview). */
export const COINBASE_URL = "wss://ws-feed.exchange.coinbase.com";
/** What the price feed follows: four products, the most a chart shows as lines. */
export const COINBASE_PRODUCTS = ["BTC-USD", "ETH-USD", "SOL-USD", "DOGE-USD"];

/** Nothing for this long (heartbeats come every second): the connection is taken as dead and replaced. */
const SILENCE_MS = 30_000;
/** Waits before reconnecting: doubling from 1 s to at most a minute, back to 1 s once data flows. */
const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 60_000;
/** A message larger than this is ignored: a ticker is under 1 KB. */
const MESSAGE_MAX = 64 * 1024;

/** The parts of a WebSocket used here, so tests can supply their own. */
export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  /** With the close's code and reason, when the socket gives them. */
  onclose: ((event?: { code?: number; reason?: string }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface CoinbaseOptions {
  products?: readonly string[];
  url?: string;
  connect?: (url: string) => SocketLike;
  clock?: Clock;
  log?: (message: string, error: unknown) => void;
}

/** A ticker message as a price, or null for anything else (subscriptions, heartbeats, bad data). */
export function tickerEvent(message: unknown): RawEvent | null {
  const m = message as { type?: unknown; product_id?: unknown; price?: unknown; time?: unknown } | null;
  if (m?.type !== "ticker" || typeof m.product_id !== "string" || typeof m.price !== "string") return null;
  const ts = typeof m.time === "string" ? Date.parse(m.time) : NaN;
  return { key: m.product_id, ts: Number.isFinite(ts) ? ts : undefined, payload: { price: Number(m.price) } };
}

/**
 * Crypto prices (price_tick) streamed from Coinbase's public WebSocket: the ticker channel, one
 * message per trade (BTC has several a second; the hub keeps each product's latest per batch),
 * and heartbeats, which show the connection is alive when nothing trades. On subscribing,
 * Coinbase sends each product's latest ticker, so a new viewer starts with prices. The connection
 * is replaced after 30 s of silence or when it closes, waiting longer after each failure.
 */
export function coinbasePrices({
  products = COINBASE_PRODUCTS,
  url = COINBASE_URL,
  connect = (u) => new WebSocket(u) as unknown as SocketLike,
  clock = realClock,
  log = () => {},
}: CoinbaseOptions = {}): FeedSource {
  return {
    start(emit) {
      let stopped = false;
      let socket: SocketLike | null = null;
      let lastMessage = clock.now();
      let retryMs = RETRY_MIN_MS;
      let failing = false;
      let cancelRetry: (() => void) | null = null;

      const fail = (why: string) => {
        if (!failing) log(`Feed Coinbase ${why}`, new Error(why));
        failing = true;
      };

      const open = () => {
        cancelRetry = null;
        if (stopped) return;
        lastMessage = clock.now();
        let s: SocketLike;
        try {
          s = connect(url);
        } catch (err) {
          fail(`couldn't connect: ${String(err)}`);
          return retry();
        }
        socket = s;
        s.onopen = () => s.send(JSON.stringify({ type: "subscribe", product_ids: products, channels: ["ticker", "heartbeat"] }));
        s.onmessage = ({ data }) => {
          if (socket !== s || typeof data !== "string" || data.length > MESSAGE_MAX) return;
          lastMessage = clock.now();
          let message: unknown;
          try {
            message = JSON.parse(data);
          } catch {
            return;
          }
          if ((message as { type?: unknown })?.type === "error") return fail(`said: ${String((message as { message?: unknown }).message)}`);
          const event = tickerEvent(message);
          if (!event) return;
          if (failing) log("Feed Coinbase is working again", null);
          failing = false;
          retryMs = RETRY_MIN_MS;
          emit([event]);
        };
        s.onerror = () => {}; // followed by onclose
        s.onclose = () => {
          if (socket !== s || stopped) return;
          socket = null;
          fail("closed the connection");
          retry();
        };
      };

      const retry = () => {
        if (stopped || cancelRetry) return;
        cancelRetry = clock.after(retryMs, open);
        retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
      };

      const replace = () => {
        const s = socket;
        socket = null;
        s?.close();
        retry();
      };

      open();
      const stopWatching = clock.every(SILENCE_MS / 3, () => {
        if (socket && clock.now() - lastMessage > SILENCE_MS) {
          fail("went quiet");
          replace();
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
