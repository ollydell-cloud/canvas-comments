import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { NOTHING, type Selection, type SelectKind, toggled, withOne, withSeveral, withThese } from "./selection.js";

const note: Selection = { ...NOTHING, one: { kind: "note", id: "n" } };
const kinds = new Map<string, SelectKind>([
  ["n", "note"],
  ["s", "shape"],
  ["m", "model"],
]);
const none: ReadonlySet<string> = new Set();

describe("withOne", () => {
  it("selects an item in place of another kind's, or of several", () => {
    expect(withOne(note, "shape", "s")).toEqual({ ...NOTHING, one: { kind: "shape", id: "s" } });
    expect(withOne(withSeveral(["n", "m"]), "shape", "s")).toEqual({ ...NOTHING, one: { kind: "shape", id: "s" } });
  });

  it("closes what was open on another item, and keeps it open on the same one", () => {
    const model: Selection = { ...withOne(NOTHING, "model", "m"), modelEditor: true };
    expect(withOne(model, "model", "m")).toBe(model);
    expect(withOne(model, "model", "m2").modelEditor).toBe(false);
    const text: Selection = { ...withOne(NOTHING, "shape", "s"), writing: "s" };
    expect(withOne(text, "shape", "s")).toBe(text);
    expect(withOne(text, "note", "n").writing).toBeNull();
  });

  it("with no id lets go of an item of that kind only", () => {
    expect(withOne(note, "note", null)).toEqual(NOTHING);
    expect(withOne(note, "shape", null)).toBe(note);
    const several = withSeveral(["n", "s"]);
    expect(withOne(several, "note", null)).toBe(several);
  });
});

describe("withThese", () => {
  it("selects several together, one on its own, and nothing for none", () => {
    expect(withThese(note, ["n", "s"], kinds, none)).toEqual(withSeveral(["n", "s"]));
    expect(withThese(withSeveral(["n", "s"]), ["s"], kinds, none).one).toEqual({ kind: "shape", id: "s" });
    expect(withThese(note, [], kinds, none)).toEqual(NOTHING);
  });

  it("leaves out locked items and ones that aren't on the canvas", () => {
    expect(withThese(NOTHING, ["n", "gone", "s", "m"], kinds, new Set(["s"]))).toEqual(withSeveral(["n", "m"]));
  });

  it("takes no more than can be changed at once", () => {
    const many = Array.from({ length: LIMITS.batchMax + 5 }, (_, i) => `i${i}`);
    expect(withThese(NOTHING, many, new Map(many.map((id) => [id, "note"])), none).several).toHaveLength(LIMITS.batchMax);
  });
});

it("toggled adds an id, or takes it out", () => {
  expect(toggled(["n"], "s")).toEqual(["n", "s"]);
  expect(toggled(["n", "s"], "n")).toEqual(["s"]);
});
