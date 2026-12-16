import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import { vehicleFeed, type TestVehicle } from "./testkit.js";
import { gtfsVehicles, mbtaVehicleKind, routeLabel } from "./gtfsVehicles.js";
import type { Clock } from "./hub.js";
import { type RawEvent, normalize } from "./normalize.js";

/** Timers that run only when the test says, and a fetch that answers from a queue. */
function setup(answers: (() => Response | Promise<Response>)[]) {
  const timers: { fn: () => void; every: boolean; live: boolean }[] = [];
  const clock: Clock = {
    now: () => 1_765_720_000_000,
    every: (_ms, fn) => {
      const t = { fn, every: true, live: true };
      timers.push(t);
      return () => void (t.live = false);
    },
    after: (_ms, fn) => {
      const t = { fn, every: false, live: true };
      timers.push(t);
      return () => void (t.live = false);
    },
  };
  const requests: { url: string; headers: Record<string, string>; signal: AbortSignal }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string>, signal: init.signal! });
    const answer = answers.shift();
    if (!answer) throw new Error("no answer queued");
    return answer();
  }) as typeof globalThis.fetch;
  const logs: string[] = [];
  const events: RawEvent[][] = [];
  const source = gtfsVehicles({ url: "https://example.test/vp.pb", everyMs: 15_000, clock, fetch, log: (m) => logs.push(m) });
  const stop = source.start((e) => events.push(e));
  /** Lets the poll in progress finish. */
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** The next poll, as the interval would start it. */
  const tick = async () => {
    for (const t of timers.filter((t) => t.live && t.every)) t.fn();
    await settle();
  };
  return { events, requests, logs, stop, settle, tick, timers };
}

const pb = (vehicles: TestVehicle[], etag = '"1"') =>
  new Response(vehicleFeed(vehicles), { status: 200, headers: { etag, "content-type": "application/x-protobuf" } });

describe("gtfsVehicles", () => {
  it("polls at once, and sends each vehicle as a position the hub accepts", async () => {
    const t = setup([
      () => pb([{ id: "y1", lat: 42.35, lon: -71.06, bearing: 90, speed: 10, routeId: "66", timestamp: 1_765_719_990, directionId: 0, stopId: "1123" }]),
    ]);
    await t.settle();
    expect(t.events).toHaveLength(1);
    const [event] = t.events[0]!;
    expect(event).toMatchObject({ key: "y1", ts: 1_765_719_990_000, payload: { heading: 90, label: "Route 66" } });
    expect((event!.payload as { speed: number }).speed).toBeCloseTo(36); // 10 m/s
    const kind = FEEDS.find((f) => f.id === "mbta.vehicles")!.kind;
    const checked = normalize("mbta.vehicles", kind, event!, 1_765_720_000_000);
    expect(checked?.payload).toMatchObject({ transit: { route: "66", direction: 0, stop: "1123", at: false } });
    t.stop();
  });

  it("counts a vehicle at a stop with no speed as stopped", async () => {
    const t = setup([
      () =>
        pb([
          { id: "a", lat: 1, lon: 2, status: 1 },
          { id: "b", lat: 1, lon: 2, status: 2 },
        ]),
    ]);
    await t.settle();
    expect(t.events[0]!.map((e) => (e.payload as { speed: number | null }).speed)).toEqual([0, null]);
    t.stop();
  });

  it("sends only the vehicles that changed, and asks with the last ETag", async () => {
    const t = setup([
      () =>
        pb(
          [
            { id: "a", lat: 1, lon: 2, timestamp: 100 },
            { id: "b", lat: 3, lon: 4, timestamp: 100 },
          ],
          '"v1"',
        ),
      () =>
        pb(
          [
            { id: "a", lat: 1, lon: 2, timestamp: 100 },
            { id: "b", lat: 3.1, lon: 4, timestamp: 110 },
          ],
          '"v2"',
        ),
      () => new Response(null, { status: 304 }),
    ]);
    await t.settle();
    await t.tick();
    await t.tick();
    expect(t.events.map((batch) => batch.map((e) => e.key))).toEqual([["a", "b"], ["b"]]);
    expect(t.requests[0]!.headers["If-None-Match"]).toBeUndefined();
    expect(t.requests[1]!.headers["If-None-Match"]).toBe('"v1"');
    expect(t.requests[2]!.headers["If-None-Match"]).toBe('"v2"');
    t.stop();
  });

  it("logs a failure once, keeps polling, and says when it works again", async () => {
    const t = setup([
      () => new Response("nope", { status: 503 }),
      () => Promise.reject(new Error("network down")),
      () => new Response(new Uint8Array([0x0b]), { status: 200 }),
      () => pb([{ id: "a", lat: 1, lon: 2 }]),
    ]);
    await t.settle();
    await t.tick();
    await t.tick();
    expect(t.logs).toEqual(["Feed https://example.test/vp.pb failed"]);
    await t.tick();
    expect(t.logs).toEqual(["Feed https://example.test/vp.pb failed", "Feed https://example.test/vp.pb is working again"]);
    expect(t.events).toHaveLength(1);
    t.stop();
  });

  it("refuses a file that says it's too large, without reading it", async () => {
    const t = setup([() => new Response(new Uint8Array(10), { status: 200, headers: { "content-length": String(6 * 1024 * 1024) } })]);
    await t.settle();
    expect(t.events).toEqual([]);
    expect(t.logs).toHaveLength(1);
    t.stop();
  });

  it("doesn't start a poll while the last is still going, and stops cleanly", async () => {
    let release: (r: Response) => void = () => {};
    const t = setup([() => new Promise<Response>((r) => (release = r))]);
    await t.tick(); // the first poll hasn't answered: no second request
    expect(t.requests).toHaveLength(1);
    t.stop();
    expect(t.requests[0]!.signal.aborted).toBe(true);
    expect(t.timers.every((timer) => !timer.live || !timer.every)).toBe(true);
    release(pb([{ id: "a", lat: 1, lon: 2 }]));
    await t.settle();
    expect(t.events).toEqual([]); // nothing after stopping
    expect(t.logs).toEqual([]);
  });

  it("labels routes: bus numbers as Route n, others by name, else the vehicle's label", () => {
    const v = { entityId: "e", vehicleId: "v", lat: 0, lon: 0, bearing: null, speed: null, stopped: false, directionId: null, stopId: null, timestamp: null };
    expect(routeLabel({ ...v, routeId: "39", label: "x" })).toBe("Route 39");
    expect(routeLabel({ ...v, routeId: "Red", label: "x" })).toBe("Red");
    expect(routeLabel({ ...v, routeId: null, label: "1234" })).toBe("1234");
  });

  it("tells the MBTA's subway, trams, trains, ferries and buses apart by route", () => {
    const v = {
      entityId: "e",
      vehicleId: "v",
      lat: 0,
      lon: 0,
      bearing: null,
      speed: null,
      stopped: false,
      directionId: null,
      stopId: null,
      timestamp: null,
      label: null,
    };
    const kind = (routeId: string | null) => mbtaVehicleKind({ ...v, routeId });
    expect(kind("Red")).toBe("subway");
    expect(kind("Blue")).toBe("subway");
    expect(kind("Green-B")).toBe("tram");
    expect(kind("Mattapan")).toBe("tram");
    expect(kind("CR-Worcester")).toBe("train");
    expect(kind("Boat-F1")).toBe("ferry");
    expect(kind("66")).toBe("bus");
    expect(kind("SL1")).toBe("bus");
    expect(kind("Shuttle-Generic")).toBe("bus");
    expect(kind(null)).toBeNull();
  });
});
