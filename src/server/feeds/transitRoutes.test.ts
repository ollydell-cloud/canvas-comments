import { describe, expect, it } from "vitest";
import { TransitLookupFailed, TransitRouteBook, parseRoutePatterns } from "./transitRoutes.js";

/** A V3 route_patterns answer, in the API's shape, cut down to what's read. */
function answer(id = "Orange", type = 1) {
  const pattern = (pid: string, direction: number, typicality: number, trip: string) => ({
    id: pid,
    type: "route_pattern",
    attributes: { direction_id: direction, typicality, name: `${pid} name` },
    relationships: { representative_trip: { data: { id: trip, type: "trip" } } },
  });
  const trip = (tid: string, shape: string, stops: string[]) => ({
    id: tid,
    type: "trip",
    relationships: { shape: { data: { id: shape, type: "shape" } }, stops: { data: stops.map((s) => ({ id: s, type: "stop" })) } },
  });
  return {
    data: [pattern("p-diversion", 0, 4, "t0"), pattern("p1", 1, 1, "t1"), pattern("p0", 0, 1, "t0"), pattern("p-noshape", 0, 2, "t-none")],
    included: [
      trip("t0", "s0", ["70036", "70034"]),
      trip("t1", "s1", ["70035", "70037"]),
      trip("t-none", "missing", []),
      { id: "s0", type: "shape", attributes: { polyline: "_p~iF~ps|U_ulLnnqC" } },
      { id: "s1", type: "shape", attributes: { polyline: "_ulLnnqC_p~iF~ps|U" } },
      { id: "70036", type: "stop", attributes: { name: "Oak Grove", latitude: 42.4366914, longitude: -71.07103 } },
      { id: "70034", type: "stop", attributes: { name: "Malden Center", latitude: 42.426632, longitude: -71.07411 } },
      { id: "70035", type: "stop", attributes: { name: "Malden Center", latitude: 42.426632, longitude: -71.07411 } },
      { id: "70037", type: "stop", attributes: { name: "<missing position>" } },
      { id: "99999", type: "stop", attributes: { name: "Not on these patterns", latitude: 1, longitude: 1 } },
      {
        id,
        type: "route",
        attributes: {
          type,
          long_name: type === 3 ? "Nubian Station - Harvard Square" : "Orange Line",
          short_name: type === 3 ? id : "",
          color: "ed8b00",
          direction_destinations: ["Forest Hills", "Oak Grove"],
        },
      },
    ],
  };
}

describe("parseRoutePatterns", () => {
  it("reads the route's name, colour, destinations, usual patterns and their stops", () => {
    const route = parseRoutePatterns("Orange", answer())!;
    expect(route).toMatchObject({ id: "Orange", name: "Orange Line", color: "#ED8B00", destinations: ["Forest Hills", "Oak Grove"] });
    // The diversion and the pattern without a shape are left out; the most typical come first.
    expect(route.patterns.map((p) => [p.direction, p.typicality, p.shape])).toEqual([
      [1, 1, "_ulLnnqC_p~iF~ps|U"],
      [0, 1, "_p~iF~ps|U_ulLnnqC"],
    ]);
    expect(route.patterns[1]!.stops).toEqual(["70036", "70034"]);
    expect(Object.keys(route.stops).sort()).toEqual(["70034", "70035", "70036"]);
    expect(route.stops["70036"]).toEqual({ name: "Oak Grove", lat: 42.43669, lon: -71.07103 });
  });

  it("names a numbered bus route Route n, and finds no route in an answer without it", () => {
    expect(parseRoutePatterns("66", answer("66", 3))?.name).toBe("Route 66");
    expect(parseRoutePatterns("Red", answer())).toBeNull();
    expect(parseRoutePatterns("Red", "nonsense")).toBeNull();
  });
});

describe("TransitRouteBook", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/vnd.api+json" } });

  it("asks once per route and keeps the answer, with the key when there is one", async () => {
    const asked: { url: string; key: string | null }[] = [];
    const book = new TransitRouteBook({
      apiKey: "k",
      fetch: (async (url: string, init: RequestInit) => {
        asked.push({ url, key: (init.headers as Record<string, string>)["x-api-key"] ?? null });
        return json(answer());
      }) as typeof fetch,
    });
    const [a, b] = await Promise.all([book.get("Orange"), book.get("Orange")]);
    expect(a?.name).toBe("Orange Line");
    expect(b).toBe(a);
    expect(await book.get("Orange")).toBe(a);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url).toContain("filter%5Broute%5D=Orange");
    expect(asked[0]!.key).toBe("k");
    expect(await book.get("not an id")).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("remembers a failure for a minute, then asks again", async () => {
    let now = 0;
    let fail = true;
    const logs: string[] = [];
    const book = new TransitRouteBook({
      apiKey: "k",
      now: () => now,
      log: (m) => logs.push(m),
      fetch: (async () => (fail ? json({}, 500) : json(answer()))) as unknown as typeof fetch,
    });
    await expect(book.get("Orange")).rejects.toBeInstanceOf(TransitLookupFailed);
    fail = false;
    await expect(book.get("Orange")).rejects.toBeInstanceOf(TransitLookupFailed);
    expect(logs).toEqual(["Transit routes: couldn't fetch Orange"]);
    now += 61_000;
    expect((await book.get("Orange"))?.name).toBe("Orange Line");
  });
});
