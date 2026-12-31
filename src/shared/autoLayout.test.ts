import { describe, expect, it } from "vitest";
import { canStretch, flowOrders, Homes, type Join, LAYOUT_DEFAULTS, type LaidItem, layOut, mergedLayout, shiftToIndex } from "./autoLayout.js";
import { carried, framesOf } from "./frames.js";
import { type FrameLayout, LAYOUT_ALIGNS, LAYOUT_JUSTIFIES } from "./protocol.js";

const column: FrameLayout = { ...LAYOUT_DEFAULTS, direction: "column", gap: 10, padding: 20, align: "start" };
const row: FrameLayout = { ...column, direction: "row" };
const box = (id: string, x: number, y: number, w = 100, h = 50): LaidItem => ({ id, x, y, w, h, frame: false, stretchy: true });
const frame = (id: string, x: number, y: number, w: number, h: number, layout: FrameLayout | null = column): LaidItem => ({
  id,
  x,
  y,
  w,
  h,
  frame: true,
  stretchy: true,
  layout,
});

const tenth = (v: number) => Math.round(v * 10) / 10; // as the server keeps places
/** The items after the layouts have had their say. */
function laid(before: LaidItem[] | null, after: LaidItem[], joins?: Map<string, Join>, homes?: Homes): LaidItem[] {
  const by = layOut(before, after, joins, homes);
  const done = after.map((i) => {
    const c = by.get(i.id);
    return c ? { ...i, x: tenth(i.x + c.dx), y: tenth(i.y + c.dy), ...c.size, ...(c.own !== undefined && { own: c.own }) } : i;
  });
  expect(layOut(done, done).size).toBe(0); // it stays put from then on
  return done;
}
const at = (items: LaidItem[], id: string) => {
  const { x, y, w, h } = items.find((i) => i.id === id)!;
  return [x, y, w, h];
};
const order = (items: LaidItem[], f = "f") => flowOrders(items).get(f)?.join("");
/** `items` with some changed. */
const set = (items: LaidItem[], ...changes: (Partial<LaidItem> & { id: string })[]) => items.map((i) => ({ ...i, ...changes.find((c) => c.id === i.id) }));

/** A column of three, laid out: a (0-50), b (30 high), c. */
const three = laid(null, [frame("f", 0, 0, 300, 400), box("a", 40, 30), box("b", 10, 120, 100, 30), box("c", 90, 200)]);

describe("auto-layout", () => {
  it("puts what's in a frame in a column, in the order it lies, and fits the frame to it", () => {
    expect(["f", "a", "b", "c"].map((id) => at(three, id))).toEqual([
      [0, 0, 300, 190],
      [20, 20, 100, 50],
      [20, 80, 100, 30],
      [20, 120, 100, 50],
    ]);
  });
  it("does the same in a row", () => {
    const r = laid(null, [frame("f", 0, 0, 400, 200, row), box("b", 200, 20), box("a", 10, 80)]);
    expect([at(r, "f"), at(r, "a"), at(r, "b")]).toEqual([
      [0, 0, 250, 200],
      [20, 20, 100, 50],
      [130, 20, 100, 50],
    ]);
  });
  it("lines items up across it, and widens for one that needs it", () => {
    const items = [frame("f", 0, 0, 300, 400, { ...column, align: "center" }), box("a", 40, 30), box("b", 10, 120, 290, 30)];
    const r = laid(null, items);
    expect([at(r, "f"), at(r, "a"), at(r, "b")]).toEqual([
      [0, 0, 330, 130],
      [115, 20, 100, 50],
      [20, 80, 290, 30],
    ]);
    expect(at(laid(null, set(items, { id: "f", layout: { ...column, align: "end" } })), "a")).toEqual([210, 20, 100, 50]);
  });
  it("leaves frames without a layout, empty ones, and loose items alone", () => {
    expect(layOut(null, [frame("f", 0, 0, 300, 400, null), box("a", 40, 30)]).size).toBe(0);
    expect(layOut(null, [frame("f", 0, 0, 300, 400)]).size).toBe(0);
    const r = laid(null, [frame("f", 0, 0, 300, 400), box("a", 40, 30), { ...box("s", 50, 60), loose: true }]);
    expect(at(r, "s")).toEqual([50, 60, 100, 50]);
    expect(at(r, "a")).toEqual([20, 20, 100, 50]);
  });
});

