import { describe, expect, it } from "vitest";
import { canvasPath, parseRoute } from "./route.js";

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

  it("treats anything else as missing, including malformed escapes", () => {
    for (const path of ["/c", "/c/", "/c/a/b", "/canvas/demo", "/c/%E0%A4%A"]) expect(parseRoute(path)).toEqual({ page: "missing" });
  });
});
