import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type Canvas, type ClientMessage, LIMITS, type NamedColour, type NewItemMessage, type ServerMessage, type Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** Named colours (colourMessages.ts, followColours() in index.ts), over real connections to the whole server. */

let server: TestServer;
let token: string;
let grace: string;
beforeAll(async () => {
  server = await TestServer.start();
  const tokens = await server.tokens({ Ada: "edit", Grace: "edit" });
  [token, grace] = [tokens.Ada!, tokens.Grace!];
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const RED = "#ff0000";
const BLUE = "#0000ff";
const brand: NamedColour = { id: "b", name: "Brand", value: RED };
const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const lines = (person: Person, from: number) =>
  person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [[m.entry.type, m.entry.subject ?? null] as const] : []));
const rect = (x: number, more: object = {}): NewItemMessage => ({ type: "shape.create", shapeType: "rect", x, y: 20, w: 40, h: 40, fill: "#ffffff", ...more });

async function add(person: Person, ...items: NewItemMessage[]): Promise<string[]> {
  const answer = await person.ask({ type: "items.create", items });
  if (answer.type !== "items.added") throw new Error(JSON.stringify(answer));
  return answer.items.map((i) => i.item.id);
}
/** The canvas and its shapes once all is done, as someone opening it then is told. */
async function now(canvasId: string): Promise<{ canvas: Canvas; shapes: Map<string, Shape> }> {
  const waiting = await server.person("Waiting", canvasId);
  await waiting.settled();
  waiting.leave();
  const visitor = await server.person("Visitor", canvasId);
  const { canvas, shapes } = await visitor.sees("snapshot");
  visitor.leave();
  return { canvas: canvas as Canvas, shapes: new Map(shapes.map((s) => [s.id, s])) };
}
async function two() {
  const canvasId = await server.canvas("Olga");
  return { canvasId, bo: await server.person("Bo", canvasId), eve: await server.person("Eve", canvasId) };
}

describe("a canvas saved before there were named colours", () => {
  it("has none, and can be given some", async () => {
    const { canvasId, bo } = await two();
    const [id] = (await add(bo, rect(0, { fill: RED }))) as [string];
    await bo.settled();
    await server.restart(async (dir) => {
      for (const kind of ["canvases", "shapes"]) {
        const path = join(dir, kind, `${canvasId}.json`);
        const old = (await readFile(path, "utf8"))
          .replace(/"(fillName|strokeName|textColorName|ownColours)": ?null,?/g, "")
          .replace(/,\s*"colours": ?\[\]/, "");
        expect(old).not.toMatch(/fillName|olours/);
        await writeFile(path, old.replace(/,(\s*})/g, "$1"));
      }
    });
    const before = await now(canvasId);
    expect(before.canvas.colours).toEqual([]);
    expect(before.shapes.get(id)).toMatchObject({ fill: RED, fillName: null, strokeName: null, textColorName: null, ownColours: null });
    const eve = await server.person("Eve", canvasId);
    await eve.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    expect((await now(canvasId)).shapes.get(id)).toMatchObject({ fillName: "b" });
  });
});

