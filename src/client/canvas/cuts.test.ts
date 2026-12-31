import { describe, expect, it } from "vitest";
import type { Framed } from "../../shared/frames.js";
import type { Shape } from "../../shared/protocol.js";
import { common, type Region } from "../../shared/region.js";
import { cutPath, cutsOf, inRegion, regionOf } from "./cuts.js";
import { type CanvasItem, itemAt, shownBox } from "./items.js";

const region = (x: number, y: number, w: number, h: number, ...corners: number[]): Region => ({
  x,
  y,
  w,
  h,
  corners: (corners.length ? corners : [0, 0, 0, 0]) as unknown as Region["corners"],
});
const frame = (id: string, x: number, y: number, w: number, h: number, more: Partial<Shape> = {}) =>
  ({ id, x, y, w, h, frame: true, clips: true, stroke: null, strokeWidth: 2, radius: 0, ...more }) as unknown as Framed & Shape;
const item = (id: string, x: number, y: number, w: number, h: number): Framed => ({ id, x, y, w, h, frame: false });
const cut = (items: Framed[], { hidden = [], whole = [] }: { hidden?: string[]; whole?: string[] } = {}) =>
  Object.fromEntries(cutsOf(items, new Map(items.filter((i) => i.frame).map((i) => [i.id, i as unknown as Shape])), new Set(hidden), new Set(whole)));

describe("what a frame lets show", () => {
  it("is inside its outline, with corners as round as that leaves them", () => {
    expect(regionOf(frame("f", 10, 20, 100, 60, { radius: 12 }))).toEqual(region(10, 20, 100, 60, 12, 12, 12, 12));
    expect(regionOf(frame("f", 10, 20, 100, 60, { radius: 12, stroke: "#000000", strokeWidth: 4 }))).toEqual(region(14, 24, 92, 52, 8, 8, 8, 8));
    expect(regionOf(frame("f", 0, 0, 100, 60, { radius: 500 })).corners[0]).toBe(30);
    expect(regionOf(frame("f", 0, 0, 100, 60, { radius: 3, stroke: "#000000", strokeWidth: 40 }))).toEqual(region(30, 30, 40, 0));
  });

  it("is what's in both, one frame in another, and keeps the round corners they share", () => {
    const card = region(0, 0, 100, 100, 10, 10, 10, 10);
    expect(common(card, region(0, 0, 100, 40))).toEqual(region(0, 0, 100, 40, 10, 10, 0, 0));
    expect(common(region(50, 50, 100, 100, 20, 0, 0, 0), card)).toEqual(region(50, 50, 50, 50, 20, 0, 10, 0));
    expect(common(card, region(200, 0, 10, 10))).toMatchObject({ w: 0 });
  });

  it("leaves out round corners for telling what's at a point", () => {
    const r = region(0, 0, 100, 100, 20, 0, 20, 0);
    expect(
      [
        [1, 1],
        [99, 1],
        [99, 99],
        [1, 99],
        [8, 8],
        [50, 0],
        [101, 50],
      ].map(([x, y]) => inRegion(r, x!, y!)),
    ).toEqual([false, true, false, true, true, true, false]);
  });
});

describe("which items are cut off", () => {
  const items = [
    frame("f", 0, 0, 200, 200),
    item("in", 60, 60, 40, 40),
    item("over", 150, 60, 80, 40),
    item("large", -50, -50, 300, 300),
    item("out", 400, 0, 80, 80),
  ];
  it("are those in the frame that stick out, not one well inside, or elsewhere", () => {
    expect(cut(items)).toEqual({ over: region(0, 0, 200, 200), large: region(0, 0, 200, 200) });
    expect(cut(items.map((i) => ({ ...i, clips: false })))).toEqual({});
  });
  it("not one that's selected; and a hidden frame cuts nothing off", () => {
    expect(Object.keys(cut(items, { whole: ["over"] }))).toEqual(["large"]);
    expect(cut(items, { hidden: ["f"] })).toEqual({});
  });
  it("by each frame round them, up to a selected one", () => {
    // Its middle is in the inner frame, that sticks out of the outer one.
    const all = [frame("outer", 0, 0, 200, 200), frame("inner", 100, 20, 150, 60), item("a", 190, 30, 80, 40)];
    expect(cut(all)).toEqual({ inner: region(0, 0, 200, 200), a: region(100, 20, 100, 60) });
    expect(cut(all, { whole: ["inner"] })).toEqual({ a: region(100, 20, 150, 60) });
  });
});

describe("the CSS path", () => {
  it("is measured from the item's corner", () => {
    expect(cutPath(region(0, 0, 100, 100), { x: 80, y: 40, w: 60, h: 20 }, 0)).toBe('path("M-80 -40L20 -40L20 60L-80 60Z")');
    expect(cutPath(region(0, 0, 100, 100, 10, 0, 0, 0), { x: 0, y: 0, w: 200, h: 200 }, 0)).toBe('path("M0 10A10 10 0 0 1 10 0L100 0L100 100L0 100Z")');
  });
  it("is turned back for one that's turned, about its middle", () => {
    // A quarter turn clockwise: the frame's top left is at the element's bottom left.
    expect(cutPath(region(0, 0, 100, 100), { x: 0, y: 0, w: 100, h: 100 }, 90)).toBe('path("M0 100L0 0L100 0L100 100Z")');
  });
  it("shows nothing when nothing's left, and knows how wide a level line's element is", () => {
    expect(cutPath(region(5, 5, 0, 10), { x: 0, y: 0, w: 9, h: 9 }, 0)).toBe('path("M0 0Z")');
    expect(cutPath(region(0, 0, 10, 10), { x: 0, y: 5, w: 20, h: 0 }, 180)).toBe('path("M20 6L10 6L10 -4L20 -4Z")');
  });
});

it("a point where an item is cut off isn't on it, and only what shows counts for the canvas's size", () => {
  const picture = { ...item("p", 0, 0, 300, 300), kind: "picture", file: "a", label: "", within: region(100, 100, 100, 100) } as unknown as CanvasItem;
  expect(itemAt([picture], 150, 150)?.id).toBe("p");
  expect(itemAt([picture], 50, 50)).toBeUndefined();
  expect(shownBox(picture)).toEqual({ x: 100, y: 100, w: 100, h: 100 });
  expect(shownBox({ ...picture, within: undefined })).toEqual({ x: 0, y: 0, w: 300, h: 300 });
});
