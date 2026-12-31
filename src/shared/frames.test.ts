import { describe, expect, it } from "vitest";
import { carried, type Framed, frameContents, framesOf } from "./frames.js";

const item = (id: string, x: number, y: number, w = 10, h = 10): Framed => ({ id, x, y, w, h, frame: false });
const frame = (id: string, x: number, y: number, w: number, h: number): Framed => ({ id, x, y, w, h, frame: true });

describe("framesOf", () => {
  it("puts an item in the frame its middle is in", () => {
    const items = [frame("f", 0, 0, 100, 100), item("in", 50, 50), item("half in", 94, 50), item("half out", 96, 50), item("out", 200, 0)];
    expect([...framesOf(items)]).toEqual([
      ["in", "f"],
      ["half in", "f"],
    ]);
  });

  it("leaves out what's bigger than the frame it's behind", () => {
    expect(framesOf([frame("f", 40, 40, 20, 20), item("picture", 0, 0, 100, 100), item("wide", 0, 45, 100, 10)]).size).toBe(0);
  });

  it("has something larger in a frame that cuts it off, but not in one that grows with what's in it", () => {
    const at = (more: object) =>
      framesOf([{ ...frame("f", 40, 40, 20, 20), ...more }, item("picture", 0, 0, 100, 100), frame("large", 0, 0, 90, 90)]).get("picture");
    expect(at({ clips: true })).toBe("f");
    expect(at({ clips: true, layout: null, follows: null })).toBe("f");
    expect(at({ clips: true, layout: { direction: "row" } })).toBeUndefined();
    expect(at({ clips: true, follows: { direction: "row" } })).toBeUndefined();
    expect(framesOf([{ ...frame("f", 0, 0, 50, 50), clips: true }, frame("long", -20, 20, 100, 10)]).size).toBe(0);
    expect(at({ clips: true, x: 80, y: 80 })).toBeUndefined(); // its middle is elsewhere
    // Never a frame: two would be in each other.
    expect(
      framesOf([
        { ...frame("f", 40, 40, 20, 20), clips: true },
        { ...frame("large", 0, 0, 100, 100), clips: true },
      ]),
    ).toEqual(new Map([["f", "large"]]));
  });

  it("gives an item in nested or overlapping frames to the smallest", () => {
    const items = [frame("outer", 0, 0, 100, 100), frame("inner", 10, 10, 40, 40), item("a", 20, 20), item("b", 80, 80)];
    expect(Object.fromEntries(framesOf(items))).toEqual({ inner: "outer", a: "inner", b: "outer" });
  });

  it("never puts two frames in each other", () => {
    expect(framesOf([frame("a", 0, 0, 50, 50), frame("b", 0, 0, 50, 50)]).size).toBe(0);
  });
});

describe("frameContents", () => {
  it("counts what's in inner frames, and lists empty frames", () => {
    const items = [frame("outer", 0, 0, 100, 100), frame("inner", 10, 10, 40, 40), item("a", 20, 20), frame("empty", 500, 0, 50, 50)];
    expect(Object.fromEntries(frameContents(items))).toEqual({ outer: ["inner", "a"], inner: ["a"], empty: [] });
  });
});

describe("carried", () => {
  const items = [frame("outer", 0, 0, 100, 100), frame("inner", 10, 10, 40, 40), item("a", 20, 20), item("b", 80, 80), item("out", 300, 0)];

  it("moves what's in a frame with it, inner frames' too", () => {
    const by = { dx: 5, dy: 0 };
    expect(Object.fromEntries(carried(items, new Map([["outer", by]])))).toEqual({ outer: by, inner: by, a: by, b: by });
    expect([...carried(items, new Map([["a", by]])).keys()]).toEqual(["a"]);
  });

  it("lets an item, or an inner frame, go its own way", () => {
    const [far, near, own] = [
      { dx: 100, dy: 0 },
      { dx: 1, dy: 1 },
      { dx: 7, dy: 7 },
    ];
    const all = carried(
      items,
      new Map([
        ["outer", far],
        ["inner", near],
        ["b", own],
      ]),
    );
    expect(Object.fromEntries(all)).toEqual({ outer: far, inner: near, a: near, b: own });
  });

  it("goes by what a frame keeps where two overlap, only while that's inside", () => {
    const frames = [
      { id: "wide", x: 0, y: 0, w: 400, h: 200, frame: true, own: { item: {} } },
      { id: "small", x: 100, y: 0, w: 200, h: 200, frame: true, own: { small: {} } },
    ];
    const item = (x: number) => ({ id: "item", x, y: 50, w: 20, h: 20, frame: false });
    expect([...framesOf([...frames, item(150)])]).toEqual([["item", "wide"]]); // and small lies by itself
    expect([...framesOf([...frames, item(150)], undefined, true)]).toEqual([["small", "wide"], ["item", "small"]]); // prettier-ignore
    expect(framesOf([...frames, item(900)]).has("item")).toBe(false);
  });
});
