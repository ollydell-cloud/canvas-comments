import { inOrder, type LaidItem } from "./autoLayout.js";
import { framesOf } from "./frames.js";
import { fadeCss, fadeLine, fades, fadeStops, wayOf } from "./fade.js";
import { drawnOutline, pathData } from "./path.js";
import { type ColourField, coloursAt, nameOf } from "./colours.js";
import type { CanvasImage, FrameLayout, NamedColour, Shape } from "./protocol.js";

/**
 * A frame as a web page (**Download as HTML**): one document of plain HTML and CSS that looks like the frame, in the light
 * theme. A frame with a layout becomes a flexbox, which narrows with the window; what's in one without keeps its place.
 * Only what's part of a design is in it: shapes, text, frames and pictures. Pure. See DECISIONS.md (171).
 */

/** What's on the canvas. */
export interface OnCanvas {
  /** Every item's box, hidden ones too, with its links (withLinks()). */
  boxes: readonly LaidItem[];
  shapes: Iterable<Shape>;
  images: Iterable<CanvasImage>;
  hidden: ReadonlySet<string>;
  /** Each item's place in the stack, from the bottom (layerRanks()). */
  layers: ReadonlyMap<string, number>;
  /** The canvas's named colours, which become variables in the style sheet. */
  colours: readonly NamedColour[];
}

/** The light theme's colours, for what has none of its own (client/tokens.css). */
const THEME = { text: "#1d1d1f", card: "#ffffff" };
/** Up to this width of window, rows go on in a new line. */
const PHONE = 640;
/** What isn't text or a frame, and is no wider than this, keeps its size in a row that gets narrower: an icon, a dot. */
const SMALL = 100;
/** Round the text in a box, as Shapes.tsx has it. */
const BOX_PADDING = 8;

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const px = (n: number) => (n === 0 ? "0" : `${Math.round(n * 100) / 100}px`);
/** Checked again here, as it's written into a style sheet. */
const color = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : THEME.text);

/** A colour that isn't all solid: a variable keeps its name. */
const clear = (css: string, opacity: number): string => {
  if (opacity >= 1) return css;
  const share = `${Math.round(opacity * 100)}%`;
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(css.slice(i, i + 2), 16));
  return css.startsWith("#") ? `rgb(${r} ${g} ${b} / ${share})` : `color-mix(in srgb, ${css} ${share}, transparent)`;
};

/** A box's fill: a colour, or one that fades, under its outline too. */
const filled = (shape: Shape, paint: (field: ColourField) => string): Css =>
  fades(shape)
    ? {
        "background-image": fadeCss(clear(paint("fill"), shape.fillOpacity), clear(paint("fade"), shape.fadeOpacity), wayOf(shape)),
        ...(shape.stroke && shape.strokeWidth > 0 && shape.type !== "frame" && { "background-origin": "border-box" }),
      }
    : { "background-color": clear(paint("fill"), shape.fillOpacity) };

/** Style rules, by property. */
type Css = Record<string, string | number>;

type Node = { box: LaidItem; kids: Node[] } & ({ kind: "shape"; shape: Shape } | { kind: "image"; image: CanvasImage });

/** The pictures' files a frame's page shows, each once. */
export const picturesIn = (frameId: string, on: OnCanvas): string[] => {
  const files = new Set<string>();
  const look = (node: Node | null) => {
    if (node?.kind === "image") files.add(node.image.file);
    node?.kids.forEach(look);
  };
  look(treeOf(frameId, on));
  return [...files];
};

/** The frame with what's shown in it, each item under the frame it's in: in a layout, in its order; otherwise the lowest first. */
function treeOf(frameId: string, { boxes, shapes, images, hidden, layers }: OnCanvas): Node | null {
  const shapeAt = new Map([...shapes].map((s) => [s.id, s]));
  const imageAt = new Map([...images].map((i) => [i.id, i]));
  const owner = framesOf(boxes);
  const inside = new Map<string, LaidItem[]>();
  for (const box of boxes) {
    if (hidden.has(box.id)) continue;
    let frame = owner.get(box.id);
    // What's shown in a hidden frame is in the one round it.
    while (frame !== undefined && frame !== frameId && hidden.has(frame)) frame = owner.get(frame);
    if (frame !== undefined) inside.set(frame, [...(inside.get(frame) ?? []), box]);
  }
  const nodeOf = (box: LaidItem): Node[] => {
    const [shape, image] = [shapeAt.get(box.id), imageAt.get(box.id)];
    if (image) return [{ kind: "image", image, box, kids: [] }];
    if (!shape) return [];
    const list = inside.get(box.id) ?? [];
    const kids = shape.layout ? inOrder(list, shape.layout) : list.sort((a, b) => (layers.get(a.id) ?? 0) - (layers.get(b.id) ?? 0));
    return [{ kind: "shape", shape, box, kids: kids.flatMap(nodeOf) }];
  };
  const root = boxes.find((b) => b.id === frameId);
  return (root && nodeOf(root)[0]) ?? null;
}

