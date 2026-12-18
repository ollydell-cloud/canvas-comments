import { describe, expect, it, vi } from "vitest";
import type { FeedEvent } from "../shared/protocol.js";
import { HISTORY_PER_KEY, TRAIL_MAX_AGE_MS, TRAIL_POINTS, TRAIL_STEP_MS, type TrailPoint, extendTrail, trailPoint } from "../shared/feeds.js";
import { FeedStore, latestEvents, orderedKeys, sortedKeys } from "./feeds.js";

const price = (key: string, ts: number, p = 1): FeedEvent => ({ feedId: "p", kind: "price_tick", key, ts, payload: { price: p } });

describe("FeedStore", () => {
  it("replaces a feed with a snapshot, then adds batches, telling only that feed's listeners", () => {
    const store = new FeedStore(() => 1000);
    const heard = vi.fn();
    const other = vi.fn();
    store.subscribe("p", heard);
    store.subscribe("q", other);
    store.batch("p", [price("A", 1)]); // before a snapshot: ignored
    expect(store.get("p")).toBeUndefined();
    store.snapshot("p", "price_tick", [price("B", 1), price("A", 2)]);
    store.batch("p", [price("A", 3, 2)]);
    const feed = store.get("p")!;
    expect(sortedKeys(feed)).toEqual(["A", "B"]);
    expect(latestEvents(feed).map((e) => [e.key, e.ts])).toEqual([
      ["B", 1],
      ["A", 3],
    ]);
    expect(feed.keys.get("A")).toHaveLength(2);
    expect(feed.receivedAt).toBe(1000);
    expect(store.versionOf("p")).toBe(2);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(other).not.toHaveBeenCalled();
  });

  it("keeps the same history per key as the server", () => {
    const store = new FeedStore();
    store.snapshot("p", "price_tick", []);
    store.batch(
      "p",
      Array.from({ length: HISTORY_PER_KEY.price_tick + 5 }, (_, i) => price("A", i)),
    );
    expect(store.get("p")!.keys.get("A")).toHaveLength(HISTORY_PER_KEY.price_tick);
  });

  it("forgets everything on clear, and the version keeps going up", () => {
    const store = new FeedStore();
    store.snapshot("p", "price_tick", [price("A", 1)]);
    const heard = vi.fn();
    store.subscribe("p", heard);
    store.clear();
    expect(store.get("p")).toBeUndefined();
    expect(heard).toHaveBeenCalledTimes(1);
    store.snapshot("p", "price_tick", []);
    expect(store.versionOf("p")).toBe(1);
  });

  it("latestEvents() leaves out positions not updated for 5 minutes", () => {
    const store = new FeedStore();
    const point = (key: string, ts: number): FeedEvent => ({
      feedId: "v",
      kind: "geo_point",
      key,
      ts,
      payload: { lat: 0, lon: 0, heading: null, speed: null, label: null },
    });
    store.snapshot("v", "geo_point", [point("gone", 0), point("here", 60_000)]);
    expect(latestEvents(store.get("v")!, "geo_point", 5 * 60_000 + 1).map((e) => e.key)).toEqual(["here"]);
  });

  it("dates a snapshot by when the server says the feed last updated, by the page's clock", () => {
    const store = new FeedStore(() => 100_000);
    store.snapshot("p", "price_tick", [price("A", 1)], 12_000);
    expect(store.get("p")!.receivedAt).toBe(88_000);
    store.snapshot("q", "price_tick", [price("A", 1)], null);
    expect(store.get("q")!.receivedAt).toBe(100_000);
    store.snapshot("r", "price_tick", [], 5000);
    expect(store.get("r")!.receivedAt).toBeNull();
    store.batch("p", [price("A", 2)]);
    expect(store.get("p")!.receivedAt).toBe(100_000);
  });
});