describe("changes in a laid out frame", () => {
  it("puts a dragged item where it's dropped, and undo puts it back", () => {
    const moved = laid(three, set(three, { id: "a", x: 25, y: 75 }));
    expect(order(moved)).toBe("bac");
    expect(at(moved, "f")).toEqual([0, 0, 300, 190]);
    const back = laid(moved, set(moved, { id: "a", x: 20, y: 20 }));
    expect(back).toEqual(three);
    expect(order(laid(three, set(three, { id: "a", y: 32 })))).toBe("abc"); // not far enough
    expect(order(laid(three, set(three, { id: "c", y: 5 })))).toBe("cab");
    expect(order(laid(three, set(three, { id: "a", y: 150 })))).toBe("bca");
  });
  it("closes up when one is dragged out or deleted, and makes room again when that's undone", () => {
    for (const id of ["a", "b", "c"]) {
      const out = laid(three, set(three, { id, x: 900 }));
      expect(order(out)).toBe("abc".replace(id, ""));
      expect(at(out, "f")[3]).toBeLessThan(190);
      const old = three.find((i) => i.id === id)!;
      expect(laid(out, set(out, { id, x: old.x, y: old.y }))).toEqual(three);
      const gone = laid(
        three,
        three.filter((i) => i.id !== id),
      );
      expect(new Map(laid(gone, [...gone, old]).map((i) => [i.id, i]))).toEqual(new Map(three.map((i) => [i.id, i])));
    }
    // The last two, together.
    const one = laid(three, three.slice(0, 2));
    expect(laid(one, [...one, ...three.slice(2)])).toEqual(three);
  });
  it.each([column, row])("keeps an item that's made larger, also when its middle is then over the frame beside its own", (inner) => {
    const outer = { ...column, direction: inner.direction };
    const side = inner.direction === "column" ? "h" : "w";
    const start = laid(null, [
      frame("page", 0, 0, 900, 900, outer),
      frame("f", 20, 20, 300, 300, inner),
      box("a", 40, 40),
      frame("g", 340, 340, 310, 310, inner),
      box("b", 360, 360, 280, 280),
    ]);
    expect([order(start, "f"), order(start, "g")]).toEqual(["a", "b"]);
    const grown = laid(start, set(start, { id: "a", [side]: 220 }));
    expect([order(grown, "f"), order(grown, "g")]).toEqual(["a", "b"]);
    const [f, g] = ["f", "g"].map((id) => grown.find((i) => i.id === id)!);
    expect(inner.direction === "column" ? f!.y + f!.h <= g!.y : f!.x + f!.w <= g!.x).toBe(true);
    // Dragged there, it does go in.
    const dragged = laid(start, set(start, { id: "a", x: at(start, "b")[0]!, y: at(start, "b")[1]! }));
    expect(order(dragged, "g")).toHaveLength(2);
  });
  it("keeps the order when an item grows, even past the frame's edge", () => {
    const grown = laid(three, set(three, { id: "a", h: 500 }));
    expect(order(grown)).toBe("abc");
    expect(at(grown, "f")).toEqual([0, 0, 300, 640]);
    const wide = laid(three, set(three, { id: "b", w: 700 }));
    expect(at(wide, "f")).toEqual([0, 0, 740, 190]);
  });
  it("makes room for a new one, dropped in or just past the end", () => {
    expect(order(laid(three, [...three, box("n", 60, 70)]))).toBe("anbc");
    expect(order(laid(three, [...three, box("n", 60, 170)]))).toBe("abcn");
    expect(order(laid(three, [...three, box("n", 60, 230)]))).toBe("abc"); // well below: left there
    expect(order(laid(three, [...three, box("n", 60, 150, 900, 60)]))).toBe("abc"); // too wide to be in it
  });
  it("doesn't take in something that already lay beside it", () => {
    const beside = [...three, box("n", 30, 195)];
    expect(layOut(beside, beside).size).toBe(0);
    expect(order(laid(beside, set(beside, { id: "a", h: 55 })))).toBe("abc");
  });
  it("moves with the frame, and keeps its contents when it's made smaller", () => {
    const by = (i: LaidItem) => ({ id: i.id, x: i.x + 500, y: i.y - 70 });
    expect(layOut(three, set(three, ...three.map(by))).size).toBe(0);
    const shrunk = laid(three, set(three, { id: "f", w: 60, h: 40 }));
    expect(order(shrunk)).toBe("abc");
    expect(at(shrunk, "f")).toEqual([0, 0, 140, 190]);
  });
  it("turns a column into a row in the same order, and back", () => {
    const r = laid(three, set(three, { id: "f", layout: row }));
    expect(order(r)).toBe("abc");
    expect(at(r, "c")).toEqual([240, 20, 100, 50]);
    expect(order(laid(r, set(r, { id: "f", layout: column })))).toBe("abc");
  });
  it("moves several at once, keeping their order among themselves", () => {
    const moved = laid(three, set(three, { id: "a", y: 90 }, { id: "b", y: 150 }));
    expect(order(moved)).toBe("cab");
    expect(laid(moved, set(moved, { id: "a", x: 20, y: 20 }, { id: "b", x: 20, y: 80 }))).toEqual(three);
  });
});

describe("putting items in a frame by name", () => {
  const joined = (index?: number) => laid(three, [...three, box("n", 0, 0, 500, 40)], new Map([["n", { frame: "f", index }]]));
  it("puts them last, or at an index, however large", () => {
    expect(order(joined())).toBe("abcn");
    expect(order(joined(1))).toBe("anbc");
    expect(order(joined(99))).toBe("abcn");
    expect(at(joined(0), "f")).toEqual([0, 0, 540, 240]);
  });
  it("moves one that's in it already", () => {
    expect(order(laid(three, three, new Map([["c", { frame: "f", index: 0 }]])))).toBe("cab");
  });
  it("never puts a frame in itself", () => {
    const nested = laid(null, [frame("f", 0, 0, 500, 500), frame("g", 20, 20, 200, 200), box("a", 40, 40)]);
    expect(layOut(nested, nested, new Map([["f", { frame: "g" }]])).size).toBe(0);
  });
});

