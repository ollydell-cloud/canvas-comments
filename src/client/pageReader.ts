import { type PageColour, pageColours, type PageVariable } from "../shared/pageColours.js";
import { type PageBox, type PageDrawing, type PageFade, type PageNode, type PagePicture, type PageText, weightOf } from "../shared/pageItems.js";
import { type Corners, SQUARE } from "../shared/region.js";
import { joined } from "../shared/path.js";
import type { Shape } from "../shared/protocol.js";
import { readPath } from "../shared/svgPath.js";
import { readFade, turnedRound, type Way, wayThrough } from "../shared/fade.js";
import { readFilter } from "../shared/colourFilter.js";
import { colourReader, hex, type Rgba } from "./colourReader.js";
import { glowDrawing, isPainted, middleOf } from "./gradientPainter.js";
import { inHiddenFrame } from "./hiddenFrame.js";

/**
 * Reads a web page's code (**Add a web page**): lays it out in a hidden frame that can't run scripts, send anything or open
 * windows, and lists what's seen and where. Text is measured in this app's own font, as the canvas will show it in that.
 * What it finds becomes items in shared/pageItems.ts. See docs-site/docs/technical/canvas.md, Web pages.
 */

/**
 * A picture on the page, still to be kept by the server: at an address, or a drawing (SVG) as code. `crop`: only what shows of it
 * when it fills a box of this shape; `fits`: it's a background that doesn't, which only matters for a drawing; `size`: a drawing's,
 * which is made into a picture for each size it's shown at. `filter`: the page's colour filters on it, as CSS; `ink`: only its
 * outline is used, in this colour (a CSS mask); `turn`: it's turned this far, being this large with corners this round before that.
 */
