import { describe, expect, it } from "vitest";
import { type CanvasSummary, DEFAULT_CANVAS_OPTIONS } from "../shared/protocol.js";
import { arrange, keepOrder, sameOrder } from "./dashboard.js";

const canvas = (id: string, name: string, createdBy: string | null, createdAt: string, updatedAt: string): CanvasSummary => ({
  id,
  name,
  template: "blank",
  ...DEFAULT_CANVAS_OPTIONS,
  createdAt,
  createdBy,
  locked: false,
  thumbnail: null,
  robots: 0,
  threads: 0,
  open: 0,
  updatedAt,
  online: [],
});

const list = [
  canvas("a", "Launch review", "Ann", "2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z"),
  canvas("b", "apple", "Bob", "2026-02-01T00:00:00Z", "2026-02-15T00:00:00Z"),
  canvas("c", "Canvas 10", null, "2025-12-01T00:00:00Z", "2026-04-01T00:00:00Z"),
  canvas("d", "Canvas 9", "Ann", "2026-02-10T00:00:00Z", "2026-02-10T00:00:00Z"),
];

describe("arrange", () => {
  it("sorts by last activity or creation, most recent first", () => {
    expect(arrange(list, "Ann", "anyone", "active")).toEqual(["c", "a", "b", "d"]);
    expect(arrange(list, "Ann", "anyone", "created")).toEqual(["d", "b", "a", "c"]);
  });

  it("sorts names ignoring case, and numbers by value", () => {
    expect(arrange(list, "Ann", "anyone", "name")).toEqual(["b", "d", "c", "a"]);
  });

  it("shows only the person's own canvases when asked", () => {
    expect(arrange(list, "Ann", "me", "active")).toEqual(["a", "d"]);
    expect(arrange(list, "Zed", "me", "active")).toEqual([]);
  });
});

describe("keepOrder", () => {
  it("keeps shown canvases in place, drops gone ones, and adds new ones at the end", () => {
    expect(keepOrder(["c", "a", "b"], ["a", "x", "b", "c"])).toEqual(["c", "a", "b", "x"]);
    expect(keepOrder(["c", "a", "b"], ["b", "c"])).toEqual(["c", "b"]);
    expect(keepOrder([], ["b", "a"])).toEqual(["b", "a"]);
  });
});

describe("sameOrder", () => {
  it("compares ids and order", () => {
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameOrder(["a"], ["a", "b"])).toBe(false);
  });
});
