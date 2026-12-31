import { FILL_DEFAULTS } from "./fade.js";
import { describe, expect, it } from "vitest";
import { canStretch, type LaidItem } from "./autoLayout.js";
import { type OnCanvas, frameHtml, leftOut, picturesIn } from "./frameHtml.js";
import type { CanvasImage, FrameLayout, NamedColour, Shape } from "./protocol.js";

const LAYOUT: FrameLayout = { direction: "column", gap: 16, padding: 24, align: "start", length: "fit", justify: "start", wrap: false };
const shape = (id: string, x: number, y: number, w: number, h: number, more: Partial<Shape> = {}): Shape =>
  ({
    id,
    type: "rect",
    x,
    y,
    w,
    h,
    rotation: 0,
    fill: null,
    ...FILL_DEFAULTS,
    stroke: null,
    strokeWidth: 2,
    radius: 0,
    text: "",
    fontSize: 16,
    fontWeight: 400,
    align: "left",
    textColor: null,
    fillName: null,
    strokeName: null,
    textColorName: null,
    ownColours: null,
    layout: null,
    ownSizes: null,
    points: null,
    curves: null,
    closed: false,
    ...more,
  }) as Shape;
const frame = (id: string, x: number, y: number, w: number, h: number, more: Partial<Shape> = {}) =>
  shape(id, x, y, w, h, { type: "frame", text: id, ...more });
const words = (id: string, x: number, y: number, w: number, h: number, text: string, more: Partial<Shape> = {}) =>
  shape(id, x, y, w, h, { type: "text", text, ...more });

/** A canvas with these on it, the first the lowest. */
function canvas(shapes: Shape[], images: CanvasImage[] = [], hidden: string[] = [], colours: NamedColour[] = []): OnCanvas {
  const boxes = [
    ...shapes.map((s): LaidItem => ({
      id: s.id,
      x: Math.min(s.x, s.x + s.w),
      y: Math.min(s.y, s.y + s.h),
      w: Math.abs(s.w),
      h: Math.abs(s.h),
      frame: s.type === "frame",
      layout: s.layout,
      stretchy: canStretch(s),
    })),
    ...images.map((i): LaidItem => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h, frame: false })),
  ];
  return { boxes, shapes, images, hidden: new Set(hidden), layers: new Map(boxes.map((b, i) => [b.id, i])), colours };
}
const page = (on: OnCanvas, id = "Page") => frameHtml(id, on, (file) => `pictures/${file}`)!;
const bodyOf = (html: string) => /<body>\n([\s\S]*)<\/body>/.exec(html)![1]!;
/** The rules of the class that this element has first. */
function rulesOf(html: string, element: RegExp): string {
  const name = new RegExp(`class="([^ "]+)[^>]*>${element.source}`).exec(html)![1]!;
  return new RegExp(`\\n\\.${name} \\{\\n([^}]*)\\}`).exec(html)![1]!;
}
const picture = (id: string, x: number, y: number, more: Partial<CanvasImage> = {}) =>
  ({ id, x, y, w: 100, h: 50, file: `${id}.png`, name: id, ...more }) as CanvasImage;

