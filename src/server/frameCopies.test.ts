import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type AddedItem, LIMITS, type Shape } from "../shared/protocol.js";
import { byLayer as layers } from "../shared/layers.js";
import { type Person, TestServer } from "./testkit.js";

/** copy_frame (frameCopies.ts), as an assistant calls it, on the whole server. */

let server: TestServer;
let token: string;
/** For the many random frames: each account has a limit. */
let random: string;
let other: string;
beforeAll(async () => {
  server = await TestServer.start();
  const tokens = await server.tokens({ Ada: "edit", Cleo: "edit", Dan: "edit" });
  [token, random, other] = [tokens.Ada!, tokens.Cleo!, tokens.Dan!];
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

interface Copied {
  copies: { id: string; name: string; x: number; y: number; w: number; h: number; itemsInside: number; items: { id: string; of: string }[] }[];
}
type Item = AddedItem["item"] & Partial<Shape>;

/** Everything on a canvas, as someone opening it is told. */
async function itemsOn(canvasId: string): Promise<Map<string, Item>> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const seen = await visitor.sees("snapshot");
  visitor.leave();
  const lists = [seen.shapes, seen.notes, seen.checklists, seen.diagrams, seen.videos, seen.images, seen.widgets, seen.models, seen.strokes];
  return new Map(lists.flat().map((item) => [item.id, item as Item]));
}

/** How an item looks and where it is in its frame, without who made it and its layer. */
function look(item: Item, corner: Item, but: string[] = []) {
  const out = ["id", "canvasId", "x", "y", "z", "createdBy", "createdAt", "updatedBy", "updatedAt", "ownSizes", "parts", "copyOf", "component", ...but];
  const rest = Object.fromEntries(Object.entries(item).filter(([key]) => !out.includes(key)));
  return { ...rest, dx: Math.round((item.x - corner.x) * 10) / 10, dy: Math.round((item.y - corner.y) * 10) / 10 };
}

const shape = (shapeType: string, more: object = {}, style: object = {}) => ({ kind: "shape", ...more, style: { shapeType, ...style } });

/** A page: a row of a name and a button, a heading, and two cards beside each other. Every item by its ref. */
async function start() {
  const canvasId = await server.canvas("Olga");
  const bo = await server.person("Bo", canvasId);
  const ada = await server.assistant(token);
  const refs = ["page", "top", "name", "button", "title", "cards", "one", "two"] as const;
  const row = { direction: "row", gap: 10, padding: 0 };
  const made = (await ada.call("add_items", {
    canvasId,
    items: [
      { ...shape("frame", { x: 100, y: 50, w: 400, text: "Page" }, { fill: "#ffffff" }), ref: "page", layout: { direction: "column", gap: 20, padding: 20 } },
      { ...shape("frame", { frame: "page", text: "Top" }), ref: "top", layout: { ...row, align: "center" } },
      shape("text", { frame: "top", w: 120, h: 30, text: "Bakery" }),
      shape("rect", { frame: "top", w: 80, h: 60, text: "Order" }, { fill: "#1d4ed8" }),
      shape("text", { frame: "page", w: 360, h: 40, text: "Fresh bread" }, { fontSize: 24 }),
      { ...shape("frame", { frame: "page", text: "Cards" }), ref: "cards", layout: row },
      shape("rect", { frame: "cards", w: 100, h: 80, text: "Rye" }),
      shape("rect", { frame: "cards", w: 100, h: 80, text: "Buns" }),
    ],
  })) as { items: { id: string }[] };
  const id = Object.fromEntries(refs.map((ref, i) => [ref, made.items[i]!.id])) as Record<(typeof refs)[number], string>;
  const copy = (...copies: object[]) => ada.call("copy_frame", { canvasId, frame: id.page, copies }) as Promise<Copied>;
  return { canvasId, bo, ada, id, copy };
}
/** What stands for an item in a copy. */
const partOf = (items: Map<string, Item>, copy: Copied["copies"][number], of: string) => items.get(copy.items.find((i) => i.of === of)!.id)!;

/** A frame of random things, frames with layouts in it. */
function randomFrame(seed: number): object[] {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a));
  const pick = <T>(of: readonly T[]): T => of[int(0, of.length)]!;
  const out: object[] = [];
  const leaf = () => {
    const type = pick(["text", "rect", "ellipse", "line", "path", "note", "checklist"]);
    if (type === "note") return { kind: "note", text: `Note ${int(0, 99)}`, color: "blue" };
    if (type === "checklist") return { kind: "checklist", title: "To do", tasks: [{ text: "Bake", done: true }, { text: "Sell" }] };
    if (type === "path") return { ...shape("path", {}, { stroke: "#7c2d12" }), points: [0, 0, 60, 10, 40, 70], closed: true, smooth: rnd() < 0.5 };
    if (type === "line") return shape("line", { w: int(20, 200), h: pick([0, 30, -30]) });
    return shape(type, { text: "Some words here", ...(type !== "text" && { w: int(20, 200), h: int(20, 90) }) }, rnd() < 0.1 ? { rotation: 20 } : {});
  };
  const frame = (parent: string | undefined, depth: number) => {
    const ref = `f${out.length}`;
    const direction = pick(["row", "column"]);
    const fixed = rnd() < 0.4;
    const layout = {
      direction,
      gap: int(0, 30),
      padding: int(0, 30),
      align: pick(["start", "center", "end", "stretch"]),
      ...(fixed && { justify: pick(["end", "between"]), wrap: rnd() < 0.4 }),
    };
    out.push({
      ...shape("frame", { ref, layout, text: ref, ...(parent ? { frame: parent } : { x: 0, y: 0 }), ...((fixed || !parent) && { w: 500, h: 300 }) }),
    });
    for (let n = int(2, 5); n > 0; n--) if (depth < 2 && rnd() < 0.4) frame(ref, depth + 1); else out.push({ ...leaf(), frame: ref }); // prettier-ignore
  };
  frame(undefined, 0);
  return out;
}

