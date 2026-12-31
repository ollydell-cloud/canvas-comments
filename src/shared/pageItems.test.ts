import { describe, expect, it } from "vitest";
import { type PageBox, type PageItem, pageItems, type PageNode, type PageText } from "./pageItems.js";

const box = (x: number, y: number, w: number, h: number, more: Partial<PageBox> = {}): PageBox => ({
  kind: "box",
  x,
  y,
  w,
  h,
  fill: null,
  line: null,
  radius: 0,
  round: false,
  rotation: 0,
  onPicture: false,
  kids: [],
  ...more,
});
const words = (x: number, y: number, w: number, h: number, more: Partial<PageText> = {}): PageText => ({
  kind: "text",
  x,
  y,
  w,
  h,
  text: "Fresh bread",
  fontSize: 16,
  bold: 400,
  color: "#111111",
  align: "left",
  rotation: 0,
  lines: 1,
  longest: Math.min(w, 80),
  ...more,
});
const picture = (x: number, y: number, w: number, h: number): PageNode => ({ kind: "picture", x, y, w, h, picture: 0, name: "Loaf" });
const page = (kids: PageNode[], w = 1280, h = 800) => pageItems(box(0, 0, w, h, { fill: "#ffffff", kids }), "Bakery");

const place = ({ x, y, w, h }: PageItem) => [x, y, w, h];
const types = (items: PageItem[]) => items.map((i) => (i.kind === "shape" ? i.fields.type : i.kind));
const fields = (item: PageItem | undefined) => (item?.kind === "shape" ? item.fields : null);

