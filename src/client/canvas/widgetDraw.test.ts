import { describe, expect, it } from "vitest";
import { type FeedEvent, feedInfo } from "../../shared/protocol.js";
import { FeedStore } from "../feeds.js";
import {
  CHART_SERIES_MAX,
  CHART_WINDOW_MS,
  agoLabel,
  CHART_MARGIN,
  chartData,
  chartRight,
  compassPoint,
  homeArea,
  MAX_MAP_ZOOM,
  fitView,
  formatPercent,
  formatValue,
  niceTicks,
  project,
  spreadLabels,
  staticMap,
  unproject,
  stepKey,
  BELOW_GAP,
  mapHeight,
  tableOrder,
  worldX,
  worldY,
} from "./widgetDraw.js";

const price = (key: string, ts: number, p: number): FeedEvent => ({ feedId: "p", kind: "price_tick", key, ts, payload: { price: p } });

function feedOf(events: FeedEvent[]) {
  const store = new FeedStore();
  store.snapshot("p", "price_tick", events);
  return store.get("p")!;
}

describe("chartData", () => {
  it("one key: its values; several: % change since the window's start, on one axis", () => {
    const feed = feedOf([price("A", 0, 10), price("A", 1000, 11), price("B", 500, 200), price("B", 1500, 190)]);
    const one = chartData(feed, "A");
    expect(one.indexed).toBe(false);
    expect(one.series.map((s) => s.points)).toEqual([
      [
        [0, 10],
        [1000, 11],
      ],
    ]);
    const all = chartData(feed, null);
    expect(all.indexed).toBe(true);
    expect(all.series.map((s) => [s.key, s.slot, s.points.at(-1)![1], s.latest])).toEqual([
      ["A", 0, expect.closeTo(10, 6), 11],
      ["B", 1, expect.closeTo(-5, 6), 190],
    ]);
  });

  it("a ranked feed keeps raw values and puts the largest first", () => {
    const feed = feedOf([price("A", 0, 1), price("B", 0, 5)]);
    const all = chartData(feed, null, true);
    expect(all.indexed).toBe(false);
    expect(all.series.map((s) => [s.key, s.points.at(-1)![1]])).toEqual([
      ["B", 5],
      ["A", 1],
    ]);
  });

  it("keeps each key's colour when only one is shown, and drops points older than the window", () => {
    const feed = feedOf([price("A", 0, 1), price("B", 0, 1), price("B", CHART_WINDOW_MS + 10, 2)]);
    const b = chartData(feed, "B");
    expect(b.series[0]!.slot).toBe(1);
    expect(b.series[0]!.points).toEqual([[CHART_WINDOW_MS + 10, 2]]);
  });

  it("spans the data it has, up to CHART_WINDOW_MS", () => {
    const young = chartData(feedOf([price("A", 1000, 1), price("A", 31_000, 2)]), null);
    expect([young.start, young.end]).toEqual([1000, 31_000]);
    expect(agoLabel(young.end - young.start)).toBe("30 s ago");
    const old = chartData(feedOf([price("A", 0, 1), price("A", 10 * 60_000, 2)]), null);
    expect(old.end - old.start).toBe(CHART_WINDOW_MS);
    expect(agoLabel(CHART_WINDOW_MS)).toBe("2 min ago");
  });

  it("shows at most CHART_SERIES_MAX lines, and says how many it left out", () => {
    const feed = feedOf(["A", "B", "C", "D", "E", "F"].map((k) => price(k, 0, 1)));
    const data = chartData(feed, null);
    expect(data.series).toHaveLength(CHART_SERIES_MAX);
    expect(data.hidden).toBe(2);
  });
});