describe("many added at once, frames in frames by name", () => {
  it("puts a page together: a column holding a heading, a row of two and a button", () => {
    const made = [frame("f", 1000, 0, 320, 240), box("h", 0, 0, 200, 40), frame("r", 0, 0, 320, 240, row), box("p", 0, 0), box("q", 0, 0), box("z", 0, 0)];
    const joins = new Map(Object.entries({ h: { frame: "f" }, r: { frame: "f" }, p: { frame: "r" }, q: { frame: "r" }, z: { frame: "f" } }));
    const page = laid([], made, joins);
    expect(order(page)).toBe("hrz");
    expect(order(page, "r")).toBe("pq");
    expect(at(page, "r").slice(0, 2)).toEqual([1020, 70]);
    expect(at(page, "q")).toEqual([1150, 90, 100, 50]);
  });
  it("leaves alone what lies where a frame is before it's placed", () => {
    const near = box("a", 340, 60);
    const before = laid(null, [frame("f", 0, 0, 320, 240), box("b", 40, 40), near]);
    const after = laid(before, [...before, frame("g", 320, 20, 320, 240)], new Map([["g", { frame: "f" }]]));
    expect(order(after)).toBe("bg");
    expect(at(after, "a")).toEqual([340, 60, 100, 50]);
  });
});

describe("frames in frames", () => {
  // A column f of two rows, g (a, b) and h (c).
  const page = laid(null, [
    frame("f", 0, 0, 600, 600),
    frame("g", 30, 30, 400, 120, row),
    box("a", 50, 50),
    box("b", 200, 50),
    frame("h", 30, 300, 400, 120, row),
    box("c", 50, 320),
  ]);
  it("lays out the inner ones first, and carries what's in them", () => {
    expect(at(page, "g")).toEqual([20, 20, 250, 120]);
    expect(at(page, "h")).toEqual([20, 150, 140, 120]);
    expect(at(page, "c")).toEqual([40, 170, 100, 50]);
    expect(at(page, "f")).toEqual([0, 0, 600, 290]);
  });
  it("makes room all the way out when something inside grows", () => {
    const r = laid(page, set(page, { id: "a", h: 200 }));
    expect(at(r, "g")).toEqual([20, 20, 250, 240]);
    expect(at(r, "c")).toEqual([40, 290, 100, 50]);
    expect(at(r, "f")).toEqual([0, 0, 600, 410]);
  });
  it("lets a new frame go round some of the items", () => {
    const wrapped = laid(three, [...three, frame("n", 15, 15, 110, 100, null)]);
    expect(order(wrapped)).toBe("nc");
    expect(at(wrapped, "a")).toEqual([25, 25, 100, 50]);
  });
  it("carries what's in a frame without a layout too", () => {
    const items = [frame("f", 0, 0, 600, 600), box("a", 30, 30), frame("g", 30, 300, 300, 200, null), box("b", 100, 350)];
    expect(at(laid(null, items), "b")).toEqual([90, 130, 100, 50]);
  });
});

describe("reordering from the layers panel", () => {
  it("moves an item to any place in the order", () => {
    for (const [id, index, expected] of [
      ["a", 2, "bca"],
      ["a", 1, "bac"],
      ["c", 0, "cab"],
      ["b", 1, "abc"],
    ] as const) {
      const by = shiftToIndex(three, id, index)!;
      const i = three.find((x) => x.id === id)!;
      expect(order(laid(three, set(three, { id, x: i.x + by.dx, y: i.y + by.dy })))).toBe(expected);
    }
    expect(shiftToIndex([box("a", 0, 0)], "a", 0)).toBeNull();
  });
});

/** Nothing remembered about own sizes that's empty rather than not there. */
const plain = (items: LaidItem[]) => items.map(({ own, ...i }) => ({ ...i, ...(own && { own }) }));

describe("stretching across", () => {
  const wide: FrameLayout = { ...column, align: "stretch" };
  const s = laid(null, [frame("f", 0, 0, 300, 400, wide), box("a", 40, 30), box("b", 10, 120, 80, 30), { ...box("c", 90, 200), stretchy: false }]);
  it("makes what can be as wide as the frame, and leaves the rest at the start", () => {
    expect(["f", "a", "b", "c"].map((id) => at(s, id))).toEqual([
      [0, 0, 300, 190],
      [20, 20, 260, 50],
      [20, 80, 260, 30],
      [20, 120, 100, 50],
    ]);
  });
  it("follows the frame narrower and wider, but not past what can't be stretched", () => {
    expect(at(laid(s, set(s, { id: "f", w: 200 })), "a")).toEqual([20, 20, 160, 50]);
    expect(at(laid(s, set(s, { id: "f", w: 700 })), "b")).toEqual([20, 80, 660, 30]);
    const least = laid(s, set(s, { id: "f", w: 60 }));
    expect([at(least, "f")[2], at(least, "a")[2]]).toEqual([140, 100]);
  });
  it("gives an item its own size back when it's taken out, and the frame its layout", () => {
    const out = laid(s, set(s, { id: "a", x: 900, y: 0 }));
    expect(at(out, "a")).toEqual([900, 0, 100, 50]);
    const off = laid(s, set(s, { id: "f", layout: null }));
    expect([at(off, "a")[2], at(off, "b")[2]]).toEqual([100, 80]);
    expect(off.find((i) => i.id === "f")!.own).toBeNull();
    const start = laid(s, set(s, { id: "f", layout: column }));
    expect(at(start, "b")).toEqual([20, 80, 80, 30]);
    const gone = laid(
      s,
      s.filter((i) => i.id !== "f"),
    );
    expect(at(gone, "b")).toEqual([20, 80, 80, 30]);
  });
  it("puts all back when dragging in or out, or deleting, is undone", () => {
    const beside = [...s, box("n", -150, 60, 100, 40)]; // stretched, it would reach into the frame
    const dropped = laid(beside, set(beside, { id: "n", x: 30, y: 75 }));
    expect(order(dropped)).toBe("anbc");
    expect(at(dropped, "n")[2]).toBe(260);
    expect(plain(laid(dropped, set(dropped, { id: "n", x: -150, y: 60 })))).toEqual(plain(beside));
    for (const id of ["a", "b", "c"]) {
      const { x, y } = s.find((i) => i.id === id)!;
      const out = laid(s, set(s, { id, x: 900 }));
      expect(laid(out, set(out, { id, x, y }))).toEqual(s);
      const deleted = laid(
        s,
        s.filter((i) => i.id !== id),
      );
      const back = laid(deleted, [...deleted, s.find((i) => i.id === id)!]);
      expect(back.find((i) => i.id === id)).toEqual(s.find((i) => i.id === id));
      expect(at(laid(back, set(back, { id: "f", layout: null })), "b")[2]).toBe(80);
    }
  });
  it("undoes one that's resized on the side it's stretched, not on the other", () => {
    expect(at(laid(s, set(s, { id: "a", w: 90, h: 70 })), "a")).toEqual([20, 20, 260, 70]);
  });
  it("widens for a new one that's put in, once", () => {
    const more = laid(s, [...s, box("n", 0, 0, 500, 40)], new Map([["n", { frame: "f" }]]));
    expect([at(more, "f")[2], at(more, "a")[2]]).toEqual([540, 500]);
    expect(at(laid(more, set(more, { id: "f", w: 300 })), "n")[2]).toBe(260);
  });
});

