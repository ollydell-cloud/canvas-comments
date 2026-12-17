import { describe, expect, it } from "vitest";
import { AIRPORTS } from "../../shared/airports.js";
import { FEEDS, airportFeedId, feedInfo, flightFeedId, pointFeedId, pointName, pointOfFeed } from "../../shared/protocol.js";
import type { FeedSource } from "./hub.js";
import { POINT_FEEDS_MAX, cappedPointSource, feedSources, keyedFeeds } from "./sources.js";

describe("feed sources", () => {
  it("has a source for every feed in FEEDS, and every airport's aircraft", () => {
    const source = feedSources(undefined, undefined, { OXYFI_API_KEY: "a key" });
    for (const feed of FEEDS) expect(source(feed.id), feed.id).toBeDefined();
    for (const airport of AIRPORTS) {
      expect(source(airportFeedId(airport.code)), airport.code).toBeDefined();
      expect(feedInfo(airportFeedId(airport.code))?.airport).toBe(airport.code);
    }
  });

  it("runs and lists a feed that needs a key only when it has its key", () => {
    expect(feedSources(undefined, undefined, {})("oxyfi.trains")).toBeUndefined();
    expect(feedSources(undefined, undefined, { OXYFI_API_KEY: "  " })("oxyfi.trains")).toBeUndefined();
    expect(keyedFeeds({})).toEqual([]);
    expect(keyedFeeds({ OXYFI_API_KEY: "a key" })).toEqual(["oxyfi.trains"]);
    for (const feed of FEEDS.filter((f) => f.needsKey)) expect(keyedFeeds({ [feed.needsKey!]: "k" })).toContain(feed.id);
  });

  it("has none for a feed that doesn't exist", () => {
    const source = feedSources(undefined, undefined, {});
    for (const id of ["aircraft.XXX", "aircraft.", "aircraft.london", "toString", "__proto__", "sim.nothing"]) expect(source(id), id).toBeUndefined();
  });

  it("follows any airline flight by its callsign, and nothing else", () => {
    const source = feedSources(undefined, undefined, {});
    for (const callsign of ["RAM270", "BAW12K", "EZY1AB", "DAL0"]) {
      expect(source(flightFeedId(callsign)), callsign).toBeDefined();
      expect(feedInfo(flightFeedId(callsign))).toMatchObject({ flight: callsign, kind: "geo_point", name: `Flight ${callsign}` });
    }
    for (const id of ["flight.", "flight.ram270", "flight.RAM0270", "flight.RAM12345", "flight.N712AV", "flight.RAM270/x"])
      expect(source(id), id).toBeUndefined();
  });

  it("follows aircraft around any point, written one way only", () => {
    const source = feedSources(undefined, undefined, {});
    const id = pointFeedId(51.50741234, -0.12781)!;
    expect(id).toBe("aircraft.at.51.5074,-0.1278");
    expect(pointFeedId(0.00001, -0.00004)).toBe("aircraft.at.0,0"); // no "-0"
    expect(pointFeedId(91, 0)).toBeNull();
    expect(pointFeedId(Number.NaN, 0)).toBeNull();
    expect(source(id)).toBeDefined();
    expect(feedInfo(id)).toMatchObject({ centre: { lat: 51.5074, lon: -0.1278 }, kind: "geo_point", name: "Aircraft near London (51.507°N 0.128°W)" });
    expect(feedInfo(id)).toBe(feedInfo(id)); // the same object each time
    expect(feedInfo(pointFeedId(-40, -140)!)?.name).toBe(`Aircraft near ${pointName({ lat: -40, lon: -140 })}`); // the Pacific: no airport nearby
    for (const bad of [
      "aircraft.at.51.50,-0.1278",
      "aircraft.at.51.5,-0.12780",
      "aircraft.at.-0,0",
      "aircraft.at.91,0",
      "aircraft.at.1,181",
      "aircraft.at.1;2",
      "aircraft.at.51.50741,0",
      "aircraft.at.+1,2",
      "aircraft.at.1,2,3",
    ]) {
      expect(pointOfFeed(bad), bad).toBeNull();
      expect(source(bad), bad).toBeUndefined();
    }
  });

  it("runs at most POINT_FEEDS_MAX point feeds at once", () => {
    let started = 0;
    const inner: FeedSource = { start: () => (started++, () => started--) };
    const points = { running: 0 };
    const stops = Array.from({ length: POINT_FEEDS_MAX + 2 }, () => cappedPointSource(inner, points).start(() => {}));
    expect(started).toBe(POINT_FEEDS_MAX);
    stops[0]!();
    expect(points.running).toBe(POINT_FEEDS_MAX - 1);
    cappedPointSource(inner, points).start(() => {});
    expect(started).toBe(POINT_FEEDS_MAX);
    stops.at(-1)!(); // one that never started: stopping it changes nothing
    expect(points.running).toBe(POINT_FEEDS_MAX);
  });
});
