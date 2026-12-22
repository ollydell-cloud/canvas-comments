import { describe, expect, it } from "vitest";
import { type Arrange, type Layered, arrangedZ, byLayer, layerRanks, placedZ } from "./layers.js";

const item = (id: string, z: number, createdAt = "2026-12-13T10:00:00.000Z"): Layered => ({ id, z, createdAt });
const stack = [item("a", 1), item("b", 2), item("c", 3), item("d", 4)];
const order = (items: Layered[]) => [...items].sort(byLayer).map((i) => i.id);
const moved = (items: Layered[], id: string, to: Arrange) => {
  const z = arrangedZ(items, id, to);
  if (z === null) return null;
  return order(items.map((i) => (i.id === id ? { ...i, z } : i)));
};

describe("layers", () => {
  it("stack by z, then by when added, then by id", () => {
    expect(order([item("x", 2), item("y", 1), item("w", 1, "2026-12-13T09:00:00.000Z"), item("v", 1, "2026-12-13T09:00:00.000Z")])).toEqual([
      "v",
      "w",
      "y",
      "x",
    ]);
  });

  it("rank from 1 at the bottom", () => {
    expect([...layerRanks([item("b", 5), item("a", -3)])]).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });

  it("bring to front and send to back", () => {
    expect(moved(stack, "b", "front")).toEqual(["a", "c", "d", "b"]);
    expect(moved(stack, "c", "back")).toEqual(["c", "a", "b", "d"]);
  });

  it("bring forward and send backward one place", () => {
    expect(moved(stack, "a", "forward")).toEqual(["b", "a", "c", "d"]);
    expect(moved(stack, "c", "forward")).toEqual(["a", "b", "d", "c"]);
    expect(moved(stack, "c", "backward")).toEqual(["a", "c", "b", "d"]);
    expect(moved(stack, "b", "backward")).toEqual(["b", "a", "c", "d"]);
  });

  it("can't go past the top or bottom", () => {
    expect(arrangedZ(stack, "d", "front")).toBeNull();
    expect(arrangedZ(stack, "d", "forward")).toBeNull();
    expect(arrangedZ(stack, "a", "back")).toBeNull();
    expect(arrangedZ(stack, "a", "backward")).toBeNull();
    expect(arrangedZ(stack, "missing", "front")).toBeNull();
    expect(arrangedZ([item("only", 0)], "only", "front")).toBeNull();
  });

  it("keeps working after many moves between the same two", () => {
    let items = [...stack];
    for (let n = 0; n < 40; n++) {
      const id = order(items)[0]!; // the bottom one, past the next: halves the same gap each time
      const z = arrangedZ(items, id, "forward");
      if (z !== null) items = items.map((i) => (i.id === id ? { ...i, z } : i));
    }
    expect(new Set(items.map((i) => i.z)).size).toBe(4);
    expect(order(items).slice(2)).toEqual(["c", "d"]);
  });
});

describe("frames", () => {
  const frame = (id: string, z: number, size: number) => ({ ...item(id, z), type: "frame", w: size, h: size });
  const all = [...stack, frame("small", 9, 10), frame("large", 99, 50)];

  it("lie under everything else, larger ones first, whatever their z", () => {
    expect(order(all)).toEqual(["large", "small", "a", "b", "c", "d"]);
  });

  it("have no layer to choose, and aren't in the way of others", () => {
    expect(arrangedZ(all, "large", "front")).toBeNull();
    expect(arrangedZ(all, "a", "backward")).toBeNull();
    expect(moved(all, "a", "front")).toEqual(["large", "small", "b", "c", "d", "a"]);
  });
});

describe("placing one item right over or under another", () => {
  const placed = (items: Layered[], id: string, where: "over" | "under", other: string) => {
    const z = placedZ(items, id, where, other);
    return { order: order(items.map((i) => ({ ...i, z: z.get(i.id) ?? i.z }))).join(""), changed: [...z.keys()].join("") };
  };
  it("changes only the item moved", () => {
    expect(placed(stack, "a", "over", "c")).toEqual({ order: "bcad", changed: "a" });
    expect(placed(stack, "d", "under", "b")).toEqual({ order: "adbc", changed: "d" });
    expect(placed(stack, "a", "over", "d")).toEqual({ order: "bcda", changed: "a" });
    expect(placed(stack, "d", "under", "a")).toEqual({ order: "dabc", changed: "d" });
  });
  it("changes nothing when it's there already, or beside itself, a frame or nothing", () => {
    expect(placedZ(stack, "b", "over", "a").size).toBe(0);
    expect(placedZ(stack, "b", "under", "c").size).toBe(0);
    expect(placedZ(stack, "b", "over", "b").size).toBe(0);
    expect(placedZ([...stack, { ...item("f", 9), type: "frame" }], "a", "over", "f").size).toBe(0);
    expect(placedZ(stack, "a", "over", "gone").size).toBe(0);
  });
  it("raises items sharing a layer only as far as it must", () => {
    const same = [item("a", 1), item("b", 1), item("c", 1), item("d", 9)];
    expect(placed(same, "a", "over", "b")).toEqual({ order: "bacd", changed: "ac" });
    expect(placed([item("a", 0), item("b", 0), item("c", 0)], "c", "under", "b")).toEqual({ order: "acb", changed: "cb" });
  });
});
