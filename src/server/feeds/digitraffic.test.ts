import { describe, expect, it } from "vitest";
import {
  DIGITRAFFIC,
  bearing,
  digitrafficShips,
  digitrafficTrains,
  shipsByMmsi,
  shipsToEvents,
  trainLabels,
  trainsToEvents,
  type TrainTrail,
} from "./digitraffic.js";
import { normalize } from "./normalize.js";
import { fakeClock } from "./testkit.js";

const NOW = 1_797_293_900_000;
const settle = () => new Promise((r) => setTimeout(r, 0));

const ship = (mmsi: number, props: Record<string, unknown> = {}, at = [21.3, 58.9]) => ({
  type: "Feature",
  mmsi,
  geometry: { type: "Point", coordinates: at },
  properties: { mmsi, sog: 9.7, cog: 214.2, navStat: 0, heading: 213, timestampExternal: NOW - 14_000, ...props },
});
const vessels = [
  { mmsi: 1, name: "KHOLMOGORY", shipType: 70 },
  { mmsi: 2, name: "VIKING  GRACE ", shipType: 60 },
  { mmsi: 3, name: "SOLAR", shipType: 80 },
];

describe("shipsToEvents", () => {
  it("turns AIS positions into positions with the ship's name and kind", () => {
    const ships = shipsByMmsi(vessels);
    const events = shipsToEvents({ features: [ship(1), ship(2, { sog: 0.2, navStat: 5 }), ship(3), ship(4)] }, ships, NOW);
    expect(events.map((e) => [e.key, (e.payload as { label: unknown }).label, (e.payload as { vehicle: unknown }).vehicle])).toEqual([
      ["1", "KHOLMOGORY", "ship"],
      ["2", "VIKING GRACE", "ferry"],
      ["3", "SOLAR", "tanker"],
      ["4", null, "ship"],
    ]);
    expect(events[0]).toMatchObject({ ts: NOW - 14_000, payload: { lat: 58.9, lon: 21.3, heading: 213 } });
    expect((events[0]!.payload as { speed: number }).speed).toBeCloseTo(17.96, 1); // 9.7 knots
    expect(events[1]!.payload).toMatchObject({ speed: 0 }); // moored, drifting: stopped
    for (const e of events) expect(normalize("digitraffic.ships", "geo_point", e, NOW)?.payload).toMatchObject({ vehicle: expect.any(String) });
  });

  it("uses the course when the heading isn't known, and leaves out unknown speeds and old positions", () => {
    const [a, b] = shipsToEvents(
      { features: [ship(1, { heading: 511, sog: 102.3 }), ship(2, { heading: 511, cog: 360 }), ship(3, { timestampExternal: NOW - 6 * 60_000 })] },
      shipsByMmsi(vessels),
      NOW,
    );
    expect(a!.payload).toMatchObject({ heading: 214.2, speed: null });
    expect(b!.payload).toMatchObject({ heading: null });
    expect(shipsToEvents({ features: [ship(3, { timestampExternal: NOW - 6 * 60_000 })] }, new Map(), NOW)).toEqual([]);
  });

  it("ignores what isn't a ship's position", () => {
    expect(shipsToEvents(null, new Map(), NOW)).toEqual([]);
    expect(shipsToEvents({ features: [null, { properties: { mmsi: 1 } }, ship(1, {}, ["x", 1] as never)] }, new Map(), NOW)).toEqual([]);
  });
});

