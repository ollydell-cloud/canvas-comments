import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import type { Clock } from "./hub.js";
import { normalize, type RawEvent } from "./normalize.js";
import { simulatedSources } from "./simulated.js";

/** What a source sends as it starts: its first picture. */
function firstPicture(start: (emit: (e: RawEvent[]) => void) => () => void): RawEvent[] {
  const out: RawEvent[] = [];
  start((events) => out.push(...events))();
  return out;
}

describe("simulated feeds", () => {
  it("there's a source for every simulated feed, and every event they send passes normalize()", () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const timers: (() => void)[] = [];
    const clock: Clock = {
      now: () => 1_000_000,
      every: (_ms, fn) => {
        timers.push(fn);
        return () => {};
      },
      after: (_ms, fn) => {
        timers.push(fn);
        return () => {};
      },
    };
    const sources = simulatedSources({ clock, random });
    for (const feed of FEEDS.filter((f) => f.id.startsWith("sim."))) {
      const source = sources[feed.id];
      expect(source, feed.id).toBeDefined();
      timers.length = 0;
      const events: RawEvent[] = [];
      const stop = source!.start((e) => events.push(...e));
      for (let round = 0; round < 20; round++) for (const fn of timers.splice(0)) fn();
      stop();
      expect(events.length, feed.id).toBeGreaterThan(0);
      if (feed.keys) expect(new Set(events.map((e) => e.key)), feed.id).toEqual(new Set(feed.keys));
      for (const raw of events) expect(normalize(feed.id, feed.kind, raw, 1_000_000), `${feed.id} ${JSON.stringify(raw)}`).not.toBeNull();
    }
  });

  it("buses report positions near the made-up town, each with a heading", () => {
    const sources = simulatedSources();
    const events = firstPicture(sources["sim.vehicles"]!.start);
    expect(events).toHaveLength(30);
    for (const e of events) {
      const p = e.payload as { lat: number; lon: number; heading: number };
      expect(Math.abs(p.lat - 52)).toBeLessThan(0.2);
      expect(Math.abs(p.lon - 5)).toBeLessThan(0.3);
      expect(p.heading).toBeGreaterThanOrEqual(0);
    }
  });
});
