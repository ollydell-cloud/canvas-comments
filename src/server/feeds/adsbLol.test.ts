import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import { adsbLolAircraft, adsbLolFlight, aircraftToEvents } from "./adsbLol.js";

const LONDON = { lat: 51.5, lon: -0.2, radiusNm: 60 };
import { normalize } from "./normalize.js";
import { fakeClock } from "./testkit.js";

const NOW = 1_765_720_000_000;
const flying = {
  hex: "ab4df7",
  flight: "GCLGA   ",
  r: "N8275V",
  t: "C172",
  category: "A1",
  alt_baro: 1725,
  gs: 92.6,
  track: 152.33,
  lat: 52.036743,
  lon: -1.503677,
  seen_pos: 2,
  roll: -12.3,
  baro_rate: 640,
};
const parked = { hex: "4079f7", flight: "", r: "G-EUPT", alt_baro: "ground", gs: 0.2, track: 90, lat: 51.47, lon: -0.45, seen_pos: 0 };

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("aircraftToEvents", () => {
  it("turns adsb.lol's aircraft into positions the hub accepts", () => {
    const events = aircraftToEvents({ now: NOW, ac: [flying, parked] });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ key: "ab4df7", ts: NOW - 2000, payload: { lat: 52.036743, lon: -1.503677, heading: 152.33, label: "GCLGA" } });
    expect((events[0]!.payload as { speed: number }).speed).toBeCloseTo(171.5, 1); // 92.6 knots
    // On the ground and not moving: stopped; no callsign: the registration.
    expect(events[1]).toMatchObject({ key: "4079f7", ts: NOW, payload: { speed: 0, label: "G-EUPT" } });
    const kind = FEEDS.find((f) => f.id === "aircraft.LHR")!.kind;
    for (const e of events) expect(normalize("aircraft.LHR", kind, e, NOW)).not.toBeNull();
  });

  it("keeps its type, registration, category and altitude in metres", () => {
    const [air, ground] = aircraftToEvents({ now: NOW, ac: [flying, parked] }).map((e) => normalize("aircraft.LHR", "geo_point", e, NOW)!.payload);
    expect(air).toMatchObject({ aircraft: { type: "C172", reg: "N8275V", category: "A1", altitude: 526, ground: false, roll: -12.3, climb: 3.3 } }); // 1,725 ft, 640 ft/min
    expect(ground).toMatchObject({ aircraft: { type: null, reg: "G-EUPT", category: null, altitude: null, ground: true, roll: null, climb: null } });
  });

  it("works out its bank from its turn when it doesn't send one, and its climb from geom_rate when baro_rate is missing", () => {
    const plain = { ...flying, roll: undefined, baro_rate: undefined };
    const turning = { ...plain, track_rate: 3, geom_rate: -1000 }; // a standard rate turn
    const [a] = aircraftToEvents({ now: NOW, ac: [turning] }).map((e) => normalize("aircraft.LHR", "geo_point", e, NOW)!.payload);
    // 92.6 knots at 3°/s: about 14°.
    expect(a).toMatchObject({ aircraft: { roll: 14.3, climb: -5.1 } });
    const [b] = aircraftToEvents({ now: NOW, ac: [plain] }).map((e) => normalize("aircraft.LHR", "geo_point", e, NOW)!.payload);
    expect(b).toMatchObject({ aircraft: { roll: null, climb: null } });
  });

  it("adds the route its lookup knows, asking by callsign, position and track (none on the ground)", () => {
    const asked: unknown[] = [];
    const cmn = { code: "GMMN", iata: "CMN", name: "Mohammed V International Airport", city: "Casablanca", country: "MA", lat: 33.3675, lon: -7.59 };
    const cai = { code: "HECA", iata: "CAI", name: "Cairo International Airport", city: "Cairo", country: "EG", lat: 30.12, lon: 31.41 };
    const events = aircraftToEvents({ now: NOW, ac: [flying, parked] }, (callsign, at) => {
      asked.push([callsign, at]);
      return callsign === "GCLGA" ? [cmn, cai] : undefined;
    });
    expect(asked).toEqual([
      ["GCLGA", { lat: 52.036743, lon: -1.503677, heading: 152.33 }],
      [null, { lat: 51.47, lon: -0.45, heading: null }],
    ]);
    expect(normalize("aircraft.LHR", "geo_point", events[0]!, NOW)!.payload).toMatchObject({ aircraft: { route: [cmn, cai] } });
    expect(events[1]!.payload).not.toHaveProperty("aircraft.route");
  });

  it("skips aircraft without a position, and copes with an empty or odd answer", () => {
    expect(aircraftToEvents({ now: NOW, ac: [{ hex: "abc", flight: "X" }, null, "nope"] })).toEqual([]);
    expect(aircraftToEvents({ now: NOW, ac: [] })).toEqual([]);
    expect(aircraftToEvents({ msg: "error" })).toEqual([]);
    expect(aircraftToEvents(null)).toEqual([]);
    expect(aircraftToEvents({ ac: [{ hex: "abc", lat: 1, lon: 2 }] })[0]).toMatchObject({
      ts: undefined,
      payload: { speed: null, heading: null, label: null },
    });
  });
});

