import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import { feedSources } from "./sources.js";

describe("feed sources", () => {
  it("has a source for every feed in FEEDS, and none that isn't listed", () => {
    const sources = feedSources();
    expect(Object.keys(sources).sort()).toEqual(FEEDS.map((f) => f.id).sort());
  });
});