describe("copies of a frame", () => {
  it("are the same as it, whatever is in it, and leave it as it was", async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const ada = await server.assistant(random); // a visitor of its own: each has a limit
      const canvasId = await server.canvas("Olga");
      const made = (await ada.call("add_items", { canvasId, items: randomFrame(seed * 7919) })) as { items: { id: string }[] };
      const root = made.items[0]!.id;
      // A change elsewhere first: a few of these only settle with the next one.
      const bo = await server.person("Bo", canvasId);
      for (const x of [0, 300]) await bo.ask({ type: "note.create", x, y: -9000, color: "yellow" });
      const before = await itemsOn(canvasId);
      const { copies } = (await ada.call("copy_frame", { canvasId, frame: root, copies: [{ name: "Same" }, { name: "Again" }] })) as Copied;
      const after = await itemsOn(canvasId);
      expect(after.size).toBe(before.size + 2 * (copies[0]!.itemsInside + 1));
      for (const [id, item] of before) expect(after.get(id)).toEqual(item);
      for (const copy of copies) {
        const corner = after.get(copy.id)!;
        for (const { id, of } of copy.items) expect(look(after.get(id)!, corner), `${seed}: ${of}`).toEqual(look(before.get(of)!, before.get(root)!));
        expect(look(corner, corner, ["text"])).toEqual(look(before.get(root)!, before.get(root)!, ["text"]));
        expect(corner.text).toBe(copy.name);
        // In the same layers, all of them over what was there.
        const stack = (ids: string[]) => ids.sort((a, b) => layers(after.get(a)!, after.get(b)!));
        const ofs = new Map(copy.items.map((i) => [i.id, i.of]));
        expect(stack(copy.items.map((i) => i.id)).map((i) => ofs.get(i))).toEqual(stack(copy.items.map((i) => i.of)));
      }
      await ada.leave();
      await server.clear();
    }
  }, 180_000);

  it("stand beside it in a row, clear of everything", async () => {
    const { canvasId, bo, id, copy } = await start();
    await bo.ask({ type: "note.create", x: 700, y: 60, color: "yellow" });
    const { copies } = await copy({ name: "One" }, { name: "Two" }, { name: "Three" });
    const page = (await itemsOn(canvasId)).get(id.page)!;
    expect(new Set(copies.map((c) => c.y)).size).toBe(1);
    copies.forEach((c, i) => i > 0 && expect(c.x - copies[i - 1]!.x - copies[i - 1]!.w).toBe(96));
    const note = { x: 700, y: 60, w: 200, h: 200 };
    for (const c of copies)
      for (const o of [page as typeof note, note]) expect(c.x >= o.x + o.w || o.x >= c.x + c.w || c.y >= o.y + o.h || o.y >= c.y + c.h).toBe(true);
  });

  it("have words, looks, layouts, orders and items of their own, laid out anew", async () => {
    const { canvasId, id, copy } = await start();
    const long = "Fresh bread, baked every morning before six o'clock in our own kitchen, by hand";
    const { copies } = await copy(
      {
        name: "Calm",
        changes: [
          { item: id.page, style: { fill: "#f0fdf4" }, layout: { gap: 40 } },
          { item: id.title, text: long },
        ],
      },
      {
        name: "Prices first",
        changes: [
          { item: id.cards, index: 0, layout: { direction: "column" } },
          { item: id.two, index: 0 },
        ],
        leaveOut: [id.top],
      },
    );
    const items = await itemsOn(canvasId);
    const [calm, prices] = copies as [Copied["copies"][number], Copied["copies"][number]];
    const at = (c: typeof calm, of: string) => partOf(items, c, of);
    const [page, was] = [items.get(id.page)!, (of: string) => items.get(of)!];

    expect(items.get(calm.id)).toMatchObject({ fill: "#f0fdf4", layout: { direction: "column", gap: 40, padding: 20 } });
    expect(at(calm, id.title).text).toBe(long);
    const grown = at(calm, id.title).h! - was(id.title).h!;
    expect(grown).toBeGreaterThan(0);
    expect(at(calm, id.cards).y - calm.y).toBe(was(id.cards).y - page.y + 2 * 20 + grown);
    expect(calm.h).toBe(page.h! + 2 * 20 + grown);

    expect(prices.itemsInside).toBe(4);
    expect(prices.items.map((i) => i.of)).not.toContain(id.button);
    const order = [id.two, id.one, id.title].map((of) => at(prices, of).y);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(at(prices, id.one).x).toBe(at(prices, id.two).x);
    expect(page).toMatchObject({ text: "Page", fill: "#ffffff" });
  });

  it("put several items where they're told in the order, whichever is given first", async () => {
    const { canvasId, id, copy } = await start();
    const { copies } = await copy({ name: "Turned", changes: [{ item: id.cards, index: 1 }, { item: id.title, index: 0 }] }); // prettier-ignore
    const items = await itemsOn(canvasId);
    const tops = [id.title, id.cards, id.top].map((of) => partOf(items, copies[0]!, of).y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
  });

  it("remember the size of what a layout stretches, as the original does", async () => {
    const { canvasId, ada, id, copy } = await start();
    // The name is 30 high, beside a button of 60.
    const { copies } = await copy({ name: "Stretched", changes: [{ item: id.top, layout: { align: "stretch" } }] });
    const inCopy = (c: Copied["copies"][number], of: string) => c.items.find((i) => i.of === of)!.id;
    const [top, name] = [inCopy(copies[0]!, id.top), inCopy(copies[0]!, id.name)];
    expect((await itemsOn(canvasId)).get(name)!.h).toBe(60);
    // A copy of the copy knows it too.
    const again = (await ada.call("copy_frame", { canvasId, frame: copies[0]!.id, copies: [{ name: "Again" }] })) as Copied;
    const pairs = [[top, name], [inCopy(again.copies[0]!, top), inCopy(again.copies[0]!, name)]] as const; // prettier-ignore
    for (const [frame, part] of pairs) {
      await ada.call("update_item", { canvasId, itemId: frame, layout: { align: "start" } });
      expect((await itemsOn(canvasId)).get(part)!.h).toBe(30);
    }
  });

  it("keep the order of a row that becomes a column", async () => {
    const { canvasId, id, copy } = await start();
    // The name is lower than the button in the row, as they're centred.
    const { copies } = await copy({ name: "Column", changes: [{ item: id.top, layout: { direction: "column" } }] });
    const items = await itemsOn(canvasId);
    expect(partOf(items, copies[0]!, id.name).y).toBeLessThan(partOf(items, copies[0]!, id.button).y);
  });

  it("move what they're told to, with what's in it, where there's no layout", async () => {
    const { canvasId, ada } = await start();
    const { items: made } = (await ada.call("add_items", {
      canvasId,
      items: [
        shape("frame", { x: 3000, y: 0, w: 500, h: 400, text: "Free" }),
        shape("frame", { x: 3020, y: 20, w: 200, h: 100, text: "Inner" }),
        shape("rect", { x: 3030, y: 30, w: 50, h: 50 }),
        shape("rect", { x: 3300, y: 200, w: 50, h: 50 }),
      ],
    })) as { items: { id: string }[] };
    const [free, inner, held, other] = made.map((i) => i.id) as [string, string, string, string];
    const { copies } = (await ada.call("copy_frame", {
      canvasId,
      frame: free,
      copies: [
        {
          name: "Moved",
          changes: [
            { item: inner, x: 3120, y: 220 },
            { item: other, w: 90, h: 70 },
          ],
        },
      ],
    })) as Copied;
    const items = await itemsOn(canvasId);
    const place = (of: string) => ({ x: partOf(items, copies[0]!, of).x - copies[0]!.x, y: partOf(items, copies[0]!, of).y - copies[0]!.y });
    expect([place(inner), place(held), place(other)]).toEqual([{ x: 120, y: 220 }, { x: 130, y: 230 }, { x: 300, y: 200 }]); // prettier-ignore
    expect(partOf(items, copies[0]!, other)).toMatchObject({ w: 90, h: 70 });
  });

  it("leave out what people have hidden, and comments", async () => {
    const { canvasId, bo, id, copy } = await start();
    await bo.ask({ type: "items.flags", items: [{ id: id.button, hidden: true }] });
    await bo.ask({ type: "thread.create", body: "Too blue", anchor: { x: 10, y: 10, objectId: id.title, zoom: null } });
    const { copies } = await copy({ name: "Seen" });
    expect(copies[0]!.items.map((i) => i.of)).not.toContain(id.button);
    await expect(copy({ name: "Hidden", changes: [{ item: id.button, text: "Buy" }] })).rejects.toThrow("is hidden");
    expect(await (await fetch(`${server.url}/api/threads?canvas=${canvasId}`)).json()).toHaveLength(1);
  });

  it("come at once for everyone, and go again with one undo", async () => {
    const { canvasId, bo, ada, id, copy } = await start();
    const before = await itemsOn(canvasId);
    const from = bo.messages.length;
    await copy({ name: "One", changes: [{ item: id.title, text: "Words ".repeat(60) }] }, { name: "Two" });
    await bo.settled();
    const heard = bo.messages.slice(from);
    expect(heard.filter((m) => m.type === "items.added")).toHaveLength(1);
    // Laid out before they came: nothing has to move after.
    expect(heard.filter((m) => /\.upsert$|^items\.change/.test(m.type))).toEqual([]);
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ undone: 16, skipped: 0 });
    expect(await itemsOn(canvasId)).toEqual(before);
  });

  it("aren't made at all when anything is wrong, and it's said what", async () => {
    const { canvasId, bo, ada, id, copy } = await start();
    const answer = await bo.ask({ type: "note.create", x: 0, y: 2000, color: "yellow" });
    const note = answer.type === "note.upsert" ? answer.note.id : "";
    const before = await itemsOn(canvasId);
    const wrong = async (say: string | RegExp, ...copies: object[]) => expect(copy({ name: "Fine" }, ...copies)).rejects.toThrow(say);
    await wrong("Nothing was added. Copy 2 of 2: There's no item nope", { name: "A", changes: [{ item: "nope", text: "x" }] });
    await wrong("There's no item", { name: "A", changes: [{ item: note, text: "x" }] });
    await wrong("There's no item", { name: "A", leaveOut: [note] });
    await wrong("can't be left out", { name: "A", leaveOut: [id.page] });
    await wrong("left out, so it can't be changed", { name: "A", leaveOut: [id.top], changes: [{ item: id.button, text: "x" }] });
    await wrong("there twice", { name: "A", changes: [{ item: id.one, text: "x" }, { item: id.one, text: "y" }] }); // prettier-ignore
    await wrong("x and y together", { name: "A", changes: [{ item: id.one, x: 5 }] });
    await wrong("one or the other", { name: "A", changes: [{ item: id.one, x: 5, y: 5, index: 0 }] });
    await wrong("placed for you", { name: "A", changes: [{ item: id.page, x: 5, y: 5 }] });
    await wrong("A shape has no color", { name: "A", changes: [{ item: id.one, color: "blue" }] });
    await wrong(/no place in an order/, { name: "A", changes: [{ item: id.cards, layout: null }, { item: id.one, index: 1 }] }); // prettier-ignore
    await expect(copy(...Array.from({ length: 6 }, () => ({ name: "Many" })))).rejects.toThrow();
    await expect(copy({ name: " " })).rejects.toThrow();
    await expect(ada.call("copy_frame", { canvasId, frame: id.one, copies: [{ name: "A" }] })).rejects.toThrow("Only a frame");
    await expect(ada.call("copy_frame", { canvasId, frame: "gone", copies: [{ name: "A" }] })).rejects.toThrow("There's no item");
    expect(await itemsOn(canvasId)).toEqual(before);
  });

  it("need room on the canvas, and a canvas that isn't locked", async () => {
    const { bo, ada, copy } = await start();
    const fill = (n: number) => bo.ask({ type: "items.create", items: Array.from({ length: n }, (_, i) => ({ type: "shape.create", shapeType: "rect", x: i * 30, y: 5000, w: 20, h: 20 }) as const) }); // prettier-ignore
    await fill(LIMITS.batchMax);
    await fill(LIMITS.shapesMax - LIMITS.batchMax - 8 - 15);
    await expect(copy({ name: "One" }, { name: "Two" })).rejects.toThrow("there's room for 15 more, not 16");
    expect((await copy({ name: "One" })).copies).toHaveLength(1);

    const locked = await server.canvas("Olga");
    const olga = await server.person("Olga", locked);
    const answer = await olga.ask({ type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 100, h: 100 });
    await olga.ask({ type: "canvas.lock", canvasId: locked, locked: true });
    await expect(
      ada.call("copy_frame", { canvasId: locked, frame: answer.type === "shape.upsert" && answer.shape.id, copies: [{ name: "A" }] }),
    ).rejects.toThrow("locked");
  });

  it("count as one change each against the limit on changes", async () => {
    const canvasId = await server.canvas("Olga");
    const said: string[] = [];
    // The limit eases a little all the time, so one is refused somewhere after 60, and not each one from there on.
    for (let i = 0; i < 100 && !said.at(-1)?.includes("Too many changes"); i++) {
      const dan = await server.assistant(other); // a visitor of its own, for the limit on requests
      await dan.call("copy_frame", { canvasId, frame: "gone", copies: [{ name: "A" }] }).catch((err: Error) => said.push(err.message));
      await dan.leave();
    }
    expect(said[0]).toContain("There's no item");
    expect(said.at(-1)).toContain("Too many changes");
    expect(said.length).toBeGreaterThan(60);
  });

  it("are answered in short when there's a lot in them", async () => {
    const { canvasId, ada, id } = await start();
    await ada.call("add_items", { canvasId, items: Array.from({ length: 50 }, () => ({ ...shape("rect", { frame: id.page, w: 10, h: 10 }) })) });
    const { copies } = (await ada.call("copy_frame", { canvasId, frame: id.page, copies: [{ name: "One", changes: [{ item: id.one, text: "Rolls" }] }, { name: "Two" }] })) as Copied; // prettier-ignore
    expect(copies.map((c) => [c.itemsInside, c.items.map((i) => i.of)])).toEqual([[57, [id.one]], [57, []]]); // prettier-ignore
  });
});

