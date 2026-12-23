import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import { COINBASE_PRODUCTS, type SocketLike, coinbasePrices, tickerEvent } from "./coinbase.js";
import { normalize } from "./normalize.js";
import type { RawEvent } from "./normalize.js";
import { fakeClock } from "./testkit.js";

/** A socket the test drives: what was sent, and whether it was closed. */
class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  receive(message: unknown) {
    this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
  }
}

const ticker = (product: string, price: string) => ({ type: "ticker", product_id: product, price, time: "2026-12-14T15:27:15.571360Z", side: "buy" });

function setup() {
  const { clock, advance } = fakeClock();
  const sockets: FakeSocket[] = [];
  const events: RawEvent[] = [];
  const logs: string[] = [];
  const stop = coinbasePrices({
    products: ["BTC-USD", "ETH-USD"],
    connect: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    clock,
    log: (m) => logs.push(m),
  }).start((e) => events.push(...e));
  return { sockets, events, logs, stop, advance };
}

it("the feed says which prices it has", () => {
  expect(FEEDS.find((f) => f.id === "coinbase.crypto")!.keys).toEqual(COINBASE_PRODUCTS);
});

describe("tickerEvent", () => {
  it("reads a ticker as a price the hub accepts, and ignores everything else", () => {
    const event = tickerEvent(ticker("BTC-USD", "47062.28"));
    expect(event).toEqual({ key: "BTC-USD", ts: Date.parse("2026-12-14T15:27:15.571Z"), payload: { price: 47062.28 } });
    const kind = FEEDS.find((f) => f.id === "coinbase.crypto")!.kind;
    expect(normalize("coinbase.crypto", kind, event!, Date.parse("2026-12-14T15:27:16Z"))).not.toBeNull();
    expect(tickerEvent({ type: "heartbeat", product_id: "BTC-USD" })).toBeNull();
    expect(tickerEvent({ type: "ticker", product_id: "BTC-USD", price: 5 })).toBeNull();
    expect(tickerEvent(null)).toBeNull();
  });
});

describe("coinbasePrices", () => {
  it("subscribes to tickers and heartbeats when connected, and sends each trade's price", () => {
    const { sockets, events, stop } = setup();
    const s = sockets[0]!;
    s.onopen!();
    expect(JSON.parse(s.sent[0]!)).toEqual({ type: "subscribe", product_ids: ["BTC-USD", "ETH-USD"], channels: ["ticker", "heartbeat"] });
    s.receive({ type: "subscriptions", channels: [] });
    s.receive({ type: "heartbeat", product_id: "BTC-USD" });
    s.receive(ticker("BTC-USD", "47062.28"));
    s.receive("not json");
    s.receive(ticker("ETH-USD", "2501.5"));
    expect(events.map((e) => [e.key, (e.payload as { price: number }).price])).toEqual([
      ["BTC-USD", 47062.28],
      ["ETH-USD", 2501.5],
    ]);
    stop();
    expect(s.closed).toBe(true);
  });

  it("reconnects after the connection closes, waiting longer each time, and logs once", () => {
    const { sockets, logs, stop, advance } = setup();
    sockets[0]!.onclose!();
    advance(999);
    expect(sockets).toHaveLength(1);
    advance(1);
    expect(sockets).toHaveLength(2); // after 1 s
    sockets[1]!.onclose!();
    advance(1999);
    expect(sockets).toHaveLength(2);
    advance(1);
    expect(sockets).toHaveLength(3); // after 2 s
    expect(logs).toEqual(["Feed Coinbase closed the connection"]);
    sockets[2]!.receive(ticker("BTC-USD", "1"));
    expect(logs).toEqual(["Feed Coinbase closed the connection", "Feed Coinbase is working again"]);
    stop();
  });

  it("replaces a connection that has been silent for 30 s", () => {
    const { sockets, stop, advance } = setup();
    sockets[0]!.receive({ type: "heartbeat" });
    advance(30_000);
    expect(sockets).toHaveLength(1);
    advance(10_000); // the next check: over 30 s since the last message
    expect(sockets[0]!.closed).toBe(true);
    advance(1000);
    expect(sockets).toHaveLength(2);
    stop();
  });

  it("ignores a closed socket's late messages, and doesn't reconnect after stopping", () => {
    const { sockets, events, stop, advance } = setup();
    const first = sockets[0]!;
    stop();
    first.receive(ticker("BTC-USD", "1"));
    first.onclose!();
    advance(120_000);
    expect(events).toEqual([]);
    expect(sockets).toHaveLength(1);
  });
});