describe("a frame's web page", () => {
  it("has what's in the frame, in the order of its layout", () => {
    const html = page(
      canvas([
        frame("Page", 0, 0, 600, 300, { layout: LAYOUT }),
        words("b", 24, 100, 240, 48, "Second"),
        words("a", 24, 24, 240, 48, "First", { fontSize: 40 }),
        words("beside", 700, 0, 240, 48, "Not in it"),
      ]),
    );
    expect(bodyOf(html)).toBe(`  <main class="page">
    <h1 class="heading">First</h1>
    <p class="text">Second</p>
  </main>
`);
    expect(html).toContain("<title>Page</title>");
    expect(rulesOf(html, /\n/)).toContain("max-width: 600px");
    expect(rulesOf(html, /\n/)).toContain("flex-direction: column");
    expect(rulesOf(html, /\n/)).not.toContain("min-height"); // as long as what's in it
  });

  it("never runs what's written on the canvas", () => {
    const evil = `</style></title><script>alert(1)</script>"'&`;
    const html = page(
      canvas(
        [
          frame("Page", 0, 0, 600, 300, { text: evil, fill: "red;}</style><script>" }),
          words("a", 0, 0, 240, 48, evil, { textColor: "url(x)" as never }),
          shape("b", 0, 60, 90, 40, { text: evil }),
        ],
        [picture("i", 300, 0, { name: evil, file: evil })],
      ),
    );
    expect(html).not.toContain("<script");
    expect(html.match(/<\/style>/g)).toHaveLength(1);
    expect(html).not.toContain("url(x)");
    expect(html).toContain("&lt;/style&gt;&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;</p>");
    expect(html).toContain('alt="&lt;/style&gt;');
  });

  it("keeps the place of what's in a frame without a layout, the lowest first, and cuts off the rest", () => {
    const html = page(
      canvas([
        frame("Page", 100, 100, 600, 300),
        shape("under", 110, 120, 50, 60, { fill: "#112233" }),
        shape("over", 130.5, 130, 50, 60, { type: "ellipse", fill: "#445566", rotation: 30 }),
      ]),
    );
    expect(bodyOf(html)).toMatch(/class="box"[\s\S]*class="circle"/);
    const raised = canvas([frame("Page", 0, 0, 600, 300), shape("a", 0, 0, 50, 50, { fill: "#112233" }), shape("b", 0, 0, 50, 50, { type: "ellipse" })]);
    expect(
      bodyOf(
        page({
          ...raised,
          layers: new Map([
            ["b", 1],
            ["a", 2],
          ]),
        }),
      ),
    ).toMatch(/class="circle"[\s\S]*class="box"/);
    expect(rulesOf(html, /\n/)).toMatch(/width: 600px;\n {2}overflow: hidden/);
    const over = /\n\.circle \{\n([^}]*)\}/.exec(html)![1]!;
    for (const rule of ["position: absolute", "left: 30.5px", "top: 30px", "width: 50px", "min-height: 60px", "border-radius: 50%", "rotate(30deg)"])
      expect(over).toContain(rule);
  });

  it("lets rows get narrower, stretches as the canvas does, and keeps small things their size", () => {
    const row: FrameLayout = { ...LAYOUT, direction: "row", length: "fixed", justify: "stretch", align: "stretch" };
    const on = canvas([
      frame("Page", 0, 0, 648, 300, { layout: row, ownSizes: { card: { h: 80 } } }),
      frame("card", 24, 24, 260, 252, { layout: LAYOUT }),
      words("in", 48, 48, 200, 48, "Bread"),
      shape("dot", 300, 24, 40, 40, { type: "ellipse", fill: "#112233" }),
      shape("line", 360, 30, 0, 90, { type: "line" }),
    ]);
    const html = page(on);
    expect(bodyOf(html)).toContain('<main class="page row">');
    expect(bodyOf(html)).toContain('<section class="card fill">');
    expect(rulesOf(html, /\n\s+<p/)).toMatch(/flex: 0 1 260px/);
    expect(rulesOf(html, /<\/div>/)).toMatch(/flex: 0 0 40px/);
    const line = /\n\.line \{\n([^}]*)\}/.exec(html)![1]!;
    expect(line).toContain("align-self: flex-start");
    expect(line).toContain("width: 1px;\n  margin-right: -1px");
    expect(html).toContain('viewBox="0 0 1 90"');
    // Stretched in a row, its own height is the least, for when the row goes on in a new line.
    const text = page(
      canvas([frame("Page", 0, 0, 648, 300, { layout: row, ownSizes: { t: { h: 80 } } }), words("t", 24, 24, 600, 252, "Bread"), shape("x", 630, 24, 10, 10)]),
    );
    expect(rulesOf(text, /Bread/)).toContain("min-height: 80px");
  });

  it("stands items as the layout says", () => {
    const with_ = (layout: Partial<FrameLayout>) =>
      rulesOf(page(canvas([frame("Page", 0, 0, 600, 300, { layout: { ...LAYOUT, ...layout } }), words("t", 24, 24, 90, 40, "Hi")])), /\n/);
    expect(with_({ align: "center" })).toContain("align-items: center");
    expect(with_({ align: "stretch" })).not.toContain("align-items");
    expect(with_({ length: "fixed", justify: "between" })).toMatch(/min-height: 300px[\s\S]*justify-content: space-between/);
    expect(with_({ direction: "row", length: "fixed", wrap: true })).toMatch(/flex-wrap: wrap;\n {2}align-content: flex-start/);
    expect(with_({ direction: "row", length: "fixed", wrap: true })).not.toContain("min-height");
    expect(with_({ length: "fixed", wrap: true })).toMatch(/[^-]height: 300px/);
  });

  it("isn't narrower than a frame in it that has no layout", () => {
    const on = canvas([frame("Page", 0, 0, 648, 300, { layout: LAYOUT }), frame("Map", 24, 24, 500, 200), shape("spot", 400, 40, 20, 20, { fill: "#112233" })]);
    expect(rulesOf(page(on), /\n\s+<section/)).toContain("min-width: 444px"); // to the spot's edge, and the padding
    expect(rulesOf(page(on), /\n\s+<div/)).toContain("position: relative");
  });

  it("has the outlines that were chosen, not the thin line that shows on a canvas where a frame is", () => {
    const html = page(
      canvas([frame("Page", 0, 0, 600, 300), frame("In", 10, 10, 200, 100), frame("Red", 10, 150, 200, 100, { stroke: "#FF0000", strokeWidth: 3 })]),
    );
    expect(rulesOf(html, /\n/)).not.toContain("box-shadow");
    expect(/\n\.in \{\n([^}]*)\}/.exec(html)![1]).not.toContain("box-shadow");
    expect(/\n\.red \{\n([^}]*)\}/.exec(html)![1]).toContain("inset 0 0 0 3px #ff0000");
  });

  it("gives a box's text the room round it that it has, and no more height to a low one", () => {
    const padding = (h: number, stroke: string | null) =>
      /padding: ([^;]*)/.exec(rulesOf(page(canvas([frame("Page", 0, 0, 600, 300), shape("b", 0, 0, 100, h, { text: "Order", stroke })])), /Order/))![1];
    expect(padding(80, null)).toBe("8px 8px");
    expect(padding(30, null)).toBe("5px 8px");
    expect(padding(30, "#112233")).toBe("3px 8px");
    expect(padding(10, null)).toBe("0 8px");
  });

  it("has a heading only when one text is larger than another", () => {
    const sizes = (a: number, b: number) =>
      page(canvas([frame("Page", 0, 0, 600, 300), words("a", 0, 0, 90, 40, "One", { fontSize: a }), words("b", 0, 50, 90, 40, "Two", { fontSize: b })]));
    expect(sizes(16, 16)).not.toContain("<h1");
    expect(sizes(16, 20)).toMatch(/<h1[^>]*>Two/);
    expect(sizes(30, 30)).not.toContain("<h1");
  });

  it("uses one class for what looks the same, with names that can be read", () => {
    const names = ["Förstasida!", "價格", "1. Row", "Row"].map((text, i) => frame(`f${i}`, 10, 10 + i * 60, 100, 50, { text, layout: { ...LAYOUT, gap: i } }));
    const html = page(
      canvas([frame("Page", 0, 0, 600, 600, { layout: LAYOUT }), ...names, words("a", 300, 10, 90, 40, "One"), words("b", 300, 60, 90, 40, "Two")]),
    );
    for (const name of ["forstasida", "frame", "row-2", "row-3", "text"]) expect(html).toContain(`\n.${name} {`);
    expect(html).not.toContain("\n.text-2 {");
  });

  it("keeps new lines and spaces in text, and only then", () => {
    const rules = (text: string) => rulesOf(page(canvas([frame("Page", 0, 0, 600, 300), words("a", 0, 0, 90, 40, text)])), /One/);
    expect(rules("One\nTwo")).toContain("pre-wrap");
    expect(rules("One two")).not.toContain("pre-wrap");
  });

  it("draws lines and freeform shapes", () => {
    const html = page(
      canvas([
        frame("Page", 0, 0, 600, 300),
        shape("l", 100, 50, -80, 30, { type: "line", stroke: "#112233" }),
        shape("p", 200, 50, 100, 50, { type: "path", points: [0, 0, 10, 0, 10, 10], closed: true, fill: "#445566" }),
        shape("open", 200, 150, 100, 50, { type: "path", points: [0, 0, 10, 10], fill: "#445566" }),
      ]),
    );
    expect(html).toContain('<line x1="80" y1="0" x2="0" y2="30" fill="none" stroke="#112233"');
    const level = page(canvas([frame("Page", 0, 0, 600, 300, { layout: LAYOUT }), shape("l", 24, 50, 80, 0, { type: "line" })]));
    expect(/\n\.line \{\n([^}]*)\}/.exec(level)![1]).toContain("height: 1px;\n  margin-bottom: -1px");
    expect(level).toContain('viewBox="0 0 80 1"');
    expect(html).toContain('<path d="M0 0L100 0L100 50Z" fill="#445566" stroke="none"');
    expect(html).toContain('<path d="M0 0L100 50" fill="none" stroke="#1d1d1f"');
  });

  it("leaves out what's hidden; what's shown in a hidden frame is in the one round it", () => {
    const on = canvas(
      [frame("Page", 0, 0, 600, 300), frame("In", 10, 10, 300, 200), words("a", 20, 20, 90, 40, "Shown"), words("b", 20, 80, 90, 40, "Gone")],
      [],
      ["In", "b"],
    );
    expect(bodyOf(page(on))).toBe(`  <main class="page">\n    <p class="text">Shown</p>\n  </main>\n`);
  });

  it("shows pictures from where it's told, and lists each file once", () => {
    const on = canvas(
      [frame("Page", 0, 0, 600, 300)],
      [picture("i", 0, 0, { name: "A loaf" }), picture("j", 200, 0, { file: "i.png" }), picture("out", 900, 0), picture("gone", 0, 100)],
      ["gone"],
    );
    expect(picturesIn("Page", on)).toEqual(["i.png"]);
    expect(page(on)).toContain('<img class="picture" src="pictures/i.png" alt="A loaf">');
    expect(page(on)).toContain("aspect-ratio: 100 / 50");
  });

  it("is only for frames", () => {
    const on = canvas([shape("Page", 0, 0, 600, 300)]);
    expect(frameHtml("Page", on, String)).toBeNull();
    expect(frameHtml("none", on, String)).toBeNull();
    expect(picturesIn("none", on)).toEqual([]);
  });
});

