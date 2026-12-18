import { describe, expect, it } from "vitest";
import { normalize } from "./normalize.js";

const NOW = Date.parse("2026-12-14T12:00:00Z");

describe("normalize", () => {
  it("tags an event with its feed and kind, and tidies its payload", () => {
    expect(
      normalize(
        "f",
        "geo_point",
        { key: "bus-1", ts: NOW - 500, payload: { lat: 52.1234567, lon: 5.1, heading: -90, speed: 21.26, label: " Route\n1 " } },
        NOW,
      ),
    ).toEqual({
      feedId: "f",
      kind: "geo_point",
      key: "bus-1",
      ts: NOW - 500,
      payload: { lat: 52.123457, lon: 5.1, heading: 270, speed: 21.3, label: "Route 1" },
    });
    expect(normalize("f", "price_tick", { key: "NORD", payload: { price: 41.123456789 } }, NOW)).toMatchObject({ ts: NOW, payload: { price: 41.123457 } });
    // Eight significant digits, so small prices keep their precision and large ones their cents.
    expect(normalize("f", "price_tick", { key: "DOGE", payload: { price: 0.047581234 } }, NOW)).toMatchObject({ payload: { price: 0.047581234 } });
    expect(normalize("f", "price_tick", { key: "BTC", payload: { price: 47062.2849 } }, NOW)).toMatchObject({ payload: { price: 47062.285 } });
    expect(normalize("f", "counter", { key: "riders", payload: { value: 12 } }, NOW)).toMatchObject({ payload: { value: 12, label: null } });
    expect(normalize("f", "status_event", { key: "a1", payload: { level: "panic", text: "Hi" } }, NOW)).toMatchObject({
      payload: { level: "info", text: "Hi" },
    });
  });

  it("drops events that don't fit their kind", () => {
    const bad = [
      normalize("f", "geo_point", { key: "b", payload: { lat: 91, lon: 0 } }, NOW),
      normalize("f", "geo_point", { key: "b", payload: { lat: "52", lon: 5 } }, NOW),
      normalize("f", "price_tick", { key: "X", payload: { price: -1 } }, NOW),
      normalize("f", "price_tick", { key: "X", payload: { price: Number.NaN } }, NOW),
      normalize("f", "status_event", { key: "a", payload: { text: "   " } }, NOW),
      normalize("f", "counter", { key: "c", payload: null }, NOW),
      normalize("f", "counter", { key: "", payload: { value: 1 } }, NOW),
      normalize("f", "counter", { key: 7, payload: { value: 1 } }, NOW),
    ];
    expect(bad).toEqual(bad.map(() => null));
  });

  it("uses the server's time when the source's is missing or far off", () => {
    expect(normalize("f", "counter", { key: "c", ts: "soon", payload: { value: 1 } }, NOW)?.ts).toBe(NOW);
    expect(normalize("f", "counter", { key: "c", ts: NOW + 2 * 86_400_000, payload: { value: 1 } }, NOW)?.ts).toBe(NOW);
  });

  it("drops optional fields that aren't numbers", () => {
    expect(normalize("f", "geo_point", { key: "b", payload: { lat: 0, lon: 0, heading: "N", speed: -3 } }, NOW)?.payload).toEqual({
      lat: 0,
      lon: 0,
      heading: null,
      speed: null,
      label: null,
    });
  });

  it("keeps a vehicle's kind only when it's one of VEHICLE_KINDS", () => {
    const payload = (vehicle: unknown) => normalize("f", "geo_point", { key: "b", payload: { lat: 0, lon: 0, vehicle } }, NOW)?.payload;
    expect(payload("ship")).toMatchObject({ vehicle: "ship" });
    expect(payload("spaceship")).not.toHaveProperty("vehicle");
    expect(payload(3)).not.toHaveProperty("vehicle");
  });

  it("keeps a transit trip only with a route id, and checks its fields", () => {
    const payload = (transit: unknown) => normalize("f", "geo_point", { key: "b", payload: { lat: 0, lon: 0, transit } }, NOW)?.payload;
    expect(payload({ route: "Orange", direction: 1, stop: "70036", at: true })).toMatchObject({
      transit: { route: "Orange", direction: 1, stop: "70036", at: true },
    });
    expect(payload({ route: "CR-Worcester", direction: 2, stop: "<b>", at: "yes" })).toMatchObject({
      transit: { route: "CR-Worcester", direction: null, stop: null, at: false },
    });
    expect(payload({ route: "no spaces" })).not.toHaveProperty("transit");
    expect(payload("Orange")).not.toHaveProperty("transit");
  });

  it("keeps an aircraft's facts only when checked", () => {
    const payload = (aircraft: unknown) => normalize("f", "geo_point", { key: "b", payload: { lat: 0, lon: 0, aircraft } }, NOW)?.payload;
    expect(payload({ type: "B738", reg: " N327VP ", category: "A3", altitude: 4690.4, ground: false, roll: -24.56, climb: 9.04 })).toMatchObject({
      aircraft: { type: "B738", reg: "N327VP", category: "A3", altitude: 4690, ground: false, roll: -24.6, climb: 9 },
    });
    expect(payload({ type: "<b>", reg: 7, category: "Z9", altitude: 99_999, ground: "yes", roll: 120, climb: -300 })).toMatchObject({
      aircraft: { type: null, reg: null, category: null, altitude: null, ground: false, roll: null, climb: null },
    });
    // On the ground it's neither banked nor climbing, whatever the source says.
    expect(payload({ ground: true, roll: 5, climb: 2 })).toMatchObject({ aircraft: { ground: true, roll: null, climb: null } });
    expect(payload("nope")).not.toHaveProperty("aircraft");
  });

  it("keeps a route only when every airport checks out", () => {
    const route = (r: unknown) => {
      const payload = normalize("f", "geo_point", { key: "b", payload: { lat: 0, lon: 0, aircraft: { ground: false, route: r } } }, NOW)?.payload as
        { aircraft?: { route?: unknown[] } } | undefined;
      return payload?.aircraft?.route;
    };
    const cmn = { code: "GMMN", iata: "CMN", name: " Mohammed V\nInternational ", city: "Casablanca", country: "MA", lat: 33.36754321, lon: -7.58997 };
    const cai = { code: "HECA", iata: "CAI", name: "Cairo International Airport", city: null, country: "EG", lat: 30.1219, lon: 31.4056 };
    expect(route([cmn, cai])).toEqual([
      { code: "GMMN", iata: "CMN", name: "Mohammed V International", city: "Casablanca", country: "MA", lat: 33.3675, lon: -7.59 },
      { code: "HECA", iata: "CAI", name: "Cairo International Airport", city: null, country: "EG", lat: 30.1219, lon: 31.4056 },
    ]);
    // Odd codes are dropped; a missing name or position, one airport, or too many drop the route.
    expect(route([{ ...cmn, iata: "<b>", country: "Morocco" }, cai])?.[0]).toMatchObject({ iata: null, country: null });
    expect(route([{ ...cmn, name: "" }, cai])).toBeUndefined();
    expect(route([{ ...cmn, lat: 91 }, cai])).toBeUndefined();
    expect(route([{ ...cmn, code: "gmmn!" }, cai])).toBeUndefined();
    expect(route([cmn])).toBeUndefined();
    expect(route(Array.from({ length: 9 }, () => cmn))).toBeUndefined();
    expect(route("GMMN-HECA")).toBeUndefined();
  });
});
