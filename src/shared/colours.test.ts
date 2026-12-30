import { describe, expect, it } from "vitest";
import { byName, nameOf, namesThere, offNames, recoloured, sameField, sameName, unnamed, usesOf } from "./colours.js";

const brand = { id: "b", name: "Brand", value: "#ff0000" };
const ink = { id: "i", name: "Ink", value: "#111111" };
const both = [brand, ink];

describe("a shape's colours", () => {
  it("are what their names say, and stay when a name has been deleted", () => {
    const shape = { fill: "#00ff00", fillName: "b", stroke: "#222222", strokeName: "gone", textColor: "#111111", textColorName: "i" };
    expect(recoloured(shape, both)).toEqual({ fill: "#ff0000" });
    expect(recoloured({ ...shape, fill: "#ff0000" }, both)).toBeNull();
    expect(recoloured(shape, [])).toBeNull();
    expect(nameOf(shape, "stroke", both)).toBeUndefined();
    expect(nameOf(shape, "textColor", both)).toBe(ink);
  });

  it("lose their name for another colour, not for the same one", () => {
    const shape = { fill: "#ff0000", fillName: "b" };
    expect(offNames(shape, { fill: "#00ff00" })).toEqual({ fill: "#00ff00", fillName: null });
    expect(offNames(shape, { fill: null })).toEqual({ fill: null, fillName: null });
    expect(offNames(shape, { fill: "#ff0000" })).toEqual({ fill: "#ff0000" });
    expect(offNames(shape, { fill: "#111111", fillName: "i" })).toEqual({ fill: "#111111", fillName: "i" });
    expect(offNames(shape, { textColor: "#111111" })).toEqual({ textColor: "#111111", textColorName: null });
  });

  it("are the same from the same name, whatever they look like, and not when only they look the same", () => {
    expect(sameField("fill", { fill: "#1", fillName: "b" }, { fill: "#2", fillName: "b" })).toBe(true);
    expect(sameField("fill", { fill: "#1", fillName: "b" }, { fill: "#1", fillName: null })).toBe(false);
    expect(sameField("fill", { fill: "#1" }, { fill: "#1", fillName: null })).toBe(true);
    expect(sameField("fill", { fill: "#1" }, { fill: "#2" })).toBe(false);
    expect(sameField("text", { text: "a" }, { text: "a" })).toBe(true);
  });

  it("can take a new name where they look like it and have none", () => {
    expect(unnamed({ fill: "#ff0000", stroke: "#ff0000", textColor: "#ff0000", strokeName: "b", textColorName: "gone" }, "#ff0000", both)).toEqual([
      "fill",
      "textColor",
    ]);
  });
});

describe("a canvas's named colours", () => {
  it("are counted once a shape, and listed by name", () => {
    expect([...usesOf([{ fillName: "b", strokeName: "b" }, { textColorName: "b", fillName: "gone" }, {}], both)]).toEqual([
      ["b", 2],
      ["i", 0],
    ]);
    const list = ["Blue 10", "ink", "Blue 2"].map((name) => ({ id: name, name, value: "#000000" }));
    expect(byName(list).map((c) => c.name)).toEqual(["Blue 2", "Blue 10", "ink"]);
    expect(sameName("Brand", "bRAND")).toBe(true);
    expect(sameName("Bla", "Blå")).toBe(false);
  });

  it("are left alone when pasted shapes have none", () => {
    const plain = { fill: "#ff0000", fillName: null };
    expect(namesThere(plain, both, both)).toBe(plain);
  });
});
