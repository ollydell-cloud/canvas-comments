import { describe, expect, it } from "vitest";
import type { FeedEvent } from "../../shared/protocol.js";
import { FeedBuffer, HISTORY_PER_KEY, KEYS_MAX, PendingBatch } from "./buffer.js";

const price = (key: string, ts: number, p = 1): FeedEvent => ({ feedId: "f", kind: "price_tick", key, ts, payload: { price: p } });
const alert = (key: string, ts: number): FeedEvent => ({ feedId: "f", kind: "status_event", key, ts, payload: { level: "info", text: key } });
const point = (key: string, ts: number): FeedEvent => ({
  feedId: "f",
  kind: "geo_point",
  key,
  ts,
  payload: { lat: 0, lon: 0, heading: null, speed: null, label: null },
});

describe("FeedBuffer", () => {
  it("prune() forgets positions not updated for 5 minutes, and never prices", () => {
    const points = new FeedBuffer("geo_point");
    points.add(point("old", 0));
    points.add(point("new", 4 * 60_000));
    points.prune(5 * 60_000 + 1);
    expect(points.events().map((e) => e.key)).toEqual(["new"]);
    const prices = new FeedBuffer("price_tick");
    prices.add(price("A", 0));
    prices.prune(24 * 60 * 60_000);
    expect(prices.size).toBe(1);
  });

  it("keeps history per key for prices, and only the latest for positions", () => {
    const prices = new FeedBuffer("price_tick");
    for (let t = 0; t < HISTORY_PER_KEY.price_tick + 10; t++) prices.add(price("A", t));
    prices.add(price("B", 5));
    const events = prices.events();
    expect(events.filter((e) => e.key === "A")).toHaveLength(HISTORY_PER_KEY.price_tick);
    expect(events[0]!.ts).toBe(5); // oldest first, across keys
    const points = new FeedBuffer("geo_point");
    points.add(point("bus", 1));
    points.add(point("bus", 2));
    expect(points.events()).toEqual([point("bus", 2)]);
  });

  it("forgets the keys updated longest ago when there are too many", () => {
    const alerts = new FeedBuffer("status_event");
    for (let i = 0; i < KEYS_MAX.status_event + 3; i++) alerts.add(alert(`a${i}`, i));
    expect(alerts.size).toBe(KEYS_MAX.status_event);
    expect(alerts.events()[0]!.key).toBe("a3");
  });
});

describe("PendingBatch", () => {
  it("keeps each key's latest event for kinds with a current state", () => {
    const batch = new PendingBatch("price_tick");
    batch.add(price("A", 1, 10));
    batch.add(price("B", 2));
    batch.add(price("A", 3, 11));
    expect(batch.take()).toEqual([price("B", 2), price("A", 3, 11)]);
    expect(batch.empty).toBe(true);
  });

  it("keeps every alert", () => {
    const batch = new PendingBatch("status_event");
    batch.add(alert("a1", 1));
    batch.add(alert("a2", 2));
    expect(batch.take().map((e) => e.key)).toEqual(["a1", "a2"]);
  });
});
