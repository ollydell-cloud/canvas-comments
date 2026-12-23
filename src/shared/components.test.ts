import { describe, expect, it } from "vitest";
import { canStretch, flowOrders, LAYOUT_DEFAULTS, type LaidItem, layOut } from "./autoLayout.js";
import { cameFrom, componentRefusal, type Edit, followed, insideOf, linkOf, ownAfter, relinked, trespasses, withLinks } from "./components.js";
import { frameContents, framesOf } from "./frames.js";
import { byLayer } from "./layers.js";
import { type FrameLayout, OWN_FIELDS, type OwnField, type Shape } from "./protocol.js";

let made = 0;
const tenth = (v: number) => Math.round(v * 10) / 10;
const shape = (fields: Partial<Shape> & { id: string }): Shape => ({
  canvasId: "c",
  type: "rect",
  x: 0,
  y: 0,
  w: 100,
  h: 40,
  rotation: 0,
  fill: "#ffffff",
  stroke: null,
  strokeWidth: 0,
  radius: 0,
  text: "",
  fontSize: 16,
  fontWeight: 400,
  align: "left",
  textColor: null,
  layout: null,
  ownSizes: null,
  points: null,
  curves: null,
  closed: false,
  component: false,
  copyOf: null,
  parts: null,
  z: ++made,
  createdBy: "Ann",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedBy: "Ann",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...fields,
});
const frame = (id: string, x: number, y: number, fields: Partial<Shape> = {}) => shape({ id, type: "frame", x, y, w: 300, h: 200, ...fields });

/** A canvas as the server keeps it: every change is checked, made, laid out and followed, as in index.ts. */
class Board {
  readonly shapes = new Map<string, Shape>();
  readonly deleted = new Set<string>();
  private next = 0;

  constructor(...shapes: Shape[]) {
    for (const s of shapes) this.shapes.set(s.id, s);
  }

  live = () => [...this.shapes.values()].filter((s) => !this.deleted.has(s.id));
  get = (id: string) => this.shapes.get(id)!;
  boxes(): LaidItem[] {
    const boxes = this.live().map((s) => ({
      id: s.id,
      x: Math.min(s.x, s.x + s.w),
      y: Math.min(s.y, s.y + s.h),
      w: Math.abs(s.w),
      h: Math.abs(s.h),
      frame: s.type === "frame",
      layout: s.layout,
      own: s.ownSizes,
      stretchy: canStretch(s),
    }));
    return withLinks(boxes, this.live());
  }
  inside = (id: string) => insideOf(this.get(id), this.boxes(), new Map(this.live().map((s) => [s.id, s]))).shapes;

  /** Adds a linked copy of a component at (x, y), and gives its id. */
  copy(of: string, x: number, y: number): string {
    const id = `copy${++this.next}`;
    this.shapes.set(id, { ...this.get(of), id, x, y, z: ++made, component: false, copyOf: of, parts: { [of]: { id, own: [] } } });
    this.follow();
    return id;
  }

  /** Changes shapes, unless a linked copy refuses it. */
  change(edits: readonly Edit[], added: readonly Shape[] = [], back: readonly string[] = []): boolean {
    if (trespasses([...this.shapes.values()], edits).length > 0) return false;
    const before = this.boxes();
    for (const s of added) this.shapes.set(s.id, s);
    for (const id of back) this.deleted.delete(id);
    for (const { id, fields, gone } of edits) {
      if (gone) this.deleted.add(id);
      const was = this.get(id);
      const now = { ...was, ...fields } as Shape;
      this.shapes.set(id, now);
      const link = linkOf(this.live(), id);
      if (link) link.copy.parts![link.of]!.own = ownAfter(link.copy.parts![link.of]!.own, was, now, this.shapes.get(link.of));
    }
    this.layOut(before);
    for (let n = 0; n < 4; n++) {
      const laid = this.boxes();
      if (!this.follow()) break;
      this.layOut(laid);
    }
    return true;
  }