describe("labels and ticks", () => {
  it("spreads labels apart, keeping their order and staying in bounds", () => {
    expect(spreadLabels([50, 52, 51], 10, 0, 100)).toEqual([50, 70, 60]);
    expect(spreadLabels([98, 99], 10, 0, 100)).toEqual([90, 100]);
    expect(spreadLabels([], 10, 0, 100)).toEqual([]);
  });

  it("picks round ticks", () => {
    expect(niceTicks(0, 100, 3)).toEqual([0, 50, 100]);
    expect(niceTicks(41.3, 42.9, 3)).toEqual([41.5, 42, 42.5]);
    expect(niceTicks(5, 5)).toEqual([5]);
  });

  it("formats values and changes", () => {
    expect(formatValue(12345)).toBe("12,345");
    expect(formatValue(42.123)).toBe("42.12");
    expect(formatValue(0.047581)).toBe("0.04758");
    expect(formatValue(118.27)).toBe("118.3");
    expect(formatPercent(0.5)).toBe("+0.50%");
    expect(formatPercent(-1.234)).toBe("−1.23%");
    expect(formatPercent(-0.004271)).toBe("−0.0043%");
    expect(formatPercent(0)).toBe("0.00%");
    expect(formatPercent(0)).toBe("0.00%");
  });
});

describe("map views", () => {
  const pts = [
    { lat: 52, lon: 5, heading: null, speed: null, label: null },
    { lat: 52.1, lon: 5.2, heading: null, speed: null, label: null },
  ];

  it("uses Google's world coordinates (Web Mercator, 256 across at zoom 0)", () => {
    // Google's example: Chicago is at world coordinates (65.67, 95.17).
    expect(worldX(-87.65)).toBeCloseTo(65.67111, 4);
    expect(worldY(41.85)).toBeCloseTo(95.17493, 4);
    expect(worldY(0)).toBeCloseTo(128, 9);
    // A view's centre is in the middle; one world unit is 2^zoom pixels.
    const view = { lat: 41.85, lon: -87.65, zoom: 3 };
    expect(project(view, 400, 300, view)).toEqual({ x: 200, y: 150 });
    expect(project(view, 400, 300, { lat: 41.85, lon: -87.65 + 360 / 256 }).x).toBeCloseTo(208, 9);
  });

  it("unprojects a map's pixel back to its position", () => {
    const view = { lat: 51.47, lon: -0.45, zoom: 9 };
    expect(unproject(view, 400, 300, 200, 150).lat).toBeCloseTo(51.47, 9);
    for (const [x, y] of [
      [0, 0],
      [400, 300],
      [37, 251],
    ]) {
      const back = project(view, 400, 300, unproject(view, 400, 300, x!, y!));
      expect(back.x).toBeCloseTo(x!, 6);
      expect(back.y).toBeCloseTo(y!, 6);
    }
  });

  it("fits every point inside, centred, at any zoom or a whole one", () => {
    for (const whole of [false, true]) {
      const view = fitView(pts, 400, 300, null, whole)!;
      expect(Number.isInteger(view.zoom)).toBe(whole);
      const at = pts.map((p) => project(view, 400, 300, p));
      for (const { x, y } of at) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(400);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(300);
      }
      expect((at[0]!.x + at[1]!.x) / 2).toBeCloseTo(200, 6);
      expect((at[0]!.y + at[1]!.y) / 2).toBeCloseTo(150, 6);
    }
    // At any zoom, the points fill the width less the margin.
    const view = fitView(pts, 400, 300, null)!;
    const [a, b] = pts.map((p) => project(view, 400, 300, p));
    expect(Math.max(Math.abs(b!.x - a!.x) / 400, Math.abs(b!.y - a!.y) / 300)).toBeCloseTo(1 / 1.15, 6);
  });

  it("keeps the same view while the points stay inside and don't shrink to a deeper zoom", () => {
    const view = fitView(pts, 400, 300, null, true)!;
    const moved = pts.map((p) => ({ ...p, lat: p.lat + 0.001 }));
    expect(fitView(moved, 400, 300, view, true)).toBe(view);
    const far = [...pts, { ...pts[0]!, lat: 53 }];
    expect(fitView(far, 400, 300, view, true)).not.toBe(view);
    const close = pts.map((p) => ({ ...p, lat: 52 + (p.lat - 52) / 8, lon: 5 + (p.lon - 5) / 8 }));
    expect(fitView(close, 400, 300, view, true)!.zoom).toBe(view.zoom + 3);
    // One position, or several in one place: a fixed zoom, kept.
    const one = fitView([pts[0]!], 400, 300, null, true)!;
    expect(fitView([pts[0]!], 400, 300, one, true)).toBe(one);
    expect(one.zoom).toBeLessThanOrEqual(MAX_MAP_ZOOM);
    // A view from before there was a key isn't kept once whole zooms are needed.
    const any = fitView(pts, 400, 300, null)!;
    expect(Number.isInteger(fitView(pts, 400, 300, any, true)!.zoom)).toBe(true);
  });
});

