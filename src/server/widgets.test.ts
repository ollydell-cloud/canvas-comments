import { describe, expect, it } from "vitest";
import { LIMITS, VIEWS_FOR_KIND, WIDGET_DEFAULT_SIZE, WIDGET_VIEWS, FEEDS, isAircraftFeed, viewsFor } from "../shared/protocol.js";
import { cleanWidgetFields, cleanWidgetKey, cleanWidgetSize, createWidget, publicWidget, requireCompatible, updateWidget, widgetSubject } from "./widgets.js";

describe("cleanWidgetFields", () => {
  it("cleans what's given and nothing else", () => {
    expect(cleanWidgetFields({})).toEqual({});
    expect(cleanWidgetFields({ feedId: "sim.prices", view: "chart", key: " NORD ", x: 1.26, y: -3, w: 300.4, h: 200, z: 5 })).toEqual({
      feedId: "sim.prices",
      view: "chart",
      key: "NORD",
      x: 1.3,
      y: -3,
      w: 300,
      h: 200,
      z: 5,
    });
  });
  it("refuses unknown feeds and views, and half a position or size", () => {
    expect(() => cleanWidgetFields({ feedId: "upstream.secret" })).toThrow(/no such feed/);
    expect(() => cleanWidgetFields({ view: "pie" })).toThrow(/map, chart, table, number or 3D/);
    expect(() => cleanWidgetFields({ x: 1 })).toThrow(/both x and y/);
    expect(() => cleanWidgetFields({ w: 200 })).toThrow(/both w and h/);
  });
});

describe("cleanWidgetKey and cleanWidgetSize", () => {
  it("keeps a key, makes an empty one null, and refuses long or non-text ones", () => {
    expect(cleanWidgetKey(null)).toBeNull();
    expect(cleanWidgetKey("  ")).toBeNull();
    expect(cleanWidgetKey("VE\u0007GA")).toBe("VEGA");
    expect(() => cleanWidgetKey(3)).toThrow(/text/);
    expect(() => cleanWidgetKey("x".repeat(LIMITS.feedKeyMax + 1))).toThrow(/at most/);
  });
  it("rounds sizes within the limits and refuses others", () => {
    expect(cleanWidgetSize(480.4)).toBe(480);
    expect(() => cleanWidgetSize(LIMITS.widgetSizeMin - 1)).toThrow(/size/);
    expect(() => cleanWidgetSize(LIMITS.widgetSizeMax + 1)).toThrow(/size/);
    expect(() => cleanWidgetSize(Number.POSITIVE_INFINITY)).toThrow(/size/);
  });
});

describe("requireCompatible", () => {
  it("accepts exactly the views listed for each feed's kind, and 3D only for aircraft", () => {
    for (const feed of FEEDS) {
      for (const view of WIDGET_VIEWS) {
        const check = () => requireCompatible(feed.id, view);
        const ok = view === "3d" ? isAircraftFeed(feed.id) : VIEWS_FOR_KIND[feed.kind].includes(view);
        if (ok) expect(check).not.toThrow();
        else expect(check).toThrow(/can't be shown/);
      }
    }
  });
  it("shows an airport's, a point's and the simulated aircraft in 3D, but not one flight or buses", () => {
    expect(viewsFor("aircraft.ATH")).toEqual(["map", "table", "3d"]);
    expect(viewsFor("aircraft.at.37.94,23.94")).toContain("3d");
    expect(viewsFor("sim.aircraft")).toContain("3d");
    expect(viewsFor("flight.AEE123")).not.toContain("3d");
    expect(() => requireCompatible("sim.vehicles", "3d")).toThrow(/can't be shown in 3D/);
  });
  it("every kind can be shown as a table", () => {
    for (const views of Object.values(VIEWS_FOR_KIND)) expect(views).toContain("table");
  });
});

describe("createWidget and updateWidget", () => {
  const make = () => createWidget("c1", "Ann", { x: 10, y: 20, feedId: "sim.prices", view: "chart" }, new Date("2026-12-01T00:00:00Z"));

  it("creates a widget with its view's default size and no key", () => {
    expect(make()).toMatchObject({ canvasId: "c1", x: 10, y: 20, ...WIDGET_DEFAULT_SIZE.chart, key: null, createdBy: "Ann", deletedAt: null });
    expect(() => createWidget("c1", "Ann", { x: 1, y: 1, feedId: "sim.prices" })).toThrow(/feed and a view/);
    expect(() => createWidget("c1", "Ann", { x: 1, y: 1, feedId: "sim.prices", view: "map" })).toThrow(/can't be shown as a map/);
  });

  it("reports each kind of change once, and nothing when nothing changes", () => {
    const w = make();
    const later = new Date("2026-12-02T00:00:00Z");
    expect(updateWidget(w, { x: 10, y: 20, view: "chart" }, "Bob", later)).toEqual([]);
    expect(w.updatedBy).toBe("Ann");
    expect(updateWidget(w, { view: "kpi", key: "NORD", x: 0, y: 0, w: 300, h: 200, z: 9 }, "Bob", later)).toEqual(["setup", "position", "size", "order"]);
    expect(w).toMatchObject({ view: "kpi", key: "NORD", x: 0, y: 0, w: 300, h: 200, z: 9, updatedBy: "Bob", updatedAt: later.toISOString() });
  });

  it("refuses a view the feed can't have, changing nothing", () => {
    const w = make();
    expect(() => updateWidget(w, { view: "map", x: 99, y: 99 }, "Bob")).toThrow(/map/);
    expect(w).toMatchObject({ view: "chart", x: 10, y: 20 });
    // A new feed with a view that suits it is fine.
    expect(updateWidget(w, { feedId: "sim.vehicles", view: "map" }, "Bob")).toEqual(["setup"]);
  });

  it("forgets the key when the feed changes without one", () => {
    const w = make();
    updateWidget(w, { key: "NORD" }, "Bob");
    updateWidget(w, { feedId: "sim.riders", view: "kpi" }, "Bob");
    expect(w.key).toBeNull();
  });

  it("hides the deleted fields from clients, and names the widget for History", () => {
    const w = make();
    expect(publicWidget(w)).not.toHaveProperty("deletedAt");
    expect(widgetSubject(w)).toBe("Prices (simulated) · Chart");
    expect(widgetSubject({ ...w, key: "VEGA", view: "kpi" })).toBe("Prices (simulated) · VEGA · Number");
  });
});
