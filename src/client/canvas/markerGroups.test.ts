import { describe, expect, it } from "vitest";
import { AIRLINE_COLOURS, MARKER_GROUPS, brandColours, contrast, groupColor, groupCounts, groupDrawColor, groupFor, rankGroups } from "./markerGroups.js";
import { searchRows } from "./tableSearch.js";
import type { FeedEvent } from "../../shared/protocol.js";

const name = (feedId: string, label: string | null) => groupFor(feedId, label)?.name ?? null;

describe("marker groups", () => {
  it("sorts Finland's trains by the type in their label", () => {
    const f = "digitraffic.trains";
    expect(name(f, "IC 27")).toBe("InterCity");
    expect(name(f, "IC2 940")).toBe("InterCity");
    expect(name(f, "S 47")).toBe("Pendolino");
    expect(name(f, "Night train 265")).toBe("Night train");
    expect(name(f, "A train")).toBe("Commuter");
    expect(name(f, "HDM 732")).toBe("Regional");
    expect(name(f, "Freight 54702")).toBe("Freight");
    // Not a type it knows, or no type: Other.
    expect(name(f, "Train 27")).toBe("Other");
    expect(name(f, "Museum train 1")).toBe("Other");
    expect(name(f, "SR1 5")).toBe("Other");
    expect(name(f, null)).toBe("Other");
  });

  it("sorts Boston's vehicles by line", () => {
    const f = "mbta.vehicles";
    expect(["Red", "Mattapan", "Orange", "Blue", "Green-B", "CR-Worcester", "Boat-F1", "Route 66", "SL1", "Shuttle"].map((l) => name(f, l))).toEqual([
      "Red Line",
      "Red Line",
      "Orange Line",
      "Blue Line",
      "Green Line",
      "Commuter Rail",
      "Ferry",
      "Bus",
      "Bus",
      "Other",
    ]);
  });

  it("leaves feeds without groups alone", () => {
    expect(groupFor("oxyfi.trains", "Train 1234")).toBeNull();
    expect(groupCounts("oxyfi.trains", ["Train 1234"])).toEqual([]);
    expect(groupColor(null)).toBe("var(--series-1)");
  });

  it("gives every group of a feed its own colour", () => {
    for (const groups of Object.values(MARKER_GROUPS)) {
      const slots = groups.map((g) => g.slot).filter((s) => s !== null);
      expect(new Set(slots).size).toBe(slots.length);
      for (const s of slots) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(8);
      }
    }
  });

  it("counts the groups on the map in the feed's order, Other last", () => {
    const counts = groupCounts("digitraffic.trains", ["Train 1", "S 2", "IC 3", "IC 4", null]);
    expect(counts.map((c) => [c.group.name, c.count])).toEqual([
      ["InterCity", 2],
      ["Pendolino", 1],
      ["Other", 2],
    ]);
  });

  it("can be searched for by name", () => {
    const train = (key: string, label: string): FeedEvent => ({
      feedId: "digitraffic.trains",
      kind: "geo_point",
      key,
      ts: 0,
      payload: { lat: 0, lon: 0, heading: null, speed: 50, label },
    });
    expect(searchRows([train("27", "IC 27"), train("47", "S 47")], "pendolino").map((e) => e.key)).toEqual(["47"]);
  });
});