describe("a fixed length", () => {
  const fixed: FrameLayout = { ...row, length: "fixed" };
  const r = (justify: FrameLayout["justify"], w = 500) =>
    laid(null, [frame("f", 0, 0, w, 90, { ...fixed, justify }), box("a", 30, 20), box("b", 140, 20, 60), box("c", 220, 20)]);
  const xs = (items: LaidItem[]) => ["a", "b", "c"].map((id) => at(items, id)[0]);
  it("is kept, with the items where they're told to stand", () => {
    expect([at(r("start"), "f")[2], xs(r("start"))]).toEqual([500, [20, 130, 200]]);
    expect(xs(r("center"))).toEqual([110, 220, 290]);
    expect(xs(r("end"))).toEqual([200, 310, 380]);
    expect(xs(r("between"))).toEqual([20, 220, 380]);
  });
  it("grows when it's too short", () => {
    expect(at(laid(r("between"), set(r("between"), { id: "f", w: 210 })), "f")[2]).toBe(320);
  });
  it("is shared evenly when the items are stretched, whatever their own widths, and given back", () => {
    const s = r("stretch", 501);
    expect(["a", "b", "c"].map((id) => at(s, id).slice(0, 3))).toEqual([
      [20, 20, 147],
      [177, 20, 147],
      [334, 20, 147],
    ]);
    const two = laid(s, set(s, { id: "c", x: 900 }));
    expect([at(two, "a")[2], at(two, "b")[2], at(two, "c")[2]]).toEqual([226, 225, 100]);
    expect(laid(two, set(two, { id: "c", x: 334 }))).toEqual(s);
    expect(at(laid(s, set(s, { id: "f", layout: row })), "b")[2]).toBe(60);
  });
  it("puts a dragged item where it's dropped, and undo puts it back", () => {
    for (const justify of ["start", "center", "end", "between", "stretch"] as const) {
      const s = r(justify);
      const moved = laid(s, set(s, { id: "a", x: at(s, "c")[0]! + 10 }));
      expect(order(moved)).toBe("bca");
      expect(laid(moved, set(moved, { id: "a", x: at(s, "a")[0]! }))).toEqual(s);
    }
  });
});

describe("wrapping", () => {
  const grid: FrameLayout = { ...row, length: "fixed", wrap: true };
  const cards = (layout = grid, n = 5) =>
    laid(null, [
      frame("f", 0, 0, 360, 900, layout),
      ...Array.from({ length: n }, (_, i) => box("abcdefgh"[i]!, 20 + (i % 3) * 110, 20 + Math.floor(i / 3) * 60)),
    ]);
  it("goes on in a new line, and is as high as its lines", () => {
    const g = cards();
    expect(order(g)).toBe("abcde");
    expect(["f", "c", "d", "e"].map((id) => at(g, id))).toEqual([
      [0, 0, 360, 150],
      [240, 20, 100, 50],
      [20, 80, 100, 50],
      [130, 80, 100, 50],
    ]);
  });
  it("wraps again when the frame is made narrower, and gets lower when a line goes", () => {
    const narrow = laid(cards(), set(cards(), { id: "f", w: 250 }));
    expect(order(narrow)).toBe("abcde");
    expect(at(narrow, "f")).toEqual([0, 0, 250, 210]);
    const wide = laid(narrow, set(narrow, { id: "f", w: 700 }));
    expect(at(wide, "f")).toEqual([0, 0, 700, 90]);
    expect(at(laid(cards(), set(cards(), { id: "f", w: 50 })), "f")[2]).toBe(140);
  });
  it("puts a dragged item in the line it's dropped in, and undo puts it back", () => {
    const g = cards();
    for (const [id, x, y, expected] of [
      ["a", 135, 85, "bcdea"],
      ["a", 25, 85, "bcdae"],
      ["e", 125, 15, "aebcd"],
      ["c", 15, 25, "cabde"],
    ] as const) {
      const moved = laid(g, set(g, { id, x, y }));
      expect(order(moved)).toBe(expected);
      const [ox, oy] = at(g, id);
      expect(laid(moved, set(moved, { id, x: ox, y: oy }))).toEqual(g);
    }
  });
  it("takes back a line that was deleted", () => {
    const g = cards();
    const rest = laid(g, g.slice(0, 4));
    expect(at(rest, "f")[3]).toBe(90);
    expect(laid(rest, [...rest, ...g.slice(4)])).toEqual(g);
  });
  it("stretches cards to an even grid, the last line too, and to their line's height", () => {
    const g = laid(cards(), set(cards(), { id: "f", w: 403, layout: { ...grid, justify: "stretch", align: "stretch" } }, { id: "b", h: 90 }));
    expect(["a", "b", "c", "d", "e"].map((id) => at(g, id).slice(2))).toEqual([
      [115, 90],
      [114, 90],
      [114, 90],
      [115, 50],
      [115, 50],
    ]);
    expect(at(g, "f")).toEqual([0, 0, 403, 190]);
  });
  it("moves an item to any place in the order from the layers panel", () => {
    for (const layout of [grid, { ...grid, justify: "stretch", align: "stretch" } as FrameLayout]) {
      const g = cards(layout);
      for (let index = 0; index < 5; index++) {
        const by = shiftToIndex(g, "b", index)!;
        const { x, y } = g.find((i) => i.id === "b")!;
        const expected = ["a", "c", "d", "e"];
        expected.splice(index, 0, "b");
        expect(order(laid(g, set(g, { id: "b", x: x + by.dx, y: y + by.dy })))).toBe(expected.join(""));
      }
    }
  });
});