describe("compassPoint", () => {
  it("names the nearest of eight directions, for any number of degrees", () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315].map(compassPoint)).toEqual(["N", "NE", "E", "SE", "S", "SW", "W", "NW"]);
    expect(compassPoint(22)).toBe("N");
    expect(compassPoint(23)).toBe("NE");
    expect(compassPoint(359)).toBe("N");
    expect(compassPoint(360)).toBe("N");
    expect(compassPoint(-90)).toBe("W");
  });
});

describe("staticMap", () => {
  const view = { lat: 42.36, lon: -71.06, zoom: 11 };

  it("asks for the widget's size at scale 2, centred on the view", () => {
    const map = staticMap(view, 400, 300, "KEY", false)!;
    const url = new URL(map.url);
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/staticmap");
    expect(Object.fromEntries([...url.searchParams].filter(([k]) => k !== "style"))).toEqual({
      center: "42.360000,-71.060000",
      zoom: "11",
      size: "400x300",
      scale: "2",
      key: "KEY",
    });
    expect([map.width, map.height]).toEqual([400, 300]);
  });

  it("over 640 pixels, asks for half the size one zoom out, showing the same area", () => {
    const map = staticMap(view, 1001, 500, "KEY", false)!;
    const url = new URL(map.url);
    expect(url.searchParams.get("zoom")).toBe("10");
    expect(url.searchParams.get("size")).toBe("501x250");
    expect([map.width, map.height]).toEqual([1002, 500]);
    expect(new URL(staticMap(view, 2000, 400, "KEY", false)!.url).searchParams.get("size")).toBe("500x100");
  });

  it("styles each theme, and draws nothing for a zoom it can't ask for", () => {
    const styles = (dark: boolean) => new URL(staticMap(view, 400, 300, "KEY", dark)!.url).searchParams.getAll("style");
    expect(styles(true)).toContain("feature:water|element:geometry|color:0x10151c");
    expect(styles(false)).toContain("feature:water|element:geometry|color:0xd5dce3");
    // Road shields go; towns' names, which need their icons when zoomed out, stay.
    for (const dark of [false, true]) {
      expect(styles(dark)).toContain("feature:road|element:labels.icon|visibility:off");
      expect(styles(dark).filter((s) => s.includes("labels.icon") && !s.startsWith("feature:road|"))).toEqual([]);
    }
    expect(staticMap({ ...view, zoom: 10.5 }, 400, 300, "KEY", false)).toBeNull();
    expect(staticMap({ ...view, zoom: 0 }, 1000, 300, "KEY", false)).toBeNull();
  });
});

