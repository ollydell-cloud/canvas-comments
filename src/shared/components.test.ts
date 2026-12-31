import { describe, expect, it } from "vitest";
import { canStretch, flowOrders, LAYOUT_DEFAULTS, type LaidItem, layOut } from "./autoLayout.js";
import {
  cameFrom,
  componentRefusal,
  componentsOn,
  type Edit,
  followed,
  inOrderOfUse,
  linkOf,
  needsOf,
  ownAfter,
  ownFieldsOf,
  relinked,
  trespasses,
  widthRefusal,
  withLinks,
} from "./components.js";
import { PENDING_ASSET } from "./modelLibrary.js";
import { COLOUR_FIELDS, coloursAt, NAME_FIELD, offNames, patched, recoloured, withoutName } from "./colours.js";
import { frameContents, framesOf } from "./frames.js";
import { FILL_PARTS } from "./fade.js";
import { byLayer } from "./layers.js";
import { type AddedItem, type FrameLayout, type NamedColour, type OwnField, type Shape } from "./protocol.js";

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
  fillOpacity: 1,
  fade: null,
  fadeName: null,
  fadeOpacity: 1,
  fadeAngle: 180,
  fadeFrom: 0,
  fadeTo: 100,
  stroke: null,
  strokeWidth: 0,
  radius: 0,
  text: "",
  fontSize: 16,
  fontWeight: 400,
  align: "left",
  textColor: null,
  fillName: null,
  strokeName: null,
  textColorName: null,
  ownColours: null,
  layout: null,
  ownSizes: null,
  points: null,
  curves: null,
  starts: null,
  scales: false,
  clips: false,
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

const note = (id: string, x: number, y: number, text = "Note"): AddedItem => ({
  kind: "note",
  item: { id, canvasId: "c", x, y, text, color: "yellow", z: ++made, createdBy: "Ann", createdAt: "", updatedBy: "Ann", updatedAt: "" },
});
const NOTE = 60; // smaller than they are, to fit in the cards here

/** A canvas as the server keeps it: every change is checked, made, laid out and followed, as in index.ts. */
class Board {
  readonly items = new Map<string, AddedItem>();
  readonly deleted = new Set<string>();
  /** The canvas's named colours. */
  colours: NamedColour[] = [];
  private next = 0;

  constructor(...items: (Shape | AddedItem)[]) {
    for (const i of items) this.add(i);
  }

  add(i: Shape | AddedItem): void {
    const item: AddedItem = "kind" in i ? i : { kind: "shape", item: i };
    this.items.set(item.item.id, item);
  }
  live = () => [...this.items.values()].filter((f) => !this.deleted.has(f.item.id));
  shapes = () => this.live().flatMap((f) => (f.kind === "shape" ? [f.item] : []));
  /** An item, as if it's a shape: other kinds have only some of the fields. */
  get = (id: string) => this.items.get(id)!.item as Shape;
  set(id: string, fields: object): void {
    const f = this.items.get(id)!;
    this.items.set(id, { ...f, item: { ...f.item, ...fields } } as AddedItem);
  }
  boxes(): LaidItem[] {
    const boxes = this.live().map(({ kind, item }) => {
      const s = kind === "shape" ? item : shape({ id: item.id, x: item.x, y: item.y, w: NOTE, h: NOTE, type: "line" });
      return {
        id: s.id,
        x: Math.min(s.x, s.x + s.w),
        y: Math.min(s.y, s.y + s.h),
        w: Math.abs(s.w),
        h: Math.abs(s.h),
        frame: s.type === "frame",
        layout: s.layout,
        own: s.ownSizes,
        stretchy: canStretch(s),
      };
    });
    return withLinks(boxes, this.shapes());
  }
  on = () => componentsOn(this.boxes(), new Map(this.live().map((f) => [f.item.id, f])));
  inside = (id: string) =>
    this.on()
      .contents.get(id)!
      .inside.map((f) => f.item as Shape);

