import { describe, expect, it, vi } from "vitest";
import type { FeedEvent } from "../shared/protocol.js";
import { HISTORY_PER_KEY } from "../shared/feeds.js";
import { FeedStore, latestEvents, sortedKeys } from "./feeds.js";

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
});
