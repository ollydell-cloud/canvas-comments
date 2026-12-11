import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { Cursors, cleanCursorPoint } from "./cursors.js";

describe("cleanCursorPoint", () => {
  it("keeps finite points, rounded to 1/100", () => {
    expect(cleanCursorPoint({ x: 12.3456, y: -7.891 })).toEqual({ x: 12.35, y: -7.89 });
    expect(cleanCursorPoint({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it("turns -0 into 0", () => {
    expect(Object.is(cleanCursorPoint({ x: -0.001, y: 0 })!.x, 0)).toBe(true);
  });

  it("drops extra fields", () => {
    expect(cleanCursorPoint({ x: 1, y: 2, author: "Mallory" })).toEqual({ x: 1, y: 2 });
  });

  it.each([null, undefined, 3, "1,2", [], {}, { x: 1 }, { x: "1", y: 2 }, { x: NaN, y: 0 }, { x: 0, y: Infinity }])(
    "is null for %j",
    (value) => expect(cleanCursorPoint(value)).toBeNull(),
  );

  it("is null beyond the range", () => {
    expect(cleanCursorPoint({ x: LIMITS.cursorRange, y: 0 })).not.toBeNull();
    expect(cleanCursorPoint({ x: LIMITS.cursorRange + 1, y: 0 })).toBeNull();
    expect(cleanCursorPoint({ x: 0, y: -LIMITS.cursorRange - 1 })).toBeNull();
  });
});

describe("Cursors", () => {
  const authors = new Map([
    ["a", "Ann"],
    ["b", "Bob"],
    ["c", "Cy"],
  ]);
  const authorOf = (k: string) => authors.get(k);

  it("gives each connection its own stable id", () => {
    const cursors = new Cursors<string>();
    const a = cursors.idOf("a");
    expect(cursors.idOf("a")).toBe(a);
    expect(cursors.idOf("b")).not.toBe(a);
  });

  it("reports whether a position changed anything", () => {
    const cursors = new Cursors<string>();
    expect(cursors.set("a", { x: 1, y: 2 })).toBe(true);
    expect(cursors.set("a", { x: 1, y: 2 })).toBe(false);
    expect(cursors.set("a", { x: 1, y: 3 })).toBe(true);
    expect(cursors.set("a", null)).toBe(true);
    expect(cursors.set("a", null)).toBe(false);
  });

  it("lists the given connections' cursors, except one, with their authors", () => {
    const cursors = new Cursors<string>();
    cursors.set("a", { x: 1, y: 2 });
    cursors.set("b", { x: 3, y: 4 });
    cursors.set("c", { x: 5, y: 6 });
    expect(cursors.list(["a", "b"], authorOf, "a")).toEqual([{ id: cursors.idOf("b"), author: "Bob", x: 3, y: 4 }]);
  });

  it("leaves out connections without a cursor or an author", () => {
    const cursors = new Cursors<string>();
    cursors.set("a", { x: 1, y: 2 });
    cursors.set("z", { x: 1, y: 2 });
    expect(cursors.list(["a", "b", "z"], authorOf).map((c) => c.author)).toEqual(["Ann"]);
  });

  it("forgets a connection, and says whether it had a cursor showing", () => {
    const cursors = new Cursors<string>();
    const before = cursors.idOf("a");
    cursors.set("a", { x: 1, y: 2 });
    expect(cursors.forget("a")).toBe(true);
    expect(cursors.forget("a")).toBe(false);
    expect(cursors.list(["a"], authorOf)).toEqual([]);
    expect(cursors.idOf("a")).not.toBe(before);
  });
});