describe("naming a colour", () => {
  it("gives the name to all that looks like it and has none, or to one colour of one shape", async () => {
    const { canvasId, bo, eve } = await two();
    const [a, b, c] = (await add(bo, rect(0, { fill: RED, stroke: RED }), rect(100, { textColor: RED }), rect(200, { fill: BLUE }))) as [
      string,
      string,
      string,
    ];
    await eve.settled();
    const from = eve.mark();
    expect(await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" })).toMatchObject({ type: "canvas.upsert", canvas: { colours: [brand] } });
    await eve.sees("items.change", (m) => m.items.length === 2);
    await eve.settled();
    expect(lines(eve, from)).toEqual([["colour.added", "Brand"]]);
    let { shapes } = await now(canvasId);
    expect(shapes.get(a)).toMatchObject({ fill: RED, fillName: "b", stroke: RED, strokeName: "b", textColorName: null });
    expect(shapes.get(b)).toMatchObject({ fillName: null, textColorName: "b" });
    expect(shapes.get(c)).toMatchObject({ fillName: null });

    await bo.ask({ type: "colour.put", colour: { id: "sea", name: "Sea", value: BLUE }, use: { shapeId: c, field: "fill" } });
    // A colour with a name keeps it when another gets the same look.
    await bo.ask({ type: "colour.put", colour: { id: "b2", name: "Alarm", value: RED }, use: "everywhere" });
    // It's another colour by now: it doesn't take the name.
    await bo.ask({ type: "colour.put", colour: { id: "green", name: "Grass", value: "#00ff00" }, use: { shapeId: c, field: "stroke" } });
    ({ shapes } = await now(canvasId));
    expect(shapes.get(c)).toMatchObject({ fill: BLUE, fillName: "sea", strokeName: null });
    expect(shapes.get(a)).toMatchObject({ fillName: "b" });
  });

  it("is refused when it can't be", async () => {
    const { bo } = await two();
    const [id] = await add(bo, rect(0));
    const put = async (colour: object, use?: object) => errorOf(await bo.ask({ type: "colour.put", colour: { ...brand, ...colour }, use } as never));
    await bo.ask({ type: "colour.put", colour: brand });
    expect(await put({ id: "x", name: " bRand " })).toBe("There's a colour called Brand already.");
    expect(await put({ name: "  " })).toBe("Give the colour a name.");
    expect(await put({ name: "x".repeat(LIMITS.colourNameMax + 1) })).toContain("at most 40 characters");
    for (const value of ["red", "#fff", "url(x)", 5, null]) expect(await put({ value })).toBe("A named colour is a colour like #3b82f6.");
    for (const bad of ["", "a b", "x".repeat(65), 5, null]) expect(await put({ id: bad })).toContain("needs an id");
    expect(await put({ id: "x", name: "X" }, { shapeId: id, field: "toString" })).toContain("Say which");
    expect(await put({ id: "x", name: "X" }, { shapeId: "gone", field: "fill" })).toBe("That shape no longer exists.");
    expect(errorOf(await bo.ask({ type: "colour.put" } as never))).toContain("needs an id");
    for (const fillName of ["", "a b", 5])
      expect(errorOf(await bo.ask({ type: "shape.update", shapeId: id!, fillName } as never))).toContain("A colour's name is");
  });

  it("is refused on a canvas that's locked by someone else, and past the most a canvas can have", async () => {
    const { canvasId, bo } = await two();
    const olga = await server.person("Olga", canvasId);
    for (let i = 0; i < LIMITS.coloursMax; i++)
      expect((await (i % 2 ? bo : olga).ask({ type: "colour.put", colour: { ...brand, id: `c${i}`, name: `C${i}` } })).type).toBe("canvas.upsert");
    expect(errorOf(await olga.ask({ type: "colour.put", colour: { ...brand, id: "more" } }))).toBe("A canvas can have at most 50 named colours.");
    // Those it has can still be changed.
    expect((await olga.ask({ type: "colour.put", colour: { ...brand, id: "c1" } })).type).toBe("canvas.upsert");
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    expect(errorOf(await bo.ask({ type: "colour.put", colour: { ...brand, id: "c1", value: BLUE } }))).toContain("locked");
    expect(errorOf(await bo.ask({ type: "colour.delete", colourId: "c1" }))).toContain("locked");
  });
});

describe("a named colour", () => {
  it("changes all that uses it, locked items too, without a line in the history for each", async () => {
    const { canvasId, bo, eve } = await two();
    const [a, b] = (await add(bo, rect(0, { fill: RED }), rect(100, { fill: RED, stroke: BLUE }))) as [string, string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    await bo.ask({ type: "items.flags", items: [{ id: a, locked: true }] });
    const before = (await now(canvasId)).shapes.get(b)!;
    await eve.settled();
    const from = eve.mark();
    for (const value of ["#00ff00", BLUE]) await bo.ask({ type: "colour.put", colour: { ...brand, value } });
    await eve.settled();
    expect(lines(eve, from)).toEqual([["colour.changed", "Brand"]]); // trying colours out is one change
    const { shapes, canvas } = await now(canvasId);
    expect(canvas.colours).toEqual([{ ...brand, value: BLUE }]);
    for (const id of [a, b]) expect(shapes.get(id)).toMatchObject({ fill: BLUE, fillName: "b" });
    expect(shapes.get(b)).toMatchObject({ updatedAt: before.updatedAt, updatedBy: "Bo" });
    expect((await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } })).type).toBe("ok");
    await bo.ask({ type: "colour.put", colour: { ...brand, name: "Sea", value: BLUE } });
    await eve.settled();
    expect(lines(eve, from).at(-1)).toEqual(["colour.renamed", "Sea"]);
  });

  it("is lost by a shape that's given another colour, and not by one given the same", async () => {
    const { canvasId, bo } = await two();
    const [a] = (await add(bo, rect(0, { fill: RED }))) as [string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const fill = async () => {
      const { fill: is, fillName } = (await now(canvasId)).shapes.get(a)!;
      return [is, fillName];
    };
    await bo.ask({ type: "shape.update", shapeId: a, fill: RED });
    expect(await fill()).toEqual([RED, "b"]);
    await bo.ask({ type: "shape.update", shapeId: a, fill: BLUE });
    expect(await fill()).toEqual([BLUE, null]);
    // Whatever colour comes with it, the name's is what it gets.
    await bo.ask({ type: "shape.update", shapeId: a, fill: BLUE, fillName: "b" });
    expect(await fill()).toEqual([RED, "b"]);
    const [other] = (await add(bo, rect(300, { fill: BLUE, fillName: "b" }))) as [string];
    expect((await now(canvasId)).shapes.get(other)).toMatchObject({ fill: RED, fillName: "b" });
  });

  it("leaves its colour behind when it's deleted, and takes up what had it when it's back, though changed meanwhile", async () => {
    const { canvasId, bo, eve } = await two();
    const [a, b] = (await add(bo, rect(0, { fill: RED }), rect(100, { fill: RED }))) as [string, string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    await eve.settled();
    const from = eve.mark();
    expect(await bo.ask({ type: "colour.delete", colourId: "b" })).toMatchObject({ type: "canvas.upsert", canvas: { colours: [] } });
    expect((await bo.ask({ type: "colour.delete", colourId: "b" })).type).toBe("ok");
    await eve.settled();
    expect(lines(eve, from)).toEqual([["colour.deleted", "Brand"]]);
    expect((await now(canvasId)).shapes.get(a)!.fill).toBe(RED);
    await bo.ask({ type: "shape.update", shapeId: b, fill: "#00ff00" });
    await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    const { shapes } = await now(canvasId);
    expect(shapes.get(a)!.fill).toBe(BLUE);
    expect(shapes.get(b)!.fill).toBe("#00ff00");
  });

  it("is right on an item that was deleted while it changed, once that's back", async () => {
    const { canvasId, bo } = await two();
    const [a] = (await add(bo, rect(0, { fill: RED }))) as [string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    await bo.ask({ type: "shape.delete", shapeId: a });
    await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    await bo.ask({ type: "shape.restore", shapeId: a });
    expect((await now(canvasId)).shapes.get(a)!.fill).toBe(BLUE);
  });

  it("goes along to a copy of the canvas, which has its own from then on", async () => {
    const { canvasId, bo } = await two();
    await add(bo, rect(0, { fill: RED }));
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const answer = await bo.ask({ type: "canvas.copy", canvasId });
    expect(answer).toMatchObject({ canvas: { colours: [brand] } });
    const copyId = (answer as { canvas: Canvas }).canvas.id;
    const zoe = await server.person("Zoe", copyId);
    await zoe.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    const [copy, first] = [await now(copyId), await now(canvasId)];
    expect([...copy.shapes.values()].map((s) => s.fill)).toEqual([BLUE]);
    expect([...first.shapes.values()].map((s) => s.fill)).toEqual([RED]);
    expect(first.canvas.colours).toEqual([brand]);
    // The list of canvases doesn't have them.
    const index = await (await server.person("Index")).sees("canvases");
    expect(index.canvases.every((c) => !("colours" in c))).toBe(true);
  });
});

describe("a frame's own values", () => {
  const frame = (x: number, w = 300, more: object = {}): NewItemMessage => ({ type: "shape.create", shapeType: "frame", x, y: 0, w, h: 200, ...more });
  /** Two frames with a red button each, and a named red. */
  async function pages() {
    const all = await two();
    const [first, second, a, b] = (await add(all.bo, frame(0), frame(500), rect(20, { fill: RED }), rect(520, { fill: RED }))) as [
      string,
      string,
      string,
      string,
    ];
    await all.bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const fills = async (...ids: string[]) => {
      const { shapes } = await now(all.canvasId);
      return ids.map((id) => shapes.get(id)!.fill);
    };
    return { ...all, first, second, a, b, fills };
  }

  it("change what's in it only, whatever the canvas's becomes, until they're taken away", async () => {
    const { bo, eve, second, a, b, fills } = await pages();
    await eve.settled();
    const from = eve.mark();
    expect(await bo.ask({ type: "shape.update", shapeId: second, ownColours: { b: BLUE } })).toMatchObject({
      type: "shape.upsert",
      shape: { ownColours: { b: BLUE } },
    });
    expect(await fills(a, b)).toEqual([RED, BLUE]);
    await eve.settled();
    expect(lines(eve, from).map(([type]) => type)).toEqual(["shape.edited"]);
    await bo.ask({ type: "colour.put", colour: { ...brand, value: "#00ff00" } });
    expect(await fills(a, b)).toEqual(["#00ff00", BLUE]);
    await bo.ask({ type: "shape.update", shapeId: second, ownColours: { b: null } });
    expect(await fills(a, b)).toEqual(["#00ff00", "#00ff00"]);
  });

  it("go by where things are: moved, resized, deleted and brought back", async () => {
    const { bo, second, a, b, fills } = await pages();
    await bo.ask({ type: "shape.update", shapeId: second, ownColours: { b: BLUE }, fill: RED, fillName: "b" });
    expect(await fills(second)).toEqual([BLUE]); // the frame itself too
    await bo.ask({ type: "items.update", items: [{ id: a, x: 600, y: 20 }, { id: b, x: 20, y: 20 }] }); // prettier-ignore
    expect(await fills(a, b)).toEqual([BLUE, RED]);
    const [inner] = (await add(bo, frame(590, 100, { h: 100, ownColours: { b: "#00ff00" } }))) as [string];
    expect(await fills(a, b)).toEqual(["#00ff00", RED]);
    await bo.ask({ type: "shape.update", shapeId: inner, w: 30 });
    expect(await fills(a)).toEqual([BLUE]);
    await bo.ask({ type: "shape.delete", shapeId: second });
    expect(await fills(a)).toEqual([RED]);
    await bo.ask({ type: "shape.restore", shapeId: second });
    expect(await fills(a)).toEqual([BLUE]);
  });

  it("are kept by two people changing different ones at once, and for a name that's brought back", async () => {
    const { canvasId, bo, eve, second, b, fills } = await pages();
    await bo.ask({ type: "colour.put", colour: { id: "ink", name: "Ink", value: "#111111" } });
    await Promise.all([
      bo.ask({ type: "shape.update", shapeId: second, ownColours: { b: BLUE } }),
      eve.ask({ type: "shape.update", shapeId: second, ownColours: { ink: "#222222" } }),
    ]);
    expect((await now(canvasId)).shapes.get(second)!.ownColours).toEqual({ b: BLUE, ink: "#222222" });
    await bo.ask({ type: "colour.delete", colourId: "b" });
    expect(await fills(b)).toEqual([BLUE]);
    await bo.ask({ type: "colour.put", colour: brand });
    expect(await fills(b)).toEqual([BLUE]);
    const copy = await bo.ask({ type: "canvas.copy", canvasId });
    const { shapes } = await now((copy as { canvas: Canvas }).canvas.id);
    expect([...shapes.values()].flatMap((s) => (s.ownColours ? [s.ownColours] : []))).toEqual([{ b: BLUE, ink: "#222222" }]);
  });

  it("are refused when they can't be", async () => {
    const { bo, second, a } = await pages();
    const set = async (shapeId: string, ownColours: unknown) => errorOf(await bo.ask({ type: "shape.update", shapeId, ownColours } as never));
    expect(await set(a, { b: BLUE })).toBe("Only a frame has colours of its own.");
    for (const bad of [{ b: "blue" }, { b: 5 }]) expect(await set(second, bad)).toContain("must be a colour like");
    for (const bad of [{}, [], "b", 5, { "a b": BLUE }]) expect(await set(second, bad)).toContain("ids of named colours");
    const many = (n: number, from = 0) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`x${i + from}`, BLUE]));
    expect(await set(second, many(51))).toContain("ids of named colours");
    for (const from of [0, 50]) await bo.ask({ type: "shape.update", shapeId: second, ownColours: many(50, from) });
    expect(await set(second, many(1, 100))).toBe("That's too many colours for one frame.");
    await bo.ask({ type: "items.flags", items: [{ id: second, locked: true }] });
    expect(await set(second, { b: RED })).toContain("locked");
  });

  it("are undone by an assistant that moved something into the frame, without taking its colour for a change", async () => {
    const { canvasId, bo, second, a, fills } = await pages();
    await bo.ask({ type: "shape.update", shapeId: second, ownColours: { b: BLUE } });
    const ada = await server.assistant(token);
    await ada.call("update_item", { canvasId, itemId: a, x: 600, y: 20 });
    expect(await fills(a)).toEqual([BLUE]);
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ undone: 1, skipped: 0 });
    expect(await fills(a)).toEqual([RED]);
    const { copies } = (await ada.call("copy_frame", { canvasId, frame: second, copies: [{ name: "B" }] })) as { copies: { id?: string }[] };
    expect(copies).toHaveLength(1);
    const { shapes } = await now(canvasId);
    expect([...shapes.values()].filter((s) => s.ownColours?.b === BLUE)).toHaveLength(2);
    expect([...shapes.values()].filter((s) => s.type === "rect" && s.fill === BLUE)).toHaveLength(2);
  });
});

