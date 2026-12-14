import { describe, expect, it, vi } from "vitest";
import type { FeedEvent } from "../../shared/protocol.js";
import { type Clock, FeedHub, type FeedSource } from "./hub.js";
import type { RawEvent } from "./normalize.js";

/** A clock whose time moves only when told. */
function fakeClock() {
  let now = 0;
  const timers: { at: number; every: number | null; fn: () => void; live: boolean }[] = [];
  const add = (ms: number, fn: () => void, every: boolean) => {
    const timer = { at: now + ms, every: every ? ms : null, fn, live: true };
    timers.push(timer);
    return () => void (timer.live = false);
  };
  const clock: Clock = { now: () => now, every: (ms, fn) => add(ms, fn, true), after: (ms, fn) => add(ms, fn, false) };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      if (next.every) next.at += next.every;
      else next.live = false;
      next.fn();
    }
    now = end;
  };
  return { clock, advance, live: () => timers.filter((t) => t.live).length };
}

/** A source that starts with one price and is pushed by the test. */
function manualSource() {
  let emit: ((events: RawEvent[]) => void) | null = null;
  const source: FeedSource = {
    start: vi.fn((e: (events: RawEvent[]) => void) => {
      emit = e;
      e([{ key: "NORD", payload: { price: 1 } }]);
      return stop;
    }),
  };
  const stop = vi.fn(() => {
    emit = null;
  });
  return { source, stop, push: (events: RawEvent[]) => emit?.(events) };
}

function setup() {
  const { clock, advance, live } = fakeClock();
  const prices = manualSource();
  const delivered: [string, FeedEvent[]][] = [];
  const hub = new FeedHub({
    sources: { "sim.prices": prices.source },
    deliver: (id, events) => delivered.push([id, events]),
    clock,
    batchMs: 250,
    idleMs: 1000,
  });
  return { hub, prices, delivered, advance, live };
}

describe("FeedHub", () => {
  it("starts a feed when it's wanted, with what the source sends at once in its snapshot", () => {
    const { hub, prices } = setup();
    hub.want(["sim.prices", "sim.unknown"]);
    expect(prices.source.start).toHaveBeenCalledTimes(1);
    expect(hub.runningFeeds()).toEqual(["sim.prices"]);
    expect(hub.snapshot("sim.prices")).toMatchObject([{ feedId: "sim.prices", kind: "price_tick", key: "NORD", payload: { price: 1 } }]);
    expect(hub.snapshot("sim.vehicles")).toEqual([]);
  });

  it("batches events every interval, one per key, and drops ones that don't fit", () => {
    const { hub, prices, delivered, advance } = setup();
    hub.want(["sim.prices"]);
    prices.push([
      { key: "NORD", payload: { price: 2 } },
      { key: "NORD", payload: { price: 3 } },
      { key: "KITE", payload: { price: -5 } },
    ]);
    expect(delivered).toEqual([]);
    advance(250);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]![1].map((e) => e.payload)).toEqual([{ price: 3 }]);
    advance(250);
    expect(delivered).toHaveLength(1); // nothing new: nothing sent
    expect(hub.snapshot("sim.prices").map((e) => e.payload)).toEqual([{ price: 1 }, { price: 3 }]);
  });

  it("says how long ago a feed last had new data: from its first events, then each delivery", () => {
    const { hub, prices, advance } = setup();
    expect(hub.updatedMsAgo("sim.prices")).toBeNull();
    hub.want(["sim.prices"]);
    expect(hub.updatedMsAgo("sim.prices")).toBe(0);
    advance(1000); // batches with nothing new don't count
    expect(hub.updatedMsAgo("sim.prices")).toBe(1000);
    prices.push([{ key: "NORD", payload: { price: 2 } }]);
    advance(250);
    expect(hub.updatedMsAgo("sim.prices")).toBe(0);
    advance(100);
    expect(hub.updatedMsAgo("sim.prices")).toBe(100);
  });

  it("stops a feed nobody wants after it has been idle, unless it's wanted again first", () => {
    const { hub, prices, advance, live } = setup();
    hub.want(["sim.prices"]);
    hub.want([]);
    advance(900);
    hub.want(["sim.prices"]); // a reload: back in time
    advance(2000);
    expect(prices.stop).not.toHaveBeenCalled();
    hub.want([]);
    advance(1000);
    expect(prices.stop).toHaveBeenCalledTimes(1);
    expect(hub.runningFeeds()).toEqual([]);
    expect(live()).toBe(0); // no batch timer left running
    prices.push([{ key: "NORD", payload: { price: 9 } }]); // a late event is ignored
    expect(hub.snapshot("sim.prices")).toEqual([]);
  });

  it("keeps going when a source fails to start", () => {
    const { clock } = fakeClock();
    const log = vi.fn();
    const hub = new FeedHub({
      sources: {
        "sim.prices": {
          start: () => {
            throw new Error("no key");
          },
        },
      },
      deliver: () => {},
      clock,
      log,
    });
    hub.want(["sim.prices"]);
    expect(hub.runningFeeds()).toEqual([]);
    expect(log).toHaveBeenCalledWith("Feed sim.prices failed to start", expect.any(Error));
  });
});
