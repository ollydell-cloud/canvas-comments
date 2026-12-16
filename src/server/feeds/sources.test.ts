import { describe, expect, it } from "vitest";
import { AIRPORTS } from "../../shared/airports.js";
import { FEEDS, airportFeedId, feedInfo, flightFeedId } from "../../shared/protocol.js";
import { feedSources, keyedFeeds } from "./sources.js";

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
});
