import { describe, expect, it } from "vitest";
import type { FeedEvent } from "../../shared/protocol.js";
import { FeedStore } from "../feeds.js";
import {
  CHART_SERIES_MAX,
  CHART_WINDOW_MS,
  agoLabel,
  chartData,
  fitBounds,
  formatPercent,
  formatValue,
  niceTicks,
  project,
  spreadLabels,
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
    expect(formatValue(118.27)).toBe("118.3");
    expect(formatPercent(0.5)).toBe("+0.50%");
    expect(formatPercent(-1.234)).toBe("−1.23%");
    expect(formatPercent(0)).toBe("0.00%");
  });
});

describe("fitBounds", () => {
  const pts = [
    { lat: 52, lon: 5, heading: null, speed: null, label: null },
    { lat: 52.1, lon: 5.2, heading: null, speed: null, label: null },
  ];

  it("fits every point inside the box, with true proportions", () => {
    const b = fitBounds(pts, 400, 300, null)!;
    for (const p of pts) {
      const { x, y } = project(b, 400, 300, p);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(400);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(300);
    }
    const kmWide = (b.maxLon - b.minLon) * Math.cos((52.05 * Math.PI) / 180);
    expect(kmWide / (b.maxLat - b.minLat)).toBeCloseTo(400 / 300, 5);
  });

  it("keeps the same area while the points stay well inside it", () => {
    const b = fitBounds(pts, 400, 300, null)!;
    const moved = pts.map((p) => ({ ...p, lat: p.lat + 0.001 }));
    expect(fitBounds(moved, 400, 300, b)).toBe(b);
    const far = [...pts, { ...pts[0]!, lat: 53 }];
    expect(fitBounds(far, 400, 300, b)).not.toBe(b);
  });
});
