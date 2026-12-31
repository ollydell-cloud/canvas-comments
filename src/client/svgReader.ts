import { between, wayThrough } from "../shared/fade.js";
import { boxOfPoints, joined, keptCurves, type Outline, throughPoints } from "../shared/path.js";
import { initialSize } from "../shared/pictures.js";
import { LIMITS, type NewItemMessage } from "../shared/protocol.js";
import { asNonzero, ellipsePath, type Matrix, readPath, type Ring, roundedRect, transformed } from "../shared/svgPath.js";
import { colourReader, hex, type Rgba } from "./colourReader.js";
import { inHiddenFrame } from "./hiddenFrame.js";

/**
 * Reads an SVG file, such as a logo or an icon, as shapes people can change. The browser lays it out in a hidden frame that runs
 * no scripts and loads nothing, so its styles and transforms count, and only the shapes it draws are read: the file is never kept
 * or shown. One that shapes can't show as it is isn't read, and why is said. See docs-site/docs/technical/canvas.md, SVG files.
 */

type NewShape = Extract<NewItemMessage, { type: "shape.create" }>;

export interface Drawing {
  w: number;
  h: number;
  /** The items at a place on the canvas: a frame and what's in it, or one shape. */
  at: (x: number, y: number) => NewItemMessage[];
}

/** Why a file can't be read as shapes, in words that go after "It has". */
class Unreadable extends Error {}

/** The most shapes one file becomes: more is an illustration, easier to handle as a picture. */
const SHAPES_MAX = 200;
const ELEMENTS_MAX = 5000;
/** The least a file that doesn't say how large it is becomes, on its longest side: many logos only say what they're measured in. */
const UNSIZED_MIN = 100;
/** How many times over what's used (`<use>`) may itself use something. */
const USES_DEEP = 5;
/** How much of a drawing's size may lie outside its edges without its frame having to cut that off, as the file does. */
const SPILL = 0.02;
/** How far from where they'd be on the way, of 255, a gradient's colours in between can be. */
const NEARLY = 6;
/** Nearer a whole number than this, a size is one: a plain rectangle or ellipse has whole sizes. */
const WHOLE = 0.02;
const NOT_SEEN = new Set([
  "defs",
  "symbol",
  "clipPath",
  "mask",
  "pattern",
  "marker",
  "linearGradient",
  "radialGradient",
  "filter",
  "style",
  "script",
  "title",
  "desc",
  "metadata",
]);
const HOLDS = new Set(["svg", "g", "a"]);
const SVG = "http://www.w3.org/2000/svg";

/** Whether copied text is an SVG drawing's code. */
export const looksLikeSvg = (text: string): boolean =>
  /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[^]*?-->\s*|<!doctype\s+svg[^[>]*(?:\[[^\]]*\]\s*)?>\s*)*<svg[\s>]/i.test(text);
export const isSvgFile = (file: File): boolean => file.type === "image/svg+xml" || /\.svg$/i.test(file.name);

/** The drawing in some code: as XML, as a file is, or else as a web page has it, which may leave out what a file can't. */
function drawingIn(code: string): SVGSVGElement | null {
  const root = new DOMParser().parseFromString(code, "image/svg+xml").documentElement;
  if (root.namespaceURI === SVG && root.localName === "svg" && !root.querySelector("parsererror")) return root as unknown as SVGSVGElement;
  return new DOMParser().parseFromString(code, "text/html").querySelector("svg");
}

/** A drawing's code as a file of its own, which a browser can open as a picture. */
export function asSvgFile(code: string): File {
  const root = drawingIn(code);
  return new File([root ? new XMLSerializer().serializeToString(root) : code], "Drawing.svg", { type: "image/svg+xml" });
}

/** The size a file asks for, or that of what it draws in. */
function sizeOf(root: SVGSVGElement): { w: number; h: number } {
  const [, , vw = 0, vh = 0] = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const given = (name: string) => {
    const [, number, unit = ""] = /^\s*([\d.]+)\s*([a-z%]*)\s*$/i.exec(root.getAttribute(name) ?? "") ?? [];
    const px = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, em: 16, rem: 16 }[unit.toLowerCase()];
    return px && Number(number) > 0 ? Number(number) * px : null;
  };
  const [w, h] = [given("width"), given("height")];
  const shape = vw > 0 && vh > 0 ? vw / vh : null;
  if (w && h) return { w, h };
  if (shape && (w || h)) return w ? { w, h: w / shape } : { w: h! * shape, h: h! };
  if (shape) {
    // By a whole number, so whole sizes stay whole.
    const times = Math.max(1, Math.ceil(UNSIZED_MIN / Math.max(vw, vh)));
    return { w: vw * times, h: vh * times };
  }
  throw new Unreadable("no size");
}

