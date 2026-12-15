import { describe, expect, it } from "vitest";
import { canvasPath, parseRoute, widgetPath } from "./route.js";

describe("parseRoute", () => {
  it("reads the dashboard, home and canvas pages", () => {
    expect(parseRoute("/")).toEqual({ page: "home" });
    expect(parseRoute("/dashboard")).toEqual({ page: "index" });
    expect(parseRoute("/dashboard/")).toEqual({ page: "index" });
    expect(parseRoute("/c/demo")).toEqual({ page: "canvas", canvasId: "demo" });
    expect(parseRoute("/c/demo/")).toEqual({ page: "canvas", canvasId: "demo" });
  });

  it("round-trips canvas paths", () => {
    const id = "6f1c2a3e-0b1d-4c55-9e1a-2b3c4d5e6f70";
    expect(parseRoute(canvasPath(id))).toEqual({ page: "canvas", canvasId: id });
  });

  it("reads the widgets page", () => {
    expect(parseRoute("/widgets")).toEqual({ page: "widgets" });
    expect(parseRoute("/widgets/")).toEqual({ page: "widgets" });
  });

  it("reads a widget's page, and round-trips its path", () => {
    expect(parseRoute("/widgets/sim.prices")).toEqual({ page: "widget", feedId: "sim.prices" });
    expect(parseRoute("/widgets/sim.prices/")).toEqual({ page: "widget", feedId: "sim.prices" });
    expect(parseRoute(widgetPath("aircraft.JFK"))).toEqual({ page: "widget", feedId: "aircraft.JFK" });
  });

  it("puts a widget's view and key in the query, only when given", () => {
    expect(widgetPath("sim.prices")).toBe("/widgets/sim.prices");
    expect(widgetPath("sim.prices", "kpi", "ACME")).toBe("/widgets/sim.prices?view=kpi&key=ACME");
    expect(widgetPath("coinbase.crypto", null, "BTC-USD")).toBe("/widgets/coinbase.crypto?key=BTC-USD");
  });

  it("treats anything else as missing, including malformed escapes", () => {
    for (const path of ["/c", "/c/", "/c/a/b", "/canvas/demo", "/c/%E0%A4%A", "/widgets/a/b", "/widgets/%E0%A4%A"])
      expect(parseRoute(path)).toEqual({ page: "missing" });
  });
});