describe("pageItems", () => {
  it("makes a frame named after the page, and puts what's on it where it was", () => {
    const items = page([words(20, 10, 300, 20), picture(500, 333.33, 200, 100), box(900, 20, 50, 60, { fill: "#ff0000", radius: 8 })]);
    expect(types(items)).toEqual(["frame", "text", "picture", "rect"]);
    expect(items.map(place)).toEqual([
      [0, 0, 1280, 800],
      [20, 10, 300, 20],
      [500, 333.3, 200, 100],
      [900, 20, 50, 60],
    ]);
    expect(fields(items[0])).toMatchObject({ text: "Bakery", fill: "#ffffff", layout: null });
    expect(fields(items[3])).toMatchObject({ fill: "#ff0000", stroke: null, radius: 8 });
  });

  it("keeps a box's fade: a plain one, one with words, a frame, and one round a frame that shows nothing", () => {
    const fade = { fade: "#0000ff", fadeOpacity: 1, fadeAngle: 90, fadeFrom: 0, fadeTo: 100 };
    const has = { fill: "#ff0000", fade };
    expect(fields(page([box(0, 0, 40, 30, has)])[1])).toMatchObject({ type: "rect", fill: "#ff0000", ...fade });
    expect(fields(page([box(0, 0, 200, 60, { ...has, kids: [words(50, 20, 100, 20, { align: "center", longest: 100 })] })])[1])).toMatchObject({
      text: "Fresh bread",
      ...fade,
    });
    const two = [words(10, 10, 80, 20), picture(200, 200, 50, 50)];
    expect(fields(page([box(0, 0, 400, 300, { ...has, kids: two }), picture(600, 0, 50, 50)])[1])).toMatchObject({ type: "frame", ...fade });
    // Round a row as large as itself, that has no colour: the row is the one frame, and fades.
    const row = box(0, 0, 400, 80, { kids: [picture(10, 10, 60, 60), picture(80, 10, 60, 60), picture(150, 10, 60, 60)] });
    const [, one] = page([box(0, 0, 400, 80, { ...has, kids: [row] }), picture(600, 0, 50, 50)]);
    expect(fields(one)).toMatchObject({ type: "frame", fill: "#ff0000", ...fade });
    // Of the page itself, though it's all there is.
    expect(fields(pageItems(box(0, 0, 400, 300, { ...has, kids: [box(20, 20, 300, 200, { kids: two })] }), "Page")[0])).toMatchObject({
      fill: "#ff0000",
      ...fade,
    });
  });

  it("keeps a see-through box as it is, but not where what's behind it isn't there any more", () => {
    const clear = { fill: "#777777", clear: { color: "#111111", opacity: 0.6 } };
    const seen = { fill: "#111111", fillOpacity: 0.6 };
    const over = (more: Partial<PageBox>) => page([picture(0, 0, 400, 300), box(0, 0, 400, 300, { ...clear, ...more })]);
    expect(fields(over({})[2])).toMatchObject({ type: "rect", ...seen });
    expect(fields(over({ kids: [words(150, 140, 100, 20, { align: "center", longest: 100 })] })[2])).toMatchObject({
      type: "rect",
      text: "Fresh bread",
      ...seen,
    });
    // The page itself, and one that fills a box with another colour, whose place it takes.
    const all = { ...clear, kids: [words(10, 10, 80, 20), picture(200, 200, 50, 50)] };
    expect(fields(pageItems(box(0, 0, 400, 300, { fill: "#ffffff", kids: [box(0, 0, 400, 300, all)] }), "Page")[0])).not.toHaveProperty("fillOpacity");
    const [, both] = page([box(0, 0, 400, 300, { fill: "#ff0000", kids: [box(0, 0, 400, 300, all)] }), picture(600, 0, 50, 50)]);
    expect(fields(both)).toMatchObject({ type: "frame", fill: "#777777", fillOpacity: 1 });
  });

  it("never makes a frame of what lies over a picture, which would cover it", () => {
    const panel = (x: number) => box(x, 100, 300, 100, { fill: "#222222", kids: [box(x + 10, 110, 200, 80, { fill: "#ffffff", kids: [words(x + 20, 120, 80, 20), words(x + 20, 160, 80, 20)] })] }); // prettier-ignore
    // Over it, beside it, and before it.
    expect(types(page([picture(0, 0, 400, 300), panel(50)]))).toEqual(["frame", "picture", "rect", "rect", "text", "text"]);
    expect(types(page([picture(0, 0, 400, 300), panel(400)]))).toEqual(["frame", "picture", "frame", "frame", "text", "text"]);
    expect(types(page([panel(50), picture(0, 150, 400, 300)]))).toEqual(["frame", "frame", "frame", "text", "text", "picture"]);
    // A box with a picture in it can be one.
    const card = box(50, 50, 300, 300, { fill: "#222222", kids: [picture(50, 50, 300, 200), words(60, 260, 80, 20)] });
    expect(types(page([card, words(600, 0, 80, 20)]))).toEqual(["frame", "frame", "picture", "text", "text"]);
  });

  it("keeps text in the nearest look a canvas has, with room for its lines", () => {
    const [, text] = page([words(20, 100, 200.4, 40, { lines: 2, fontSize: 19.6, bold: 500, color: "#c0ffee", align: "right" }), picture(600, 5, 50, 50)]);
    expect(fields(text)).toMatchObject({ fontSize: 20, fontWeight: 600, textColor: "#c0ffee", align: "right" });
    // Two lines of 20 are 50 high: 5 more above and below. The width is never rounded down, which would break a line.
    expect(place(text!)).toEqual([20, 95, 201, 50]);
  });

  it("makes a button one item, with its text in it", () => {
    const button = (text: Partial<PageText>, tx: number, tw: number) =>
      page([picture(0, 0, 90, 90), box(200, 300, 120, 40, { fill: "#0000ff", radius: 20, kids: [words(tx, 310, tw, 20, text)] })]);
    const one = button({ align: "center" }, 220, 80);
    expect(types(one)).toEqual(["frame", "picture", "rect"]);
    expect(fields(one[2])).toMatchObject({ text: "Fresh bread", align: "center", fill: "#0000ff", radius: 20 });
    // The text isn't in its middle: two items.
    expect(types(button({ y: 302 }, 220, 80))).toEqual(["frame", "picture", "frame", "text"]);
    expect(types(button({}, 201, 80))).toEqual(["frame", "picture", "frame", "text"]);
  });

  it("finds a column, a row and a grid, and their spaces", () => {
    const layoutOf = (kids: PageNode[], w: number, h: number) =>
      fields(page([picture(1200, 700, 50, 50), box(10, 10, w, h, { fill: "#eeeeee", kids })])[2])?.layout;
    const card = (x: number, y: number, w = 100, h = 50) => box(x, y, w, h, { fill: "#ffffff" });
    expect(layoutOf([card(30, 30, 200), card(30, 92, 200)], 240, 152)).toMatchObject({ direction: "column", gap: 12, padding: 20, length: "fit" });
    expect(layoutOf([card(30, 30), card(142, 30), card(254, 30)], 364, 90)).toMatchObject({ direction: "row", gap: 12, padding: 20, length: "fit" });
    expect(layoutOf([card(30, 30), card(1000, 30)], 1110, 90)).toMatchObject({ direction: "row", length: "fixed", justify: "between" });
    expect(layoutOf([card(20, 20), card(130, 20), card(20, 80), card(130, 80)], 230, 130)).toMatchObject({
      direction: "row",
      wrap: true,
      gap: 10,
      padding: 10,
    });
    // Unequal spaces, in no order: as they are.
    expect(layoutOf([card(30, 30, 200), card(30, 92, 150), card(77, 190, 200)], 300, 300)).toBeNull();
  });

  it("leaves out boxes nobody sees, unless they keep a row together", () => {
    const loose = [words(40, 40, 100, 20), words(300, 77, 100, 20), words(41, 160, 100, 20)];
    expect(types(page([picture(900, 0, 50, 50), box(30, 30, 500, 200, { kids: loose })]))).toEqual(["frame", "picture", "text", "text", "text"]);
    const row = [words(30, 30, 100, 20), words(140, 30, 100, 20)];
    const items = page([picture(900, 500, 50, 50), box(30, 30, 210, 20, { kids: row })]);
    expect(types(items)).toEqual(["frame", "picture", "frame", "text", "text"]);
    expect(fields(items[2])).toMatchObject({ text: "", fill: "#ffffff", strokeWidth: 0, layout: { direction: "row", gap: 10 } });
  });

  it("doesn't cover a picture with a frame", () => {
    const over = box(100, 100, 400, 300, {
      onPicture: true,
      kids: [picture(100, 100, 400, 300), box(120, 120, 200, 60, { line: { color: "#ffffff", width: 2 }, kids: [words(200, 121, 80, 20)] })],
    });
    const items = page([words(0, 0, 100, 20), over]);
    expect(types(items)).toEqual(["frame", "text", "picture", "rect", "text"]);
    expect(fields(items[3])).toMatchObject({ fill: null, stroke: "#ffffff", strokeWidth: 2 });
  });

  it("is only as large as the page's one part", () => {
    const items = page([box(240, 0, 800, 300, { kids: [words(260, 20, 100, 20), picture(700, 111, 50, 50)] })]);
    expect(place(items[0]!)).toEqual([240, 0, 800, 300]);
    expect(fields(items[0])).toMatchObject({ text: "Bakery", fill: "#ffffff" });
  });

  it("answers only a frame for an empty page", () => {
    expect(types(page([]))).toEqual(["frame"]);
    expect(types(page([box(0, 0, 500, 100, { kids: [box(0, 0, 10, 10)] })]))).toEqual(["frame"]);
  });
});
