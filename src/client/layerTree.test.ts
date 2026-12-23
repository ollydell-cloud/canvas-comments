import { describe, expect, it } from "vitest";
import { dropPlace, flagTargets, type LayerRow, layerRows } from "./layerTree.js";

const items = [
  { id: "page", kind: "shape", type: "frame", label: "Page" },
  { id: "hero", kind: "shape", type: "frame", label: "" },
  { id: "title", kind: "shape", type: "text", label: "  Sign\n up " },
  { id: "note", kind: "note", label: "" },
  { id: "photo", kind: "picture", label: "cat.png" },
  { id: "loose", kind: "stroke" },
];
const frames = new Map([
  ["hero", "page"],
  ["title", "hero"],
  ["note", "page"],
  ["photo", "page"],
]);
const contents = new Map([
  ["page", ["hero", "title", "note", "photo"]],
  ["hero", ["title"]],
]);
const rows = (folded: string[] = [], hidden: string[] = [], locked: string[] = [], orders = new Map<string, string[]>()) =>
  layerRows({ items, frames, contents, orders, folded: new Set(folded), hidden: new Set(hidden), locked: new Set(locked) });
const sketch = (list: LayerRow[]) => list.map((r) => "  ".repeat(r.depth) + r.label);

describe("the layers list", () => {
  it("lists the front first, with what's in each frame under it", () => {
    expect(sketch(rows())).toEqual(["Highlight", "Page", "  cat.png", "  Sticky note", "  Frame", "    Sign up"]);
  });
  it("leaves out what's in a folded frame, but still counts it", () => {
    const list = rows(["page"]);
    expect(sketch(list)).toEqual(["Highlight", "Page"]);
    expect(list[1]).toMatchObject({ folded: true, holds: ["hero", "title", "note", "photo"] });
  });
  it("marks hidden and locked items", () => {
    const list = rows([], ["note"], ["photo"]);
    expect(list.filter((r) => r.hidden).map((r) => r.id)).toEqual(["note"]);
    expect(list.filter((r) => r.locked).map((r) => r.id)).toEqual(["photo"]);
  });
});

describe("rows in linked copies", () => {
  it("are marked, and stay where the component has them", () => {
    const marked = items.map((i) => ({ ...i, ...(i.id === "page" && { mark: "copy" as const }), fixed: i.id === "note" || i.id === "page" }));
    const list = layerRows({ items: marked, frames, contents, orders: new Map(), folded: new Set(), hidden: new Set(), locked: new Set() });
    expect(list.filter((r) => r.mark).map((r) => r.id)).toEqual(["page"]);
    expect(dropPlace(list, "note", "photo", "upper")).toBeNull();
    expect(dropPlace(list, "photo", "note", "lower")).toEqual({ where: "under", other: "note" });
  });
});

describe("dropping a row", () => {
  it("goes over or under another in the same frame", () => {
    expect(dropPlace(rows(), "photo", "note", "lower")).toEqual({ where: "under", other: "note" });
    expect(dropPlace(rows(), "note", "photo", "upper")).toEqual({ where: "over", other: "photo" });
  });
  it("does nothing on itself, a frame, or an item somewhere else", () => {
    for (const on of ["photo", "hero", "page", "loose", "title", "gone"]) expect(dropPlace(rows(), "photo", on, "upper")).toBeNull();
    expect(dropPlace(rows(), "hero", "note", "upper")).toBeNull();
  });
});

describe("a frame with a layout", () => {
  const laid = rows([], [], [], new Map([["page", ["note", "hero", "photo"]]]));
  it("lists what's in it in order, first to last", () => {
    expect(sketch(laid)).toEqual(["Highlight", "Page", "  Sticky note", "  Frame", "    Sign up", "  cat.png"]);
  });
  it("lets frames in it change places too", () => {
    expect(dropPlace(laid, "hero", "photo", "lower")).toEqual({ where: "under", other: "photo" });
    expect(dropPlace(laid, "photo", "hero", "upper")).toEqual({ where: "over", other: "hero" });
    expect(dropPlace(laid, "photo", "title", "upper")).toBeNull();
  });
});

describe("what an eye or lock changes", () => {
  const row = (id: string) => rows().find((r) => r.id === id)!;
  it("is the item, and what's in a frame", () => {
    expect(flagTargets(row("note"), rows(), [])).toEqual(["note"]);
    expect(flagTargets(row("hero"), rows(), [])).toEqual(["hero", "title"]);
  });
  it("is the whole selection when the row is in it", () => {
    expect(flagTargets(row("note"), rows(), ["note", "loose"])).toEqual(["loose", "note"]);
    expect(flagTargets(row("note"), rows(), ["loose", "photo"])).toEqual(["note"]);
  });
});