it("says what a page leaves out", () => {
  expect(leftOut(["shape", "picture"])).toBeNull();
  expect(leftOut(["note", "shape"])).toBe("1 sticky note");
  expect(leftOut(["asset", "note", "note", "stroke"])).toBe("2 sticky notes, 1 3D model and 1 highlighter line");
});

describe("frames that cut off what sticks out", () => {
  const css = (on: OnCanvas, name: string) => new RegExp(`\\n\\.${name} \\{([^}]*)\\}`).exec(page(on))![1]!;
  const root = frame("Page", 0, 0, 400, 400);
  it("do in the page, inside an outline that's a border, with what's in them where it was", () => {
    const on = (more: object) => canvas([root, frame("Photo", 50, 50, 100, 100, { radius: 50, ...more }), shape("sky", 70, 80, 90, 90, { fill: "#0000ff" })]);
    const plain = on({ clips: true });
    expect(css(plain, "photo")).toContain("overflow: hidden");
    expect(css(plain, "photo")).not.toContain("border:");
    expect(css(plain, "box")).toContain("left: 20px;\n  top: 30px");
    const outlined = on({ clips: true, stroke: "#ff0000", strokeWidth: 4 });
    expect(css(outlined, "photo")).toContain("border: 4px solid #ff0000");
    expect(css(outlined, "photo")).not.toContain("box-shadow");
    expect(css(outlined, "box")).toContain("left: 16px;\n  top: 26px");
    const usual = on({ stroke: "#ff0000", strokeWidth: 4 });
    expect(css(usual, "photo")).toContain("box-shadow: inset 0 0 0 4px");
    expect(css(usual, "photo")).not.toContain("overflow");
  });
  it("keep a layout's places, and get as narrow as what shows", () => {
    const row = frame("Row", 0, 0, 200, 100, { clips: true, stroke: "#ff0000", strokeWidth: 4, layout: { ...LAYOUT, direction: "row", padding: 10 } });
    expect(css(canvas([root, row, shape("one", 10, 10, 50, 50, { fill: "#0000ff" })]), "row-2")).toContain("padding: 6px");
    const thin = { ...row, layout: { ...row.layout!, padding: 2 } };
    expect(css(canvas([root, thin, shape("one", 10, 10, 50, 50, { fill: "#0000ff" })]), "row-2")).toContain("padding: 0");
    const column = frame("Page", 0, 0, 400, 400, { layout: { ...LAYOUT, padding: 0 } });
    const wide = (clips: boolean) => canvas([column, frame("Photo", 0, 0, 100, 100, { clips }), shape("sky", 40, 10, 90, 90, { fill: "#0000ff" })]);
    expect(css(wide(true), "photo")).toContain("min-width: 100px");
    expect(css(wide(false), "photo")).toContain("min-width: 130px");
  });
});

