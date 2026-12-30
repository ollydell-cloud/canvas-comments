import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type Canvas, LIMITS, type NamedColour, type NewItemMessage, type ServerMessage, type Shape } from "../shared/protocol.js";
import { type Person, TestServer } from "./testkit.js";

/** Named colours (colourMessages.ts, followColours() in index.ts), over real connections to the whole server. */

let server: TestServer;
let token: string;
beforeAll(async () => {
  server = await TestServer.start();
  token = (await server.tokens({ Ada: "edit" })).Ada!;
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