  /** Adds a linked copy of a component at (x, y), and gives its id. */
  copy(of: string, x: number, y: number): string {
    const id = `copy${++this.next}`;
    this.add({ ...this.get(of), id, x, y, z: ++made, component: false, copyOf: of, parts: { [of]: { id, own: [] } } });
    this.follow();
    return id;
  }

  trespasses = (edits: readonly Edit[]) => trespasses(this.all(), edits, (id) => this.items.get(id));
  private all = () => [...this.items.values()].flatMap((f) => (f.kind === "shape" ? [f.item] : []));

  /** Changes items, unless a linked copy refuses it. */
  change(edits: readonly Edit[], added: readonly (Shape | AddedItem)[] = [], back: readonly string[] = []): boolean {
    if (this.trespasses(edits).some((t) => t.on !== "width" || widthRefusal(this.get(t.copy.copyOf!)) !== null)) return false;
    const before = this.boxes();
    for (const i of added) this.add(i);
    for (const id of back) this.deleted.delete(id);
    for (const { id, fields, gone } of edits) {
      if (gone) this.deleted.add(id);
      const was = this.get(id);
      this.set(id, fields ?? {});
      const link = linkOf(this.shapes(), id);
      if (link) {
        const part = link.copy.parts![link.of]!;
        const own = ownAfter(part.own, ownFieldsOf(this.items.get(id)!.kind, link.copy.id === id), was, this.get(id), this.items.get(link.of)?.item);
        link.copy.parts![link.of] = { id, own, ...(own.includes("w") && { w: fields?.w !== undefined ? this.get(id).w : part.w }) };
      }
    }
    this.layOut(before);
    this.settle();
    return true;
  }

  settle(): void {
    for (let n = 0; n < 12; n++) {
      const laid = this.boxes();
      if (!this.follow()) return this.recolour();
      this.layOut(laid);
    }
    throw new Error("It doesn't settle.");
  }

  /** As the server does, once all is where it ends up. */
  private recolour(): void {
    const at = coloursAt(this.colours, this.shapes(), framesOf(this.boxes()));
    for (const s of this.shapes()) this.set(s.id, recoloured(s, at(s.id)) ?? {});
  }

  private layOut(before: LaidItem[]): void {
    for (const [id, { dx, dy, size, own }] of layOut(before, this.boxes())) {
      const { x, y } = this.get(id);
      this.set(id, { x: tenth(x + dx), y: tenth(y + dy), ...size, ...(own !== undefined && { ownSizes: own }) });
    }
  }

  /** Every copy after its component; true if anything changed. */
  follow(room = Infinity): boolean {
    let changed = false;
    for (const of of inOrderOfUse(this.on().contents)) {
      const { inside } = this.on().contents.get(of)!;
      const boxes = new Map(this.boxes().map((b) => [b.id, b]));
      for (const copy of this.shapes().filter((s) => s.copyOf === of)) {
        const { changes, removed, parts } = followed(this.get(of), inside, copy, {
          find: (id) => (this.items.has(id) ? { item: this.items.get(id)!, deleted: this.deleted.has(id) } : undefined),
          newId: () => `n${++this.next}`,
          top: (made += 100),
          room: () => --room >= 0,
          boxes,
        });
        for (const { id, kind, of: from, fields } of changes) {
          if (!this.items.has(id))
            this.add({ kind, item: { ...this.get(from), id, ...(kind === "shape" && { component: false, copyOf: null, parts: null }) } } as AddedItem);
          this.set(id, fields);
          this.deleted.delete(id);
        }
        for (const id of removed) this.deleted.add(id);
        if (parts) this.set(copy.id, { parts });
        changed ||= changes.length > 0 || removed.length > 0;
      }
    }
    return changed;
  }