describe("airlines", () => {
  const flights = (counts: Record<string, number>) => Object.entries(counts).flatMap(([code, n]) => Array.from({ length: n }, (_, i) => `${code}${100 + i}`));

  it("groups aircraft by airline, colouring the eight with the most", () => {
    const feed = "aircraft.T1";
    const labels = [...flights({ WZZ: 9, RYR: 8, DLH: 7, AFR: 6, KLM: 5, BAW: 4, LOT: 3, FIN: 2, SAS: 1 }), "HA-ABC"];
    rankGroups(feed, labels);
    expect(groupFor(feed, "WZZ123")?.name).toBe("Wizz Air");
    expect(groupFor(feed, "FIN100")?.name).toBe("Finnair");
    // The ninth airline and an aircraft without an airline are Other.
    expect(groupFor(feed, "SAS100")?.name).toBe("Other");
    expect(groupFor(feed, "HA-ABC")?.name).toBe("Other");
    const key = groupCounts(feed, labels);
    expect(key.map((k) => k.group.name)).toEqual([
      "Wizz Air",
      "Ryanair",
      "Lufthansa",
      "Air France",
      "KLM",
      "British Airways",
      "LOT Polish Airlines",
      "Finnair",
      "Other",
    ]);
    expect(key.at(-1)!.count).toBe(2);
    expect(new Set(key.slice(0, -1).map((k) => k.group.slot)).size).toBe(AIRLINE_COLOURS);
  });

  it("on a tie, prefers airlines with tail colours", () => {
    const feed = "aircraft.T4";
    // Atlas Air (GTI) has no tail colours; the eight others do.
    const labels = flights({ GTI: 1, WZZ: 1, RYR: 1, DLH: 1, AFR: 1, KLM: 1, BAW: 1, LOT: 1, FIN: 1 });
    rankGroups(feed, labels);
    expect(groupFor(feed, "GTI100")?.name).toBe("Other");
    expect(groupFor(feed, "WZZ100")?.name).toBe("Wizz Air");
  });

  it("keeps an airline's colour while it stays among the eight", () => {
    const feed = "aircraft.T2";
    rankGroups(feed, flights({ WZZ: 9, RYR: 8 }));
    const ryanair = groupFor(feed, "RYR100")!.slot;
    // Ryanair now has the most: it keeps its slot, and a newcomer takes a free one.
    rankGroups(feed, flights({ RYR: 9, WZZ: 2, DLH: 5 }));
    expect(groupFor(feed, "RYR100")!.slot).toBe(ryanair);
    expect(groupFor(feed, "DLH100")!.slot).not.toBe(ryanair);
    expect(groupFor(feed, "DLH100")!.slot).not.toBe(groupFor(feed, "WZZ100")!.slot);
  });

  it("colours an airline by its tail fin, per theme", () => {
    const feed = "aircraft.T3";
    rankGroups(feed, flights({ WZZ: 3, FIN: 2, BTI: 1 }));
    const colors = { muted: "#888888", series: ["#s1", "#s2", "#s3", "#s4", "#s5", "#s6", "#s7", "#s8"], dark: false };
    // Wizz Air's magenta fin shows on both cards.
    const wizz = groupFor(feed, "WZZ100");
    expect(groupDrawColor(wizz, colors)).toBe("#c6007e");
    expect(groupDrawColor(wizz, { ...colors, dark: true })).toBe("#c6007e");
    expect(groupColor(wizz)).toBe("light-dark(#c6007e, #c6007e)");
    // Finnair's fin is white, which doesn't count: its navy band on the light card; on the dark card, where navy doesn't show, the slot's series colour.
    const finnair = groupFor(feed, "FIN100")!;
    expect(groupDrawColor(finnair, colors)).toBe("#0b1560");
    expect(groupDrawColor(finnair, { ...colors, dark: true })).toBe(colors.series[finnair.slot!]);
    // airBaltic's lime and white don't show on the light card: the slot's series colour there.
    const airBaltic = groupFor(feed, "BTI100")!;
    expect(groupDrawColor(airBaltic, colors)).toBe(colors.series[airBaltic.slot!]);
    expect(groupColor(airBaltic)).toBe(`light-dark(var(--series-${airBaltic.slot! + 1}), #c3d600)`);
    // British Airways: past the white fin, red on both.
    expect(brandColours(["#ffffff", "#cc142b", "#1b2a5c"])).toEqual({ light: "#cc142b", dark: "#cc142b" });
    expect(brandColours(["#000000", "#ffffff", "#8a8f96"])).toEqual({ light: null, dark: null });
    expect(brandColours(null)).toEqual({ light: null, dark: null });
  });

  it("measures contrast", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21);
    expect(contrast("#ffffff", "#ffffff")).toBe(1);
  });
});