/** Puts a copy of what each `<use>` shows in its place: the browser draws those where they can't be read. */
function withUsesDrawn(root: SVGSVGElement): void {
  let elements = root.getElementsByTagName("*").length;
  for (let deep = 0; ; deep++) {
    const uses = [...root.querySelectorAll("use")];
    if (uses.length === 0) return;
    if (deep === USES_DEEP) throw new Unreadable("too many parts");
    for (const use of uses) {
      const id = (use.getAttribute("href") ?? use.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? use.getAttribute("xlink:href") ?? "").replace(
        /^#/,
        "",
      );
      const shown = id ? root.querySelector(`[id="${CSS.escape(id)}"]`) : null;
      const g = document.createElementNS(SVG, "g");
      if (shown && !shown.contains(use)) {
        elements += shown.getElementsByTagName("*").length + 2;
        if (elements > ELEMENTS_MAX) throw new Unreadable("too many parts");
        let copy = shown.cloneNode(true) as Element;
        if (shown.localName === "symbol") {
          const box = document.createElementNS(SVG, "svg");
          for (const { name, value } of shown.attributes) box.setAttribute(name, value);
          box.append(...copy.childNodes);
          copy = box;
        }
        if (copy.localName === "svg") for (const side of ["width", "height"]) if (use.hasAttribute(side)) copy.setAttribute(side, use.getAttribute(side)!);
        copy.removeAttribute("id");
        g.append(copy);
      }
      for (const { name, value } of use.attributes) if (!/^(x|y|width|height|transform|(xlink:)?href)$/.test(name)) g.setAttribute(name, value);
      const [x, y] = [use.getAttribute("x") ?? "0", use.getAttribute("y") ?? "0"].map((v) => parseFloat(v) || 0);
      g.setAttribute("transform", `${use.getAttribute("transform") ?? ""} translate(${x} ${y})`);
      use.replaceWith(g);
    }
  }
}

