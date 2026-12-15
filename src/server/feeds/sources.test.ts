import { describe, expect, it } from "vitest";
import { AIRPORTS } from "../../shared/airports.js";
import { FEEDS, airportFeedId, feedInfo } from "../../shared/protocol.js";
import { feedSources } from "./sources.js";

describe("feed sources", () => {
  it("has a source for every feed in FEEDS, and every airport's aircraft", () => {
    const source = feedSources();
    for (const feed of FEEDS) expect(source(feed.id), feed.id).toBeDefined();
    for (const airport of AIRPORTS) {
      expect(source(airportFeedId(airport.code)), airport.code).toBeDefined();
      expect(feedInfo(airportFeedId(airport.code))?.airport).toBe(airport.code);
    }
  });

  it("has none for a feed that doesn't exist", () => {
    const source = feedSources();
    for (const id of ["aircraft.XXX", "aircraft.", "aircraft.london", "toString", "__proto__", "sim.nothing"]) expect(source(id), id).toBeUndefined();
  });
});