describe("a page of stretched frames", () => {
  const line = (extra: Partial<FrameLayout>): FrameLayout => ({ ...row, gap: 10, padding: 10, ...extra });
  const parts: [string, Join, LaidItem][] = [
    ["h", { frame: "f" }, frame("h", 0, 0, 320, 40, line({ justify: "between" }))],
    ["a", { frame: "h" }, box("a", 0, 0, 80, 30)],
    ["b", { frame: "h" }, box("b", 0, 0, 60, 30)],
    ["g", { frame: "f" }, frame("g", 0, 0, 320, 40, line({ wrap: true, length: "fixed", justify: "stretch", align: "stretch" }))],
    ...["p", "q", "r", "s"].map((id): [string, Join, LaidItem] => [id, { frame: "g" }, box(id, 0, 0, 200, 100)]),
  ];
  const build = (w: number) =>
    laid(
      [],
      [frame("f", 0, 0, w, 100, { ...column, length: "fixed", align: "stretch" }), ...parts.map(([, , i]) => i)],
      new Map(parts.map(([id, join]) => [id, join])),
    );
  it("is as wide as it's made, its header's ends apart, its cards in a grid", () => {
    const page = build(720);
    expect(at(page, "h")).toEqual([20, 20, 680, 50]);
    expect([at(page, "a"), at(page, "b")]).toEqual([
      [30, 30, 80, 30],
      [630, 30, 60, 30],
    ]);
    expect(at(page, "g")).toEqual([20, 80, 680, 230]);
    expect([at(page, "p"), at(page, "s")]).toEqual([
      [30, 90, 214, 100],
      [30, 200, 214, 100],
    ]);
    expect(at(page, "f")).toEqual([0, 0, 720, 330]);
  });
  it("follows when it's made narrower, and back", () => {
    const page = build(720);
    const phone = laid(page, set(page, { id: "f", w: 300 }));
    expect(at(phone, "g")).toEqual([20, 80, 260, 450]);
    expect(at(phone, "f")).toEqual([0, 0, 300, 550]);
    expect(at(laid(phone, set(phone, { id: "f", w: 720 })), "g")).toEqual([20, 80, 680, 230]);
  });
  it("gives a row its own width back when it's taken out, with what's in it", () => {
    const page = build(720);
    const out = laid(page, set(page, { id: "h", x: 1000, y: 0 }, { id: "a", x: 1010, y: 10 }, { id: "b", x: 1610, y: 10 }));
    expect(order(out)).toBe("g");
    expect(at(out, "h")).toEqual([1000, 0, 170, 50]);
    expect(at(out, "b")).toEqual([1100, 10, 60, 30]);
  });
  it("doesn't let a frame without a layout get smaller than what's in it", () => {
    const items = [frame("f", 0, 0, 400, 400, { ...column, align: "stretch" }), frame("g", 20, 20, 360, 100, null), box("a", 200, 40)];
    const s = laid(null, items);
    const small = laid(s, set(s, { id: "f", w: 100 }));
    expect([at(small, "f")[2], at(small, "g")[2], order(small)]).toEqual([320, 280, "g"]);
  });
});

describe("a layout's fields", () => {
  it("bring a fixed length along when they need one", () => {
    expect(mergedLayout(null, { direction: "row" })).toEqual({ ...LAYOUT_DEFAULTS, direction: "row" });
    expect(mergedLayout(row, { wrap: true })).toMatchObject({ length: "fixed", wrap: true, gap: 10 });
    expect(mergedLayout(row, { justify: "between" }).length).toBe("fixed");
    expect(mergedLayout({ ...row, wrap: true, length: "fixed" }, { length: "fit" })).toMatchObject({ length: "fit", wrap: false });
    expect(mergedLayout({ ...row, justify: "end", length: "fixed" }, { gap: 0 })).toMatchObject({ length: "fixed", justify: "end", gap: 0 });
  });
  it("stretch boxes, text and frames, not lines or turned shapes", () => {
    expect((["rect", "text", "frame", "line", "path"] as const).map((type) => canStretch({ type, rotation: 0 }))).toEqual([true, true, true, false, false]);
    expect(canStretch({ type: "rect", rotation: 10 })).toBe(false);
  });
});