/** Reads a drawing's code. Answers why not, when shapes can't show it as it is: what goes after "It has". */
export async function readDrawing(code: string, name: string): Promise<Drawing | { has: string }> {
  try {
    const root = drawingIn(code);
    if (!root) throw new Unreadable("no drawing in it");
    if (root.getElementsByTagName("*").length > ELEMENTS_MAX) throw new Unreadable("too many parts");
    const size = sizeOf(root);
    const { w, h } = initialSize(size.w, size.h);
    if (!root.hasAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`);
    withUsesDrawn(root);
    // Laid out as large as it will be, from the frame's corner: where a part is on screen is where it goes.
    root.removeAttribute("width");
    root.removeAttribute("height");
    root.setAttribute(
      "style",
      `${root.getAttribute("style") ?? ""}; position: absolute; left: 0; top: 0; width: ${w}px; height: ${h}px; margin: 0; padding: 0; border: 0;`,
    );
    const doc = document.implementation.createHTMLDocument();
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "default-src 'none'; style-src 'unsafe-inline'";
    doc.head.append(policy);
    doc.body.append(doc.importNode(root, true));
    const { shapes, cut } = await inHiddenFrame(doc, Math.ceil(w), (inner, view) => new Reader(view, { w, h }).read(inner.querySelector("svg")!));
    return drawingOf(shapes, cut, w, h, name);
  } catch (err) {
    return { has: err instanceof Unreadable ? err.message : "something that couldn't be read" };
  }
}

/** Shapes, by their places in the drawing, as items. `cut`: some of them stick out of it, and show only in part. */
function drawingOf(shapes: NewShape[], cut: boolean, w: number, h: number, name: string): Drawing {
  if (shapes.length === 0) throw new Unreadable("nothing that shows");
  // What isn't in the frame isn't cut off by it (shared/frames.ts): that goes by where its middle is.
  if (cut && shapes.some((s) => s.x + s.w / 2 < 0 || s.y + s.h / 2 < 0 || s.x + s.w / 2 >= w || s.y + s.h / 2 >= h))
    throw new Unreadable("parts cut off at its edges");
  if (shapes.length === 1 && !cut) {
    const [one] = shapes as [NewShape];
    // A shape would show its name; a freeform one doesn't.
    const named = one.shapeType === "path" ? { ...one, text: name } : one;
    return { w: one.w, h: one.h, at: (x, y) => [{ ...named, x, y }] };
  }
  // The frame holds every part, also one a hair over the drawing's edge; or it cuts them off there, as the file does.
  const held = cut ? [] : shapes;
  const [left, top] = [Math.min(0, ...held.map((s) => Math.floor(s.x))), Math.min(0, ...held.map((s) => Math.floor(s.y)))];
  const [right, bottom] = [Math.max(w, ...held.map((s) => s.x + s.w)), Math.max(h, ...held.map((s) => s.y + s.h))];
  const frame = { w: Math.ceil(right - left), h: Math.ceil(bottom - top) };
  return {
    ...frame,
    at: (x, y) => [
      {
        type: "shape.create",
        shapeType: "frame",
        x,
        y,
        ...frame,
        text: name,
        fill: "#ffffff",
        fillOpacity: 0,
        stroke: null,
        radius: 0,
        scales: true,
        clips: cut,
      },
      ...shapes.map((s) => ({ ...s, x: s.x + x - left, y: s.y + y - top })),
    ],
  };
}

/** What an element is painted with. */
interface Paint {
  colour: string;
  /** How solid it is, to 1. */
  solid: number;
}
type Point = readonly [x: number, y: number];
/** A fill that fades: from one paint to another, between two places in the drawing. */
interface FadingPaint extends Paint {
  to: Paint;
  start: Point;
  end: Point;
}

class Reader {
  private readonly colour = colourReader();
  private readonly shapes: NewShape[] = [];
  /** Something sticks out of the drawing, which cuts it off. */
  private cut = false;

  constructor(
    private readonly view: Window & typeof globalThis,
    private readonly size: { w: number; h: number },
  ) {}

  read(svg: SVGSVGElement): { shapes: NewShape[]; cut: boolean } {
    this.element(svg, 1);
    return { shapes: this.shapes, cut: this.cut };
  }

  /** `solid`: how see-through what it's in is. */
  private element(el: Element, solid: number): void {
    const [before, faded] = [this.shapes.length, Number(this.view.getComputedStyle(el).opacity) < 1];
    this.part(el, solid);
    if (!faded) return;
    // See-through as one: where two of its parts lie on each other, only the top one shows. As shapes both would.
    const parts = this.shapes.slice(before);
    if (parts.some((a, i) => parts.some((b, k) => k > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)))
      throw new Unreadable("parts that are see-through together");
  }

  private part(el: Element, solid: number): void {
    const tag = el.localName;
    if (el.namespaceURI !== SVG || NOT_SEEN.has(tag)) return;
    const css = this.view.getComputedStyle(el);
    const own = solid * Number(css.opacity);
    if (css.display === "none" || own < LIMITS.shapeOpacityMin) return;
    if (css.filter !== "none" || css.mixBlendMode !== "normal") throw new Unreadable("an effect, such as a shadow or a blur");
    if (this.masked(css)) throw new Unreadable("a mask");
    if (css.clipPath !== "none" && !this.clipsNothing(el as SVGGraphicsElement, css.clipPath)) throw new Unreadable("parts cut to a shape");
    if (HOLDS.has(tag)) {
      for (const child of el.children) this.element(child, own);
      return;
    }
    if (tag === "switch") {
      const first = [...el.children].find((c) => HOLDS.has(c.localName));
      if (first) this.element(first, own);
      return;
    }
    if (css.visibility !== "visible") return;
    if (tag === "text") {
      if (el.textContent.trim()) throw new Unreadable("text");
    } else if (tag === "image" || tag === "foreignObject") throw new Unreadable("a picture or a web page in it");
    else if (el instanceof this.view.SVGGeometryElement) this.drawn(el, css, own);
  }

  private masked(css: CSSStyleDeclaration): boolean {
    const mask = css.getPropertyValue("mask-image") || css.getPropertyValue("mask");
    return mask !== "" && !/^none\b/.test(mask);
  }

  /** Whether a clip is only a rectangle round all that's in it, as design tools write: then it cuts nothing off. */
  private clipsNothing(el: SVGGraphicsElement, clip: string): boolean {
    const id = /^url\(["']?#(.+?)["']?\)$/.exec(clip)?.[1];
    const path = id ? el.ownerDocument.getElementById(id) : null;
    const rect = path?.childElementCount === 1 ? path.firstElementChild! : null;
    if (!path || rect?.localName !== "rect" || path.getAttribute("clipPathUnits") === "objectBoundingBox") return false;
    if ([path, rect].some((e) => e.hasAttribute("transform")) || Number(rect.getAttribute("rx")) > 0) return false;
    const { x, y, width, height } = rect as SVGRectElement;
    const [cut, box] = [{ x: x.baseVal.value, y: y.baseVal.value, w: width.baseVal.value, h: height.baseVal.value }, el.getBBox()];
    const slack = SPILL * Math.max(cut.w, cut.h);
    return box.x >= cut.x - slack && box.y >= cut.y - slack && box.x + box.width <= cut.x + cut.w + slack && box.y + box.height <= cut.y + cut.h + slack;
  }

  private paint(css: string, share: string, solid: number): Paint | null {
    if (css === "none") return null;
    if (css.startsWith("url(")) throw new Unreadable("a line with a gradient");
    const colour: Rgba = this.colour(css);
    const all = colour[3] * Number(share) * solid;
    return all < LIMITS.shapeOpacityMin ? null : { colour: hex(colour), solid: Math.round(all * 100) / 100 };
  }

  /** A fill, which can fade. */
  private filling(el: SVGGeometryElement, css: CSSStyleDeclaration, m: Matrix, solid: number): Paint | FadingPaint | null {
    const id = /^url\(["']?#(.+?)["']?\)/.exec(css.fill)?.[1];
    const gradient = id ? el.ownerDocument.getElementById(id) : null;
    if (!gradient) return this.paint(css.fill, css.fillOpacity, solid);
    return this.gradient(gradient, el, m, Number(css.fillOpacity) * solid);
  }

  /** A gradient over an element. Only a straight one between two colours can be shown; one whose others lie between those is that. */
  private gradient(el: Element, on: SVGGeometryElement, m: Matrix, solid: number): Paint | FadingPaint | null {
    if (el.localName === "radialGradient") throw new Unreadable("a round gradient");
    if (el.localName !== "linearGradient") throw new Unreadable("a pattern");
    // What it doesn't say itself, it takes from the one it names, and so on.
    const chain = [el as SVGLinearGradientElement];
    for (let next: Element | null = el; next && chain.length < USES_DEEP;) {
      const href: string | null | undefined =
        next.getAttribute("href") ?? next.getAttribute("xlink:href") ?? next.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      next = href?.startsWith("#") ? el.ownerDocument.getElementById(href.slice(1)) : null;
      if (next && /^(linear|radial)Gradient$/.test(next.localName)) chain.push(next as SVGLinearGradientElement);
    }
    const saying = (name: string) => chain.find((g) => g.localName === "linearGradient" && g.hasAttribute(name)) ?? (el as SVGLinearGradientElement);
    const spread = chain.find((g) => g.hasAttribute("spreadMethod"))?.getAttribute("spreadMethod") ?? "pad";
    const owned = chain.map((g) => [...g.children].filter((c) => c.localName === "stop")).find((list) => list.length > 0) ?? [];
    let last = 0;
    const stops = owned.map((stop) => {
      const css = this.view.getComputedStyle(stop);
      const colour = this.colour(css.stopColor);
      const text = stop.getAttribute("offset") ?? "0";
      last = Math.max(last, Math.min(1, Math.max(0, (parseFloat(text) || 0) / (text.trim().endsWith("%") ? 100 : 1))));
      return { at: last, colour, solid: colour[3] * Number(css.stopOpacity) * solid };
    });
    const plain = (s: (typeof stops)[number]): Paint => ({ colour: hex(s.colour), solid: Math.round(s.solid * 100) / 100 });
    const [first, end] = [stops[0], stops.at(-1)];
    if (!first || !end) return null;
    const same = stops.every((s) => hex(s.colour) === hex(first.colour) && Math.abs(s.solid - first.solid) < 0.01);
    if (same) return first.solid < LIMITS.shapeOpacityMin ? null : plain(first);
    // Its first and last stops that differ from the one beside them: the rest of the way is all one colour.
    const like = (a: (typeof stops)[number], b: (typeof stops)[number]) => hex(a.colour) === hex(b.colour) && Math.abs(a.solid - b.solid) < 0.01;
    let [i, k] = [0, stops.length - 1];
    while (like(stops[i]!, stops[i + 1]!)) i++;
    while (like(stops[k]!, stops[k - 1]!)) k--;
    let [a, b] = [stops[i]!, stops[k]!];
    for (const s of stops.slice(i + 1, k)) {
      const t = b.at === a.at ? 0 : (s.at - a.at) / (b.at - a.at);
      const off = [0, 1, 2].map((c) => Math.abs(a.colour[c]! + (b.colour[c]! - a.colour[c]!) * t - s.colour[c]!));
      if (Math.max(...off) > NEARLY || Math.abs(a.solid + (b.solid - a.solid) * t - s.solid) > NEARLY / 255)
        throw new Unreadable("a gradient of several colours");
    }
    // SVG mixes the two without a thought for how solid they are, and CSS, which boxes are drawn with, doesn't.
    for (const t of [0.25, 0.5, 0.75]) {
      const { colour, solid: here } = between(hex(a.colour), hex(b.colour), a.solid, b.solid, t);
      const off = this.colour(colour)
        .slice(0, 3)
        .map((v, c) => Math.abs(a.colour[c]! + (b.colour[c]! - a.colour[c]!) * t - v) * here);
      if (Math.max(...off) > 2 * NEARLY) throw new Unreadable("a gradient that gets see-through on the way to another colour");
    }
    if (spread !== "pad") throw new Unreadable("a gradient that repeats");

    // Its two ends in the drawing. Slanted with what it's on, its stripes are no longer square to the line between them: they count.
    const boxed = (chain.find((g) => g.hasAttribute("gradientUnits"))?.getAttribute("gradientUnits") ?? "objectBoundingBox") !== "userSpaceOnUse";
    const length = (name: "x1" | "y1" | "x2" | "y2") => {
      const { unitType, valueInSpecifiedUnits, value } = saying(name)[name].baseVal;
      return boxed ? (unitType === SVGLength.SVG_LENGTHTYPE_PERCENTAGE ? valueInSpecifiedUnits / 100 : valueInSpecifiedUnits) : value;
    };
    const [x1, y1, x2, y2] = [length("x1"), length("y1"), length("x2"), length("y2")];
    const turn = saying("gradientTransform").gradientTransform.baseVal.consolidate()?.matrix;
    const box = on.getBBox();
    const steps = [turn, boxed ? { a: box.width, b: 0, c: 0, d: box.height, e: box.x, f: box.y } : null, m].flatMap((s) => s ?? []);
    const put = ([x, y]: Point, still = 1): Point =>
      steps.reduce<Point>(([px, py], s) => [s.a * px + s.c * py + s.e * still, s.b * px + s.d * py + s.f * still], [x, y]);
    const [stripeX, stripeY] = put([y1 - y2, x2 - x1], 0);
    const size = Math.hypot(stripeX, stripeY);
    if (!(size > 0)) return plain(b); // no way to go: all its last colour
    const [nx, ny] = [stripeY / size, -stripeX / size];
    const along = (t: number): Point => put([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
    const [from, to] = [along(a.at), along(b.at)];
    const far = (to[0] - from[0]) * nx + (to[1] - from[1]) * ny;
    let ends: [Point, Point] = [from, [from[0] + far * nx, from[1] + far * ny]];
    // The fill is never all see-through, but what it fades to can be.
    if (a.solid < LIMITS.shapeOpacityMin) [a, b, ends] = [b, a, [ends[1], ends[0]]];
    if (a.solid < LIMITS.shapeOpacityMin) return null;
    return { ...plain(a), to: plain(b), start: ends[0], end: ends[1] };
  }

  /** A fill's fields, for a shape that's in this box. */
  private filled(fill: Paint | FadingPaint, { x, y, w, h }: { x: number; y: number; w: number; h: number }): Partial<NewShape> {
    const plain = { fill: fill.colour, ...(fill.solid < 1 && { fillOpacity: fill.solid }) };
    if (!("to" in fill)) return plain;
    const { angle, from, to } = wayThrough(w, h, fill.start[0] - x, fill.start[1] - y, fill.end[0] - x, fill.end[1] - y);
    if (Math.max(Math.abs(from), Math.abs(to)) > LIMITS.fadeReachMax) throw new Unreadable("a gradient far larger than what it's on");
    return { ...plain, fade: fill.to.colour, fadeOpacity: fill.to.solid, fadeAngle: angle, fadeFrom: from, fadeTo: to };
  }

  private drawn(el: SVGGeometryElement, css: CSSStyleDeclaration, solid: number): void {
    const m = el.getScreenCTM();
    if (!m) return;
    const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    if (!(scale > 0)) return;
    const tag = el.localName;
    const fill = tag === "line" ? null : this.filling(el, css, m, solid);
    const wide = parseFloat(css.strokeWidth) * (css.getPropertyValue("vector-effect") === "non-scaling-stroke" ? 1 : scale);
    const width = wide > 0 ? Math.max(0.1, Math.round(wide * 10) / 10) : 0;
    const stroke = width > 0 ? this.paint(css.stroke, css.strokeOpacity, solid) : null;
    if (!fill && !stroke) return;
    if (stroke && css.strokeDasharray !== "none") throw new Unreadable("dashed lines");
    if (stroke && width > LIMITS.shapeStrokeMax) throw new Unreadable("a very thick line");
    if (["markerStart", "markerMid", "markerEnd"].some((k) => css[k as "markerStart"] !== "none")) throw new Unreadable("lines with arrowheads");

    if ((!stroke || stroke.solid === 1) && this.plain(el, m, fill, stroke, width)) return;
    const rings = readPath(outlineOf(el)).map((ring) => transformed(ring, m));
    if (rings.length === 0) return;
    const area = rings.filter((r) => r.points.length >= 6 || r.curves);
    const filled = css.fillRule === "evenodd" ? asNonzero(area) : area;
    const line = stroke && { stroke: stroke.colour, strokeWidth: width };
    if (fill && filled.length > 0) {
      const whole = stroke?.solid === 1 && rings.every((r) => r.closed) && area.length === rings.length;
      this.add(filled, true, whole ? line! : { stroke: null, strokeWidth: 0 }, fill);
      if (whole) return;
    }
    if (!stroke) return;
    const closed = rings.filter((r) => r.closed);
    if (stroke.solid === 1 && closed.length > 0) this.add(closed, true, { fill: null, ...line });
    for (const ring of rings) {
      if (ring.closed && stroke.solid === 1) continue;
      // Only a line that isn't closed can be see-through: this one ends where it starts.
      this.add([ring.closed ? opened(ring) : ring], false, { ...line, ...(stroke.solid < 1 && { fillOpacity: stroke.solid }) });
    }
  }

  /** Adds a rectangle or an ellipse as one, if its sizes are whole: those of plain shapes are. */
  private plain(el: SVGGeometryElement, m: Matrix, fill: Paint | null, stroke: Paint | null, width: number): boolean {
    const near = (n: number) => Math.abs(n - Math.round(n)) < WHOLE;
    if (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6 || m.a <= 0 || m.d <= 0) return false;
    const box = boxOf(el);
    if (!box || (box.r > 0 && (Math.abs(m.a - m.d) > 1e-6 || box.r !== box.ry))) return false;
    // A plain shape's outline is inside its box; a drawing's goes along the edge.
    const out = stroke ? width : 0;
    const [w, h, radius] = [box.w * m.a + out, box.h * m.d + out, box.r > 0 ? box.r * m.a + out / 2 : 0];
    if (![w, h, radius].every(near) || w < 1 || h < 1 || radius > LIMITS.shapeRadiusMax) return false;
    const place = this.placed({ x: box.x * m.a + m.e - out / 2, y: box.y * m.d + m.f - out / 2, w: Math.round(w), h: Math.round(h) });
    this.push({
      type: "shape.create",
      shapeType: box.round ? "ellipse" : "rect",
      ...place,
      ...(fill ? this.filled(fill, place) : { fill: null }),
      stroke: stroke?.colour ?? null,
      strokeWidth: out,
      radius: Math.round(radius),
    });
    return true;
  }

  private add(rings: readonly Outline[], closed: boolean, look: Partial<NewShape>, fill?: Paint | FadingPaint): void {
    const { points, curves, starts } = joined(rings);
    if (points.length / 2 > LIMITS.shapePointsMax) throw new Unreadable("a very detailed part");
    const drawn = throughPoints({ ...flattened(points, curves), starts }, 0);
    if (!this.inside(drawn)) return;
    const { x, y, ...rest } = drawn;
    this.push({ type: "shape.create", shapeType: "path", closed, x, y, ...rest, ...look, ...(fill && this.filled(fill, drawn)) });
  }

  private push(shape: NewShape): void {
    if (!this.inside(shape)) return;
    if (this.shapes.length === SHAPES_MAX) throw new Unreadable("too many parts");
    this.shapes.push(shape);
  }

  /** Whether something is in the drawing, not beyond its edges, where it wouldn't show. */
  private inside({ x, y, w, h }: { x: number; y: number; w: number; h: number }): boolean {
    if (x >= this.size.w || y >= this.size.h || x + w <= 0 || y + h <= 0) return false;
    const spill = SPILL * Math.max(this.size.w, this.size.h);
    if (x < -spill || y < -spill || x + w > this.size.w + spill || y + h > this.size.h + spill) this.cut = true;
    return true;
  }

  private placed(box: { x: number; y: number; w: number; h: number }) {
    return { ...box, x: Math.round(box.x * 10) / 10, y: Math.round(box.y * 10) / 10 };
  }
}

/** An element's outlines as a path's commands. */
function outlineOf(el: SVGGeometryElement): string {
  const box = boxOf(el);
  if (box) return box.round ? ellipsePath(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2) : roundedRect(box.x, box.y, box.w, box.h, box.r, box.ry);
  if (el.localName === "line") {
    const { x1, y1, x2, y2 } = el as SVGLineElement;
    return `M${x1.baseVal.value} ${y1.baseVal.value}L${x2.baseVal.value} ${y2.baseVal.value}`;
  }
  if (el.localName === "path") return el.getAttribute("d") ?? "";
  const points = (el.getAttribute("points") ?? "").trim();
  return points ? `M${points}${el.localName === "polygon" ? "z" : ""}` : "";
}

/** The box of a rectangle, circle or ellipse, before its transforms, and its corners' radii; null for others. */
function boxOf(el: SVGGeometryElement): { x: number; y: number; w: number; h: number; r: number; ry: number; round: boolean } | null {
  if (el.localName === "rect") {
    const rect = el as SVGRectElement;
    const [x, y, w, h] = [rect.x, rect.y, rect.width, rect.height].map((v) => v.baseVal.value) as [number, number, number, number];
    // Given only one, both are that.
    const given = (name: "rx" | "ry") => (el.hasAttribute(name) && el.getAttribute(name) !== "auto" ? rect[name].baseVal.value : null);
    const [rx, ry] = [given("rx") ?? given("ry") ?? 0, given("ry") ?? given("rx") ?? 0];
    return { x, y, w, h, r: Math.min(rx, w / 2), ry: Math.min(ry, h / 2), round: false };
  }
  if (el.localName !== "circle" && el.localName !== "ellipse") return null;
  const { cx, cy } = el as SVGCircleElement;
  const [rx, ry] =
    el.localName === "circle" ? [(el as SVGCircleElement).r, (el as SVGCircleElement).r] : [(el as SVGEllipseElement).rx, (el as SVGEllipseElement).ry];
  const [a, b] = [rx!.baseVal.value, ry!.baseVal.value];
  return { x: cx.baseVal.value - a, y: cy.baseVal.value - b, w: 2 * a, h: 2 * b, r: 0, ry: 0, round: true };
}

/** A closed outline as a line that ends at its first point. */
function opened({ points, curves }: Ring): Ring {
  const first = curves?.slice(0, 2) ?? [0, 0];
  return { points: [...points, points[0]!, points[1]!], curves: curves && [0, 0, ...curves.slice(2), ...first, 0, 0], closed: false };
}

/** Points with no width, or height, to speak of made level: stretched to the least a shape can be, a dot would be a dash. */
function flattened(points: number[], curves: number[] | null): Outline {
  const kept = keptCurves(curves);
  const box = boxOfPoints(points, kept);
  const level = [0, 1].map((axis) => {
    const on = points.filter((_, i) => i % 2 === axis);
    return (axis === 0 ? box.w : box.h) <= 0.1 ? (Math.min(...on) + Math.max(...on)) / 2 : null;
  });
  return { points: points.map((n, i) => level[i % 2] ?? n), curves: kept && kept.map((n, i) => (level[i % 2] === null ? n : 0)) };
}
