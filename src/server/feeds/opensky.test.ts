import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import { normalize } from "./normalize.js";
import { LONDON, OPENSKY_TOKEN_URL, openSkyAircraft, statesToEvents } from "./opensky.js";
import { openSkyCredentials } from "./sources.js";
import { fakeClock } from "./testkit.js";

// [icao24, callsign, origin_country, time_position, last_contact, longitude, latitude, baro_altitude,
//  on_ground, velocity, true_track, vertical_rate, sensors, geo_altitude, squawk, spi, position_source]
const flying = ["4079f7", "BAW442K ", "United Kingdom", 1_765_720_000, 1_765_720_000, -0.47, 51.47, 900, false, 80, 270, -5, null, 950, null, false, 0];
const parked = ["02013e", "RAM800F ", "Morocco", 1_765_719_000, 1_765_720_000, -0.44, 51.46, null, true, 0, 135, null, null, null, "7447", false, 0];

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("statesToEvents", () => {
  it("turns state vectors into positions the hub accepts: callsign as label, km/h, parked as stopped", () => {
    const events = statesToEvents({ time: 1, states: [flying, parked] });
    expect(events).toEqual([
      { key: "4079f7", ts: 1_765_720_000_000, payload: { lat: 51.47, lon: -0.47, heading: 270, speed: 288, label: "BAW442K" } },
      { key: "02013e", ts: 1_765_719_000_000, payload: { lat: 51.46, lon: -0.44, heading: 135, speed: 0, label: "RAM800F" } },
    ]);
    const kind = FEEDS.find((f) => f.id === "opensky.london")!.kind;
    for (const e of events) expect(normalize("opensky.london", kind, e, 1_765_720_000_000)).not.toBeNull();
  });

  it("skips aircraft without a position, and copes with no states at all", () => {
    expect(statesToEvents({ states: [["abc", "X", "", null, 0, null, null]] })).toEqual([]);
    expect(statesToEvents({ time: 1, states: null })).toEqual([]);
    expect(statesToEvents(null)).toEqual([]);
    expect(statesToEvents({ states: [["abc", "  ", "", null, 0, 1, 2, null, false, null, null]] })[0]!.payload).toMatchObject({
      label: null,
      speed: null,
      heading: null,
    });
  });
});

describe("openSkyAircraft", () => {
  it("asks about its box, sends only aircraft that changed, and waits as long as a 429 says", async () => {
    const { clock, advance } = fakeClock();
    const urls: string[] = [];
    const answers = [
      () => Response.json({ time: 1, states: [flying, parked] }, { headers: { "x-rate-limit-remaining": "2" } }),
      () => Response.json({ time: 2, states: [flying, Object.assign([...parked], { 5: -0.43 })] }),
      () => new Response("Too many requests", { status: 429, headers: { "x-rate-limit-retry-after-seconds": "300" } }),
      () => Response.json({ time: 3, states: [] }),
    ];
    const fetch = (async (url: string) => (urls.push(url), answers.shift()!())) as typeof globalThis.fetch;
    const sent: string[][] = [];
    const logs: string[] = [];
    const stop = openSkyAircraft({ box: LONDON, everyMs: 60_000, clock, fetch, log: (m) => logs.push(m) }).start((e) => sent.push(e.map((x) => String(x.key))));
    await settle();
    expect(urls[0]).toBe("https://opensky-network.org/api/states/all?lamin=50.9&lomin=-1.4&lamax=52.1&lomax=1");
    advance(60_000);
    await settle();
    expect(sent).toEqual([["4079f7", "02013e"], ["02013e"]]);
    advance(60_000); // 429: wait 5 minutes
    await settle();
    expect(logs).toEqual(["Feed OpenSky failed"]);
    for (let i = 0; i < 4; i++) {
      advance(60_000);
      await settle();
    }
    expect(urls).toHaveLength(3);
    advance(60_000);
    await settle();
    expect(urls).toHaveLength(4);
    stop();
  });
});