describe("copies of a frame with components", () => {
  /** The page, with a component elsewhere, a linked copy of it in the page, and the copy's words. */
  async function linked() {
    const all = await start();
    const { canvasId, bo, ada, id } = all;
    const { items } = (await ada.call("add_items", {
      canvasId,
      items: [
        { ...shape("frame", { x: 0, y: 3000, text: "Card" }), ref: "card", layout: { direction: "column", padding: 10 } },
        shape("text", { frame: "card", w: 100, h: 30, text: "Title" }),
      ],
    })) as { items: { id: string }[] };
    const [card, title] = items.map((i) => i.id) as [string, string];
    await ada.call("make_component", { canvasId, itemId: card });
    const { copies } = (await ada.call("add_linked_copies", { canvasId, copies: [{ component: card, frame: id.page, changes: [{ item: title, text: "Mine" }] }] })) as { copies: { id: string; items: { id: string; of: string }[] }[] }; // prettier-ignore
    const words = copies[0]!.items.find((i) => i.of === title)!.id;
    return { ...all, canvasId, bo, ada, id, card, title, link: copies[0]!.id, words };
  }
  const change = (bo: Person, shapeId: string, fields: object) => bo.ask({ type: "shape.update", shapeId, ...fields } as never);

  it("have linked copies that go on following, but for words of their own", async () => {
    const { canvasId, bo, title, link, words, copy } = await linked();
    const { copies } = await copy({ name: "Theirs" }, { name: "Own", changes: [{ item: words, text: "Ours" }] }, { name: "Same", changes: [{ item: words, text: "Title" }] }); // prettier-ignore
    await change(bo, title, { text: "New", fontSize: 30 });
    const items = await itemsOn(canvasId);
    expect(copies.map((c) => partOf(items, c, words))).toMatchObject([{ text: "Mine", fontSize: 30 }, { text: "Ours", fontSize: 30 }, { text: "New", fontSize: 30 }]); // prettier-ignore
    for (const c of copies) expect(partOf(items, c, link)).toMatchObject({ copyOf: items.get(link)!.copyOf });
  });

  it("can't change what only the component can, or leave out a part of a linked copy", async () => {
    const { canvasId, id, link, words, copy } = await linked();
    const before = await itemsOn(canvasId);
    await expect(copy({ name: "A", changes: [{ item: words, style: { fontSize: 40 } }] })).rejects.toThrow("only its words and colours");
    await expect(copy({ name: "A", changes: [{ item: words, index: 0 }] })).rejects.toThrow("its place comes from the component");
    await expect(copy({ name: "A", leaveOut: [words] })).rejects.toThrow("part of a linked copy");
    expect(await itemsOn(canvasId)).toEqual(before);
    const { copies } = await copy({ name: "Without", leaveOut: [link] }, { name: "First", changes: [{ item: link, index: 0 }] });
    expect(copies[0]!.itemsInside).toBe(7);
    const items = await itemsOn(canvasId);
    expect(partOf(items, copies[1]!, link).y).toBeLessThan(partOf(items, copies[1]!, id.top).y);
  });

  it("are frames like any other when it's a component, or a linked copy, itself", async () => {
    const { canvasId, bo, ada, card, title, link, words } = await linked();
    const of = async (frame: string, part: string) => {
      const { copies } = (await ada.call("copy_frame", {
        canvasId,
        frame,
        copies: [{ name: "Free", changes: [{ item: part, style: { fontSize: 40 } }] }],
      })) as Copied;
      return copies[0]!;
    };
    const made = [await of(card, title), await of(link, words)] as const;
    await change(bo, title, { text: "New" });
    const items = await itemsOn(canvasId);
    for (const c of made) expect(items.get(c.id)).toMatchObject({ component: false, copyOf: null, parts: null, layout: { direction: "column" } });
    expect(partOf(items, made[0], title)).toMatchObject({ text: "Title", fontSize: 40 });
    expect(partOf(items, made[1], words)).toMatchObject({ text: "Mine", fontSize: 40 });
    expect(items.get(link)!.copyOf).toBe(card);
  });

  it("don't give a component more linked copies than it can have", async () => {
    const { canvasId, ada, card, copy } = await linked();
    const more = Array.from({ length: LIMITS.componentCopiesMax - 2 }, (_, i) => ({ component: card, x: i * 300, y: 6000 }));
    await ada.call("add_linked_copies", { canvasId, copies: more });
    const before = await itemsOn(canvasId);
    await expect(copy({ name: "One" }, { name: "Two" })).rejects.toThrow("at most 50 linked copies");
    expect(await itemsOn(canvasId)).toEqual(before);
    expect((await copy({ name: "One" })).copies).toHaveLength(1);
  });
});
