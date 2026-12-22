import { describe, expect, it } from "vitest";
import { flowOrders, type Join, type LaidItem, layOut, shiftToIndex } from "./autoLayout.js";
import type { FrameLayout } from "./protocol.js";

const column: FrameLayout = { direction: "column", gap: 10, padding: 20, align: "start" };
const row: FrameLayout = { ...column, direction: "row" };
const box = (id: string, x: number, y: number, w = 100, h = 50): LaidItem => ({ id, x, y, w, h, frame: false });
const frame = (id: string, x: number, y: number, w: number, h: number, layout: FrameLayout | null = column): LaidItem => ({
  id,
  x,
  y,
  w,
  h,
  frame: true,
  layout,
});

/** The items after the layouts have had their say. */
function laid(before: LaidItem[] | null, after: LaidItem[], joins?: Map<string, Join>): LaidItem[] {
  const by = layOut(before, after, joins);
  const done = after.map((i) => {
    const c = by.get(i.id);
    return c ? { ...i, x: i.x + c.dx, y: i.y + c.dy, ...c.size } : i;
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