describe("trains", () => {
  const train = (n: number, lat: number, lon: number, seconds = 0) => ({
    trainNumber: n,
    departureDate: "2026-12-15",
    location: { type: "Point", coordinates: [lon, lat] },
    speed: 80,
    timestamp: new Date(NOW + seconds * 1000).toISOString(),
  });
  const labels = trainLabels({
    data: {
      currentlyRunningTrains: [
        { trainNumber: 27, departureDate: "2026-12-15", commuterLineid: "", trainType: { name: "IC" } },
        { trainNumber: 9671, departureDate: "2026-12-15", commuterLineid: "A", trainType: { name: "HL" } },
        { trainNumber: 54702, departureDate: "2026-12-15", commuterLineid: "", trainType: { name: "T" } },
      ],
    },
  });

  it("labels trains by type and number, or by commuter line", () => {
    expect([...labels.values()]).toEqual(["IC 27", "A train", "Freight 54702"]);
    const events = trainsToEvents([train(27, 60.2, 24.9), train(9671, 60.2, 24.8), train(3, 61, 25)], labels, new Map());
    expect(events.map((e) => (e.payload as { label: string }).label)).toEqual(["IC 27", "A train", "Train 3"]);
    expect(events[0]).toMatchObject({ key: "27", ts: NOW, payload: { speed: 80, heading: null, vehicle: "train" } });
    for (const e of events) expect(normalize("digitraffic.trains", "geo_point", e, NOW)).not.toBeNull();
    // Its journey, for its timetable: departure date and number.
    expect(normalize("digitraffic.trains", "geo_point", events[0]!, NOW)?.payload).toMatchObject({
      transit: { route: "2026-12-15_27", direction: null, stop: null, at: false },
    });
  });

  it("works out a train's heading once it has moved", () => {
    const trail: TrainTrail = new Map();
    trainsToEvents([train(27, 60.2, 24.9)], labels, trail);
    const [still] = trainsToEvents([train(27, 60.20001, 24.9, 15)], labels, trail); // about 1 m
    expect(still!.payload).toMatchObject({ heading: null });
    const [north] = trainsToEvents([train(27, 60.21, 24.9, 30)], labels, trail);
    expect((north!.payload as { heading: number }).heading).toBeCloseTo(0, 0);
    const [stopped] = trainsToEvents([train(27, 60.21, 24.9, 45)], labels, trail);
    expect((stopped!.payload as { heading: number }).heading).toBeCloseTo(0, 0); // keeps its last heading
  });

  it("measures bearings clockwise from north", () => {
    expect(bearing({ lat: 60, lon: 25 }, { lat: 60, lon: 26 })).toBeCloseTo(89.6, 0);
    expect(bearing({ lat: 60, lon: 25 }, { lat: 59, lon: 25 })).toBeCloseTo(180, 5);
  });
});

describe("Digitraffic sources", () => {
  it("names itself, fetches ships' names once, and sends a ship when it reports again", async () => {
    const { clock, advance } = fakeClock();
    const requests: { url: string; user: string | null }[] = [];
    let reported = -1000;
    const fetch = (async (url: string, init?: RequestInit) => {
      requests.push({ url, user: new Headers(init?.headers).get("digitraffic-user") });
      if (url === DIGITRAFFIC.ships) return Response.json(vessels);
      return Response.json({ features: [ship(1, { timestampExternal: reported }), ship(2, { timestampExternal: -1000 })] });
    }) as typeof globalThis.fetch;
    const sent: string[][] = [];
    const stop = digitrafficShips({ everyMs: 30_000, clock, fetch }).start((e) => sent.push(e.map((x) => String(x.key))));
    await settle();
    reported = 20_000;
    advance(30_000);
    await settle();
    expect(sent).toEqual([["1", "2"], ["1"]]);
    expect(requests.map((r) => r.url.replace(/\?.*/, ""))).toEqual([DIGITRAFFIC.ships, DIGITRAFFIC.shipLocations, DIGITRAFFIC.shipLocations]);
    expect(requests[1]!.url).toBe(`${DIGITRAFFIC.shipLocations}?from=-300000`);
    expect(requests.every((r) => r.user === "canvas-comments")).toBe(true);
    stop();
  });

  it("asks which trains are running, then not again for a while, and waits after a 429", async () => {
    const { clock, advance } = fakeClock();
    const urls: string[] = [];
    let busy = false;
    const fetch = (async (url: string) => {
      urls.push(url);
      if (busy) return new Response("slow down", { status: 429, headers: { "retry-after": "60" } });
      if (url === DIGITRAFFIC.trainsGraphql)
        return Response.json({ data: { currentlyRunningTrains: [{ trainNumber: 27, departureDate: "2026-12-15", trainType: { name: "IC" } }] } });
      return Response.json([
        { trainNumber: 27, departureDate: "2026-12-15", location: { coordinates: [24.9, 60.2] }, speed: 10, timestamp: new Date(clock.now()).toISOString() },
      ]);
    }) as typeof globalThis.fetch;
    const labels: string[] = [];
    const stop = digitrafficTrains({ everyMs: 15_000, clock, fetch }).start((e) => labels.push(...e.map((x) => (x.payload as { label: string }).label)));
    await settle();
    advance(15_000);
    await settle();
    expect(labels).toEqual(["IC 27", "IC 27"]);
    expect(urls.filter((u) => u === DIGITRAFFIC.trainsGraphql)).toHaveLength(1);
    busy = true;
    advance(15_000);
    await settle();
    const asked = urls.length;
    advance(30_000); // within the minute it asked for
    await settle();
    expect(urls).toHaveLength(asked);
    stop();
  });
});