/** A name as an identifier in a style sheet: "Vår blå" as "var-bla". */
const identifier = (name: string): string =>
  name
    .normalize("NFD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[-0-9]+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");

/** The first of name, name-2, name-3, … that isn't taken. */
function freeName(base: string, taken: ReadonlySet<string>): string {
  let free = base;
  for (let n = 2; taken.has(free); n++) free = `${base}-${n}`;
  return free;
}

/** The colours in the style sheet: a named one as a variable, so it's changed in one place, as on the canvas. */
class Palette {
  private readonly names = new Map<string, string>();
  private readonly used = new Set<string>();

  constructor(private readonly colours: readonly NamedColour[]) {
    const taken = new Set<string>();
    for (const { id, name } of colours) {
      const free = freeName(identifier(name) || "colour", taken);
      taken.add(free);
      this.names.set(id, free);
    }
  }

  /** One of a shape's colours, which it has. `here`: the named colours as they are where it is in the page. */
  of(shape: Shape, field: ColourField, here: readonly NamedColour[]): string {
    const named = nameOf(shape, field, here);
    // In a hidden frame, which isn't in the page, it may have another.
    if (!named || named.value !== shape[field]) return color(shape[field]!);
    this.used.add(named.id);
    return `var(--${this.names.get(named.id)!})`;
  }

  /** What a frame in the page says of the named colours, for all in it. */
  own({ ownColours }: Shape): Css {
    return Object.fromEntries(this.colours.flatMap((c) => (ownColours?.[c.id] ? [[`--${this.names.get(c.id)!}`, color(ownColours[c.id]!)]] : [])));
  }

  toString(): string {
    const lines = this.colours.flatMap((c) => (this.used.has(c.id) ? [`  --${this.names.get(c.id)!}: ${color(c.value)};\n`] : []));
    return lines.length > 0 ? `:root {\n${lines.join("")}}\n` : "";
  }
}

/** The style sheet's classes: the same rules get the same class, named after the first that has them. */
class Classes {
  private readonly byRules = new Map<string, string>();
  private readonly names = new Set(["row", "fill", "columns"]);

  add(name: string, css: Css): string {
    const rules = Object.entries(css)
      .map(([key, value]) => `  ${key}: ${value};`)
      .join("\n");
    const had = this.byRules.get(rules);
    if (had) return had;
    const free = freeName(identifier(name) || "frame", this.names);
    this.names.add(free);
    this.byRules.set(rules, free);
    return free;
  }

  toString(): string {
    return [...this.byRules].map(([rules, name]) => `.${name} {\n${rules}\n}`).join("\n");
  }
}

const isWrapping = (l: FrameLayout) => l.wrap && l.length === "fixed";
const ALIGN = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as const;
const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end", between: "space-between", stretch: "flex-start" } as const;

/** The narrowest an item can get: what's in a frame without a layout keeps its place. 0 for what gets as narrow as it has to. */
function narrowest(node: Node): number {
  if (node.kind === "image" || node.shape.type !== "frame") return 0;
  const { layout } = node.shape;
  if (!layout) {
    const all = node.kids.reduce((w, k) => Math.max(w, k.box.x + k.box.w - node.box.x), 0);
    return node.shape.clips ? Math.min(all, node.box.w) : all;
  }
  const kids = Math.max(0, ...node.kids.map(narrowest));
  return kids && kids + 2 * layout.padding;
}

/** How wide the outline is of a frame that cuts off what sticks out: a border, which that stays inside. */
const edgeOf = ({ clips, stroke, strokeWidth }: Shape) => (clips && stroke ? strokeWidth : 0);