describe("adsbLolAircraft", () => {
  it("asks about its area, sends what changed, re-sends the unchanged every 2 minutes, and waits after a 429", async () => {
    const { clock, advance } = fakeClock();
    const urls: string[] = [];
    let now = NOW;
    const answers = [
      () => Response.json({ now, ac: [flying, parked] }),
      () => Response.json({ now, ac: [{ ...flying, lat: 52.04 }, parked] }),
      () => new Response("slow down", { status: 429, headers: { "retry-after": "60" } }),
    ];
    const fetch = (async (url: string) => {
      urls.push(url);
      now += 15_000;
      return (answers.shift() ?? (() => Response.json({ now, ac: [{ ...flying, lat: 52.04 }, parked] })))();
    }) as typeof globalThis.fetch;
    const sent: string[][] = [];
    const stop = adsbLolAircraft({ area: LONDON, everyMs: 15_000, clock, fetch }).start((e) => sent.push(e.map((x) => String(x.key))));
    await settle();
    expect(urls[0]).toBe("https://api.adsb.lol/v2/point/51.5/-0.2/60");
    advance(15_000);
    await settle();
    expect(sent).toEqual([["ab4df7", "4079f7"], ["ab4df7"]]);
    advance(15_000); // 429: no polls for a minute
    await settle();
    for (let i = 0; i < 3; i++) {
      advance(15_000);
      await settle();
    }
    expect(urls).toHaveLength(3);
    // From here on nothing moves: each aircraft is still sent once its 2-minute slot changes.
    for (let i = 0; i < 12; i++) {
      advance(15_000);
      await settle();
    }
    const resent = sent.slice(2).flat();
    expect(resent).toContain("4079f7");
    expect(resent.filter((k) => k === "4079f7").length).toBeLessThanOrEqual(2);
    stop();
  });

  it("names its feed in log lines", async () => {
    const { clock } = fakeClock();
    const logged: string[] = [];
    const fetch = (async () => new Response("slow down", { status: 429 })) as unknown as typeof globalThis.fetch;
    const stop = adsbLolAircraft({ area: LONDON, feedId: "aircraft.LHR", everyMs: 15_000, clock, fetch, log: (m) => logged.push(m) }).start(() => {});
    await settle();
    expect(logged).toEqual(["Feed adsb.lol (aircraft.LHR) failed"]);
    stop();
  });

  it("sends its API key as x-api-key, and no key when it has none", async () => {
    const { clock } = fakeClock();
    const seen: (string | null)[] = [];
    const fetch = (async (_url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("x-api-key"));
      return Response.json({ now: NOW, ac: [] });
    }) as typeof globalThis.fetch;
    const stops = [
      adsbLolAircraft({ area: LONDON, everyMs: 15_000, apiKey: "test-key", clock, fetch }).start(() => {}),
      adsbLolAircraft({ area: LONDON, everyMs: 15_000, clock, fetch }).start(() => {}),
    ];
    await settle();
    expect(seen).toEqual(["test-key", null]);
    for (const stop of stops) stop();
  });

  it("follows one flight by its callsign", async () => {
    const { clock } = fakeClock();
    const urls: string[] = [];
    const fetch = (async (url: string) => {
      urls.push(url);
      return Response.json({ now: NOW, ac: [flying] });
    }) as typeof globalThis.fetch;
    const sent: string[] = [];
    const stop = adsbLolFlight({ callsign: "GCLGA", everyMs: 30_000, clock, fetch }).start((e) => sent.push(...e.map((x) => String(x.key))));
    await settle();
    expect(urls).toEqual(["https://api.adsb.lol/v2/callsign/GCLGA"]);
    expect(sent).toEqual(["ab4df7"]);
    stop();
  });
});