describe("chartRight", () => {
  const data = (labels: [string, number][]) => ({
    series: labels.map(([key, latest], slot) => ({ key, slot, latest, points: [] as [number, number][] })),
    indexed: labels.length > 1,
    start: 0,
    end: 1,
    hidden: 0,
  });

  it("keeps the usual margin for short labels, and widens it for long ones", () => {
    expect(chartRight(data([["NORD", 42.1]]), 460)).toEqual({ margin: CHART_MARGIN.right, full: true });
    const wide = chartRight(
      data([
        ["BTC-USD", 47097],
        ["DOGE-USD", 0.04758],
      ]),
      460,
    );
    expect(wide.full).toBe(true);
    expect(wide.margin).toBeGreaterThan(CHART_MARGIN.right);
    expect(wide.margin).toBeGreaterThanOrEqual("DOGE-USD 0.04758".length * 6);
  });

  it("drops the values when they don't fit in 40% of the chart (or the minimum)", () => {
    const narrow = chartRight(
      data([
        ["BTC-USD", 47097],
        ["DOGE-USD", 0.04758],
      ]),
      200,
    );
    expect(narrow.full).toBe(false);
    expect(narrow.margin).toBe(CHART_MARGIN.right); // the minimum, wider than 40% of 200
  });
});

describe("tableOrder and stepKey", () => {
  const point = (key: string, ts: number): FeedEvent => ({
    feedId: "g",
    kind: "geo_point",
    key,
    ts,
    payload: { lat: 0, lon: 0, heading: null, speed: null, label: null },
  });
  const keysOf = (events: FeedEvent[]) => {
    const store = new FeedStore();
    store.snapshot("g", "geo_point", events);
    return tableOrder(store.get("g")!, false, 10_000).map((e) => e.key);
  };

  it("lists keys as the table does: by key, numbers in order", () => {
    expect(keysOf([point("10", 9000), point("2", 9000), point("b", 9000), point("a", 9000)])).toEqual(["2", "10", "a", "b"]);
  });

  it("steps forwards and back, wrapping round at either end", () => {
    const keys = ["a", "b", "c"];
    expect(stepKey(keys, "a", 1)).toBe("b");
    expect(stepKey(keys, "c", 1)).toBe("a");
    expect(stepKey(keys, "a", -1)).toBe("c");
    expect(stepKey(keys, "b", -1)).toBe("a");
  });

  it("steps from the keys as they are now, as some arrive and others go", () => {
    // "b" was open between "a" and "c"; "a" has gone and "ab" arrived since.
    expect(stepKey(["ab", "b", "c"], "b", -1)).toBe("ab");
    expect(stepKey(["ab", "b", "c"], "b", 1)).toBe("c");
    // The open key itself has gone: to the first, or the last.
    expect(stepKey(["c", "d"], "b", 1)).toBe("c");
    expect(stepKey(["c", "d"], "b", -1)).toBe("d");
    expect(stepKey([], "b", 1)).toBeNull();
    expect(stepKey(["b"], "b", 1)).toBe("b");
  });
});

describe("mapHeight", () => {
  it("is a square before the summary is measured, and when there's room for both", () => {
    expect(mapHeight(330, 600, 0)).toBe(330);
    expect(mapHeight(330, 600, 200)).toBe(330);
  });

  it("gets shorter to fit the summary below, down to 60% of a square", () => {
    expect(mapHeight(330, 600, 300)).toBe(600 - BELOW_GAP - 300);
    expect(mapHeight(330, 600, 500)).toBe(198);
  });
});

describe("homeArea", () => {
  it("frames an aircraft feed's circle around its point or airport, before any aircraft", () => {
    const at = homeArea(feedInfo("aircraft.at.39.5103,2.5373"))!;
    expect(at).toHaveLength(4);
    // 60 nautical miles is about a degree of latitude each way.
    expect(at[0]!.lat - 39.5103).toBeCloseTo(1, 0);
    expect(at[1]!.lat).toBeLessThan(39.5103);
    expect(at[3]!.lon - at[2]!.lon).toBeGreaterThan(2);
    const view = fitView(at, 400, 300, null, true)!;
    expect(view.lat).toBeCloseTo(39.51, 1);
    expect(view.lon).toBeCloseTo(2.54, 1);
    expect(homeArea(feedInfo("aircraft.LHR"))).toHaveLength(4);
    expect(homeArea(feedInfo("sim.vehicles"))).toBeNull();
  });
});