describe("named colours in components", () => {
  async function card() {
    const all = await two();
    const [of, title] = (await add(
      all.bo,
      { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Card" },
      rect(20, { fill: RED }),
    )) as [string, string];
    await all.bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    await all.bo.ask({ type: "component.make", shapeId: of });
    const answer = await all.bo.ask({ type: "component.copy", copies: [{ shapeId: of, x: 1000, y: 0 }] });
    const id = (answer as { items: { item: Shape }[] }).items.find(({ item }) => item.copyOf)!.item.id;
    const part = async () => {
      const { shapes } = await now(all.canvasId);
      const { own, id: partId } = shapes.get(id)!.parts![title]!;
      return { own, ...shapes.get(partId)! };
    };
    return { ...all, title, copyId: id, part, partId: (await part()).id };
  }

  it("are followed by linked copies, that stay without a colour of their own", async () => {
    const { bo, title, part } = await card();
    expect(await part()).toMatchObject({ fill: RED, fillName: "b", own: [] });
    await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    expect(await part()).toMatchObject({ fill: BLUE, fillName: "b", own: [] });
    await bo.ask({ type: "shape.update", shapeId: title, fill: "#00ff00" });
    expect(await part()).toMatchObject({ fill: "#00ff00", fillName: null, own: [] });
  });

  it("are what they are where the copy is, and a copy can have values of its own", async () => {
    const { canvasId, bo, copyId, title, part } = await card();
    const [round] = (await add(bo, { type: "shape.create", shapeType: "frame", x: 900, y: -100, w: 600, h: 500, ownColours: { b: BLUE } })) as [string];
    expect(await part()).toMatchObject({ fill: BLUE, fillName: "b", own: [] });
    await bo.ask({ type: "shape.update", shapeId: title, radius: 5 });
    expect(await part()).toMatchObject({ fill: BLUE, radius: 5, own: [] });
    await bo.ask({ type: "shape.update", shapeId: copyId, ownColours: { b: "#00ff00" } });
    expect(await part()).toMatchObject({ fill: "#00ff00", own: [] });
    expect((await now(canvasId)).shapes.get(copyId)!.parts![(await now(canvasId)).shapes.get(copyId)!.copyOf!]!.own).toEqual(["ownColours"]);
    // Detached and linked again, and followed again.
    await bo.ask({ type: "component.detach", shapeId: copyId });
    expect((await bo.ask({ type: "component.attach", shapeId: copyId })).type).toBe("shape.upsert");
    expect(await part()).toMatchObject({ fill: "#00ff00" });
    await bo.ask({ type: "component.own", shapeId: copyId, parts: [{ id: copyId, follow: ["ownColours"] }] });
    expect(await part()).toMatchObject({ fill: BLUE });
    await bo.ask({ type: "shape.delete", shapeId: round });
    expect(await part()).toMatchObject({ fill: RED });
  });

  it("have the component's values for frames in it, which a copy can't change", async () => {
    const { canvasId, bo, copyId, part } = await card();
    const [inner] = (await add(bo, { type: "shape.create", shapeType: "frame", x: 10, y: 10, w: 100, h: 80, ownColours: { b: BLUE } })) as [string];
    expect(await part()).toMatchObject({ fill: BLUE, own: [] });
    const mine = (await now(canvasId)).shapes.get(copyId)!.parts![inner]!.id;
    expect((await bo.ask({ type: "shape.update", shapeId: mine, ownColours: { b: "#00ff00" } })).type).toBe("error");
    await bo.ask({ type: "shape.update", shapeId: inner, ownColours: { b: "#00ff00" } });
    expect(await part()).toMatchObject({ fill: "#00ff00" });
  });

  it("can be a copy's own, kept when the component's colour is another, and given up with its name", async () => {
    const { bo, copyId, partId, part, title } = await card();
    await bo.ask({ type: "colour.put", colour: { id: "sea", name: "Sea", value: BLUE } });
    expect((await bo.ask({ type: "shape.update", shapeId: partId, fill: BLUE, fillName: "sea" })).type).toBe("shape.upsert");
    expect(await part()).toMatchObject({ fill: BLUE, fillName: "sea", own: ["fill"] });
    await bo.ask({ type: "shape.update", shapeId: title, fill: "#00ff00" });
    await bo.ask({ type: "colour.put", colour: { id: "sea", name: "Sea", value: "#000088" } });
    expect(await part()).toMatchObject({ fill: "#000088", fillName: "sea", own: ["fill"] });
    // A copy of the copy has it too.
    const answer = await bo.ask({ type: "component.copy", copies: [{ shapeId: copyId, x: 2000, y: 0 }] });
    expect((answer as { items: { item: Shape }[] }).items.map(({ item }) => item.fillName)).toContain("sea");
    await bo.ask({ type: "component.own", shapeId: copyId, parts: [{ id: partId, follow: ["fill"] }] });
    expect(await part()).toMatchObject({ fill: "#00ff00", fillName: null, own: [] });
    await bo.ask({ type: "component.own", shapeId: copyId, parts: [{ id: partId, own: { fill: BLUE, fillName: "sea" } }] });
    expect(await part()).toMatchObject({ fill: "#000088", fillName: "sea", own: ["fill"] });
    expect(errorOf(await bo.ask({ type: "component.own", shapeId: copyId, parts: [{ id: partId, own: { radius: 5 } as never }] }))).toContain(
      "Only words and colours",
    );
  });
});

describe("assistants and named colours", () => {
  it("give a linked copy a colour of its own, instead of the component's named one", async () => {
    const { canvasId, bo } = await two();
    const [of, title] = (await add(bo, { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Card" }, rect(20, { fill: RED }))) as [
      string,
      string,
    ];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    await bo.ask({ type: "component.make", shapeId: of });
    const ada = await server.assistant(token);
    await ada.call("add_linked_copies", { canvasId, copies: [{ component: of, x: 1000, y: 0, changes: [{ item: title, fill: "#00ff00" }] }] });
    const { shapes } = await now(canvasId);
    const copy = [...shapes.values()].find((s) => s.copyOf === of)!;
    expect(shapes.get(copy.parts![title]!.id)).toMatchObject({ fill: "#00ff00", fillName: null });
  });

  it("undo a colour with the name it came from, whatever that is by then", async () => {
    const { canvasId, bo } = await two();
    const [a] = (await add(bo, rect(0, { fill: RED, text: "Hi" }))) as [string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const ada = await server.assistant(token);
    // Giving a style back as it was takes no name off.
    await ada.call("update_item", { canvasId, itemId: a, style: { fill: RED, radius: 9 } });
    expect((await now(canvasId)).shapes.get(a)).toMatchObject({ radius: 9, fillName: "b" });
    await ada.call("update_item", { canvasId, itemId: a, style: { fill: "#00ff00" } });
    expect((await now(canvasId)).shapes.get(a)).toMatchObject({ fill: "#00ff00", fillName: null });
    await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ undone: 1, skipped: 0 });
    expect((await now(canvasId)).shapes.get(a)).toMatchObject({ fill: BLUE, fillName: "b" });
  });

  it("undo adding or deleting an item whose named colour is another one since", async () => {
    const { canvasId, bo } = await two();
    const [a] = (await add(bo, rect(0, { fill: RED }))) as [string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const ada = await server.assistant(token);
    await ada.call("delete_items", { canvasId, itemIds: [a] });
    await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ undone: 1, skipped: 0 });
    expect((await now(canvasId)).shapes.get(a)).toMatchObject({ fill: BLUE, fillName: "b" });
  });

  it("copy a frame with its names, and undo that when the colour is another one since", async () => {
    const { canvasId, bo } = await two();
    const [of] = (await add(bo, { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Card" }, rect(20, { fill: RED }))) as [string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const ada = await server.assistant(token);
    await ada.call("copy_frame", { canvasId, frame: of, copies: [{ name: "B" }] });
    await bo.ask({ type: "colour.put", colour: { ...brand, value: BLUE } });
    const fills = async () => [...(await now(canvasId)).shapes.values()].flatMap((s) => (s.type === "rect" ? [[s.fill, s.fillName]] : []));
    expect(await fills()).toEqual([
      [BLUE, "b"],
      [BLUE, "b"],
    ]);
    expect(await ada.call("undo_last_change", { canvasId })).toMatchObject({ undone: 2, skipped: 0 });
    expect(await fills()).toEqual([[BLUE, "b"]]);
  });

  it("get a frame's page with its named colours as variables", async () => {
    const { canvasId, bo } = await two();
    const [of] = (await add(bo, { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Card" }, rect(20, { fill: RED }))) as [string];
    await bo.ask({ type: "colour.put", colour: brand, use: "everywhere" });
    const ada = await server.assistant(token);
    const [, page] = await ada.texts("get_frame_html", { canvasId, frameId: of });
    expect(page).toContain("var(--brand)");
  });
});

describe("names that come with items", () => {
  const ink: NamedColour = { id: "i", name: "Ink", value: BLUE };
  const page = (more: object = {}): ClientMessage => ({
    type: "items.create",
    items: [rect(0, { fill: RED, fillName: "b" }), rect(50, { stroke: BLUE, strokeName: "i" })],
    colours: [brand, ink],
    ...more,
  });
  const idsOf = (answer: ServerMessage) => (answer.type === "items.added" ? answer.items.map((i) => i.item.id) : []);

  it("are there for everyone at once, and are one line in the history", async () => {
    const { canvasId, bo, eve } = await two();
    await eve.settled();
    const from = eve.mark();
    expect((await bo.ask(page())).type).toBe("items.added");
    await eve.settled();
    expect(lines(eve, from).map(([type]) => type)).toEqual(["items.added"]);
    expect(eve.messages.slice(from).flatMap((m) => (m.type === "canvas.upsert" ? [m.canvas.colours] : []))).toEqual([[brand, ink]]);
    await server.restart();
    const { canvas, shapes } = await now(canvasId);
    expect(canvas.colours).toEqual([brand, ink]);
    // They're real names: the shape follows.
    const again = await server.person("Bo", canvasId);
    await again.ask({ type: "colour.put", colour: { ...brand, value: "#00ff00" } });
    expect((await now(canvasId)).shapes.get([...shapes.keys()][0]!)!.fill).toBe("#00ff00");
  });

  it("go with them on Undo, but for those something else uses, and come back with Redo", async () => {
    const { canvasId, bo } = await two();
    const itemIds = idsOf(await bo.ask(page()));
    const [other] = (await add(bo, rect(200, { fill: BLUE, fillName: "i" }))) as [string];
    await bo.ask({ type: "items.delete", itemIds, colourIds: ["b", "i", "nobody's", 7 as never] });
    expect((await now(canvasId)).canvas.colours).toEqual([ink]);
    // Changed meanwhile: what's there stays as it is.
    await bo.ask({ type: "colour.put", colour: { ...ink, name: "Night" } });
    await bo.ask({ type: "items.restore", itemIds, colours: [brand, ink] });
    const { canvas, shapes } = await now(canvasId);
    expect(canvas.colours).toEqual([{ ...ink, name: "Night" }, brand]);
    expect(shapes.get(itemIds[0]!)).toMatchObject({ fill: RED, fillName: "b" });
    expect(shapes.has(other)).toBe(true);
  });

  it("stay when a frame has a value of its own for one, or nobody asked for them to go", async () => {
    const { canvasId, bo } = await two();
    const itemIds = idsOf(await bo.ask(page()));
    await add(bo, rect(300, { shapeType: "frame", ownColours: { b: BLUE } }));
    await bo.ask({ type: "items.delete", itemIds, colourIds: ["b"] });
    expect((await now(canvasId)).canvas.colours).toEqual([brand, ink]);
  });

  it("are left out when the canvas has that name by now: the items keep their colours", async () => {
    const { canvasId, bo } = await two();
    const theirs = { id: "t", name: "BRAND", value: "#ffffff" };
    await bo.ask({ type: "colour.put", colour: theirs });
    const [id] = idsOf(await bo.ask(page())) as [string];
    const { canvas, shapes } = await now(canvasId);
    expect(canvas.colours).toEqual([theirs, ink]);
    expect(shapes.get(id)!.fill).toBe(RED);
  });

  it("are left out when the canvas is full of them", async () => {
    const { canvasId, bo } = await two();
    const many = Array.from({ length: LIMITS.coloursMax - 1 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, value: RED }));
    await bo.ask(page({ colours: many }));
    await bo.ask(page());
    expect((await now(canvasId)).canvas.colours).toEqual([...many, brand]);
  });

  it("are refused, with the items, when one isn't a colour or there are too many", async () => {
    const { canvasId, bo } = await two();
    expect(errorOf(await bo.ask(page({ colours: [{ ...brand, value: "red" }] })))).toMatch(/like #3b82f6/);
    expect(errorOf(await bo.ask(page({ colours: "all" })))).toMatch(/At most 50/);
    expect(errorOf(await bo.ask(page({ colours: Array.from({ length: 51 }, (_, i) => ({ ...brand, id: `${i}`, name: `${i}` })) })))).toMatch(/At most 50/);
    const { canvas, shapes } = await now(canvasId);
    expect([canvas.colours, shapes.size]).toEqual([[], 0]);
  });

  it("don't come when the items don't", async () => {
    const { canvasId, bo } = await two();
    expect((await bo.ask(page({ items: [rect(0, { w: -5 })] }))).type).toBe("error");
    expect((await now(canvasId)).canvas.colours).toEqual([]);
  });
});

describe("set_colours", () => {
  type Colours = { colours: { name: string; color: string }[]; named: number; left: number };
  type Read = { colours: Colours["colours"]; frames: { id: string; colours?: object }[]; shapes: { id: string; style: { fill: string; stroke: string } }[] };
  /** A page in two colours, and an assistant. */
  async function page() {
    const all = await two();
    const [frame, a, b] = (await add(
      all.bo,
      { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 300, h: 200, text: "Shop" },
      rect(20, { fill: RED, stroke: BLUE }),
      rect(100, { fill: "#fe0000" }),
    )) as [string, string, string];
    const ada = await server.assistant(token);
    const set = (args: object) => ada.call("set_colours", { canvasId: all.canvasId, ...args }) as Promise<Colours>;
    const undo = () => ada.call("undo_last_change", { canvasId: all.canvasId });
    const shape = async (id: string) => (await now(all.canvasId)).shapes.get(id)!;
    return { ...all, frame, a, b, ada, set, undo, shape };
  }

  it("names what has a colour, near shades too, and is undone whole", async () => {
    const { canvasId, eve, a, b, set, undo, shape } = await page();
    await eve.settled();
    const from = eve.mark();
    const colours = [
      { name: "Brand", color: RED, replace: [RED, "#FE0000"] },
      { name: "Line", color: BLUE },
    ];
    expect(await set({ colours })).toMatchObject({ colours: [{ name: "Brand", color: RED }, { name: "Line", color: BLUE }], named: 2, left: 0 }); // prettier-ignore
    await eve.sees("canvas.upsert", (m) => m.canvas.colours.length === 2);
    await eve.settled();
    expect(lines(eve, from)).toEqual([
      ["colour.added", "Brand"],
      ["colour.added", "Line"],
    ]);
    const { colours: made } = (await now(canvasId)).canvas;
    expect(await shape(a)).toMatchObject({ fill: RED, fillName: made[0]!.id, strokeName: made[1]!.id });
    expect(await shape(b)).toMatchObject({ fill: RED, fillName: made[0]!.id }); // a near shade becomes it
    expect(await undo()).toMatchObject({ undone: 4, skipped: 0 });
    expect((await now(canvasId)).canvas.colours).toEqual([]);
    expect(await shape(a)).toMatchObject({ fill: RED, fillName: null, strokeName: null });
    expect(await shape(b)).toMatchObject({ fill: "#fe0000", fillName: null });
  });

  it("names what a linked copy's own fill fades to", async () => {
    const { bo, frame, a, set, shape } = await page();
    await bo.ask({ type: "component.make", shapeId: frame });
    const made = await bo.ask({ type: "component.copy", copies: [{ shapeId: frame, x: 500, y: 0 }] });
    if (made.type !== "items.added") throw new Error(made.type);
    const mine = made.items.map((i) => i.item).find((i) => "fill" in i && i.fill === RED)!.id;
    await bo.ask({ type: "shape.update", shapeId: mine, fill: "#00ff00", fade: "#abcdef" });
    expect(await set({ colours: [{ name: "Sky", color: "#abcdef" }] })).toMatchObject({ named: 1 });
    expect(await shape(mine)).toMatchObject({ fade: "#abcdef", fadeName: expect.any(String) as string });
    expect((await shape(a)).fadeName).toBeNull();
  });

  it("changes, renames and deletes, and undoes only what nobody has changed since", async () => {
    const { canvasId, bo, a, set, undo, shape } = await page();
    await set({ colours: [{ name: "Brand", color: RED }, { name: "Line", color: BLUE }] }); // prettier-ignore
    await set({ colours: [{ name: "brand", color: "#00FF00", newName: "Main" }, { name: "Line", remove: true }] }); // prettier-ignore
    expect(await shape(a)).toMatchObject({ fill: "#00ff00", stroke: BLUE });
    const main = (await now(canvasId)).canvas.colours;
    expect(main).toMatchObject([{ name: "Main", value: "#00ff00" }]);
    await bo.ask({ type: "colour.put", colour: { ...main[0]!, value: "#123456" } });
    expect(await undo()).toMatchObject({ undone: 1, skipped: 1 });
    expect((await now(canvasId)).canvas.colours.map((c) => [c.name, c.value])).toEqual([
      ["Main", "#123456"],
      ["Line", BLUE],
    ]);
    // Its name is another one's by then: it stays away.
    await set({ colours: [{ name: "Line", remove: true }] });
    await bo.ask({ type: "colour.put", colour: { id: "l2", name: "line", value: RED } });
    expect(await undo()).toMatchObject({ undone: 0, skipped: 1 });
  });

  it("gives a frame its own values, one by one, and puts back only those", async () => {
    const { canvasId, bo, ada, frame, a, set, undo, shape } = await page();
    await set({ colours: [{ name: "Brand", color: RED }, { name: "Line", color: BLUE }] }); // prettier-ignore
    expect(await set({ frames: [{ frame, colours: { brand: "#475569" } }] })).toMatchObject({ named: 0 });
    expect(await shape(a)).toMatchObject({ fill: "#475569", stroke: BLUE });
    const read = (await ada.call("get_canvas", { canvasId })) as Read;
    expect(read.colours).toEqual([{ name: "Brand", color: RED }, { name: "Line", color: BLUE }]); // prettier-ignore
    expect(read.frames[0]!.colours).toEqual({ Brand: "#475569" });
    expect(read.shapes.find((s) => s.id === a)!.style).toMatchObject({ fill: "Brand", stroke: "Line" });
    const line = (await now(canvasId)).canvas.colours[1]!.id;
    await bo.ask({ type: "shape.update", shapeId: frame, ownColours: { [line]: "#ffff00" } });
    expect(await undo()).toMatchObject({ undone: 1, skipped: 0 });
    expect(await shape(a)).toMatchObject({ fill: RED, stroke: "#ffff00" });
    // Taken away, and put back.
    await set({ frames: [{ frame, colours: { Line: null } }] });
    expect((await shape(frame)).ownColours).toBeNull();
    await undo();
    expect((await shape(frame)).ownColours).toEqual({ [line]: "#ffff00" });
  });

  it("leaves what's locked or in a linked copy, keeps to a frame, and takes no name off", async () => {
    const { canvasId, bo, frame, a, b, set, shape } = await page();
    const [outside] = (await add(bo, rect(900, { fill: RED }))) as [string];
    await bo.ask({ type: "component.make", shapeId: frame });
    const answer = await bo.ask({ type: "component.copy", copies: [{ shapeId: frame, x: 2000, y: 0 }] });
    const copyId = (answer as { items: { item: Shape }[] }).items.find(({ item }) => item.copyOf)!.item.id;
    await bo.ask({ type: "items.flags", items: [{ id: b, locked: true }] });
    expect(await set({ colours: [{ name: "Brand", color: RED, replace: [RED, "#fe0000"], in: frame }] })).toMatchObject({ named: 1, left: 1 });
    expect((await shape(outside)).fillName).toBeNull();
    expect((await shape(b)).fill).toBe("#fe0000");
    const { shapes } = await now(canvasId);
    const part = shapes.get(shapes.get(copyId)!.parts![a]!.id)!;
    expect(part).toMatchObject({ fill: RED, fillName: (await shape(a)).fillName });
    expect(shapes.get(copyId)!.parts![a]!.own).toEqual([]);
    expect(await set({ colours: [{ name: "Alarm", color: RED }] })).toMatchObject({ named: 1 }); // the one outside
    expect((await shape(a)).fillName).toBe(part.fillName);
  });

  it("leaves what another assistant is working on, and what a colour that has a name already only looks like", async () => {
    const { canvasId, bo, frame, a, b, set, shape } = await page();
    await (await server.assistant(grace)).call("claim_items", { canvasId, itemIds: [a] });
    expect(await set({ colours: [{ name: "Brand", color: RED, replace: [RED, "#fe0000"] }] })).toMatchObject({ named: 1, left: 1 });
    expect((await shape(a)).fillName).toBeNull();
    await bo.ask({ type: "shape.update", shapeId: a, fill: "#00ff00" });
    expect(await set({ colours: [{ name: "Brand", color: "#00ff00" }] })).toMatchObject({ named: 0, left: 0 });
    expect((await shape(b)).fill).toBe("#00ff00");
    // A linked copy's part is its component's to name.
    await bo.ask({ type: "component.make", shapeId: frame });
    await bo.ask({ type: "component.copy", copies: [{ shapeId: frame, x: 2000, y: 0 }] });
    await bo.ask({ type: "shape.update", shapeId: b, stroke: "#abcdef" });
    expect(await set({ colours: [{ name: "Line", color: "#abcdef" }] })).toMatchObject({ named: 1 });
  });

  it("changes nothing when any of it is wrong", async () => {
    const { canvasId, bo, frame, a, set } = await page();
    const good = { name: "Brand", color: RED };
    const why = (args: object) => set(args).then(() => "nothing", (err: Error) => err.message); // prettier-ignore
    expect(await why({})).toContain("Say which colours");
    expect(await why({ colours: [good, { name: "Line" }] })).toContain("There's no colour called Line yet: give its color");
    expect(await why({ colours: [good, { name: "Line", color: "blue" }] })).toContain("like #3b82f6");
    expect(await why({ colours: [good, { name: "Ink", color: BLUE, newName: "brand" }] })).toContain("called Brand already");
    expect(await why({ colours: [good, { name: "Line", remove: true }] })).toContain("only Brand");
    expect(await why({ colours: [good, { ...good, name: "Ink", in: a }] })).toContain("isn't a frame");
    expect(await why({ colours: [good], frames: [{ frame, colours: { Ink: RED } }] })).toContain("no colour called Ink");
    expect(await why({ colours: [good], frames: [{ frame, colours: { Brand: "blue" } }] })).toContain("must be a colour like");
    expect(await why({ colours: [good], frames: [{ frame: "gone", colours: { Brand: RED } }] })).toContain("no item with the id gone");
    await bo.ask({ type: "items.flags", items: [{ id: frame, locked: true }] });
    expect(await why({ colours: [good], frames: [{ frame, colours: { Brand: BLUE } }] })).toContain("locked");
    expect((await now(canvasId)).canvas.colours).toEqual([]);
    await (await server.person("Olga", canvasId)).ask({ type: "canvas.lock", canvasId, locked: true });
    expect(await why({ colours: [good] })).toContain("locked");
  });

  it("makes names work wherever a shape's colour goes", async () => {
    const { canvasId, ada, frame, a, set, undo, shape } = await page();
    await set({ colours: [{ name: "Brand", color: RED }, { name: "Paper", color: "#fffaf0" }] }); // prettier-ignore
    const id = async (name: string) => (await now(canvasId)).canvas.colours.find((c) => c.name === name)!.id;
    const paper = await id("Paper");
    const updated = await ada.call("update_item", { canvasId, itemId: a, style: { fill: "paper", stroke: null } });
    expect(updated).toMatchObject({ item: { style: { fill: "Paper", stroke: null } } });
    expect(await shape(a)).toMatchObject({ fill: "#fffaf0", fillName: paper });
    await undo();
    expect(await shape(a)).toMatchObject({ fill: RED, fillName: await id("Brand") });
    const one = (await ada.call("add_item", { canvasId, kind: "shape", x: 700, y: 0, style: { fill: "Brand" } })) as { item: { id: string } };
    expect(await shape(one.item.id)).toMatchObject({ fill: RED, fillName: await id("Brand") });
    const more = (await ada.call("add_items", { canvasId, items: [{ kind: "shape", x: 800, y: 0, text: "Hi", style: { textColor: "Paper" } }] })) as {
      items: { id: string }[];
    };
    expect(await shape(more.items[0]!.id)).toMatchObject({ textColor: "#fffaf0", textColorName: paper });
    await expect(ada.call("update_item", { canvasId, itemId: a, style: { fill: "Red" } })).rejects.toThrow(
      "There's no colour called Red on this canvas, only Brand, Paper. Give a colour like #3b82f6, or add the name with set_colours first.",
    );
    await ada.call("make_component", { canvasId, itemId: frame });
    await ada.call("add_linked_copies", { canvasId, copies: [{ component: frame, x: 3000, y: 0, changes: [{ item: a, fill: "Paper" }] }] });
    const { shapes } = await now(canvasId);
    const copy = [...shapes.values()].find((s) => s.copyOf === frame)!;
    expect(shapes.get(copy.parts![a]!.id)).toMatchObject({ fill: "#fffaf0", fillName: paper });
  });

  it("gives copies of a frame colours of their own", async () => {
    const { canvasId, ada, frame, a, set, undo } = await page();
    await set({ colours: [{ name: "Brand", color: RED }] });
    const copies = [{ name: "Calm", colours: { Brand: "#475569" } }, { name: "Fresh", colours: { brand: "#16a34a" }, changes: [{ item: a, style: { stroke: "Brand" } }] }]; // prettier-ignore
    const made = (await ada.call("copy_frame", { canvasId, frame, copies })) as { copies: { items: { id: string; of: string }[] }[] };
    const { shapes } = await now(canvasId);
    const button = (i: number) => shapes.get(made.copies[i]!.items.find((x) => x.of === a)!.id)!;
    expect(button(0)).toMatchObject({ fill: "#475569", stroke: BLUE });
    expect(button(1)).toMatchObject({ fill: "#16a34a", stroke: "#16a34a" });
    expect(shapes.get(a)!.fill).toBe(RED);
    await expect(ada.call("copy_frame", { canvasId, frame, copies: [{ name: "X", colours: { Ink: RED } }] })).rejects.toThrow("no colour called Ink");
    await undo();
    expect((await now(canvasId)).shapes.size).toBe(3);
    // On top of those the frame has.
    await set({ colours: [{ name: "Line", color: BLUE }], frames: [{ frame, colours: { Line: "#ffff00" } }] });
    await ada.call("copy_frame", { canvasId, frame, copies: [{ name: "Calm", colours: { Brand: "#475569" } }] });
    const own = [...(await now(canvasId)).shapes.values()].find((s) => s.text === "Calm")!.ownColours!;
    expect(Object.values(own).sort()).toEqual(["#475569", "#ffff00"]);
  });
});