describe("openSkyAircraft with an account", () => {
  const credentials = { clientId: "client-1", clientSecret: "s3cret-value" };

  /** A fetch that signs in and answers states, recording each request. */
  function fakeOpenSky(statesAnswers: ((auth: string | null) => Response)[]) {
    const calls: { url: string; auth: string | null; body: string | null }[] = [];
    let issued = 0;
    const fetch = (async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      calls.push({ url, auth: headers.get("authorization"), body: init.body ? String(init.body) : null });
      if (url === OPENSKY_TOKEN_URL) return Response.json({ access_token: `token-${++issued}`, expires_in: 1800 });
      return (statesAnswers.shift() ?? (() => Response.json({ time: 1, states: [] })))(headers.get("authorization"));
    }) as typeof globalThis.fetch;
    return { fetch, calls };
  }

  it("signs in once with client credentials, sends the token, and reuses it until shortly before it expires", async () => {
    const { clock, advance } = fakeClock();
    const ok = () => Response.json({ time: 1, states: [flying] });
    const { fetch, calls } = fakeOpenSky([ok, ok, ok]);
    const stop = openSkyAircraft({ box: LONDON, everyMs: 60_000, credentials, clock, fetch }).start(() => {});
    await settle();
    advance(60_000);
    await settle();
    const signIn = calls.filter((c) => c.url === OPENSKY_TOKEN_URL);
    expect(signIn).toHaveLength(1);
    expect(new URLSearchParams(signIn[0]!.body!).get("grant_type")).toBe("client_credentials");
    expect(calls.filter((c) => c.url !== OPENSKY_TOKEN_URL).map((c) => c.auth)).toEqual(["Bearer token-1", "Bearer token-1"]);
    for (let minute = 2; minute <= 28; minute++) {
      advance(60_000);
      await settle();
    }
    expect(calls.filter((c) => c.url === OPENSKY_TOKEN_URL)).toHaveLength(1); // 28 minutes: still the first token
    advance(60_000); // 29 minutes: within a minute of its 30
    await settle();
    expect(calls.filter((c) => c.url === OPENSKY_TOKEN_URL)).toHaveLength(2);
    expect(calls.at(-1)!.auth).toBe("Bearer token-2");
    stop();
  });

  it("signs in again once when OpenSky refuses the token", async () => {
    const { clock } = fakeClock();
    const sent: string[][] = [];
    const { fetch, calls } = fakeOpenSky([() => new Response(null, { status: 401 }), () => Response.json({ time: 1, states: [flying] })]);
    const stop = openSkyAircraft({ box: LONDON, everyMs: 60_000, credentials, clock, fetch }).start((e) => sent.push(e.map((x) => String(x.key))));
    await settle();
    await settle();
    expect(calls.map((c) => (c.url === OPENSKY_TOKEN_URL ? "sign-in" : c.auth))).toEqual(["sign-in", "Bearer token-1", "sign-in", "Bearer token-2"]);
    expect(sent).toEqual([["4079f7"]]);
    stop();
  });

  it("reports a failed sign-in by its status, never with the secret", async () => {
    const { clock } = fakeClock();
    const logs: unknown[] = [];
    const fetch = (async () => new Response("bad client", { status: 401 })) as typeof globalThis.fetch;
    const stop = openSkyAircraft({ box: LONDON, everyMs: 60_000, credentials, clock, fetch, log: (m, e) => logs.push(m, String(e)) }).start(() => {});
    await settle();
    expect(logs).toEqual(["Feed OpenSky failed", "Error: OpenSky sign-in failed: HTTP 401"]);
    expect(JSON.stringify(logs)).not.toContain(credentials.clientSecret);
    stop();
  });
});

describe("openSkyCredentials", () => {
  it("uses both variables or neither, and says so when only one is set", () => {
    const logs: string[] = [];
    const log = (m: string) => logs.push(m);
    expect(openSkyCredentials({ OPENSKY_CLIENT_ID: " id ", OPENSKY_CLIENT_SECRET: "secret" }, log)).toEqual({ clientId: "id", clientSecret: "secret" });
    expect(openSkyCredentials({}, log)).toBeUndefined();
    expect(logs).toEqual([]);
    expect(openSkyCredentials({ OPENSKY_CLIENT_ID: "id" }, log)).toBeUndefined();
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("id ");
  });
});