  private layOut(before: LaidItem[]): void {
    for (const [id, { dx, dy, size, own }] of layOut(before, this.boxes())) {
      const s = this.get(id);
      const place = { x: Math.round((s.x + dx) * 10) / 10, y: Math.round((s.y + dy) * 10) / 10 };
      this.shapes.set(id, { ...s, ...place, ...size, ...(own !== undefined && { ownSizes: own }) });
    }
  }

  /** Every copy after its component; true if anything changed. */
  follow(room = Infinity): boolean {
    let changed = false;
    for (const copy of this.live().filter((s) => s.copyOf !== null)) {
      const of = this.get(copy.copyOf!);
      if (this.deleted.has(of.id) || !of.component) continue;
      const { changes, removed, parts } = followed(of, this.inside(of.id), copy, {
        find: (id) => (this.shapes.has(id) ? { shape: this.get(id), deleted: this.deleted.has(id) } : undefined),
        newId: () => `n${++this.next}`,
        top: (made += 100),
        room,
      });
      for (const { id, of: from, fields } of changes) {
        const base = this.shapes.get(id) ?? { ...this.get(from), id, component: false, copyOf: null, parts: null };
        this.shapes.set(id, { ...base, ...fields });
        this.deleted.delete(id);
      }
      for (const id of removed) this.deleted.add(id);
      if (parts) this.shapes.set(copy.id, { ...this.get(copy.id), parts });
      changed ||= changes.length > 0 || removed.length > 0;
    }
    return changed;
  }

  /** What an item of a component looks like, from its corner, and the same of the item of a copy. */
  private looks(s: Shape, corner: Shape, own: readonly OwnField[]) {
    const { x, y, w, h, type, rotation, strokeWidth, radius, fontSize, layout } = s;
    const words = Object.fromEntries(OWN_FIELDS.map((key) => [key, own.includes(key) ? "its own" : s[key]]));
    return { x: Math.round((x - corner.x) * 10), y: Math.round((y - corner.y) * 10), w, h, type, rotation, strokeWidth, radius, fontSize, layout, ...words };
  }

  /** Checks that every copy is like its component, in the same order, apart from what's its own. */
  check(): void {
    const parts = new Set<string>();
    for (const copy of this.live().filter((s) => s.copyOf !== null && !this.deleted.has(s.copyOf))) {
      const of = this.get(copy.copyOf!);
      const originals = [of, ...this.inside(of.id)];
      const mine = originals.map((o) => this.get(copy.parts![o.id]!.id));
      expect(mine.every((s) => !this.deleted.has(s.id))).toBe(true);
      const own = originals.map((o) => copy.parts![o.id]!.own);
      expect(mine.map((s, i) => this.looks(s, copy, own[i]!))).toEqual(originals.map((s, i) => this.looks(s, of, own[i]!)));
      expect([...mine].sort(byLayer).map((s) => s.id)).toEqual(mine.map((s) => s.id));
      for (const [from, { id }] of Object.entries(copy.parts!)) {
        if (!originals.some((o) => o.id === from)) expect(this.deleted.has(id)).toBe(true);
        expect(parts.has(id)).toBe(false);
        parts.add(id);
      }
      expect(new Set(frameContents(this.boxes()).get(copy.id))).toEqual(new Set(mine.slice(1).map((s) => s.id)));
    }
    expect(this.follow()).toBe(false); // it stays so
  }
}

const card = () => [frame("card", 0, 0, { component: true }), shape({ id: "title", x: 20, y: 20, text: "Title" }), shape({ id: "body", x: 20, y: 80 })];
const cards = () => {
  const board = new Board(...card());
  return { board, copy: board.copy("card", 500, 100) };
};
const partOf = (board: Board, copy: string, of: string) => board.get(board.get(copy).parts![of]!.id);