/** Where an item goes in the frame it's in, and how large it is there. `tall`: it can get higher than it is, for what's in it. */
function placed(node: Node, parent: Node | null, tall: boolean): Css {
  const { box } = node;
  const height = (h: number): Css => ({ [tall ? "min-height" : "height"]: px(h) });
  const least = narrowest(node);
  const min: Css = least ? { "min-width": px(least) } : {};
  if (parent?.kind !== "shape") {
    // The page: as wide as the window, up to the frame's own width.
    const layout = node.kind === "shape" && node.shape.layout;
    return { ...(layout ? { "max-width": px(box.w), ...min } : { width: px(box.w), overflow: "hidden" }), margin: "0 auto", ...height(box.h) };
  }
  const { layout, ownSizes } = parent.shape;
  const edge = edgeOf(parent.shape);
  if (!layout) return { position: "absolute", left: px(box.x - parent.box.x - edge), top: px(box.y - parent.box.y - edge), width: px(box.w), ...height(box.h) };

  const stretched = layout.align === "stretch" && box.stretchy === true;
  const self: Css = layout.align === "stretch" && !stretched ? { "align-self": "flex-start" } : {};
  if (layout.direction === "column") {
    return { ...(stretched && !isWrapping(layout) ? {} : { width: px(box.w), "max-width": "100%" }), ...min, ...self, ...height(box.h) };
  }
  // Stretched to the row's height by the flexbox, so only its own is said.
  const own = stretched ? (ownSizes?.[box.id]?.h ?? box.h) : box.h;
  const keeps = node.kind === "shape" && node.shape.type !== "text" && node.shape.type !== "frame" && (box.w <= SMALL || node.shape.type === "ellipse");
  return { flex: `0 ${keeps ? 0 : 1} ${px(box.w)}`, "max-width": "100%", ...min, ...self, ...height(own) };
}

