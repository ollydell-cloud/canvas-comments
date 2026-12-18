import { describe, expect, it } from "vitest";
import type { FeedEvent, GeoPoint } from "../../shared/protocol.js";
import { searchRows, searchText } from "./tableSearch.js";

const at = (key: string, payload: Partial<GeoPoint>): FeedEvent => ({
  feedId: "g",
  kind: "geo_point",
  key,
  ts: 0,
  payload: { lat: 0, lon: 0, heading: null, speed: 30, label: null, ...payload },
});

describe("table search", () => {
  const bus = at("bus-1-2", { label: "Route 1", vehicle: "bus" });
  const stopped = at("ferry-7", { label: "Harbour", vehicle: "ferry", speed: 0 });
  const plane = at("a1b2c3", {
    label: "AAL1163",
    aircraft: { type: "B738", reg: "N327VP", category: "A3", altitude: 10000, ground: false, roll: null, climb: null },
  });
  const rows = [bus, stopped, plane];
  const keys = (query: string) => searchRows(rows, query).map((e) => e.key);

  it("looks through the key, the label and what the summary names", () => {
    expect(keys("bus-1")).toEqual(["bus-1-2"]);
    expect(keys("route")).toEqual(["bus-1-2"]);
    expect(keys("ferry")).toEqual(["ferry-7"]);
    expect(keys("stopped")).toEqual(["ferry-7"]);
    expect(keys("american")).toEqual(["a1b2c3"]);
    expect(keys("boeing 737")).toEqual(["a1b2c3"]);
    expect(keys("n327vp")).toEqual(["a1b2c3"]);
  });

  it("needs every word, in any order, ignoring case, accents and spaces", () => {
    expect(keys("  737   AMERICAN ")).toEqual(["a1b2c3"]);
    expect(keys("american ferry")).toEqual([]);
    expect(keys("hárbour")).toEqual(["ferry-7"]);
  });

  it("prefers rows with the whole phrase, when there are any", () => {
    const routes = [at("bus-1-3", { label: "Route 1" }), at("bus-3-1", { label: "Route 3" }), at("bus-3-2", { label: "Route 3" })];
    expect(searchRows(routes, "route 3").map((e) => e.key)).toEqual(["bus-3-1", "bus-3-2"]);
    // No row has "1 route" together: every row with both words.
    expect(searchRows(routes, "1 route").map((e) => e.key)).toEqual(["bus-1-3", "bus-3-1"]);
  });

  it("matches at the start of words, not inside them", () => {
    const lines = [at("1817", { label: "CR-Greenbush", vehicle: "train" }), at("y1", { label: "Route 66", vehicle: "bus" })];
    expect(searchRows(lines, "bus").map((e) => e.key)).toEqual(["y1"]);
    expect(searchRows(lines, "green").map((e) => e.key)).toEqual(["1817"]);
    expect(keys("1-2")).toEqual(["bus-1-2"]);
    expect(keys("us-1")).toEqual([]);
  });

  it("keeps every row, in order, with no query", () => {
    expect(keys("")).toEqual(["bus-1-2", "ferry-7", "a1b2c3"]);
    expect(keys("   ")).toEqual(["bus-1-2", "ferry-7", "a1b2c3"]);
  });

  it("finds alerts by level and message, and counters by label", () => {
    const alert: FeedEvent = { feedId: "s", kind: "status_event", key: "x", ts: 0, payload: { level: "warning", text: "Disk nearly full" } };
    const counter: FeedEvent = { feedId: "c", kind: "counter", key: "canvas-1", ts: 0, payload: { value: 3, label: "Team board" } };
    expect(searchText(alert)).toContain("warning");
    expect(searchRows([alert, counter], "disk")).toEqual([alert]);
    expect(searchRows([alert, counter], "team")).toEqual([counter]);
  });
});