export type PageSource = ({ url: string; crop?: { w: number; h: number }; fits?: true; size?: { w: number; h: number } } | { svg: string }) & {
  filter?: string;
  ink?: Rgba;
  turn?: { degrees: number; w: number; h: number; corners?: Corners };
};
/** A link that says it's a drawing. */
const DRAWING_LINK = /^data:image\/svg|\.svgz?(?:[?#]|$)/i;

export interface ReadPage {
  name: string;
  page: PageBox;
  sources: PageSource[];
  /** The names it has for its colours. */
  colours: PageColour[];
}

const ELEMENTS_MAX = 20_000;
/** The most of a page's variables looked at for its colours' names. */
const VARIABLES_MAX = 300;
/** The most backgrounds painted to see what colour they are on the whole; the rest are the colour they start with. */
const PAINTED_MAX = 300;
/** A glow less solid than this is hardly seen, and not worth one of a canvas's pictures. */
const FAINT = 0.1;
/** A window no wider than this is a phone's, and stays so; and the widest a page can ask for. */
const PHONE = 640;
const WIDEST = 8000;
/** What a page can load: styles, and pictures, which its layout may go by. No scripts, frames, fonts or requests. */
const ALLOWED = `default-src 'none'; img-src https: data: ${location.origin}; style-src https: 'unsafe-inline'`;
const NEVER = "script, iframe, frame, object, embed, portal, meta[http-equiv], link:not([rel~=stylesheet i]), base";
const REPLACED = new Set(["IMG", "SVG", "VIDEO", "CANVAS", "INPUT", "TEXTAREA", "SELECT", "AUDIO", "PROGRESS", "METER"]);
const ICON_FONT = /icon|symbols|awesome|glyph/i;

/** Where a colour on the page comes from: a property of an element, or of what it asks for (a form field's placeholder). */
interface Use {
  el: Element;
  property: "color" | "backgroundColor" | `border${"Top" | "Right" | "Bottom" | "Left"}Color`;
  asks?: boolean;
  value: string;
}

type Rgb = readonly [number, number, number];
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Reads a page as it would be in a window this wide. `address`: where it came from, if that's known. */
export async function readPage(code: string, width: number, address?: string): Promise<ReadPage> {
  const doc = new DOMParser().parseFromString(code, "text/html");
  // Where short addresses on it start from. A page mostly says its own; without any they would be on this app's site.
  const site = address ?? webAddress(doc.querySelector("link[rel~=canonical i]")?.getAttribute("href")) ?? "https://nowhere.invalid/";
  const start = webAddress(doc.querySelector("base[href]")?.getAttribute("href"), site) ?? site;
  doc.querySelectorAll(NEVER).forEach((el) => el.remove());
  doc.querySelectorAll("img[loading]").forEach((img) => img.removeAttribute("loading")); // those further down are measured too
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = ALLOWED;
  doc.head.prepend(policy);
  const base = doc.createElement("base");
  base.href = start;
  policy.after(base);
  // As it is once everything that fades or slides in has.
  const still = doc.createElement("style");
  still.textContent =
    "*, ::before, ::after { animation-duration: 0s !important; animation-delay: 0s !important; animation-timeline: auto !important; transition: none !important; }";
  doc.head.append(still);

  return inHiddenFrame(doc, width, (inner, view, frame) => {
    // A page that's one part with a width of its own, such as a frame's (Download as HTML), is read as wide as that.
    const whole = inner.body.children.length === 1 ? parseFloat(view.getComputedStyle(inner.body.children[0]!).maxWidth) : NaN;
    if (width > PHONE && whole > width && whole <= WIDEST) frame.style.width = `${(width = whole)}px`;
    if (inner.body.getElementsByTagName("*").length > ELEMENTS_MAX) throw new Error("There's too much on that page. Try a part of it.");
    return new Reader(inner, view, width).read();
  });
}

/** An address on the web in full, or undefined if it isn't one. */
function webAddress(href: string | null | undefined, from?: string): string | undefined {
  const url = href && URL.canParse(href, from) ? new URL(href, from) : null;
  return url && /^https?:$/.test(url.protocol) ? url.href : undefined;
}

class Reader {
  private readonly sources: PageSource[] = [];
  private readonly colour = colourReader();
  private readonly paint = new OffscreenCanvas(1, 1).getContext("2d")!;
  private readonly icons = new Set<Element>();
  private readonly uses: Use[] = [];
  /** What the page puts behind other things, in the stacking context being read. */
  private low: { z: number; nodes: PageNode[] }[] = [];
  /** The colour filters on what's being read, its own first, as CSS. */
  private filter = "";
  /** The colours of backgrounds that aren't plain, on the whole. */
  private readonly middles = new Map<Element, Rgba>();
  /** Elements whose background only shows in their words. */
  private readonly inked = new Set<Element>();
  /** List items whose bullet or number is in their text already. */
  private readonly marked = new Set<Element>();

  constructor(
    private readonly doc: Document,
    private readonly view: Window & typeof globalThis,
    private readonly width: number,
  ) {}

  async read(): Promise<ReadPage> {
    const { doc } = this;
    const weights: [HTMLElement, number][] = [];
    const sizes: [HTMLElement, number][] = [];
    for (const el of doc.body.querySelectorAll<HTMLElement>("*")) {
      const css = this.style(el);
      if (ICON_FONT.test(css.fontFamily)) this.icons.add(el);
      const weight = Number(css.fontWeight);
      if (el.style && weight !== weightOf(weight)) weights.push([el, weightOf(weight)]);
      // A canvas's text is a whole number high.
      const size = parseFloat(css.fontSize);
      if (el.style && size >= 8 && size !== Math.round(size)) sizes.push([el, Math.round(size)]);
    }
    // Text is measured as a canvas will show it.
    for (const [el, weight] of weights) el.style.setProperty("font-weight", `${weight}`, "important");
    for (const [el, size] of sizes) el.style.setProperty("font-size", `${size}px`, "important");
    const font = doc.createElement("style");
    font.textContent = `* { font-family: ${getComputedStyle(document.body).fontFamily} !important; letter-spacing: normal !important; word-spacing: normal !important; text-wrap: wrap !important; }`;
    doc.head.append(font);
    await this.paintBackgrounds();

    const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
    const [html, body] = [this.style(doc.documentElement), this.style(doc.body)];
    const from = [html, body].findIndex((s) => this.colour(s.backgroundColor)[3] > 0);
    const fill = over(from < 0 ? [255, 255, 255, 1] : this.colour([html, body][from]!.backgroundColor), [255, 255, 255]);
    if (from >= 0) this.use([doc.documentElement, doc.body][from]!, "backgroundColor", hex(fill));
    const all = { x: 0, y: 0, w: this.width, h: height };
    const kids = this.element(doc.body, fill, 1, all);
    // The window has the body's colour already.
    for (const k of kids) if (k.kind === "box" && k.fill === hex(fill)) k.fill = null;
    const name = (doc.title || doc.querySelector("h1")?.textContent || "").replace(/\s+/g, " ").trim() || "Web page";
    return { name, sources: this.sources, page: { ...box(all), fill: hex(fill), kids }, colours: this.named() };
  }

  /** Finds the colours of the backgrounds that aren't one a canvas has. */
  private async paintBackgrounds(): Promise<void> {
    const painted: [Element, CSSStyleDeclaration, DOMRect][] = [];
    for (const el of this.doc.body.querySelectorAll("*")) {
      const css = this.style(el);
      if (css.backgroundImage === "none") continue;
      if (/\btext\b/.test(css.backgroundClip)) this.inked.add(el);
      const at = el.getBoundingClientRect();
      if (isPainted(css.backgroundImage) && (this.inked.has(el) || !readFade(css.backgroundImage, at.width, at.height))) painted.push([el, css, at]);
    }
    const found = await Promise.all(
      painted.slice(0, PAINTED_MAX).map(async ([el, css, at]) => [el, await middleOf(css, Math.round(at.width), Math.round(at.height))] as const),
    );
    for (const [el, colour] of found) if (colour) this.middles.set(el, colour);
  }

  /** The colour words are drawn in: their own, or the background that shows in them. `is`: whose it is, if it's a colour of the page's. */
  private inkOf(el: Element, css: CSSStyleDeclaration): { colour: Rgba; is: boolean } {
    const own = css.webkitTextFillColor || css.color;
    const colour = this.colour(own);
    if (colour[3] < 0.5)
      for (let from: Element | null = el; from; from = from.parentElement) {
        const shows = this.inked.has(from) && this.middles.get(from);
        if (shows) return { colour: shows, is: false };
      }
    return { colour, is: own === css.color };
  }

  /** Notes where a colour that's seen comes from. */
  private use(el: Element, property: Use["property"], seen: string | null, asks = false): void {
    if (seen !== null) this.uses.push({ el, property, asks, value: seen });
  }

  /** A property's colour now, however see-through; null when it's hardly there. */
  private valueOf({ el, property, asks }: Omit<Use, "value">): string | null {
    const [r, g, b, a] = this.colour((asks ? this.view.getComputedStyle(el, "::placeholder") : this.style(el))[property]);
    return a > 0.05 ? hex([r, g, b]) : null;
  }

  /**
   * The page's own names for its colours: its style sheet's variables, those its elements really use. To find out which, each gets a
   * colour nobody else has, and the elements are looked at again. Last, as it leaves the page in those colours.
   */
  private named(): PageColour[] {
    const { doc } = this;
    const count = new Map<string, number>();
    for (const { value } of this.uses) count.set(value, (count.get(value) ?? 0) + 1);
    const css = this.style(doc.body);
    const variables = this.variables()
      .flatMap((name) => {
        const written = css.getPropertyValue(name).trim();
        const kind = kindOf(written);
        if (!kind) return [];
        const [r, g, b, a] = this.colour(kind(written));
        const value = hex([r, g, b]);
        return a === 1 && count.has(value) ? [{ name, written, kind, value }] : [];
      })
      .slice(0, VARIABLES_MAX);
    if (variables.length === 0) return [];
    const roots = [doc.documentElement, doc.body];
    const set = (name: string, to: string) => roots.forEach((el) => el.style.setProperty(name, to, "important"));

    // Which are made of which: a button's colour may be the brand's.
    const parts = new Map(variables.map((v) => [v.name, new Set([v.name])]));
    variables.forEach((v, i) => {
      const others = variables.filter((o) => o !== v && o.value === v.value);
      if (others.length === 0) return;
      const before = roots.map((el) => [el.style.getPropertyValue(v.name), el.style.getPropertyPriority(v.name)] as const);
      set(v.name, trial(v.written, i));
      for (const o of others) if (css.getPropertyValue(o.name).trim() !== o.written) parts.get(o.name)!.add(v.name);
      roots.forEach((el, k) => el.style.setProperty(v.name, ...before[k]!));
    });

    const byTrial = new Map(
      variables.map((v, i) => {
        const to = trial(v.written, i);
        set(v.name, to);
        const [r, g, b] = this.colour(v.kind(to));
        return [hex([r, g, b]), v] as const;
      }),
    );
    const uses = new Map<string, number>();
    for (const use of this.uses) {
      const now = this.valueOf(use);
      const v = now === null || now === use.value ? undefined : byTrial.get(now);
      // Not one that's mixed with what's behind it: that's seen as another colour.
      if (v?.value === use.value) for (const part of parts.get(v.name)!) uses.set(part, (uses.get(part) ?? 0) + 1);
    }
    return pageColours(
      count,
      variables.map((v): PageVariable => ({ variable: v.name, value: v.value, uses: uses.get(v.name) ?? 0 })),
    );
  }

  /** The names of the page's variables: those the browser lists, and those in the style sheets it lets us read. */
  private variables(): string[] {
    const names = new Set([...this.style(this.doc.body)].filter((name) => name.startsWith("--")));
    for (const sheet of this.doc.styleSheets) {
      try {
        for (const rule of sheet.cssRules) for (const [name] of rule.cssText.matchAll(/--[\w-]+(?=\s*:)/g)) names.add(name);
      } catch {
        // Another website's: only the browser's own list has those.
      }
    }
    return [...names];
  }

  private style(el: Element): CSSStyleDeclaration {
    return this.view.getComputedStyle(el);
  }

  /** `solid`: how see-through it is, all told. */
  private source(of: PageSource, solid: number): number {
    const filter = `${this.filter}${solid < 0.99 ? ` opacity(${Math.round(solid * 100) / 100})` : ""}`.trim();
    const source: PageSource = { ...of, ...(filter && { filter }) };
    const same = JSON.stringify(source);
    const at = this.sources.findIndex((s) => JSON.stringify(s) === same);
    return at >= 0 ? at : this.sources.push(source) - 1;
  }

  /**
   * An element and what's in it, without what the page puts behind other things (a negative `z-index`): that goes first in the
   * element it can't be lower than, its stacking context.
   */
  private element(el: Element, behind: Rgb | null, solid: number, clip: Rect): PageNode[] {
    const outer = this.filter;
    const { filter } = this.style(el);
    if (readFilter(filter).length > 0) this.filter = `${filter} ${outer}`;
    const nodes = this.inOwnContext(el, behind, solid, clip);
    this.filter = outer;
    return nodes;
  }

  private inOwnContext(el: Element, behind: Rgb | null, solid: number, clip: Rect): PageNode[] {
    const css = this.style(el);
    const z = levelOf(css, el.parentElement && this.style(el.parentElement));
    if (el !== this.doc.body && z === null && !isContext(css)) return this.inOrder(el, behind, solid, clip);
    const outer = this.low;
    this.low = [];
    const nodes = this.inOrder(el, behind, solid, clip);
    const low = this.low.sort((a, b) => a.z - b.z).flatMap((l) => l.nodes);
    this.low = outer;
    const [first] = nodes;
    // On the element's own background.
    if (nodes.length === 1 && first?.kind === "box") first.kids.splice(first.backs ?? 0, 0, ...low);
    else nodes.unshift(...low);
    if (z === null || z >= 0 || nodes.length === 0) return nodes;
    // It leaves the elements that cut it off, so it's cut off here.
    const isWhole = clip.x <= 0 && clip.x + clip.w >= this.width;
    this.low.push({ z, nodes: isWhole ? nodes : [{ ...box(clip), clips: SQUARE, kids: nodes }] });
    return [];
  }

  /** `behind`: the colour it's on, null for a picture; `solid`: how see-through what it's in is; `clip`: what of it can show. */
  private inOrder(el: Element, behind: Rgb | null, solid: number, clip: Rect): PageNode[] {
    if (this.icons.has(el)) return [];
    const css = this.style(el);
    if (css.display === "none") return [];
    solid *= Number(css.opacity);
    if (solid < 0.05) return [];
    const r = el.getBoundingClientRect();
    let at: Rect = { x: r.x, y: r.y, w: r.width, h: r.height };
    const tag = el.tagName.toUpperCase();
    const rotation = turnOf(css);
    if (rotation !== 0) {
      // Turned about its middle: as it would be if it weren't.
      const [w, h] = el instanceof this.view.HTMLElement ? [el.offsetWidth, el.offsetHeight] : [parseFloat(css.width), parseFloat(css.height)];
      at = { x: at.x + (at.w - w) / 2, y: at.y + (at.h - h) / 2, w, h };
    }
    const shows = css.visibility === "visible" && at.w > 0 && at.h > 0 && inside(at, clip);
    if (REPLACED.has(tag)) return shows ? this.replaced(el, tag, css, at, behind, solid, rotation) : [];
    if (css.display === "contents") return this.content(el, css, at, behind, solid, clip, false, 0).kids;

    const masked = shows ? (this.iconIn(el, css, at, solid, rotation) ?? this.glowIn(el, css, at, solid, rotation)) : null;
    if (masked) return masked;

    // The body's is the window's: it cuts nothing off, however low the body is.
    const cuts = el !== this.doc.body && (css.overflowX !== "visible" || css.overflowY !== "visible");
    if (cuts || css.clipPath !== "none") {
      clip = common(clip, at);
      if (clip.w <= 1 || clip.h <= 1) return []; // text for screen readers only
    }

    const ground = behind ?? ([255, 255, 255] as const);
    const own = this.colour(css.backgroundColor);
    let fill = own[3] * solid > 0.01 ? over([own[0], own[1], own[2], own[3] * solid], ground) : null;
    const corners = cornersOf(css, at);
    const rounded = corners.some((r) => r > 0) && { corners };
    const back: PageNode[] = [];
    // Kept as it is only when it's its own colour that's see-through, not all of the element with what's in it.
    let clear = fill && solid === 1 && own[3] >= 0.05 && own[3] <= 0.95 ? { color: hex(own), opacity: Math.round(own[3] * 100) / 100 } : undefined;
    let fade: PageFade | undefined;
    let onPicture = behind === null && (fill === null || clear !== undefined);
    if (this.inked.has(el)) [fill, clear] = [null, undefined];
    else if (shows && css.backgroundImage !== "none") {
      const link = /url\("((?:[^"\\]|\\.)*)"\)/.exec(css.backgroundImage)?.[1]?.replace(/\\(.)/g, "$1");
      const first = /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}/i.exec(css.backgroundImage)?.[0];
      if (link && /^data:|^https?:/.test(link) && at.w >= 1) {
        back.push({
          kind: "picture",
          ...at,
          picture: this.source(
            {
              url: link,
              crop: { w: Math.round(at.w), h: Math.round(at.h) },
              ...(css.backgroundSize !== "cover" && { fits: true as const }),
            },
            solid,
          ),
          name: "Background",
          ...rounded,
        });
        onPicture = true;
      } else if (first) {
        // A gradient of two colours in a straight line, or any other as the colour it is on the whole.
        const c = this.middles.get(el) ?? this.colour(first);
        const two = solid === 1 ? this.fadeOf(css, at, fill) : null;
        if (two) {
          [fill, clear, fade] = [two.fill ?? over(two.start, ground), two.clear, two.fade];
        } else if (c[3] * solid > 0.05) {
          const isClear = fill === null && solid === 1 && c[3] <= 0.95;
          clear = isClear ? { color: hex(c), opacity: Math.round(c[3] * 100) / 100 } : undefined;
          onPicture = behind === null && isClear;
          fill = over([c[0], c[1], c[2], c[3] * solid], fill ?? ground);
        }
      }
    }
    if (!shows) [fill, clear, fade] = [null, undefined, undefined];
    if (fill) this.use(el, "backgroundColor", clear?.color ?? hex(fill));
    const sides = (["Top", "Right", "Bottom", "Left"] as const).map((side) => {
      const style = css[`border${side}Style`];
      const width = style === "none" || style === "hidden" ? 0 : parseFloat(css[`border${side}Width`]);
      const c = this.colour(css[`border${side}Color`]);
      return { width, color: c[3] * solid > 0.05 ? hex(over([c[0], c[1], c[2], c[3] * solid], ground)) : null };
    });
    const drawn = sides.filter((s) => s.width > 0 && s.color !== null);
    let line: PageBox["line"] = null;
    const edges: PageNode[] = [];
    if (shows && drawn.length === 4) {
      line = { color: drawn[0]!.color!, width: drawn[0]!.width };
      this.use(el, "borderTopColor", line.color);
    } else if (shows)
      sides.forEach(({ width, color }, i) => {
        if (width === 0 || color === null) return;
        this.use(el, `border${(["Top", "Right", "Bottom", "Left"] as const)[i]!}Color`, color);
        const half = width / 2;
        const [x, y, w, h] = [
          [at.x, at.y + half, at.w, 0],
          [at.x + at.w - half, at.y, 0, at.h],
          [at.x, at.y + at.h - half, at.w, 0],
          [at.x + half, at.y, 0, at.h],
        ][i] as [number, number, number, number];
        edges.push(drawing({ type: "line", x, y, w, h, stroke: color, strokeWidth: width }, { x, y, w, h }));
      });
    // An outline that's a shadow, maybe one of several.
    if (shows && !line)
      for (const [, colour, width] of css.boxShadow.matchAll(/(\w+\([^()]*\)) 0px 0px 0px ([\d.]+)px inset/g)) {
        const c = this.colour(colour!);
        if (parseFloat(width!) === 0 || c[3] * solid <= 0.05) continue;
        line = { color: hex(over([c[0], c[1], c[2], c[3] * solid], ground)), width: parseFloat(width!) };
        break;
      }

    const { kids } = this.content(el, css, at, onPicture ? null : fill === null ? behind : fill, solid, clip, true, rotation);
    if (kids.length === 1 && kids[0]!.kind === "text" && fill === null && !line && back.length === 0 && edges.length === 0) return kids;
    const corner = parseFloat(css.borderTopLeftRadius) || 0;
    const radius = css.borderTopLeftRadius.includes("%") ? (corner / 100) * Math.min(at.w, at.h) : corner;
    const round = css.borderTopLeftRadius.includes("%") ? corner >= 50 : radius >= at.w / 2 && radius >= at.h / 2 && Math.abs(at.w - at.h) < 1;
    return [
      {
        ...box(at),
        fill: fill && hex(fill),
        ...(clear && { clear }),
        ...(fade && { fade }),
        line,
        radius,
        round,
        rotation,
        ...(cuts && { clips: corners }),
        onPicture,
        ...(back.length > 0 && { backs: back.length }),
        kids: [...back, ...kids, ...edges],
      },
    ];
  }

  /** What's in an element: its text, a piece for each run of it between other things, and those. */
  private content(
    el: Element,
    css: CSSStyleDeclaration,
    at: Rect,
    behind: Rgb | null,
    solid: number,
    clip: Rect,
    isBox: boolean,
    rotation: number,
  ): { kids: PageNode[] } {
    /** What there is, with the element it's from and how high the page puts that. */
    const parts: { el: Element | null; z: number; nodes: PageNode[] }[] = [];
    let run: Node[] = [];
    let others = 0;
    const flush = (whole: boolean) => {
      const text = run.length > 0 ? this.text(run, el, css, at, behind, solid, whole, rotation) : null;
      if (text && inside(text, clip)) parts.push({ el: null, z: 0, nodes: [text] });
      run = [];
    };
    const look = (parent: Node) => {
      // Links in a row, with room between them, aren't a sentence.
      const words = [...parent.childNodes].some((c) => c.nodeType === 3 && (c as Text).data.trim() !== "");
      for (const child of parent.childNodes) {
        if (child.nodeType === 3) run.push(child);
        else if (child.nodeType !== 1) continue;
        else if (this.isInline(child as Element) && (words || !this.isApart(child as Element))) run.push(child);
        else if (
          !this.isInline(child as Element) &&
          this.style(child as Element).display === "inline" &&
          !REPLACED.has((child as Element).tagName.toUpperCase())
        )
          look(child);
        else {
          flush(false);
          others++;
          const nodes = this.element(child as Element, behind, solid, clip);
          if (nodes.length > 0) parts.push({ el: child as Element, z: levelOf(this.style(child as Element), css) ?? 0, nodes });
        }
      }
    };
    look(el);
    flush(isBox && others === 0 && /^(block|inline-block|list-item|table-cell|flow-root)$/.test(css.display));
    // What's put higher goes after what follows it, unless something in that is as high.
    for (const part of parts.filter((p) => p.z > 0).sort((a, b) => a.z - b.z))
      for (let i = parts.indexOf(part); parts[i + 1] && parts[i + 1]!.z < part.z && !this.reaches(parts[i + 1]!.el, part.z); i++)
        [parts[i], parts[i + 1]] = [parts[i + 1]!, part];
    return { kids: parts.flatMap((p) => p.nodes) };
  }

  /** Whether something in an element is put this high, or higher. */
  private reaches(el: Element | null, z: number): boolean {
    return el !== null && [...el.querySelectorAll("*")].some((e) => (levelOf(this.style(e), this.style(e.parentElement!)) ?? 0) >= z);
  }

  /** Only words: an element that's part of a sentence, with nothing else in it. */
  private isInline(el: Element): boolean {
    if (REPLACED.has(el.tagName.toUpperCase())) return false;
    if (el.tagName === "BR" || el.tagName === "WBR") return true;
    const { display } = this.style(el);
    return display === "none" || (display === "inline" && [...el.children].every((c) => this.isInline(c)));
  }

  /** The bullet or number of the list item that this text begins, with the space after it. */
  private markOf(first: Node, el: Element): string {
    const item = el.closest("li");
    if (!item || this.marked.has(item) || this.style(item).display !== "list-item") return "";
    // Only the first words in it.
    for (let n: Node | null = first; n && n !== item; n = n.parentNode)
      for (let before = n.previousSibling; before; before = before.previousSibling) if (before.textContent?.trim()) return "";
    this.marked.add(item);
    const type = this.style(item).listStyleType;
    if (type === "none" || this.style(item).listStyleImage !== "none") return "";
    if (!/decimal|alpha|latin|roman/.test(type)) return "•  ";
    const list = item.parentElement as HTMLOListElement;
    let n = list.tagName === "OL" ? list.start : 1;
    for (const li of list.children) {
      if (li.tagName === "LI" && li.hasAttribute("value")) n = (li as HTMLLIElement).value;
      if (li === item) break;
      if (li.tagName === "LI") n++;
    }
    return `${/alpha|latin/.test(type) && n >= 1 && n <= 26 ? String.fromCharCode(96 + n) : n}.  `;
  }

  /** Words with room beside them, or a colour of their own, such as a link in a menu or a tag. */
  private isApart(el: Element): boolean {
    const css = this.style(el);
    if (css.display === "none" || !el.textContent?.trim()) return false;
    const beside = Math.max(...(["Left", "Right"] as const).map((s) => parseFloat(css[`margin${s}`]) + parseFloat(css[`padding${s}`])));
    return beside >= parseFloat(css.fontSize) * 0.4 || this.colour(css.backgroundColor)[3] > 0;
  }

  /** A run of text. `whole`: it's all there is in its element, which it's placed in. */
  private text(
    run: Node[],
    el: Element,
    css: CSSStyleDeclaration,
    at: Rect,
    behind: Rgb | null,
    solid: number,
    whole: boolean,
    rotation: number,
  ): PageText | null {
    /** How much of the text has each look. */
    const looks = new Map<string, { n: number; css: CSSStyleDeclaration; el: Element }>();
    let text = "";
    const read = (node: Node, parent: Element) => {
      if (node.nodeType === 3) {
        const of = this.style(parent);
        if (of.visibility !== "visible" || this.icons.has(parent)) return;
        const keeps = of.whiteSpace.startsWith("pre") || of.whiteSpace === "break-spaces";
        let words = (node as Text).data;
        if (!keeps) words = words.replace(/[\t\n\r\f ]+/g, " ");
        if (of.textTransform === "uppercase") words = words.toUpperCase();
        else if (of.textTransform === "lowercase") words = words.toLowerCase();
        else if (of.textTransform === "capitalize") words = words.replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase());
        if (!keeps && (text === "" || /\s$/.test(text))) words = words.trimStart();
        text += words;
        const key = `${of.fontSize} ${of.fontWeight} ${of.color} ${of.webkitTextFillColor}`;
        const known = looks.get(key) ?? { n: 0, css: of, el: parent };
        known.n += words.trim().length;
        looks.set(key, known);
      } else if (node.nodeType === 1) {
        if ((node as Element).tagName === "BR") text = `${text.trimEnd()}\n`;
        else if (this.style(node as Element).display !== "none") node.childNodes.forEach((c) => read(c, node as Element));
      }
    };
    for (const node of run) read(node, node.parentElement ?? el);
    text = text.replace(/^\s*\n|\s+$/g, "");
    if (!text.trim()) return null;

    const range = this.doc.createRange();
    range.setStartBefore(run[0]!);
    range.setEndAfter(run.at(-1)!);
    const lines: Rect[] = [];
    for (const r of [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).sort((a, b) => a.top - b.top || a.left - b.left)) {
      const line = lines.at(-1);
      // On the line it shares most of its height with.
      if (line && Math.min(r.bottom, line.y + line.h) - Math.max(r.top, line.y) > Math.min(r.height, line.h) / 2) {
        const [right, bottom] = [Math.max(line.x + line.w, r.right), Math.max(line.y + line.h, r.bottom)];
        line.x = Math.min(line.x, r.left);
        line.y = Math.min(line.y, r.top);
        [line.w, line.h] = [right - line.x, bottom - line.y];
      } else lines.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    if (lines.length === 0) return null;
    const x = Math.min(...lines.map((l) => l.x));
    const y = Math.min(...lines.map((l) => l.y));
    let place: Rect = { x, y, w: Math.max(...lines.map((l) => l.x + l.w)) - x, h: Math.max(...lines.map((l) => l.y + l.h)) - y };
    const longest = Math.max(...lines.map((l) => l.w));
    if (whole) {
      const px = (key: "Top" | "Right" | "Bottom" | "Left") => parseFloat(css[`padding${key}`]) + parseFloat(css[`border${key}Width`]);
      const room = { x: at.x + px("Left"), y: at.y + px("Top"), w: at.w - px("Left") - px("Right"), h: at.h - px("Top") - px("Bottom") };
      // Turned, its lines can't be measured, only its element.
      if (rotation !== 0) place = room;
      else {
        const middle = Math.abs(place.y - room.y - (room.y + room.h - place.y - place.h)) <= 2;
        place = { x: room.x, w: Math.max(room.w, longest), ...(middle && room.h >= place.h - 2 ? { y: room.y, h: room.h } : { y: place.y, h: place.h }) };
      }
    }
    const { css: most, el: speaks } = [...looks.values()].sort((a, b) => b.n - a.n)[0]!;
    const { colour: c, is } = this.inkOf(speaks, most);
    const color = hex(over([c[0], c[1], c[2], c[3] * solid], behind ?? [255, 255, 255]));
    if (is) this.use(speaks, "color", color);
    const align = css.textAlign.replace("-webkit-", "");
    const backwards = css.direction === "rtl";
    const mark = rotation === 0 && !backwards && align !== "center" ? this.markOf(run[0]!, el) : "";
    if (mark) {
      // In the text, which starts where the mark was.
      this.paint.font = `${weightOf(Number(most.fontWeight))} ${most.fontSize} ${most.fontFamily}`;
      const room = this.paint.measureText(mark).width;
      place = { ...place, x: place.x - room, w: place.w + room };
      text = mark + text;
    }
    return {
      kind: "text",
      ...place,
      text,
      fontSize: parseFloat(most.fontSize),
      bold: Number(most.fontWeight) || 400,
      color,
      align: (align === "center" ? "center" : align === "right" || align === (backwards ? "start" : "end") ? "right" : "left") satisfies Shape["align"],
      rotation,
      lines: rotation === 0 ? lines.length : 1,
      longest: rotation === 0 ? longest : place.w,
    };
  }

  /** An icon that's a colour seen through a picture's outline (a CSS mask), as many icon sets are drawn; null for anything else. */
  private iconIn(el: Element, css: CSSStyleDeclaration, at: Rect, solid: number, rotation: number): PageNode[] | null {
    const link = /^url\("((?:[^"\\]|\\.)*)"\)$/.exec(css.maskImage)?.[1]?.replace(/\\(.)/g, "$1");
    if (!link || !/^data:image|^https?:/.test(link) || !isEmpty(el)) return null;
    const own = this.colour(css.backgroundColor);
    const ink = this.middles.get(el) ?? own;
    if (ink[3] * solid < 0.05) return null;
    const crop = { w: Math.round(at.w), h: Math.round(at.h) };
    const { place, turn } = turned(at, rotation);
    const picture = this.source({ url: link, crop, ...(css.maskSize !== "cover" && { fits: true as const }), ink, ...turn }, solid);
    return [{ kind: "picture", ...place, picture, name: "Icon" }];
  }

  /** A soft glow: an empty box whose background a gradient cuts to a shape without edges (a CSS mask). Null for anything else. */
  private glowIn(el: Element, css: CSSStyleDeclaration, at: Rect, solid: number, rotation: number): PageNode[] | null {
    if (!isPainted(css.maskImage) || !isEmpty(el)) return null;
    if (css.backgroundImage === "none" ? this.colour(css.backgroundColor)[3] === 0 : !isPainted(css.backgroundImage)) return null;
    if (solid < FAINT) return [];
    const { place, turn } = turned(at, rotation);
    const picture = this.source({ svg: glowDrawing(css, Math.round(at.w), Math.round(at.h)), ...turn }, solid);
    return [{ kind: "picture", ...place, picture, name: "Glow" }];
  }

  /** What isn't made of other elements: pictures, drawings and form fields. */
  private replaced(el: Element, tag: string, css: CSSStyleDeclaration, at: Rect, behind: Rgb | null, solid: number, rotation: number): PageNode[] {
    if (tag === "IMG" || tag === "VIDEO") {
      const img = el as HTMLImageElement & HTMLVideoElement;
      const url = tag === "IMG" ? img.currentSrc || img.src : img.poster;
      if (!/^(data:|https?:)/.test(url)) return [];
      const cropped = css.objectFit === "cover" || css.objectFit === "none";
      const size = { w: Math.round(at.w), h: Math.round(at.h) };
      const corners = cornersOf(css, at);
      const { place, turn } = turned(at, rotation, corners);
      const picture = this.source({ url, ...(cropped ? { crop: size } : DRAWING_LINK.test(url) && { size }), ...turn }, solid);
      const name = (el.getAttribute("alt") ?? "").trim() || "Picture";
      return [{ kind: "picture", ...place, picture, name, ...(!turn && corners.some((r) => r > 0) && { corners }) } satisfies PagePicture];
    }
    if (tag === "SVG") {
      const shape = this.shapeIn(el, css, at, rotation);
      if (shape) return [shape];
      const { place, turn } = turned(at, rotation);
      return [{ kind: "picture", ...place, picture: this.source({ svg: this.drawingCode(el, at), ...turn }, solid), name: "Drawing" }];
    }
    if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return [];
    // A form field: its box, and what's written in it, or what it asks for.
    const input = el as HTMLInputElement;
    const ground = behind ?? ([255, 255, 255] as const);
    const small = tag === "INPUT" && (input.type === "checkbox" || input.type === "radio");
    const words = small
      ? ""
      : tag === "SELECT"
        ? ((el as HTMLSelectElement).selectedOptions[0]?.text ?? "")
        : input.type === "password"
          ? ""
          : input.value || input.placeholder;
    const own = this.colour(css.backgroundColor);
    const border = this.colour(css.borderTopColor);
    const width = parseFloat(css.borderTopWidth) || (small ? 1 : 0);
    const asks = !small && tag !== "SELECT" && input.value === "";
    const c = this.colour(asks ? this.view.getComputedStyle(el, "::placeholder").color : css.color);
    const pad = parseFloat(css.paddingLeft) + width;
    const color = hex(over([c[0], c[1], c[2], c[3] * solid], ground));
    const fill = own[3] > 0 ? hex(over([own[0], own[1], own[2], own[3] * solid], ground)) : null;
    const line = width > 0 ? hex(over([border[0], border[1], border[2], Math.max(border[3], small ? 1 : 0) * solid], ground)) : null;
    if (words) this.use(el, "color", color, asks);
    this.use(el, "backgroundColor", fill);
    this.use(el, "borderTopColor", line);
    const kids: PageNode[] = words
      ? [
          {
            kind: "text",
            x: at.x + pad,
            y: at.y,
            w: Math.max(1, at.w - 2 * pad),
            h: at.h,
            text: words,
            fontSize: parseFloat(css.fontSize),
            bold: Number(css.fontWeight) || 400,
            color,
            align: css.textAlign === "center" || /^(submit|button|reset)$/.test(input.type) ? "center" : "left",
            rotation: 0,
            lines: 1,
            longest: 0,
          },
        ]
      : [];
    return [
      {
        ...box(at),
        fill,
        line: line ? { color: line, width } : null,
        radius: parseFloat(css.borderTopLeftRadius) || 0,
        round: tag === "INPUT" && input.type === "radio",
        kids,
      },
    ];
  }

  /** The line or freeform shape that a drawing from **Download as HTML** was; null for any other. */
  private shapeIn(svg: Element, css: CSSStyleDeclaration, at: Rect, rotation: number): PageDrawing | null {
    const parts = [...svg.children].filter((el) => el.tagName !== "defs");
    const one = parts.length === 1 ? parts[0]! : null;
    const [, , vw, vh] = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
    if (!one || !vw || !vh || svg.getAttribute("preserveAspectRatio") !== "none") return null;
    const [across, down] = [at.w / vw, at.h / vh];
    const colourOf = (key: "stroke" | "fill") => {
      const css = one.getAttribute(key);
      return css && css !== "none" ? hex(over(this.colour(css), [255, 255, 255])) : null;
    };
    const opacity = Number(one.getAttribute("fill-opacity") ?? one.getAttribute("stroke-opacity") ?? 1);
    const look = {
      ...(opacity < 1 && { fillOpacity: opacity }),
      stroke: colourOf("stroke"),
      strokeWidth: Number(one.getAttribute("stroke-width")) || 1,
      rotation,
    };
    if (one.tagName === "line") {
      const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((k, i) => Number(one.getAttribute(k)) * (i % 2 ? down : across)) as [
        number,
        number,
        number,
        number,
      ];
      const line = { x: at.x + x1, y: at.y + y1, w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
      return drawing({ type: "line", ...line, ...look }, line);
    }
    const rings = one.tagName === "path" ? readPath(one.getAttribute("d") ?? "") : null;
    const closed = rings?.every((r) => r.closed) ?? false;
    if (!rings?.length || (rings.length > 1 && !closed)) return null;
    const { starts, ...points } = joined(rings);
    const outline = { ...points, ...(starts && { starts }), closed };
    const place = { x: at.x, y: at.y, w: Math.max(1, at.w), h: Math.max(1, at.h) };
    const id = /^url\(#(.+)\)$/.exec(one.getAttribute("fill") ?? "")?.[1];
    const gradient = id ? svg.querySelector(`linearGradient[id="${CSS.escape(id)}"]`) : null;
    if (id && !gradient) return null;
    return drawing({ type: "path", ...place, ...outline, ...look, ...(gradient ? this.fadeIn(gradient, vw, vh) : { fill: colourOf("fill") }) }, place);
  }

  /** A freeform shape's fade from **Download as HTML**: its first and last stops, and where it goes over the shape. */
  private fadeIn(gradient: Element, w: number, h: number): Partial<Shape> {
    const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((k) => Number(gradient.getAttribute(k))) as [number, number, number, number];
    const { angle, from, to } = wayThrough(w, h, x1, y1, x2, y2);
    const [first, last] = [gradient.firstElementChild!, gradient.lastElementChild!];
    const solid = (stop: Element) => Number(stop.getAttribute("stop-opacity") ?? 1);
    const colour = (stop: Element) => hex(this.colour(this.view.getComputedStyle(stop).stopColor));
    return { fill: colour(first), fillOpacity: solid(first), fade: colour(last), fadeOpacity: solid(last), fadeAngle: angle, fadeFrom: from, fadeTo: to };
  }

  /** A background that fades between two colours in a straight line, over its plain colour (`under`), if it has one. Null for any other. */
  private fadeOf(css: CSSStyleDeclaration, at: Rect, under: Rgb | null): { fill: Rgb | null; start: Rgba; clear: PageBox["clear"]; fade: PageFade } | null {
    if (css.backgroundSize !== "auto" || (css.backgroundClip !== "border-box" && css.backgroundClip !== "padding-box")) return null;
    const read = readFade(css.backgroundImage, at.w, at.h);
    if (!read) return null;
    let ends = read.colours.map((c) => this.colour(c)) as [Rgba, Rgba];
    let way: Way = read;
    // What's under it all the way is mixed in: one shape has one fill.
    if (under) ends = ends.map((c) => [...over(c, under), 1] as const) as [Rgba, Rgba];
    // The fill is never all see-through, but what it fades to can be.
    if (ends[0][3] < 0.05) [ends, way] = [[ends[1], ends[0]], turnedRound(read)];
    const [start, end] = ends;
    if (start[3] < 0.05) return null;
    const opacity = Math.round(start[3] * 100) / 100;
    return {
      fill: opacity === 1 ? [start[0], start[1], start[2]] : null,
      start,
      clear: opacity < 1 ? { color: hex(start), opacity } : undefined,
      // Fading to nothing is fading to nothing of the same colour.
      fade: { fade: hex(end[3] === 0 ? start : end), fadeOpacity: Math.round(end[3] * 100) / 100, fadeAngle: way.angle, fadeFrom: way.from, fadeTo: way.to },
    };
  }

  /** A drawing's code with its looks written on each part, so it's the same without the page's styles. */
  private drawingCode(svg: Element, at: Rect): string {
    const copy = svg.cloneNode(true) as SVGElement;
    const [from, to] = [
      [svg, ...svg.querySelectorAll("*")],
      [copy, ...copy.querySelectorAll("*")],
    ];
    copy.removeAttribute("style"); // where it is on the page
    from.forEach((el, i) => {
      const css = this.style(el);
      for (const key of [
        "fill",
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-dasharray",
        "fill-rule",
        ...(i > 0 ? ["opacity"] : []), // the whole drawing's is in the picture's filter
        "fill-opacity",
        "stroke-opacity",
        "color",
      ])
        (to[i] as SVGElement).style.setProperty(key, css.getPropertyValue(key));
      for (const name of to[i]!.getAttributeNames()) if (name.startsWith("on") || name === "class") to[i]!.removeAttribute(name);
    });
    for (const use of copy.querySelectorAll("use")) {
      const used = this.doc.getElementById((use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "").replace(/^#/, ""));
      if (!used) continue;
      const inner = used.cloneNode(true) as Element;
      if (used.tagName.toLowerCase() === "symbol") {
        // Drawn as large as the picture, as `use` does by itself.
        const nested = this.doc.createElementNS("http://www.w3.org/2000/svg", "svg");
        for (const { name, value } of used.attributes) if (name !== "id") nested.setAttribute(name, value);
        nested.append(...inner.childNodes);
        use.replaceWith(nested);
      } else use.replaceWith(inner);
    }
    if (!copy.getAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${at.w} ${at.h}`);
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", `${Math.ceil(at.w * 2)}`); // sharp on any screen
    copy.setAttribute("height", `${Math.ceil(at.h * 2)}`);
    return new XMLSerializer().serializeToString(copy);
  }
}

const box = (at: Rect) => ({
  kind: "box" as const,
  ...at,
  fill: null,
  line: null,
  radius: 0,
  round: false,
  rotation: 0,
  onPicture: false,
  kids: [] as PageNode[],
});
const drawing = (fields: PageDrawing["fields"], at: Rect): PageDrawing => ({ kind: "drawing", ...at, fields });
const inside = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const common = (a: Rect, b: Rect): Rect => {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
};
/** A colour that may be see-through, on another. */
const over = ([r, g, b, a]: readonly [number, number, number, number], [br, bg, bb]: Rgb): Rgb => [
  r * a + br * (1 - a),
  g * a + bg * (1 - a),
  b * a + bb * (1 - a),
];
/** What a variable's value is a colour as: by itself, or three numbers that go in rgb() or hsl(), as Tailwind has them. Null for no colour. */
function kindOf(value: string): ((value: string) => string) | null {
  if (/^\d+(\.\d+)?[ ,]+\d+(\.\d+)?[ ,]+\d+(\.\d+)?$/.test(value)) return (v) => `rgb(${v})`;
  if (/^[\d.]+(deg)?[ ,]+[\d.]+%[ ,]+[\d.]+%$/.test(value)) return (v) => `hsl(${v})`;
  if (/^(inherit|initial|unset|revert|revert-layer|currentcolor|transparent)$/i.test(value)) return null;
  return CSS.supports("color", value) ? (v) => v : null;
}

/** A colour for the `i`th variable that no other has, written as its own is. */
function trial(written: string, i: number): string {
  const [r, g, b] = [(i * 7) % 251, 5 + Math.floor(i / 251), 249 - (i % 97)];
  const between = written.includes(",") ? ", " : " ";
  if (written.endsWith("%") && /^\d/.test(written)) return [`${(i * 7) % 360}`, "61%", `${41 + Math.floor(i / 180)}%`].join(between);
  return /^\d/.test(written) ? [r, g, b].join(between) : `rgb(${r}, ${g}, ${b})`;
}

/** How high the page puts an element (`z-index`), or null when it doesn't say. `around`: the style of what it's in. */
function levelOf(css: CSSStyleDeclaration, around: CSSStyleDeclaration | null): number | null {
  const counts = css.position !== "static" || /flex|grid/.test(around?.display ?? "");
  return counts && css.zIndex !== "auto" ? Number(css.zIndex) : null;
}

/** Whether nothing in an element can be behind it, for another reason than its own `z-index`. */
const isContext = (css: CSSStyleDeclaration): boolean =>
  css.position === "fixed" ||
  css.position === "sticky" ||
  Number(css.opacity) < 1 ||
  css.isolation === "isolate" ||
  css.mixBlendMode !== "normal" ||
  [css.transform, css.translate, css.rotate, css.scale, css.filter, css.backdropFilter, css.perspective, css.clipPath].some((v) => v && v !== "none");

/** How round an element's corners are drawn: as asked, or less where they'd meet. */
function cornersOf(css: CSSStyleDeclaration, { w, h }: Rect): Corners {
  const asked = [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius].map((r) => {
    const n = parseFloat(r) || 0;
    return r.includes("%") ? (n / 100) * Math.min(w, h) : n;
  }) as [number, number, number, number];
  const [a, b, c, d] = asked;
  const by = Math.min(1, w / (a + b || 1), w / (c + d || 1), h / (a + d || 1), h / (b + c || 1));
  return asked.map((r) => r * by) as unknown as Corners;
}

/** Whether there's nothing in an element: it's only a box. */
const isEmpty = (el: Element) => el.childElementCount === 0 && !el.textContent?.trim();

/** Where a picture is once it's turned about its middle, and the turn to give it: a canvas's pictures are always upright. */
function turned(at: Rect, degrees: number, corners?: Corners): { place: Rect; turn?: Pick<PageSource, "turn"> } {
  if (degrees === 0) return { place: at };
  const [c, s] = [Math.abs(Math.cos((degrees * Math.PI) / 180)), Math.abs(Math.sin((degrees * Math.PI) / 180))];
  const [w, h] = [at.w * c + at.h * s, at.w * s + at.h * c];
  const place = { x: at.x + (at.w - w) / 2, y: at.y + (at.h - h) / 2, w, h };
  return { place, turn: { turn: { degrees, w: at.w, h: at.h, ...(corners?.some((r) => r > 0) && { corners }) } } };
}

/** How far an element is turned, in whole degrees. */
function turnOf(css: CSSStyleDeclaration): number {
  const matrix = /^matrix\(([-\d.e]+), ([-\d.e]+)/.exec(css.transform);
  const angle =
    (matrix ? (Math.atan2(Number(matrix[2]), Number(matrix[1])) * 180) / Math.PI : 0) + (/^(-?[\d.]+)deg$/.test(css.rotate) ? parseFloat(css.rotate) : 0);
  return ((Math.round(angle) % 360) + 360) % 360;
}