describe("components", () => {
  it("gives a linked copy the component's frame and what lies in it", () => {
    const { board, copy } = cards();
    expect(board.live()).toHaveLength(6);
    expect(partOf(board, copy, "title")).toMatchObject({ x: 520, y: 120, w: 100, text: "Title", copyOf: null, component: false });
    board.check();
  });

  it("follows what's changed, added, taken out and layered in the component", () => {
    const { board, copy } = cards();
    const title = partOf(board, copy, "title").id;
    board.change([
      { id: "title", fields: { x: 30.5, w: 120, text: "New" } },
      { id: "card", fields: { h: 260 } },
    ]);
    expect(board.get(title)).toMatchObject({ x: 530.5, w: 120, text: "New" });
    expect(board.get(copy).h).toBe(260);
    board.change([], [shape({ id: "tag", x: 200, y: 20 })]);
    expect(partOf(board, copy, "tag")).toMatchObject({ x: 700, y: 120 });
    board.change([{ id: "title", fields: { z: board.get("tag").z + 1 } }]);
    board.check();
    board.change([{ id: "title", fields: { x: 900 } }]); // dragged out
    expect(board.deleted.has(title)).toBe(true);
    board.change([{ id: "title", fields: { x: 30.5 } }]); // and back: the same item, with its comments
    expect(partOf(board, copy, "title").id).toBe(title);
    expect(board.deleted.has(title)).toBe(false);
    board.check();
  });

  it("keeps words and colours of a copy's own, until they're the component's again", () => {
    const { board, copy } = cards();
    const title = partOf(board, copy, "title").id;
    board.change([{ id: title, fields: { text: "Mine" } }]);
    board.change([{ id: "title", fields: { text: "Theirs", fill: "#ff0000" } }]);
    expect(board.get(title)).toMatchObject({ text: "Mine", fill: "#ff0000" });
    expect(board.get(copy).parts!.title!.own).toEqual(["text"]);
    board.change([{ id: title, fields: { text: "Theirs" } }]);
    expect(board.get(copy).parts!.title!.own).toEqual([]);
    board.change([{ id: "title", fields: { text: "Later" } }]);
    expect(board.get(title).text).toBe("Later");
  });

  it("lets a copy move and go as a whole, and nothing in it by itself", () => {
    const { board, copy } = cards();
    const title = partOf(board, copy, "title").id;
    const on = (...edits: Edit[]) => trespasses(board.live(), edits).map((t) => t.on);
    expect(on({ id: title, fields: { x: 0, y: 0 } })).toEqual(["part"]);
    expect(on({ id: title, fields: { z: 9e9 } })).toEqual(["part"]);
    expect(on({ id: title, fields: { fontSize: 40 } })).toEqual(["part"]);
    expect(on({ id: title, gone: true })).toEqual(["part"]);
    expect(on({ id: copy, fields: { w: 400 } })).toEqual(["frame"]);
    expect(on({ id: copy, fields: { layout: { ...LAYOUT_DEFAULTS, direction: "row" } } })).toEqual(["frame"]);
    expect(on({ id: title, fields: { text: "Mine", fill: null, stroke: "#000000", textColor: "#123456" } })).toEqual([]);
    expect(on({ id: title, fields: { x: 520, y: 120, shapeType: "rect", w: 100 } })).toEqual([]); // as it is
    expect(on({ id: copy, fields: { x: 0, y: 0, text: "Name" } })).toEqual([]);
    expect(on({ id: copy, fields: { x: 510, y: 100 } }, { id: title, fields: { x: 530, y: 120 } })).toEqual([]);
    expect(on({ id: copy, gone: true }, { id: title, gone: true })).toEqual([]);
    expect(on({ id: "title", gone: true })).toEqual([]); // the component's own
  });

  it("lists what's in a copy in its component's order, though its layout does nothing", () => {
    const board = new Board(...card());
    board.change([{ id: "card", fields: { layout: { ...LAYOUT_DEFAULTS, direction: "column" } } }]);
    const copy = board.copy("card", 500, 100);
    const order = (id: string) => flowOrders(board.boxes()).get(id);
    expect(order("card")).toEqual(["title", "body"]);
    expect(order(copy)).toEqual(["title", "body"].map((id) => partOf(board, copy, id).id));
    expect(board.boxes().find((b) => b.id === copy)!.layout).toBeNull();
  });

  it("isn't confused by what a copy, or its component, is moved over", () => {
    const { board, copy } = cards();
    // A small frame over a copy's title doesn't get it, and neither does the component, moved there.
    board.change([], [frame("small", 510, 110, { w: 200, h: 90 })]);
    const title = partOf(board, copy, "title").id;
    expect(framesOf(board.boxes()).get(title)).toBe(copy);
    board.change([], [frame("large", 400, 0, { w: 900, h: 900, component: true }), shape({ id: "own", x: 1100, y: 600 })]);
    expect(insideOf(board.get("large"), board.boxes(), board.shapes)).toMatchObject({ shapes: [{ id: "own" }], others: 1 });
  });

  it("leaves a copy as it is when its component has gone, and follows again when it's back", () => {
    const { board, copy } = cards();
    const title = partOf(board, copy, "title").id;
    board.change([{ id: "card", gone: true }]);
    board.change([{ id: "title", fields: { text: "Later" } }]);
    expect(board.get(title).text).toBe("Title");
    board.change([], [], ["card"]);
    expect(board.get(title).text).toBe("Later");
    board.check();
  });

  it("adds only what there's room for, and the rest once there is", () => {
    const { board, copy } = cards();
    board.shapes.set("a", shape({ id: "a", x: 150, y: 20 }));
    board.shapes.set("b", shape({ id: "b", x: 150, y: 80 }));
    board.follow(1);
    expect(Object.keys(board.get(copy).parts!).sort()).toEqual(["a", "body", "card", "title"]);
    board.follow();
    board.check();
  });

  it("says which frames can't be components", () => {
    const { board, copy } = cards();
    const refusal = (id: string, inside = 3) => componentRefusal(board.get(id), inside, board.boxes(), new Map(board.live().map((s) => [s.id, s])));
    board.change([], [frame("ok", 2000, 0), frame("in", 10, 10, { w: 200, h: 150 }), frame("round", 400, 0, { w: 900, h: 900 })]);
    expect(refusal("ok")).toBeNull();
    expect(refusal("ok", 100)).toContain("at most 100");
    expect(refusal("body")).toContain("Only a frame");
    expect(refusal(copy)).toContain("Detach it");
    expect(refusal("in")).toContain("inside a component");
    expect(refusal("round")).toContain("inside.");
  });

  it("links a copied canvas's copies to its own component", () => {
    const { board, copy } = cards();
    const ids = new Map(board.live().map((s) => [s.id, `new-${s.id}`]));
    const there = relinked(board.get(copy), ids);
    expect(there.copyOf).toBe("new-card");
    expect(there.parts).toEqual(Object.fromEntries(Object.entries(board.get(copy).parts!).map(([of, p]) => [`new-${of}`, { id: `new-${p.id}`, own: [] }])));
    ids.delete("card"); // deleted, so not copied
    expect(relinked(board.get(copy), ids)).toMatchObject({ copyOf: null, parts: null });
  });

  it("knows what a detached copy came from", () => {
    const { board, copy } = cards();
    expect(cameFrom({ ...board.get(copy), copyOf: null })).toBe("card");
    expect(cameFrom(board.get("card"))).toBeNull();
  });
});