  /** What an item of a component looks like, from its corner, and the same of the item of a copy. `placed`: not in a copy with its own width. */
  private looks(s: Shape, corner: Shape, own: readonly OwnField[], placed: boolean) {
    const { x, y, w, h, type, rotation, strokeWidth, radius, fontSize, layout } = s;
    const words: Record<string, unknown> = Object.fromEntries(
      ["text", "fill", ...FILL_PARTS, "stroke", "textColor", "fillName", "strokeName", "textColorName", "color"].map((key) => [
        key,
        own.includes(withoutName(key) as OwnField) ? "its own" : s[key as keyof Shape],
      ]),
    );
    // The same name can be another colour where a copy is.
    for (const key of COLOUR_FIELDS) if (s[NAME_FIELD[key]] && !own.includes(withoutName(key) as OwnField)) words[key] = "its name's";
    if (!own.includes("ownColours")) words.ownColours = s.ownColours;
    const place = placed && { x: Math.round((x - corner.x) * 10), y: Math.round((y - corner.y) * 10), w, h };
    return { ...place, type, rotation, strokeWidth, radius, fontSize, layout, ...words };
  }

  /** Checks that every copy is like its component, in the same order, apart from what's its own. */
  check(): void {
    const parts = new Set<string>();
    const { contents } = this.on();
    // Every colour from a name is what the nearest frame with a value for it says, or else the canvas.
    const owner = framesOf(this.boxes());
    for (const s of this.shapes()) {
      const canvas = this.colours.find((c) => c.id === s.fillName);
      if (!canvas) continue;
      let f: string | undefined = s.id;
      while (f !== undefined && !this.get(f).ownColours?.[canvas.id]) f = owner.get(f);
      expect(s.fill).toBe(f === undefined ? canvas.value : this.get(f).ownColours![canvas.id]);
    }
    for (const copy of this.shapes().filter((s) => s.copyOf !== null && contents.has(s.copyOf))) {
      const of = this.get(copy.copyOf!);
      const originals = [of, ...this.inside(of.id)];
      const mine = originals.map((o) => this.get(copy.parts![o.id]!.id));
      expect(mine.every((s) => !this.deleted.has(s.id))).toBe(true);
      const own = originals.map((o) => copy.parts![o.id]!.own);
      const placed = !own[0]!.includes("w");
      expect(mine.map((s, i) => this.looks(s, copy, own[i]!, placed))).toEqual(originals.map((s, i) => this.looks(s, of, own[i]!, placed)));
      expect([...mine].sort(byLayer).map((s) => s.id)).toEqual(mine.map((s) => s.id));
      for (const [from, { id }] of Object.entries(copy.parts!)) {
        if (!originals.some((o) => o.id === from)) expect(this.deleted.has(id)).toBe(true);
        expect(parts.has(id)).toBe(false);
        parts.add(id);
      }
      const held = new Set(frameContents(this.boxes()).get(copy.id));
      for (const s of mine.slice(1)) expect(held.has(s.id)).toBe(true);
    }
    expect([...needsOf(contents, new Map(this.live().map((f) => [f.item.id, f]))).more.values()].every((n) => n === 0)).toBe(true);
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

  it("takes a fill and how solid it is as one thing", () => {
    const { board, copy } = cards();
    const title = partOf(board, copy, "title").id;
    board.change([{ id: title, fields: { fillOpacity: 0.5 } }]);
    expect(board.get(copy).parts!.title!.own).toEqual(["fill"]);
    board.change([{ id: "title", fields: { fill: "#ff0000", fillOpacity: 0.2, text: "New" } }]);
    expect(board.get(title)).toMatchObject({ fill: "#ffffff", fillOpacity: 0.5, text: "New" });
    board.change([{ id: title, fields: { fill: "#ff0000", fillOpacity: 0.2 } }]); // the component's again
    expect(board.get(copy).parts!.title!.own).toEqual([]);
    board.change([{ id: "title", fields: { fillOpacity: 1 } }]);
    expect(board.get(title).fillOpacity).toBe(1);
    // And what it fades to, any part of it.
    board.change([{ id: title, fields: { fadeAngle: 90 } }]);
    board.change([{ id: "title", fields: { fill: "#00ff00", fade: "#0000ff", fadeAngle: 45 } }]);
    expect(board.get(title)).toMatchObject({ fill: "#ff0000", fade: null, fadeAngle: 90 });
    board.change([{ id: title, fields: { fill: "#00ff00", fade: "#0000ff", fadeAngle: 45 } }]);
    expect(board.get(copy).parts!.title!.own).toEqual([]);
    board.change([{ id: "title", fields: { fadeFrom: 20, fadeTo: 60 } }]);
    expect(board.get(title)).toMatchObject({ fadeFrom: 20, fadeTo: 60 });
  });

  it("lets a copy move and go as a whole, and nothing in it by itself", () => {
    const { board, copy } = cards();
    const title = partOf(board, copy, "title").id;
    const on = (...edits: Edit[]) => board.trespasses(edits).map((t) => t.on);
    expect(on({ id: title, fields: { x: 0, y: 0 } })).toEqual(["part"]);
    expect(on({ id: title, fields: { z: 9e9 } })).toEqual(["part"]);
    expect(on({ id: title, fields: { fontSize: 40 } })).toEqual(["part"]);
    expect(on({ id: title, gone: true })).toEqual(["part"]);
    expect(on({ id: copy, fields: { w: 400 } })).toEqual(["width"]); // if its component lets it
    expect(on({ id: copy, fields: { h: 400, w: 400 } })).toEqual(["frame"]);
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
    // What's dropped on a copy goes with it, and a component gets it all.
    expect(new Set(board.inside("large").map((s) => s.id))).toEqual(new Set([copy, title, partOf(board, copy, "body").id, "small", "own"]));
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
    board.add(shape({ id: "a", x: 150, y: 20 }));
    board.add(shape({ id: "b", x: 150, y: 80 }));
    board.follow(1);
    expect(Object.keys(board.get(copy).parts!).sort()).toEqual(["a", "body", "card", "title"]);
    board.follow();
    board.check();
  });

  it("says which frames can't be components", () => {
    const { board, copy } = cards();
    const refusal = (id: string) => componentRefusal(board.get(id), board.boxes(), new Map(board.live().map((f) => [f.item.id, f])));
    board.change(
      [],
      [frame("ok", 2000, 0), frame("in", 10, 10, { w: 200, h: 150 }), frame("round", -20, -20, { w: 400, h: 400 }), frame("other", 400, 0, { w: 900, h: 900 })],
    );
    expect(refusal("ok")).toBeNull();
    expect(refusal("other")).toBeNull(); // a linked copy can be in one
    expect(refusal("body")).toContain("Only a frame");
    expect(refusal(copy)).toContain("Detach it");
    expect(refusal("in")).toContain("inside a component");
    expect(refusal("round")).toContain("has a component inside");
    board.change(
      [],
      Array.from({ length: 100 }, (_, i) => shape({ id: `s${i}`, x: 2010 + i, y: 10, w: 10, h: 10 })),
    );
    expect(refusal("ok")).toContain("at most 100");
  });

  it("links a copied canvas's copies to its own component", () => {
    const { board, copy } = cards();
    const ids = new Map(board.shapes().map((s) => [s.id, `new-${s.id}`]));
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

describe("components with more in them", () => {
  const items = (board: Board) => new Map(board.live().map((f) => [f.item.id, f]));

  it("copy every kind of item, each with words and colours of its own", () => {
    const board = new Board(...card(), note("sticky", 200, 20, "Hello"));
    const copy = board.copy("card", 500, 100);
    const mine = board.get(copy).parts!.sticky!.id;
    expect(board.items.get(mine)).toMatchObject({ kind: "note", item: { x: 700, y: 120, text: "Hello", color: "yellow" } });
    board.change([{ id: mine, fields: { text: "Mine" } }]);
    board.change([{ id: "sticky", fields: { text: "Changed", color: "blue" } }]);
    expect(board.get(mine)).toMatchObject({ text: "Mine", color: "blue" });
    expect(board.change([{ id: mine, fields: { x: 0, y: 0 } }])).toBe(false);
    board.check();
  });

  it("don't copy a 3D model until it's made", () => {
    const model = { id: "m", canvasId: "c", x: 50, y: 50, w: 60, h: 60, z: 1, assetId: PENDING_ASSET, createdAt: "" };
    const board = new Board(...card(), { kind: "model", item: model } as unknown as AddedItem);
    expect(board.on().contents.get("card")).toMatchObject({ others: 1 });
    expect(board.inside("card").map((s) => s.id)).not.toContain("m");
    board.set("m", { assetId: "seashell" });
    expect(board.inside("card").map((s) => s.id)).toContain("m");
  });

  it("have linked copies of other components in them, which follow all the way", () => {
    const board = new Board(
      ...card(),
      frame("button", -900, 0, { w: 80, h: 30, component: true }),
      shape({ id: "label", x: -890, y: 5, w: 60, h: 20, text: "Go" }),
    );
    const inCard = board.copy("button", 200, 150);
    const copy = board.copy("card", 500, 100);
    const shown = () => board.get(board.get(copy).parts![board.get(inCard).parts!.label!.id]!.id);
    expect(shown()).toMatchObject({ text: "Go", x: 500 + 200 + 10, y: 100 + 150 + 5 });
    board.change([{ id: "label", fields: { text: "Buy" } }]);
    expect(shown().text).toBe("Buy");
    // The card's button says something else, and so do the card's copies.
    board.change([{ id: board.get(inCard).parts!.label!.id, fields: { text: "Order" } }]);
    board.change([{ id: "label", fields: { text: "Later", fill: "#00ff00" } }]);
    expect(shown()).toMatchObject({ text: "Order", fill: "#00ff00" });
    board.check();
    expect(inOrderOfUse(board.on().contents)).toEqual(["button", "card"]);
  });

  it("say beforehand what copies would need, through the copies in them", () => {
    const board = new Board(...card(), frame("button", -900, 0, { w: 80, h: 30, component: true }), shape({ id: "label", x: -890, y: 5, w: 60, h: 20 }));
    board.copy("button", 200, 150);
    board.copy("card", 500, 100);
    board.copy("card", 900, 100);
    board.add(note("sticky", -895, 0)); // in the button, not followed yet
    board.items.set("sticky", { ...board.items.get("sticky")!, item: { ...board.items.get("sticky")!.item, x: -890, y: -15 } } as AddedItem);
    board.set("button", { h: 70, w: 90 });
    const { more, sizes } = needsOf(board.on().contents, items(board));
    expect(more.get("note")).toBe(3); // in the card's button, and in both of the card's copies
    expect([sizes.get("button"), sizes.get("card")]).toEqual([3, 6]);
    board.settle();
    board.check();
  });

  it("are never in themselves, by a detour or not", () => {
    const board = new Board(...card(), frame("button", -900, 0, { component: true }));
    const own = board.copy("card", 190, 130); // smaller than the card would be, so it can lie in it
    board.set(own, { w: 100, h: 60 });
    expect(board.on().loops).toBe(true);
    expect(board.inside("card").map((s) => s.id)).toEqual(["title", "body"]);
    const round = new Board(...card(), frame("button", -900, 0, { component: true }));
    const both = [round.copy("button", 10, 10), round.copy("card", -890, 10)];
    for (const id of both) round.set(id, { w: 100, h: 60 }); // a frame only lies in a larger one
    expect(round.on().loops).toBe(true);
    expect(round.follow()).toBe(true);
    expect(round.live().length).toBeLessThan(12); // it ends
  });

  it("can be wider or narrower in a copy, laid out as they would be", () => {
    const layout: FrameLayout = { ...LAYOUT_DEFAULTS, direction: "column", align: "stretch", padding: 20, gap: 10 };
    const board = new Board(...card());
    board.change([{ id: "card", fields: { layout } }]);
    const copy = board.copy("card", 1000, 0);
    expect(board.change([{ id: copy, fields: { w: 500 } }])).toBe(true);
    expect(board.get(copy)).toMatchObject({ w: 500, h: board.get("card").h });
    expect(partOf(board, copy, "title")).toMatchObject({ x: 1020, w: 460 });
    expect(board.get("title").w).toBe(260);
    // It still follows, at its own width.
    board.change([{ id: "title", fields: { h: 90 } }]);
    expect(partOf(board, copy, "body")).toMatchObject({ y: 120, w: 460 });
    expect(board.get(copy).parts!.card).toMatchObject({ own: ["w"], w: 500 });
    board.change([{ id: copy, fields: { w: board.get("card").w } }]);
    expect(board.get(copy).parts!.card).toEqual({ id: copy, own: [] });
    board.check();
    // Not where a width means nothing.
    board.change([{ id: "card", fields: { layout: { ...layout, direction: "row", align: "start" } } }]);
    expect(board.change([{ id: copy, fields: { w: 500 } }])).toBe(false);
    board.change([{ id: "card", fields: { layout: null } }]);
    expect(board.change([{ id: copy, fields: { w: 500 } }])).toBe(false);
  });
});

describe("a colour of a copy's own", () => {
  it("is its own from a name, though it looks the same, and isn't from the component's name, though it doesn't yet", () => {
    const plain = { fill: "#ff0000", fillName: null };
    const named = { fill: "#ff0000", fillName: "brand" };
    expect(ownAfter([], ["fill"], plain, named, plain)).toEqual(["fill"]);
    expect(ownAfter(["fill"], ["fill"], plain, named, { fill: "#0000ff", fillName: "brand" })).toEqual([]);
  });
});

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
    const plain = () => pick(["#ff0000", "#00ff00", "#0000ff"]);
    /** A fill, from a name or not: one that may have been deleted, or be another colour by the time it's put back. */
    const colour = (): Partial<Shape> => {
      const named = random() < 0.5 ? pick(names) : undefined;
      const solid = random() < 0.4 ? { fillOpacity: pick([0.2, 0.5, 1]) } : {};
      if (random() < 0.3) {
        const faded = random() < 0.5 ? pick(names) : null;
        const to = { fade: faded ? (board.colours.find((c) => c.id === faded)?.value ?? plain()) : plain(), fadeName: faded };
        return pick([
          { ...to, fadeAngle: pick([0, 90]), fadeOpacity: pick([0, 1]) },
          { fade: null, fadeName: null },
          { fadeAngle: pick([0, 45]) },
          { ...solid, fill: plain(), ...to },
        ]);
      }
      if (random() < 0.2) return { fillOpacity: pick([0.2, 0.5, 1]) }; // only that
      return named
        ? { ...solid, fill: board.colours.find((c) => c.id === named)?.value ?? plain(), fillName: named }
        : { ...solid, fill: random() < 0.2 ? null : plain() };
    };
    const names = ["brand", "ink"];
    const board = new Board(...card(), note("sticky", 200, 120));
    // A button, and a copy of it in the card.
    board.add(frame("button", -900, -900, { w: 80, h: 30, component: true }));
    board.add(shape({ id: "label", x: -895, y: -895, w: 60, h: 20, text: "Go" }));
    board.copy("button", 200, 20);
    // Copies in a row with a layout of its own round them, and one outside.
    board.add(frame("page", 400, 400, { w: 900, h: 500, layout: layouts[2]! }));
    for (const x of [450, 800]) board.copy("card", x, 420);
    board.copy("card", -900, 33.3);
    board.change([]);
    board.check();
    board.colours = names.map((id) => ({ id, name: id, value: plain() }));
    const laysOut = seed % 2 === 1;
    const looks = () =>
      JSON.stringify(
        board
          .live()
          .map(({ item }) => {
            const { id, x, y, w, h, text, fill, fillOpacity, fillName, fade, fadeName, fadeOpacity, fadeAngle, color } = item as unknown as Record<
              string,
              unknown
            >;
            return [id, x, y, w, h, text, fill, fillOpacity, fillName, fade, fadeName, fadeOpacity, fadeAngle, color];
          })
          .sort(),
      );
    const start = looks();
    const undo: (() => boolean)[] = [];

    for (let n = 0; n < 60; n++) {
      const all = board.inside("card").map((s) => s.id);
      // What a linked copy in it brought is moved with that, not by itself.
      const inside = all.filter((id) => (linkOf(board.shapes(), id)?.copy.id ?? id) === id);
      const copies = board.shapes().filter((s) => s.copyOf !== null);
      const set = (id: string, given: Partial<Shape>) => {
        // A note has only its words, and its place.
        const { x, y, z, text } = given;
        const isNote = board.items.get(id)!.kind === "note";
        const fields = (
          isNote ? Object.fromEntries(Object.entries({ x, y, z, text }).filter(([, v]) => v !== undefined)) : offNames(board.get(id), given)
        ) as Partial<Shape>;
        const now = board.get(id);
        const was = Object.fromEntries(Object.keys(fields).map((key) => [key, now[key as keyof Shape]]));
        const link = linkOf(board.shapes(), id);
        const own = link && { ...link.copy.parts![link.of]! };
        if (!board.change([{ id, fields }])) return;
        undo.push(() => {
          const done = board.change([{ id, fields: was }]);
          // As component.own does: it had none of its own before, so it follows again.
          if (link && own && !board.deleted.has(link.copy.id)) {
            board.get(link.copy.id).parts![link.of] = own;
            board.settle();
          }
          return done;
        });
      };
      const item = pick(inside.length ? inside : ["card"]);
      const only = board.items.get(item)!.kind === "note" || board.get(item).copyOf != null;
      const kind = random();
      if (kind < 0.2) set(item, { x: some(250), y: some(180) });
      else if (kind < 0.24) set(pick(["label", "button"]), { ...colour(), text: `Go ${n}` });
      else if (kind < 0.27) set("label", { x: -895 + some(10), h: 15 + some(10) });
      else if (kind < 0.3 && laysOut) set(pick(copies).id, { w: 200 + some(300) });
      else if (kind < 0.33) {
        // A named colour is another one, or is deleted.
        const was = board.colours;
        const [first, ...others] = random() < 0.5 ? was : [...was].reverse();
        board.colours = first && random() < 0.7 ? [...others, { ...first, value: plain() }] : others;
        board.settle();
        undo.push(() => {
          board.colours = was;
          board.settle();
          return true;
        });
      } else if (kind < 0.345) {
        // A frame gets a colour of its own for a name, or gives it up.
        const id = pick(["card", "button", "page", ...copies.map((c) => c.id)]);
        const now = board.get(id).ownColours;
        const name = pick(names);
        set(id, { ownColours: patched(now, { [name]: now?.[name] ? null : plain() }) });
      } else if (kind < 0.36 && only) set(item, { text: `Said ${n}` });
      else if (kind < 0.35) set(item, item === "card" ? { w: 300 + some(60) } : { w: 20 + some(200), h: 20 + some(60) });
      else if (kind < 0.4) set("card", { w: 250 + some(200), h: 200 + some(200) });
      else if (kind < 0.5) set(item, { ...colour(), text: `Words ${n}` });
      else if (kind < 0.65) {
        const copy = pick(copies);
        set(pick(Object.values(copy.parts!).filter((p) => !board.deleted.has(p.id))).id, random() < 0.5 ? { text: `Own ${n}` } : colour());
      } else if (kind < 0.75) {
        const id = `new${n}`;
        const added =
          random() < 0.2
            ? frame(id, some(100), some(100), { w: 150, h: 90, clips: random() < 0.5 })
            : shape({ id, x: some(250), y: some(180), w: random() < 0.3 ? 180 : 60 });
        board.change([], [added]);
        undo.push(() => board.change([{ id, gone: true }]));
      } else if (kind < 0.85 && inside.length > 0) {
        // A linked copy goes as a whole.
        const ids = [item, ...all.filter((id) => linkOf(board.shapes(), id)?.copy.id === item && id !== item)];
        board.change(ids.map((id) => ({ id, gone: true })));
        undo.push(() => board.change([], [], ids));
      } else if (kind < 0.9) set(item, { x: 2000 + some(100) });
      else if (kind < 0.95) set(item, { z: some(100) });
      else if (laysOut) set("card", { layout: pick(layouts) });
      else {
        // The component and what's in it, moved together.
        const [dx, dy] = [some(40), some(40)];
        const move = (by: number) =>
          board.change(["card", ...all].map((id) => ({ id, fields: { x: tenth(board.get(id).x + dx * by), y: tenth(board.get(id).y + dy * by) } })));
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