describe("frames that overlap", () => {
  const holdsWhat = (items: LaidItem[]) => Object.fromEntries([...framesOf(items)].sort());
  const change = (before: LaidItem[], homes: Homes, ...changes: Parameters<typeof set>[1][]) => {
    const after = set(before, ...changes);
    homes.record(before, after);
    return laid(before, after, undefined, homes);
  };
  /** A page with a card with words in it, twice: q as far right as `x`. */
  const pages = (x: number, layout: FrameLayout | null) =>
    laid(
      null,
      ["p", "q"].flatMap((p, i) => [
        frame(p, i * x, 0, 400, 300, layout),
        frame(`${p}card`, i * x + 20, 20, 200, 100, layout && row),
        box(`${p}words`, i * x + 40, 40),
      ]),
    );
  const own = { pcard: "p", pwords: "pcard", qcard: "q", qwords: "qcard" };

  it.each([
    ["laid out", column],
    ["without a layout", null],
  ])("keep what's theirs, %s", (_, layout) => {
    const homes = new Homes();
    const start = pages(1000, layout);
    expect(start.every((i) => !Object.values(i.own ?? {}).some((size) => Object.keys(size).length === 0))).toBe(true); // nothing to note
    const all = ["p", "pcard", "pwords"];
    const by = (items: LaidItem[], dx: number, dy: number) => all.map((id) => ({ id, x: at(items, id)[0]! + dx, y: at(items, id)[1]! + dy }));
    const over = change(start, homes, ...by(start, 760, 12));
    expect(holdsWhat(over)).toEqual(own);
    expect(["q", "qcard", "qwords"].map((id) => at(over, id))).toEqual(["q", "qcard", "qwords"].map((id) => at(start, id)));
    // Also when something else changes, and when the page is taken away again.
    const still = change([...over, box("note", -500, 0)], homes, { id: "note", x: -400 });
    expect(holdsWhat(still)).toEqual(own);
    const back = change(over, homes, ...by(over, -760, -12));
    expect(plain(back)).toEqual(plain(start));
  });

  it("still give up what's dragged into the other, or drawn a frame round", () => {
    const homes = new Homes();
    const start = pages(410, null);
    expect(holdsWhat(change(start, homes, { id: "pwords", x: 640, y: 200 })).pwords).toBe("q");
    const round = [...start, frame("new", 30, 30, 120, 70, null)];
    homes.record(start, round);
    expect(holdsWhat(laid(start, round, undefined, homes)).pwords).toBe("new");
  });

  it("don't lose words to a card that's dropped on them in the same column", () => {
    const start = laid(null, [frame("f", 0, 0, 400, 300), box("a", 20, 20, 60, 20), frame("card", 20, 50, 200, 100, row), box("in", 40, 70)]);
    const homes = new Homes();
    const [x] = at(start, "card") as [number];
    const after = change(start, homes, { id: "card", x, y: 0 }, { id: "in", x: x + 20, y: 20 });
    expect(holdsWhat(after)).toEqual({ a: "f", card: "f", in: "card" });
  });

  it("take a frame beside them when they're made larger over it by hand, not when they're dropped on it", () => {
    const homes = new Homes();
    const start = laid(null, [frame("big", 0, 0, 400, 300, null), frame("card", 600, 0, 100, 100, null)]);
    expect(holdsWhat(change(start, homes, { id: "big", w: 800 }))).toEqual({ card: "big" });
    const over = change(start, homes, { id: "big", x: 400, y: -100 });
    expect(holdsWhat(over)).toEqual({});
    expect(over[1]!.own).toEqual({ card: {} });
    expect(holdsWhat(change(over, homes, { id: "big", w: 410 }))).toEqual({}); // it lay over it already
    expect(holdsWhat(change(over, homes, { id: "card", x: 610 }))).toEqual({ card: "big" }); // moved in it now
  });

  it("don't take in what's put back where it lay beside them, unless they're made larger since, or it's long ago", () => {
    const start = laid(null, [frame("big", 400, -100, 400, 300, null), frame("card", 600, 0, 100, 100, null)]).map((i) =>
      i.id === "card" ? { ...i, own: { card: {} } } : i,
    );
    const there = (between: (away: LaidItem[], homes: Homes) => LaidItem[]) => {
      const homes = new Homes();
      const away = between(change(start, homes, { id: "card", x: 2000 }), homes);
      return holdsWhat(change(away, homes, { id: "card", x: 600 }));
    };
    expect(there((away) => away)).toEqual({});
    expect(there((away, homes) => change(away, homes, { id: "big", w: 500 }))).toEqual({ card: "big" });
    const often = (away: LaidItem[], homes: Homes) => {
      let now = [...away, box("other", 0, 900)];
      for (let n = 1; n <= 60; n++) now = change(now, homes, { id: "other", x: n * 10 });
      return now;
    };
    expect(there(often)).toEqual({ card: "big" });
  });

  it("give back a card in another frame, when a column that was dropped on it goes back", () => {
    const homes = new Homes();
    const start = laid(null, [
      frame("page", 0, 0, 1000, 1000, null),
      frame("card", 100, 100, 100, 100, null),
      box("words", 110, 110, 50, 20),
      frame("f", 2000, 0, 300, 400),
      box("a", 2020, 20, 100, 400),
    ]);
    const over = change(start, homes, { id: "f", x: 60, y: 60 }, { id: "a", x: 80, y: 80 });
    expect(holdsWhat(over)).toMatchObject({ card: "f", words: "card" });
    expect(plain(change(over, homes, { id: "f", x: 2000, y: 0 }, { id: "a", x: at(start, "a")[0], y: at(start, "a")[1] }))).toEqual(plain(start));
  });

  it("note what they keep though they lose as many at once", () => {
    const homes = new Homes();
    const start = laid(null, [frame("small", 0, 0, 200, 200, { ...column, align: "stretch" }), box("a", 20, 20), frame("big", 1000, 0, 900, 900, null)]);
    expect(start[0]!.own).toEqual({ a: { w: 100 } });
    expect(change(start, homes, { id: "a", x: 5000 }, { id: "big", x: -300, y: -300 })[0]!.own).toEqual({ small: {} });
  });

  it("have a restored item back in the one that kept it", () => {
    const homes = new Homes();
    const start = pages(1000, null);
    const over = change(start, homes, ...["p", "pcard", "pwords"].map((id) => ({ id, x: at(start, id)[0]! + 995 })));
    const without = laid(
      over,
      over.filter((i) => i.id !== "pwords"),
      undefined,
      homes,
    );
    expect(holdsWhat(laid(without, [...without, over.find((i) => i.id === "pwords")!], undefined, homes)).pwords).toBe("pcard");
  });
});