/** A freeform shape's fade, before it. */
function gradient(id: string, shape: Shape, w: number, h: number, paint: (field: ColourField) => string): string {
  const { x1, y1, x2, y2 } = fadeLine(w, h, wayOf(shape));
  const stops = fadeStops(paint("fill"), paint("fade"), shape.fillOpacity, shape.fadeOpacity)
    .map(({ at, colour, solid }) => `<stop offset="${at}" stop-color="${colour}"${solid < 1 ? ` stop-opacity="${solid}"` : ""}/>`)
    .join("");
  return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient></defs>`;
}

/** Only an outline of its own is in the page: the thin line round a frame without one is the canvas's, to show where it is. */
function frameCss(shape: Shape, page: boolean, paint: (field: ColourField) => string): Css {
  const { layout, fill, fillOpacity, stroke, strokeWidth, radius } = shape;
  const edge = edgeOf(shape);
  return {
    // A page that's see-through is that once: its body has the colour.
    ...(!(page && fill && fillOpacity < 1 && !fades(shape)) && (fill ? filled(shape, paint) : { "background-color": THEME.card })),
    // Over the background and under what's in it, taking no room, as on the canvas.
    ...(edge > 0 && { border: `${px(edge)} solid ${paint("stroke")}`, ...(fades(shape) && { "background-origin": "border-box" }) }),
    ...(shape.clips && { overflow: "hidden" }),
    ...(stroke && strokeWidth > 0 && edge === 0 && { "box-shadow": `inset 0 0 0 ${px(strokeWidth)} ${paint("stroke")}` }),
    ...(radius > 0 && { "border-radius": px(radius) }),
    ...(layout && {
      display: "flex",
      ...(layout.direction === "column" && { "flex-direction": "column" }),
      ...(isWrapping(layout) && { "flex-wrap": "wrap", "align-content": "flex-start" }),
      ...(layout.length === "fixed" && layout.justify !== "start" && layout.justify !== "stretch" && { "justify-content": JUSTIFY[layout.justify] }),
      ...(layout.align !== "stretch" && { "align-items": ALIGN[layout.align] }),
      gap: px(layout.gap),
      padding: px(Math.max(0, layout.padding - edge)),
    }),
  };
}

const textCss = (shape: Shape, paint: (field: ColourField) => string): Css => {
  const { text, fontSize, fontWeight, textColor, align } = shape;
  return {
    ...(/\n|\s\s|^\s|\s$/.test(text) && { "white-space": "pre-wrap" }),
    "font-size": px(fontSize),
    "font-weight": fontWeight,
    ...(textColor && { color: paint("textColor") }),
    ...(align !== "left" && { "text-align": align }),
  };
};

/** The page's heading: its largest text, if any is smaller. */
function headingOf(root: Node): string | null {
  const texts: Shape[] = [];
  const look = (node: Node) => {
    if (node.kind === "shape" && node.shape.type === "text" && node.shape.text.trim()) texts.push(node.shape);
    node.kids.forEach(look);
  };
  look(root);
  const sizes = texts.map((t) => t.fontSize);
  const largest = Math.max(...sizes);
  return Math.min(...sizes) < largest ? texts.find((t) => t.fontSize === largest)!.id : null;
}

/** The whole document, or null if there's no such frame. `picture`: where a picture's file is, for the page. */
export function frameHtml(frameId: string, on: OnCanvas, picture: (file: string) => string): string | null {
  const root = treeOf(frameId, on);
  if (root?.kind !== "shape" || root.shape.type !== "frame") return null;
  const classes = new Classes();
  // The page starts with the colours as they are in this frame, which may be in others.
  const at = coloursAt(on.colours, on.shapes, framesOf(on.boxes));
  const colours = at(frameId);
  const palette = new Palette(colours);
  const heading = headingOf(root);

  let drawnFades = 0;
  const write = (node: Node, parent: Node | null, depth: number, round: readonly NamedColour[]): string => {
    const pad = "  ".repeat(depth);
    if (node.kind === "image") {
      const { image, box } = node;
      const { height: _height, ...at } = placed(node, parent, false);
      const name = classes.add("picture", { display: "block", ...at, "aspect-ratio": `${box.w} / ${box.h}` });
      return `${pad}<img class="${name}" src="${escaped(picture(image.file))}" alt="${escaped(image.name)}">`;
    }
    const { shape, box } = node;
    const own = parent === null ? {} : palette.own(shape);
    const here = Object.keys(own).length > 0 ? round.map((c) => ({ ...c, value: shape.ownColours![c.id] ?? c.value })) : round;
    const paint = (field: ColourField) => palette.of(shape, field, here);
    const turned: Css = shape.rotation ? { transform: `rotate(${shape.rotation}deg)` } : {};
    const layout = parent?.kind === "shape" ? parent.shape.layout : null;
    const fills = layout?.direction === "row" && layout.length === "fixed" && layout.justify === "stretch" && !layout.wrap && box.stretchy ? " fill" : "";

    if (shape.type === "line" || shape.type === "path") {
      const [w, h] = [Math.max(box.w, 1), Math.max(box.h, 1)];
      const stroke = shape.stroke ? paint("stroke") : shape.closed ? "none" : THEME.text;
      const fading = fades(shape) ? `fade-${++drawnFades}` : null;
      const look = `fill="${fading ? `url(#${fading})` : shape.closed && shape.fill ? paint("fill") : "none"}" stroke="${stroke}" stroke-width="${shape.strokeWidth}"${shape.fillOpacity < 1 && !fading ? ` ${shape.closed ? "fill" : "stroke"}-opacity="${shape.fillOpacity}"` : ""} stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"`;
      const [x1, y1] = [shape.x - box.x, shape.y - box.y];
      const drawn =
        shape.type === "line"
          ? `<line x1="${x1}" y1="${y1}" x2="${x1 + shape.w}" y2="${y1 + shape.h}" ${look}/>`
          : `${fading ? gradient(fading, shape, w, h, paint) : ""}<path d="${pathData(drawnOutline(shape), shape.closed)}" ${look}/>`;
      const name = classes.add(shape.type === "line" ? "line" : "drawing", {
        display: "block",
        ...placed(node, parent, false),
        // A level or upright line takes no room, but a drawing without a height or width isn't shown.
        ...(box.h < 1 && { height: "1px", "margin-bottom": px(box.h - 1) }),
        ...(box.w < 1 && { width: "1px", "margin-right": px(box.w - 1), "flex-basis": "1px" }),
        overflow: "visible",
        ...turned,
      });
      return `${pad}<svg class="${name}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${drawn}</svg>`;
    }

    if (shape.type === "frame") {
      const at = placed(node, parent, true);
      const { layout: lays } = shape;
      // As long as what's in it, along its layout or across its lines: nothing to say. In columns side by side, both are needed.
      const [fits, columns] = [
        lays && (lays.direction === "column" ? lays.length === "fit" : isWrapping(lays)),
        lays?.direction === "column" && isWrapping(lays),
      ];
      if (fits) delete at["min-height"];
      if (columns) at.height = px(box.h);
      const relative: Css = !lays && at.position === undefined ? { position: "relative" } : {};
      const name = classes.add(shape.text || "frame", { ...own, ...relative, ...at, ...frameCss(shape, parent === null, paint) });
      const also = columns ? " columns" : lays?.direction === "row" && !isWrapping(lays) ? " row" : "";
      const tag = parent === null ? "main" : parent === root ? "section" : "div";
      const kids = node.kids.map((k) => write(k, node, depth + 1, here));
      return `${pad}<${tag} class="${name}${also}${fills}">${kids.length ? `\n${kids.join("\n")}\n${pad}` : ""}</${tag}>`;
    }

    const isText = shape.type === "text";
    // Its text is in the middle, so a low box, such as a button, has less above and below, or it would get higher.
    const above = Math.max(0, Math.min(BOX_PADDING, (box.h - shape.fontSize * 1.25) / 2 - (shape.stroke ? shape.strokeWidth : 0)));
    const css: Css = {
      ...placed(node, parent, true),
      ...(!isText && shape.fill && filled(shape, paint)),
      ...(shape.stroke && shape.strokeWidth > 0 && { border: `${px(shape.strokeWidth)} solid ${paint("stroke")}` }),
      ...(shape.type === "ellipse" ? { "border-radius": "50%" } : !isText && shape.radius > 0 && { "border-radius": px(shape.radius) }),
      ...(isText && shape.fill && filled(shape, paint)),
      ...(!isText && shape.text && { padding: `${px(above)} ${px(BOX_PADDING)}` }),
      ...(shape.text && { "align-content": "center", ...textCss(shape, paint) }),
      ...turned,
    };
    const tag = !isText ? "div" : shape.id === heading ? "h1" : "p";
    const name = classes.add(isText ? (tag === "h1" ? "heading" : "text") : shape.type === "ellipse" ? "circle" : "box", css);
    return `${pad}<${tag} class="${name}${fills}">${escaped(shape.text)}</${tag}>`;
  };

  const body = write(root, null, 1, colours);
  const { fill, fillOpacity, fadeOpacity, text } = root.shape;
  // One that fades, and lets what's behind it show, has the usual page behind it.
  const clearFade = fades(root.shape) && Math.min(fillOpacity, fadeOpacity) < 1;
  const background = fill && !clearFade ? clear(palette.of(root.shape, "fill", colours), fillOpacity) : THEME.card;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaped(text.trim() || "Frame")}</title>