describe("orderedKeys", () => {
  it("ranks a ranked feed by latest value, largest first, ties by name; others by name", () => {
    const store = new FeedStore();
    const n = (key: string, ts: number, value: number): FeedEvent => ({ feedId: "c", kind: "counter", key, ts, payload: { value, label: key } });
    store.snapshot("c", "counter", [n("B", 1, 9), n("A", 1, 2), n("C", 1, 2), n("B", 2, 1), n("D", 1, 5)]);
    const feed = store.get("c")!;
    expect(orderedKeys(feed, true)).toEqual(["D", "A", "C", "B"]);
    expect(orderedKeys(feed)).toEqual(["A", "B", "C", "D"]);
  });
});

describe("trails", () => {
  const at = (ts: number, lat = ts / 1000): TrailPoint => [lat, 0, ts];

  it("adds a position at most every TRAIL_STEP_MS, and only if it moved", () => {
    const trail: TrailPoint[] = [];
    extendTrail(trail, at(0));
    extendTrail(trail, at(TRAIL_STEP_MS - 1)); // too soon
    extendTrail(trail, at(TRAIL_STEP_MS, 0)); // in the same place
    extendTrail(trail, at(TRAIL_STEP_MS + 1));
    expect(trail.map((p) => p[2])).toEqual([0, TRAIL_STEP_MS + 1]);
  });

  it("keeps the last TRAIL_POINTS, none older than TRAIL_MAX_AGE_MS before the newest", () => {
    const trail: TrailPoint[] = [];
    for (let i = 0; i < TRAIL_POINTS + 5; i++) extendTrail(trail, at(i * TRAIL_STEP_MS));
    expect(trail).toHaveLength(TRAIL_POINTS);
    expect(trail.at(-1)![2]).toBe((TRAIL_POINTS + 4) * TRAIL_STEP_MS);
    extendTrail(trail, at(trail.at(-1)![2] + TRAIL_MAX_AGE_MS + 1)); // after a long gap: only the new one
    expect(trail).toHaveLength(1);
  });

  it("keeps an aircraft's altitude with each place: 0 on the ground, none when unknown", () => {
    const plane = (altitude: number | null, ground = false): FeedEvent<"geo_point"> => ({
      feedId: "sim.aircraft",
      kind: "geo_point",
      key: "a",
      ts: 5,
      payload: {
        lat: 1,
        lon: 2,
        heading: null,
        speed: null,
        label: null,
        aircraft: { type: null, reg: null, category: null, altitude, ground, roll: null, climb: null },
      },
    });
    expect(trailPoint(plane(9000))).toEqual([1, 2, 5, 9000]);
    expect(trailPoint(plane(120, true))).toEqual([1, 2, 5, 0]);
    expect(trailPoint(plane(null))).toEqual([1, 2, 5]);
    const bus: FeedEvent<"geo_point"> = { ...plane(null), payload: { lat: 1, lon: 2, heading: null, speed: null, label: null } };
    expect(trailPoint(bus)).toEqual([1, 2, 5]);
    expect(extendTrail([], [1, 2, 5, 9000])).toEqual([[1, 2, 5, 9000]]);
  });

  it("start from the server's in a snapshot, then grow with batches", () => {
    const store = new FeedStore();
    const point = (ts: number, lat: number): FeedEvent => ({
      feedId: "v",
      kind: "geo_point",
      key: "bus",
      ts,
      payload: { lat, lon: 0, heading: null, speed: null, label: null },
    });
    store.snapshot("v", "geo_point", [point(2 * TRAIL_STEP_MS, 3)], 0, {
      bus: [
        [1, 0, 0],
        [2, 0, TRAIL_STEP_MS],
        [3, 0, 2 * TRAIL_STEP_MS],
      ],
    });
    store.batch("v", [point(3 * TRAIL_STEP_MS, 4)]);
    expect(
      store
        .get("v")!
        .trails.get("bus")!
        .map((p) => p[0]),
    ).toEqual([1, 2, 3, 4]);
    expect(store.get("v")!.keys.get("bus")).toHaveLength(1);
    store.clear();
    store.snapshot("v", "geo_point", []); // a new snapshot replaces them
    expect(store.get("v")!.trails.size).toBe(0);
  });
});
