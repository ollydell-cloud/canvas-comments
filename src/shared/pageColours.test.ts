import { describe, expect, it } from "vitest";
import { pageColours, type PageVariable, withPageNames } from "./pageColours.js";
import { LIMITS, type NamedColour, type NewItemMessage } from "./protocol.js";

const RED = "#ff0000";
const BLUE = "#0000ff";
/** The names of colours that are each used once, by the one variable they have. */
const names = (...variables: string[]) => {
  const value = (i: number) => `#0000${(i + 16).toString(16)}`;
  return pageColours(
    new Map(variables.map((_, i) => [value(i), variables.length - i])),
    variables.map((variable, i) => ({ variable, value: value(i), uses: variables.length - i })),
  ).map((c) => c.name);
};
/** The name of one colour, used `places` times. */
const nameOf = (places: number, ...variables: [variable: string, uses: number][]) =>
  pageColours(
    new Map([[RED, places]]),
    variables.map(([variable, uses]): PageVariable => ({ variable, value: RED, uses })),
  )[0]?.name;

describe("a page's names for its colours", () => {
  it.each([
    ["--brand", "Brand"],
    ["--color-primary", "Primary"],
    ["--clr-page-bg", "Page background"],
    ["--buttonHover", "Button hover"],
    ["--btn_fg", "Button text"],
    ["--gray-500", "Gray 500"],
    ["--color", "Text"],
    ["--theme-color", "Text"],
  ])("%s is %s", (variable, name) => expect(names(variable)).toEqual([name]));

  it("leaves out the word a framework begins all of them with, but not one that says what they're for", () => {
    expect(names("--bs-primary", "--bs-body-bg", "--bs-border", "--ink")).toEqual(["Primary", "Body background", "Border", "Ink"]);
    expect(names("--acme-ui-card", "--acme-ui-line", "--acme-ui-text")).toEqual(["Card", "Line", "Text"]);
    expect(names("--brand-dark", "--brand-light", "--brand-soft")).toEqual(["Brand dark", "Brand light", "Brand soft"]);
    expect(names("--card-top", "--card-end")).toEqual(["Card top", "Card end"]); // two may be chance
  });

  it("chooses of those most of its places use: one that says what it's for, then the most used, then the shorter", () => {
    expect(nameOf(5, ["--b", 1], ["--accent-line", 4])).toBe("Accent line");
    expect(nameOf(5, ["--c9", 5], ["--warning", 3])).toBe("Warning");
    expect(nameOf(5, ["--color-white", 5], ["--card", 3])).toBe("Card");
    expect(nameOf(5, ["--color-white", 5], ["--card", 2])).toBe("White");
    expect(nameOf(5, ["--ink", 4], ["--shared", 5])).toBe("Shared");
    expect(nameOf(5, ["--warning-text", 5], ["--warning", 5])).toBe("Warning");
  });

  it("leaves a colour without a name that's mostly written as itself, unless it's a main one", () => {
    expect(nameOf(5, ["--header", 2])).toBeUndefined();
    expect(nameOf(4, ["--header", 2])).toBe("Header");
    expect(nameOf(5, ["--header", 0], ["--color-primary", 0])).toBe("Primary");
    expect(nameOf(0, ["--header", 0])).toBeUndefined();
  });

  it("gives two colours with one name each their own, and has the most used first", () => {
    const value = { variable: "--text", value: RED, uses: 2 };
    const colours = pageColours(
      new Map([
        [BLUE, 1],
        [RED, 2],
      ]),
      [value, { variable: "--color-text", value: BLUE, uses: 1 }],
    );
    expect(colours).toEqual([
      { name: "Text", value: RED },
      { name: "Text 2", value: BLUE },
    ]);
  });

  it("keeps names and their number within what a canvas takes", () => {
    const long = `--${"very-".repeat(20)}long`;
    expect(names(long)[0]!.length).toBeLessThanOrEqual(LIMITS.colourNameMax);
    expect(names(...Array.from({ length: LIMITS.coloursMax + 5 }, (_, i) => `--c${i}`))).toHaveLength(LIMITS.coloursMax);
  });
});

describe("a page's items with its names", () => {
  const frame: NewItemMessage = { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 100, h: 100, fill: BLUE, stroke: BLUE };
  const text: NewItemMessage = { type: "shape.create", shapeType: "text", x: 0, y: 0, w: 10, h: 10, text: "Hi", textColor: RED };
  const image: NewItemMessage = { type: "image.create", x: 0, y: 0, w: 10, h: 10, file: "a.png", name: "" };
  const page = [
    { name: "Page", value: BLUE },
    { name: "Ink", value: RED },
    { name: "Unused", value: "#123456" },
  ];
  const put = (...canvas: NamedColour[]) => {
    let n = 0;
    return withPageNames([frame, text, image], page, canvas, () => `new${++n}`);
  };

  it("brings the names its items use, and only those", () => {
    expect(put()).toEqual({
      items: [{ ...frame, fillName: "new1", strokeName: "new1" }, { ...text, textColorName: "new2" }, image],
      colours: [
        { id: "new2", name: "Ink", value: RED },
        { id: "new1", name: "Page", value: BLUE },
      ],
    });
  });

  it("uses the canvas's own of the same name, or of the same value", () => {
    expect(put({ id: "a", name: "page", value: BLUE }, { id: "b", name: "Body text", value: RED })).toEqual({
      items: [{ ...frame, fillName: "a", strokeName: "a" }, { ...text, textColorName: "b" }, image],
      colours: [],
    });
  });

  it("keeps the page's own value on its frame where the canvas has another for that name", () => {
    const { items, colours } = put({ id: "a", name: "Page", value: "#ffffff" });
    expect(items[0]).toEqual({ ...frame, fillName: "a", strokeName: "a", ownColours: { a: BLUE } });
    expect(items[1]).toEqual({ ...text, textColorName: "new1" });
    expect(colours).toEqual([{ id: "new1", name: "Ink", value: RED }]);
  });

  it("never has two of the page's colours be one of the canvas's", () => {
    // Page is taken with a value of the page's own: Ink, which looks like the canvas's, can't be it too.
    const { items, colours } = put({ id: "a", name: "Page", value: RED });
    expect(items[1]).toEqual({ ...text, textColorName: "new1" });
    expect(colours).toEqual([{ id: "new1", name: "Ink", value: RED }]);
  });

  it("brings no more than there's room for, and nothing when the page has no names", () => {
    const many = Array.from({ length: LIMITS.coloursMax - 1 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, value: "#abcdef" }));
    const { items, colours } = put(...many);
    expect(colours).toEqual([{ id: "new1", name: "Page", value: BLUE }]);
    expect(items[1]).toEqual(text);
    expect(withPageNames([frame, text], [], many, () => "x")).toEqual({ items: [frame, text], colours: [] });
  });
});
