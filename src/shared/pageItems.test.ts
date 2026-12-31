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

  it("never makes a text a hair too narrow, by itself or in a box", () => {
    // As browsers measure: in 64ths.
    const blog = { text: "Blog", longest: 34.046875 };
    expect(page([words(20, 10, 34.046875, 20, blog)])[1]!.w).toBe(35);
    expect(page([words(20, 10, 300, 20, { longest: 300.000001 })])[1]!.w).toBe(300);
    const button = page([box(0, 0, 50.046875, 40, { fill: "#ff0000", kids: [words(8, 10, 34.046875, 20, { ...blog, align: "center" })] })])[1]!;
    expect([fields(button)?.text, button.w]).toEqual(["Blog", 51]);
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

describe("what a page cuts off", () => {
  const clips = [20, 20, 20, 20] as const;
  const cutOf = (item: PageItem | undefined) => (item?.kind === "picture" ? item.cut : null);
  /** Something else on the page, so that the first isn't all of it. */
  const other = words(900, 700, 100, 20);

  it("a picture with round corners is one round picture", () => {
    const [, round] = page([{ ...picture(20, 20, 96, 96), corners: [48, 48, 48, 48] } as PageNode, other]);
    expect(cutOf(round)).toEqual({ whole: { x: 20, y: 20, w: 96, h: 96 }, corners: [48, 48, 48, 48] });
    expect(cutOf(page([picture(20, 20, 96, 96), other])[1])).toBeUndefined();
  });

  it("a box nobody sees cuts its picture, and adds no frame", () => {
    const items = page([box(20, 20, 100, 100, { radius: 50, clips: [50, 50, 50, 50], kids: [picture(0, 10, 160, 120)] }), other]);
    expect(types(items)).toEqual(["frame", "picture", "text"]);
    expect(place(items[1]!)).toEqual([20, 20, 100, 100]);
    expect(cutOf(items[1])).toEqual({ whole: { x: 0, y: 10, w: 160, h: 120 }, corners: [50, 50, 50, 50] });
    // Twice: only what's in both, with the corners it reaches.
    const row = box(20, 20, 300, 100, {
      clips,
      kids: [box(20, 20, 60, 100, { clips: [0, 0, 0, 0], kids: [picture(20, 20, 200, 100)] }), picture(290, 20, 90, 100)],
    });
    const [first, last] = page([row, other]).filter((i) => i.kind === "picture");
    expect([place(first!), cutOf(first)?.corners]).toEqual([
      [20, 20, 60, 100],
      [20, 0, 0, 20],
    ]);
    expect(cutOf(first)?.whole).toEqual({ x: 20, y: 20, w: 200, h: 100 });
    expect([place(last!), cutOf(last)?.corners]).toEqual([
      [290, 20, 30, 100],
      [0, 15, 15, 0],
    ]);
  });

  it("a card cuts off what's in it itself, when something would show that", () => {
    const card = (more: Partial<PageBox>, ...kids: PageNode[]) => page([box(20, 20, 300, 200, { fill: "#fef3c7", radius: 20, clips, kids, ...more }), other]);
    const photo = picture(20, 20, 300, 120);
    const [, frame, inside] = card({}, photo, words(36, 160, 200, 20));
    expect(fields(frame)).toMatchObject({ type: "frame", clips: true, radius: 20 });
    expect(cutOf(inside)).toBeUndefined();
    expect(fields(card({}, box(20, 20, 300, 40, { fill: "#c2410c" }), words(36, 160, 200, 20))[1])).toMatchObject({ clips: true });
    expect(fields(card({}, picture(60, 60, 100, 80), words(36, 160, 200, 20))[1])).not.toHaveProperty("clips");
    expect(fields(card({ clips: undefined }, photo, words(36, 160, 200, 20))[1])).not.toHaveProperty("clips");
    // Words are a little too wide here: not for them.
    expect(fields(card({}, words(36, 60, 290, 20), words(36, 160, 200, 20))[1])).not.toHaveProperty("clips");
    // Inside its outline. What isn't in the frame, as its middle is outside, is cut itself.
    const wide = card({ line: { color: "#000000", width: 4 } }, picture(24, 24, 292, 100), picture(280, 130, 200, 50));
    expect(fields(wide[1])).toMatchObject({ clips: true, strokeWidth: 4 });
    expect([place(wide[3]!), cutOf(wide[3])?.corners]).toEqual([
      [280, 130, 36, 50],
      [0, 0, 0, 0],
    ]);
  });

  it("does so in one frame, whichever of two boxes of the same size has the corners, the colour and the layout", () => {
    const band = box(20, 20, 300, 40, { fill: "#c2410c" });
    const inner = (more: Partial<PageBox>) => box(20, 20, 300, 100, { kids: [band, words(20, 64, 300, 20)], ...more });
    for (const both of [
      box(20, 20, 300, 100, { radius: 20, clips, kids: [inner({ fill: "#fef3c7" })] }),
      box(20, 20, 300, 100, { fill: "#fef3c7", radius: 20, clips, kids: [inner({})] }),
    ]) {
      const items = page([both, other]);
      expect(types(items)).toEqual(["frame", "frame", "rect", "text", "text"]);
      expect(fields(items[1])).toMatchObject({ fill: "#fef3c7", radius: 20, clips: true });
    }
  });

  it("has no layout when something in it is larger than it", () => {
    const [, frame] = page([box(20, 20, 200, 140, { line: { color: "#1d4ed8", width: 4 }, clips, kids: [picture(24, 24, 240, 200)] }), other]);
    expect(fields(frame)).toMatchObject({ clips: true, layout: null });
  });

  it("cuts the picture when the card would cut off a label that lies over its corner", () => {
    const card = box(20, 20, 300, 200, { fill: "#fef3c7", radius: 20, clips, kids: [picture(20, 20, 300, 120), words(36, 160, 200, 20)] });
    const label = box(270, 10, 60, 24, { fill: "#dc2626", radius: 12 });
    const items = page([box(20, 20, 300, 200, { kids: [card, label] }), other]);
    const frame = items.find((i) => fields(i)?.fill === "#fef3c7");
    expect(fields(frame)).not.toHaveProperty("clips");
    expect(cutOf(items.find((i) => i.kind === "picture"))?.corners).toEqual([20, 20, 0, 0]);
  });

  it("isn't covered by what's cut off, so a box beside it is still a frame", () => {
    const beside = box(330, 20, 200, 100, { fill: "#fef3c7", kids: [words(340, 30, 80, 20), words(340, 70, 80, 20)] });
    const items = page([box(20, 20, 300, 100, { clips, kids: [picture(20, 20, 600, 100)] }), beside]);
    expect(types(items)).toContain("frame");
    expect(fields(items.find((i) => fields(i)?.fill === "#fef3c7"))).toMatchObject({ type: "frame" });
  });

  it("isn't what's below a body that's only as high as the window", () => {
    const body = box(0, 0, 1280, 900, { kids: [words(20, 20, 100, 20), words(20, 2000, 100, 20)] });
    expect(place(pageItems(box(0, 0, 1280, 2200, { fill: "#ffffff", kids: [body] }), "Long")[0]!)).toEqual([0, 0, 1280, 2200]);
  });
});
