import { describe, expect, it } from "vitest";
import { netSteps, unchangedSince, undoFields } from "./agentUndo.js";

const shape = { x: 0, y: 0, w: 200, h: 100, z: 1, text: "Sign up", style: { shapeType: "rect", fill: "#eee", textColor: "#999" } };
const styled = (style: object, over: object = {}) => ({ ...shape, ...over, style: { ...shape.style, ...style } });

describe("undoFields", () => {
  it("puts a colour back with the name it came from, or neither", () => {
    const styled = (fill: string, fillName: string | null) => ({ ...shape, style: { ...shape.style, fill, fillName } });
    const [before, after] = [styled("#f00", "brand"), styled("#0f0", null)];
    expect(undoFields(before, after, after)).toEqual({ fields: before, kept: false });
    // The name is another colour where it is now: that's nobody's change to it.
    expect(undoFields(after, before, styled("#00f", "brand"))).toEqual({ fields: after, kept: false });
    // Someone gave it another colour since: the name doesn't come back over that.
    expect(undoFields(before, after, styled("#00f", null))).toEqual({ fields: null, kept: true });
  });

  it("puts back a frame's own colours one by one, as a change to them", () => {
    const own = (ownColours: Record<string, string> | null) => ({ ...shape, ownColours });
    expect(undoFields(own(null), own({ b: "#f00" }), own({ b: "#f00", i: "#111" }))).toEqual({ fields: { ...shape, ownColours: { b: null } }, kept: false });
    expect(undoFields(own({ b: "#0f0", i: "#111" }), own({ i: "#222" }), own({ i: "#333" }))).toEqual({
      fields: { ...shape, ownColours: { b: "#0f0" } },
      kept: true,
    });
    // Something else changed: nothing is said of them.
    expect(undoFields({ ...own({ b: "#f00" }), x: 5 }, own({ b: "#f00" }), own({ b: "#f00" }))).toEqual({ fields: { ...shape, x: 5 }, kept: false });
  });

  it("puts back what was changed when nobody has changed the item since", () => {
    const after = styled({ fill: "#00f" }, { x: 50, y: 60 });
    expect(undoFields(shape, after, after)).toEqual({ fields: shape, kept: false });
  });

  it("keeps what others changed since: the fill goes back, the text's colour stays", () => {
    const after = styled({ fill: "#00f" });
    const current = styled({ fill: "#00f", textColor: "#fff" }, { x: 10, y: 0, text: "Join" });
    expect(undoFields(shape, after, current)).toEqual({ fields: styled({ textColor: "#fff" }, { x: 10, y: 0, text: "Join" }), kept: false });
  });

  it("leaves what was changed again, and says so", () => {
    const after = styled({ fill: "#00f" }, { text: "Join" });
    const current = styled({ fill: "#0f0" }, { text: "Join" });
    expect(undoFields(shape, after, current)).toEqual({ fields: styled({ fill: "#0f0" }), kept: true });
    expect(undoFields(shape, styled({ fill: "#00f" }), current)).toEqual({ fields: null, kept: true });
  });

  it("treats a place as one thing, and a size too", () => {
    const after = { ...shape, x: 50, y: 50, w: 300, h: 100 };
    const current = { ...after, y: 80 }; // moved since, down only
    expect(undoFields(shape, after, current)).toEqual({ fields: { ...shape, x: 50, y: 80 }, kept: true });
  });

  it("has nothing to do when the change changed none of the fields", () => {
    expect(undoFields(shape, shape, shape)).toEqual({ fields: null, kept: false });
  });

  it("puts a replaced 3D model back with its look, unless its look was changed since", () => {
    const chair = {
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      model: "chair",
      part: null,
      piece: null,
      look: { color: null, materials: { legs: "oak" } as Record<string, string> },
    };
    const sofa = { ...chair, model: "sofa", look: { color: null, materials: { seat: "wool" } } };
    expect(undoFields(chair, sofa, { ...sofa, x: 5 })).toEqual({ fields: { ...chair, x: 5 }, kept: false });
    const redone = { ...sofa, look: { color: null, materials: { seat: "leather" } } };
    expect(undoFields(chair, sofa, redone)).toEqual({ fields: null, kept: true });
  });
});

describe("unchangedSince", () => {
  it("ignores who saved it last and when, and nothing else", () => {
    const item = { id: "a", text: "Hi", updatedAt: "1", updatedBy: "Ada" };
    expect(unchangedSince(item, { ...item, updatedAt: "2", updatedBy: "Bo" })).toBe(true);
    expect(unchangedSince(item, { ...item, text: "Hello" })).toBe(false);
  });
});

describe("netSteps", () => {
  const at = (text: string, over: object = {}) => ({ item: { id: "a", text, deletedAt: null as string | null, updatedBy: "Ada", ...over } });

  it("joins an answer's changes to one item, and keeps other items apart", () => {
    const other = { before: null, after: at("b", { id: "b" }) };
    const steps = [{ before: at("1"), after: at("2") }, other, { before: at("2", { updatedBy: "x" }), after: at("3") }];
    expect(netSteps(steps)).toEqual([{ before: at("1"), after: at("3") }, other]);
  });

  it("takes an item added and then edited as added", () => {
    expect(
      netSteps([
        { before: null, after: at("") },
        { before: at(""), after: at("Buy") },
      ]),
    ).toEqual([{ before: null, after: at("Buy") }]);
  });

  it("doesn't join across someone else's change", () => {
    const steps = [
      { before: at("1"), after: at("2") },
      { before: at("Bo's"), after: at("3") },
    ];
    expect(netSteps(steps)).toEqual(steps);
  });

  it("leaves out what was added and deleted again", () => {
    const gone = at("", { deletedAt: "now" });
    expect(
      netSteps([
        { before: null, after: at("") },
        { before: at(""), after: gone },
      ]),
    ).toEqual([]);
    expect(netSteps([{ before: at("1"), after: at("1", { deletedAt: "now" }) }])).toHaveLength(1);
  });
});