describe("a frame that grew for something", () => {
  const start = laid(null, [frame("f", 0, 0, 300, 400), box("a", 20, 20), box("wide", 900, 0, 500, 40), box("wider", 900, 300, 700, 40)]);
  /** Puts items in f by name, or changes some. */
  const put = (before: LaidItem[], homes: Homes, into: string[], ...changes: Parameters<typeof set>[1][]) => {
    const after = set(before, ...changes);
    homes.record(before, after);
    return laid(before, after, new Map(into.map((id) => [id, { frame: "f" }])), homes);
  };
  const width = (items: LaidItem[]) => at(items, "f")[2];
  const out = (id: string) => ({ id, x: 900, y: 900 });

  it("gets its own width back when that's taken out", () => {
    const homes = new Homes();
    const one = put(start, homes, ["wide"]);
    const both = put(one, homes, ["wider"]);
    expect([width(one), width(both)]).toEqual([540, 740]);
    expect(width(put(both, new Homes(), [], out("wider")))).toBe(740); // not known: as after a restart
    const less = put(both, homes, [], out("wider"));
    expect(width(less)).toBe(540);
    expect(width(put(less, homes, [], out("wide")))).toBe(300);
  });

  it("keeps it while that's there, whatever else goes", () => {
    const homes = new Homes();
    const wide = put(laid(null, set(start, { id: "f", layout: { ...column, align: "stretch" } })), homes, ["wide"]);
    expect(width(wide)).toBe(540);
    const without = put(wide, homes, [], out("a"));
    expect(width(without)).toBe(540);
    expect(width(put(without, homes, [], out("wide")))).toBe(300);
  });

  it("gets it back when the item gets smaller again", () => {
    const homes = new Homes();
    expect(width(put(put(start, homes, ["wide"]), homes, [], { id: "wide", w: 100 }))).toBe(300);
  });

  it("keeps the width someone gives it since", () => {
    const homes = new Homes();
    const given = put(put(start, homes, ["wide"]), homes, [], { id: "f", w: 600 });
    expect(width(put(given, homes, [], out("wide")))).toBe(600);
    const one = put(start, homes, ["wide"]);
    expect(width(put(one, homes, [], { id: "f", w: 600 }, out("wide")))).toBe(600); // both at once
  });

  it("goes back along it too, when its length is fixed", () => {
    const homes = new Homes();
    const fixed = laid(null, set(start, { id: "f", h: 130, layout: { ...column, length: "fixed" } }));
    const more = put(fixed, homes, ["wide"], { id: "wide", h: 200 });
    expect(at(more, "f")[3]).toBe(300);
    expect(at(put(more, homes, [], out("wide")), "f")[3]).toBe(130);
  });
});