/** The same numbers every time, from a seed. */
const numbers = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe("components, changed at random", () => {
  const layouts: (FrameLayout | null)[] = [
    null,
    { ...LAYOUT_DEFAULTS, direction: "column", align: "start" },
    { ...LAYOUT_DEFAULTS, direction: "row", align: "stretch" },
    { ...LAYOUT_DEFAULTS, direction: "column", align: "center", length: "fixed", justify: "between" },
  ];

  it.each(Array.from({ length: 40 }, (_, i) => i))("every copy stays like its component, and undoing it all takes it back (%i)", (seed) => {
    const random = numbers(seed + 1);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const some = (to: number) => Math.round(random() * to * 10) / 10;
    const colour = () => pick(["#ff0000", "#00ff00", "#0000ff", null]);
    const board = new Board(...card());
    // Copies in a row with a layout of its own round them, and one outside.
    board.shapes.set("page", frame("page", 400, 400, { w: 900, h: 500, layout: layouts[2]! }));
    for (const x of [450, 800]) board.copy("card", x, 420);
    board.copy("card", -900, 33.3);
    board.change([]);
    board.check();
    const laysOut = seed % 2 === 1;
    const looks = () =>
      JSON.stringify(
        board
          .live()
          .map((s) => [s.id, s.x, s.y, s.w, s.h, s.text, s.fill])
          .sort(),
      );
    const start = looks();
    const undo: (() => boolean)[] = [];

    for (let n = 0; n < 60; n++) {
      const inside = board.inside("card").map((s) => s.id);
      const copies = board.live().filter((s) => s.copyOf !== null);
      const set = (id: string, fields: Partial<Shape>) => {
        const now = board.get(id);
        const was = Object.fromEntries(Object.keys(fields).map((key) => [key, now[key as keyof Shape]]));
        const link = linkOf(board.live(), id);
        const own = link && [...link.copy.parts![link.of]!.own];
        if (!board.change([{ id, fields }])) return;
        undo.push(() => {
          const done = board.change([{ id, fields: was }]);
          // As component.own does: it had none of its own before, so it follows again.
          if (link && own) {
            board.get(link.copy.id).parts![link.of]!.own = own;
            board.follow();
          }
          return done;
        });
      };
      const item = pick(inside.length ? inside : ["card"]);
      const kind = random();
      if (kind < 0.2) set(item, { x: some(250), y: some(180) });
      else if (kind < 0.3) set(item, item === "card" ? { w: 300 + some(60) } : { w: 20 + some(200), h: 20 + some(60) });
      else if (kind < 0.4) set("card", { w: 250 + some(200), h: 200 + some(200) });
      else if (kind < 0.5) set(item, { fill: colour(), text: `Words ${n}` });
      else if (kind < 0.65) {
        const copy = pick(copies);
        set(pick(Object.values(copy.parts!).filter((p) => !board.deleted.has(p.id))).id, random() < 0.5 ? { text: `Own ${n}` } : { fill: colour() });
      } else if (kind < 0.75) {
        const id = `new${n}`;
        const added = random() < 0.2 ? frame(id, some(100), some(100), { w: 150, h: 90 }) : shape({ id, x: some(250), y: some(180), w: 60 });
        board.change([], [added]);
        undo.push(() => board.change([{ id, gone: true }]));
      } else if (kind < 0.85 && inside.length > 0) {
        board.change([{ id: item, gone: true }]);
        undo.push(() => board.change([], [], [item]));
      } else if (kind < 0.9) set(item, { x: 2000 + some(100) });
      else if (kind < 0.95) set(item, { z: some(100) });
      else if (laysOut) set("card", { layout: pick(layouts) });
      else {
        // The component and what's in it, moved together.
        const [dx, dy] = [some(40), some(40)];
        const move = (by: number) =>
          board.change(["card", ...inside].map((id) => ({ id, fields: { x: tenth(board.get(id).x + dx * by), y: tenth(board.get(id).y + dy * by) } })));
        move(1);
        undo.push(() => move(-1));
      }
      board.check();
      if (random() < 0.1) {
        undo.pop()?.();
        board.check();
      }
    }
    for (const step of undo.reverse()) {
      step();
      board.check();
    }
    if (!laysOut) expect(looks()).toBe(start);
  });
});