<style>
${palette.toString()}* {
  box-sizing: border-box;
  min-width: 0;
  margin: 0;
}
body {
  background-color: ${background};
  color: ${THEME.text};
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
${classes.toString()}
@media (max-width: ${PHONE}px) {
  .row {
    flex-wrap: wrap;
  }
  .fill {
    flex-grow: 1;
  }
  .columns {
    flex-wrap: nowrap;
    width: auto;
    height: auto;
  }
}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

const LEFT_OUT: Record<string, readonly [one: string, several: string]> = {
  note: ["sticky note", "sticky notes"],
  checklist: ["checklist", "checklists"],
  diagram: ["diagram", "diagrams"],
  video: ["video", "videos"],
  widget: ["live data widget", "live data widgets"],
  asset: ["3D model", "3D models"],
  stroke: ["highlighter line", "highlighter lines"],
};

/** What a frame's page leaves out, from the kinds of what's in the frame: "2 sticky notes and 1 video". Null for nothing. */
export function leftOut(kinds: readonly string[]): string | null {
  const parts = Object.entries(LEFT_OUT).flatMap(([kind, [one, several]]) => {
    const n = kinds.filter((k) => k === kind).length;
    return n === 0 ? [] : [`${n} ${n === 1 ? one : several}`];
  });
  return parts.length === 0 ? null : parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