describe("random pages", () => {
  /** The same pages every time. */
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const between = (a: number, b: number) => Math.round(a + random() * (b - a));
  const one = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const anyLayout = (): FrameLayout => {
    const length = one(["fit", "fixed"] as const);
    const wrap = length === "fixed" && random() < 0.4;
    return {
      direction: one(["row", "column"] as const),
      gap: one([0, 8, 24]),
      padding: one([0, 10, 24]),
      align: one(LAYOUT_ALIGNS),
      length,
      justify: one(LAYOUT_JUSTIFIES),
      wrap,
    };
  };
  it("settle at once, hold what was put in them, and undo dragging something out exactly", () => {
    for (let t = 0; t < 500; t++) {
      const items = [frame("f", 0, 0, between(200, 900), between(200, 700), anyLayout())];
      const joins = new Map<string, Join>();
      for (let n = between(1, 9); n > 0; n--) {
        const [w, h] = [between(20, 250), between(20, 200)];
        joins.set(`i${n}`, { frame: one(items.filter((i) => i.layout)).id });
        items.push(random() < 0.25 ? frame(`i${n}`, 0, 0, w, h, anyLayout()) : { ...box(`i${n}`, 0, 0, w, h), stretchy: random() < 0.7 });
      }
      const page = laid([], items, joins);
      const owner = framesOf(page);
      for (const [id, { frame: f }] of joins) expect(owner.get(id)).toBe(f);

      const dragged = one(page.filter((i) => !i.frame));
      if (!dragged) continue;
      const homes = new Homes();
      const away = set(page, { id: dragged.id, x: dragged.x + 5000 });
      homes.record(page, away);
      const without = laid(page, away, undefined, homes);
      expect(at(without, dragged.id).slice(2)).toEqual(at(items, dragged.id).slice(2)); // its own size again
      const back = set(without, { id: dragged.id, x: dragged.x });
      homes.record(without, back);
      const again = laid(without, back, undefined, homes);
      expect(again.map((i) => at(again, i.id))).toEqual(page.map((i) => at(page, i.id)));
    }
  });

  /** Items that lay like this all along. */
  const side = (items: LaidItem[]) => laid(items, items);
  /** A page as in the test above, with its items' ids after `p`, its frame at a place. */
  const anyPage = (p: string, x: number): LaidItem[] => {
    const page = frame(p, x, 0, between(300, 900), between(200, 700), random() < 0.8 ? anyLayout() : null);
    const items: LaidItem[] = [random() < 0.5 ? { ...page, clips: true } : page];
    // Larger than the frame that cuts it off, and in it all the same.
    if (items[0]!.clips && !page.layout) items.push(box(`${p}10`, x - 100, -50, page.w + 200, page.h + 100));
    const joins = new Map<string, Join>();
    for (let n = between(1, 9); n > 0; n--) {
      const [w, h] = [between(20, 250), between(20, 200)];
      const into = one(items.filter((i) => i.layout));
      if (!into) break;
      joins.set(`${p}${n}`, { frame: into.id });
      items.push(random() < 0.4 ? frame(`${p}${n}`, 0, 0, w, h, anyLayout()) : { ...box(`${p}${n}`, 0, 0, w, h), stretchy: random() < 0.7 });
    }
    return laid([], items, joins);
  };
  it("keep what's theirs when one is dragged over another, and are as they were when that's undone", () => {
    let over = 0;
    for (let t = 0; t < 1500; t++) {
      const [p, q] = [anyPage("p", 0), anyPage("q", 5000)];
      const start = side([...p, ...q, box("note", between(5000, 5600), between(-300, 900), 60, 60)]);
      const mine = start.filter((i) => i.id.startsWith("p"));
      const homes = new Homes();
      const [dx, dy] = [between(4300, 5700), between(-500, 500)];
      const dropped = set(start, ...mine.map((i) => ({ id: i.id, x: i.x + dx, y: i.y + dy })));
      homes.record(start, dropped);
      const after = laid(start, dropped, undefined, homes);
      const [was, is] = [framesOf(start), framesOf(after)];
      for (const { id } of start) if (!["p", "q", "note"].includes(id)) expect(is.get(id)).toBe(was.get(id));
      if (after.some((i) => Object.values(i.own ?? {}).some((size) => Object.keys(size).length === 0))) over++;

      const undone = set(after, ...mine.map((i) => ({ id: i.id, x: i.x, y: i.y })));
      homes.record(after, undone);
      expect(plain(laid(after, undone, undefined, homes))).toEqual(plain(start));
    }
    expect(over).toBeGreaterThan(100); // where places alone would have been wrong
  });
  it("are as they were when dragging something in is undone", () => {
    for (let t = 0; t < 1000; t++) {
      const start = side([...anyPage("p", 0), { ...box("new", 5000, 0, between(20, 1200), between(20, 900)), stretchy: random() < 0.7 }]);
      const into = one(start.filter((i) => i.frame));
      const homes = new Homes();
      const dropped = set(start, { id: "new", x: into.x + between(0, into.w), y: into.y + between(0, into.h) });
      homes.record(start, dropped);
      const after = laid(start, dropped, undefined, homes);
      const undone = set(after, { id: "new", x: 5000, y: 0 });
      homes.record(after, undone);
      expect(plain(laid(after, undone, undefined, homes))).toEqual(plain(start));
    }
  });
  it("are as they were when several drags are undone, the last first", () => {
    for (let t = 0; t < 400; t++) {
      const start = side([...anyPage("p", 0), ...anyPage("q", 1000), ...anyPage("r", 2000)]);
      const homes = new Homes();
      const states = [start];
      const moved: string[][] = [];
      for (let n = between(1, 4); n > 0; n--) {
        const now = states.at(-1)!;
        const what = one(now.filter((i) => framesOf(now).get(i.id) === undefined || random() < 0.3));
        // As the app does it: a frame's contents are moved with it.
        const shift = { dx: between(-1200, 1200), dy: between(-400, 400) };
        const by = carried(now, new Map([[what.id, shift]]));
        const after = set(now, ...[...by].map(([id, { dx, dy }]) => ({ id, x: at(now, id)[0]! + dx, y: at(now, id)[1]! + dy })));
        homes.record(now, after);
        states.push(laid(now, after, undefined, homes));
        moved.push([...by.keys()]);
      }
      while (states.length > 1) {
        const now = states.pop()!;
        const before = states.at(-1)!;
        const ids = moved.pop()!;
        // One lies where it did already, by chance: what it's in can't be told.
        if (ids.some((id) => at(now, id).join() === at(before, id).join())) break;
        const undone = set(now, ...ids.map((id) => ({ id, x: at(before, id)[0]!, y: at(before, id)[1]! })));
        homes.record(now, undone);
        const back = laid(now, undone, undefined, homes);
        expect(back.map((i) => [i.id, ...at(back, i.id)])).toEqual(before.map((i) => [i.id, ...at(before, i.id)]));
        states[states.length - 1] = back;
      }
    }
  });
});
