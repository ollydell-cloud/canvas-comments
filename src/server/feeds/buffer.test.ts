import { describe, expect, it } from "vitest";
import type { FeedEvent } from "../../shared/protocol.js";
import { FeedBuffer, HISTORY_PER_KEY, KEYS_MAX, PendingBatch } from "./buffer.js";
import { TRAIL_POINTS, TRAIL_STEP_MS } from "../../shared/feeds.js";

const price = (key: string, ts: number, p = 1): FeedEvent => ({ feedId: "f", kind: "price_tick", key, ts, payload: { price: p } });
const alert = (key: string, ts: number): FeedEvent => ({ feedId: "f", kind: "status_event", key, ts, payload: { level: "info", text: key } });
const point = (key: string, ts: number, lat = 0): FeedEvent => ({
  feedId: "f",
  kind: "geo_point",
  key,
  ts,
  payload: { lat, lon: 0, heading: null, speed: null, label: null },
});

describe("FeedBuffer", () => {
  it("keeps each position's trail for new viewers, and forgets it with the position", () => {
    const points = new FeedBuffer("geo_point");
    for (let i = 0; i <= TRAIL_POINTS + 2; i++) points.add(point("bus", i * TRAIL_STEP_MS, i));
    points.add(point("parked", 0));
    const trail = points.trails().bus!;
    expect(trail).toHaveLength(TRAIL_POINTS);
    expect(trail.at(-1)).toEqual([TRAIL_POINTS + 2, 0, (TRAIL_POINTS + 2) * TRAIL_STEP_MS]);
    expect(points.events().filter((e) => e.key === "bus")).toHaveLength(1); // still only the latest event
    expect(points.trails().parked).toBeUndefined(); // one place is no trail
    points.prune((TRAIL_POINTS + 2) * TRAIL_STEP_MS + 5 * 60_000 + 1);
    expect(points.trails()).toEqual({});
  });

  it("restore() takes another buffer's events and its longer trails", () => {
    const source = new FeedBuffer("geo_point");
    for (let i = 0; i <= 4; i++) source.add(point("bus", i * TRAIL_STEP_MS, i));
    source.add(point("gone", 0));
    const mirror = new FeedBuffer("geo_point");
    mirror.restore(source.events(), {
      ...source.trails(),
      ghost: [
        [1, 1, 0],
        [2, 2, 1],
      ],
    });
    expect(mirror.events()).toEqual(source.events());
    expect(mirror.trails()).toEqual(source.trails()); // the bus's whole trail, not just its latest place; none for keys it hasn't
    mirror.add(point("bus", 5 * TRAIL_STEP_MS, 5));
    expect(mirror.trails().bus).toHaveLength(6);
  });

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