describe("see-through fills", () => {
  const dark = { fill: "#102030", fillOpacity: 0.4 };
  it("let what's behind show, and keep their words, outlines and names solid", () => {
    const html = page(
      canvas(
        [
          frame("Page", 0, 0, 600, 300, { fill: "#ffffff" }),
          shape("b", 10, 10, 200, 100, { ...dark, text: "Read me", textColor: "#ffffff", stroke: "#ff0000" }),
          frame("In", 10, 150, 200, 100, dark),
          shape("n", 300, 10, 200, 100, { fill: "#ff0000", fillName: "r", fillOpacity: 0.25, text: "Named" }),
          shape("l", 300, 200, 100, 0, { type: "line", stroke: "#ff0000", fillOpacity: 0.5 }),
          shape("p", 300, 250, 40, 40, { type: "path", points: [0, 0, 40, 0, 0, 40], closed: true, stroke: "#ff0000", ...dark }),
        ],
        [],
        [],
        [{ id: "r", name: "Red", value: "#ff0000" }],
      ),
    );
    expect(rulesOf(html, /Read me/)).toContain("background-color: rgb(16 32 48 / 40%);");
    expect(rulesOf(html, /Read me/)).toMatch(/border: 2px solid (#ff0000|var\(--red\));[^]*color: #ffffff/);
    expect(/\n\.in \{\n([^}]*)\}/.exec(html)![1]).toContain("background-color: rgb(16 32 48 / 40%);");
    expect(rulesOf(html, /Named/)).toContain("background-color: color-mix(in srgb, var(--red) 25%, transparent);");
    expect(html).toMatch(/<line [^>]*stroke-opacity="0.5"/);
    expect(html).toMatch(/<path [^>]*fill="#102030"[^>]*fill-opacity="0.4"/);
    expect(html).not.toMatch(/<path [^>]*stroke-opacity/);
  });

  it("fade as on the canvas, between names too, in boxes and freeform shapes", () => {
    const fade = { fill: "#ff0000", fillName: "r", fade: "#0000ff", fadeAngle: 90, fadeFrom: 10 };
    const path: Partial<Shape> = { type: "path", points: [0, 0, 40, 0, 0, 20], closed: true, stroke: null };
    const html = page(
      canvas(
        [
          frame("Page", 0, 0, 600, 300, { fill: "#102030", fade: "#ffffff", fadeOpacity: 0.5 }),
          shape("b", 10, 10, 200, 100, { ...fade, text: "Read me", stroke: "#000000", strokeWidth: 4 }),
          shape("p", 300, 250, 40, 20, { ...path, ...fade }),
          shape("q", 400, 250, 40, 20, { ...path, fill: "#ff0000", fade: "#0000ff", fadeOpacity: 0 }),
          shape("l", 300, 200, 100, 0, { type: "line", stroke: "#ff0000", ...fade }),
        ],
        [],
        [],
        [{ id: "r", name: "Red", value: "#ff0000" }],
      ),
    );
    expect(rulesOf(html, /Read me/)).toMatch(/background-image: linear-gradient\(90deg, var\(--red\) 10%, #0000ff 100%\);\s+background-origin: border-box;/);
    expect(html).toContain(
      '<linearGradient id="fade-1" gradientUnits="userSpaceOnUse" x1="4" y1="10" x2="40" y2="10"><stop offset="0" stop-color="var(--red)"/><stop offset="1" stop-color="#0000ff"/>',
    );
    expect(html).toMatch(/<path [^>]*fill="url\(#fade-1\)"/);
    expect(html.match(/<stop /g)).toHaveLength(2 + 9);
    expect(html).toMatch(/<line [^>]*fill="none"/);
    // The page's own is painted once, on the usual page.
    expect(html.match(/linear-gradient\(180deg, #102030 0%, rgb\(255 255 255 \/ 50%\) 100%\)/g)).toHaveLength(1);
    expect(html).not.toContain("background-color: #102030");
  });

  it("are painted once on a page that's see-through itself, and not on a frame without a fill", () => {
    const html = page(canvas([frame("Page", 0, 0, 600, 300, dark), frame("In", 10, 10, 100, 100, { fillOpacity: 0.4 })]));
    expect(html.match(/rgb\(16 32 48 \/ 40%\)/g)).toHaveLength(1);
    expect(/\nbody \{\n([^}]*)\}/.exec(html)![1]).toContain("rgb(16 32 48 / 40%)");
    expect(/\n\.in \{\n([^}]*)\}/.exec(html)![1]).toContain("background-color: #ffffff;");
  });
});

describe("named colours", () => {
  const colour = (id: string, name: string, value = "#ff0000"): NamedColour => ({ id, name, value });

  it("are variables, once each, used wherever a shape takes its colour from one", () => {
    const html = page(
      canvas(
        [
          frame("Page", 0, 0, 400, 400, { fill: "#ffffff", fillName: "paper" }),
          shape("box", 0, 0, 40, 40, { fill: "#ff0000", fillName: "b", stroke: "#ff0000", strokeName: "b", strokeWidth: 2 }),
          words("w", 0, 100, 200, 30, "Hello", { textColor: "#ff0000", textColorName: "b" }),
          shape("plain", 100, 0, 40, 40, { fill: "#ff0000", fillName: "deleted" }),
        ],
        [],
        [],
        [colour("b", "Brand"), colour("paper", "Paper", "#ffffff"), colour("unused", "Unused")],
      ),
    );
    expect(html).toContain(":root {\n  --brand: #ff0000;\n  --paper: #ffffff;\n}\n");
    expect(html).toContain("background-color: var(--paper)");
    expect(html).toContain("background-color: var(--brand)");
    expect(html).toContain("solid var(--brand)");
    expect(html).toContain("  color: var(--brand)");
    expect(html).toContain("background-color: #ff0000");
    expect(html).not.toContain("unused");
  });

  it("have names a style sheet can have, whatever they're called, no two the same", () => {
    const names = ["Vår blå", "var-bla", "2 !", "}</style><script>", "日本"];
    const colours = names.map((name, i) => colour(`c${i}`, name));
    const shapes = colours.map((c, i) => shape(`s${i}`, i * 50, 0, 40, 40, { fill: "#ff0000", fillName: c.id }));
    const html = page(canvas([frame("Page", 0, 0, 400, 400), ...shapes], [], [], colours));
    expect([...html.matchAll(/^ {2}--(\S+): /gm)].map((m) => m[1])).toEqual(["var-bla", "var-bla-2", "colour", "style-script", "colour-2"]);
    expect(html).not.toContain("<script>");
  });

  it("are other colours in a frame that has its own, and start as they are where the page's frame is", () => {
    const button = (id: string, x: number, fill: string) => shape(id, x, 20, 40, 40, { fill, fillName: "b" });
    const shapes = [
      frame("All", -50, -50, 900, 600, { ownColours: { b: "#00ff00" } }),
      frame("Page", 0, 0, 600, 400),
      button("one", 20, "#00ff00"),
      frame("Calm", 300, 0, 200, 200, { ownColours: { b: "#0000ff" } }),
      button("two", 320, "#0000ff"),
      frame("Hidden", 100, 0, 100, 100, { ownColours: { b: "#123456" } }),
      button("three", 120, "#123456"),
    ];
    const html = page(canvas(shapes, [], ["Hidden"], [colour("b", "Brand")]));
    expect(html).toContain(":root {\n  --brand: #00ff00;\n}");
    expect(html).toMatch(/\.calm \{\n {2}--brand: #0000ff;/);
    // The buttons are alike, so they share a class: each gets the colour from the frame round it.
    expect(html.match(/background-color: var\(--brand\)/g)).toHaveLength(1);
    expect(html.match(/<div class="box">/g)).toHaveLength(2);
    expect(html).toContain("background-color: #123456"); // its frame isn't there to say so
    const calm = page(canvas(shapes, [], [], [colour("b", "Brand")]), "Calm");
    expect(calm).toContain(":root {\n  --brand: #0000ff;\n}");
    expect(calm.match(/--brand: /g)).toHaveLength(1); // changed in one place
  });

  it("aren't in a page without any", () => expect(page(canvas([frame("Page", 0, 0, 400, 400)]))).not.toContain(":root"));
});
