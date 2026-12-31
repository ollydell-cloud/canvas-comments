import { canStretch, type LaidItem, LAYOUT_DEFAULTS, layOut } from "./autoLayout.js";
import { framesOf, holds } from "./frames.js";
import { common, type Corners, insideOf, type Region, SQUARE, sticksOut } from "./region.js";
import { type FrameLayout, LIMITS, type Shape, type ShapeFieldsInput, type ShapeType } from "./protocol.js";

/**
 * A web page as items (**Add a web page**): what the browser found on a page (client/pageReader.ts) becomes frames, boxes,
 * text and pictures, each where it was. A box whose items a frame's layout would put in the same places gets that layout,
 * tried with the layouts' own code, so nothing moves when they're added. The other way from frameHtml.ts. Pure.
 * See DECISIONS.md (172).
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What's on a page, as it was drawn: places from the page's corner, colours as `#rrggbb` with what's see-through mixed in, but for a box's (`clear`). */
export type PageNode = PageBox | PageText | PagePicture | PageDrawing;

export type PageFade = Required<Pick<ShapeFieldsInput, "fadeOpacity" | "fadeAngle" | "fadeFrom" | "fadeTo">> & { fade: string };

export interface PageBox extends Box {
  kind: "box";
  /** Its colour, or null when what's behind it shows. */
  fill: string | null;
  /** Its colour when that's see-through, and how solid it is: `fill` is what it looks like on what's behind it. */
  clear?: { color: string; opacity: number };
  /** The colour it fades to, and the way: from `clear`, or else `fill`. */
  fade?: PageFade;
  /** An outline all the way round, inside its edges. */
  line: { color: string; width: number } | null;
  radius: number;
  /** An ellipse. */
  round: boolean;
  rotation: number;
  /** It cuts off what sticks out of it, at corners this round. */
  clips?: Corners;
  /** How many of its first kids are its own background. */
  backs?: number;
  /** What's behind its content is a picture, so a plain colour can't stand in for it. */
  onPicture: boolean;
  kids: PageNode[];
}
export interface PageText extends Box {
  kind: "text";
  text: string;
  fontSize: number;
  bold: number;
  color: string;
  align: Shape["align"];
  rotation: number;
  /** How many lines it took, and how wide the longest was. */
  lines: number;
  longest: number;
}
export interface PagePicture extends Box {
  kind: "picture";
  /** Which, in the list of the page's pictures. */
  picture: number;
  name: string;
  /** How round its own corners are. */
  corners?: Corners;
}
/** What shows of a picture, when that isn't all of it: with corners this round, of the picture drawn in this box. */
export interface PictureCut {
  whole: Box;
  corners: Corners;
}
export interface PageDrawing extends Box {
  kind: "drawing";
  fields: ShapeFieldsInput;
}

/** An item to add, the lowest first: a shape's fields, or a picture that has yet to be uploaded. */
export type PageItem =
  | ({ kind: "shape" } & Box & { fields: ShapeFieldsInput & { type: ShapeType } })
  | ({ kind: "picture" } & Box & { picture: number; name: string; cut?: PictureCut });

/** How far an item may end up from where the page had it, for a layout to be used. */
const NEAR = 2;
/** Canvas text's lines, in font sizes, and the room round a box's text (Shapes.tsx). */
const LINE = 1.25;
const BOX_PADDING = 8;

/** How far apart the items of a row are when it's to be at its ends. */
const FAR = 100;

const near = (a: number, b: number, by = NEAR) => Math.abs(a - b) <= by;
const tenth = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** An item being made, with what's in it. */
interface Made {
  item: PageItem;
  kids: Made[];
  /** A see-through frame's colour as it looks on what's behind it. */
  mixed?: string;
  /** A frame nobody would see: only there for its layout. */
  unseen?: boolean;
  /** Where a frame that cuts off its content does. */
  region?: Region;
}

const size = (n: number) => clamp(Math.round(n), 1, LIMITS.shapeSizeMax);
const pictureSize = (n: number) => clamp(Math.round(n), LIMITS.imageSizeMin, LIMITS.imageSizeMax);

/** A width as a whole number that it fits in: a hair too narrow, and a text's last letters go to a new line. A browser's own are in 64ths. */
const widthFor = (w: number) => Math.ceil(w - 0.01);

/** The nearest of the weights a canvas has. */
export const weightOf = (weight: number): Shape["fontWeight"] => (weight >= 650 ? 700 : weight >= 500 ? 600 : 400);

function textFields(t: PageText): ShapeFieldsInput {
  return {
    text: t.text.slice(0, LIMITS.shapeTextMax),
    fontSize: clamp(Math.round(t.fontSize), LIMITS.shapeFontMin, LIMITS.shapeFontMax),
    fontWeight: weightOf(t.bold),
    align: t.align,
    textColor: t.color,
    rotation: t.rotation,
  };
}

function textItem(t: PageText): Made {
  const fields = textFields(t);
  // Its lines may be closer on the page than on a canvas, which would cut them off.
  const h = Math.max(size(t.h), Math.ceil(t.lines * fields.fontSize! * LINE));
  const w = clamp(widthFor(t.w), 1, LIMITS.shapeSizeMax);
  const item = { kind: "shape" as const, x: tenth(t.x), y: tenth(t.y - (h - size(t.h)) / 2), w, h, fields: { type: "text" as const, ...fields } };
  return { item, kids: [] };
}

const outline = (b: PageBox): ShapeFieldsInput => ({
  stroke: b.line?.color ?? null,
  ...(b.line && { strokeWidth: clamp(b.line.width, 0.5, LIMITS.shapeStrokeMax) }),
});

/** A box that has only this text in it, as one item, if it would look the same: its text is in the middle, or as near the edge as a canvas box's is. */
function boxWithText(b: PageBox, t: PageText): Made | null {
  const [left, right] = [t.x - b.x, b.x + b.w - t.x - t.w];
  const edge = BOX_PADDING + (b.line?.width ?? 0);
  if (!near(t.y - b.y, b.y + b.h - t.y - t.h)) return null;
  if (b.w - 2 * edge < t.longest - 0.05) return null;
  const w = Math.max(size(b.w), widthFor(t.longest + 2 * edge));
  let align: Shape["align"];
  if (near(left, edge) && near(right, edge)) align = t.align;
  else if (near(left, right) && (t.align === "center" || (t.lines === 1 && t.longest >= t.w - NEAR))) align = "center";
  else return null;
  return {
    item: {
      kind: "shape",
      ...boxOf(b),
      w,
      fields: { type: b.round ? "ellipse" : "rect", ...fillOf(b), ...outline(b), radius: radiusOf(b), ...textFields(t), rotation: b.rotation, align },
    },
    kids: [],
  };
}

const fillOf = ({ fill, clear, fade }: PageBox): ShapeFieldsInput => ({ ...(clear ? { fill: clear.color, fillOpacity: clear.opacity } : { fill }), ...fade });
const boxOf = (b: Box): Box => ({ x: tenth(b.x), y: tenth(b.y), w: size(b.w), h: size(b.h) });
const radiusOf = (b: PageBox) => Math.round(clamp(b.radius, 0, Math.min(b.w, b.h, 2 * LIMITS.shapeRadiusMax) / 2));

/** A frame, which always has a colour, and a thin line round it unless it's told not to. */
function frame(b: PageBox, fill: string, kids: Made[], unseen: boolean): Made {
  const fields: ShapeFieldsInput & { type: ShapeType } = {
    type: "frame",
    text: "",
    ...(unseen ? { fill } : fillOf({ ...b, fill })),
    stroke: b.line?.color ?? fill,
    strokeWidth: b.line ? clamp(b.line.width, 0.5, LIMITS.shapeStrokeMax) : 0,
    radius: radiusOf(b),
    layout: null,
  };
  return { item: { kind: "shape", ...boxOf(b), fields }, kids, ...(unseen && { unseen }), ...(!unseen && b.clear && { mixed: fill }) };
}

const overlap = (a: Box, b: Box) => a.x + a.w - b.x > NEAR && b.x + b.w - a.x > NEAR && a.y + a.h - b.y > NEAR && b.y + b.h - a.y > NEAR;

/**
 * The boxes that lie over a picture that's drawn before them, and those in them. They can't be frames: a frame is under everything
 * else, so the picture would cover it.
 */
function overPictures(page: PageNode): Set<PageNode> {
  const [pictures, over]: [Box[], Set<PageNode>] = [[], new Set()];
  /** `shows`: the part of the page it can show in. */
  const look = (node: PageNode, inOne: boolean, shows: Region) => {
    if (node.kind === "picture") pictures.push(common({ ...boxOf(node), corners: SQUARE }, shows));
    if (node.kind !== "box") return;
    const is = inOne || pictures.some((p) => overlap(p, node));
    if (is) over.add(node);
    const inside = node.clips ? common({ ...boxOf(node), corners: SQUARE }, shows) : shows;
    for (const kid of node.kids) look(kid, is, inside);
  };
  look(page, false, { ...boxOf(page), corners: SQUARE });
  return over;
}

/**
 * What a node becomes, on a background of this colour (null: a picture, or more than one colour). `over`: those that can't be a frame.
 * Items that hold nothing visible are left out.
 */
function made(node: PageNode, behind: string | null, over: ReadonlySet<PageNode>): Made[] {
  if (node.kind === "text") return [textItem(node)];
  if (node.kind === "picture") {
    const item: PictureItem = {
      kind: "picture",
      x: tenth(node.x),
      y: tenth(node.y),
      w: pictureSize(node.w),
      h: pictureSize(node.h),
      picture: node.picture,
      name: node.name,
    };
    if (node.corners) cutTo(item, insideOf(item, node.corners, 0));
    return [{ item, kids: [] }];
  }
  if (node.kind === "drawing") {
    const { type, w, h } = node.fields;
    return [{ item: { kind: "shape", x: tenth(node.fields.x!), y: tenth(node.fields.y!), w: w!, h: h!, fields: { ...node.fields, type: type! } }, kids: [] }];
  }
  const seen = (node.fill !== null && node.fill !== behind) || node.line !== null || node.fade !== undefined;
  const fill = node.fill ?? behind;
  const alone = node.kids.length === 1 ? node.kids[0]! : null;
  if (seen && alone?.kind === "text") {
    const one = boxWithText(node, alone);
    if (one) return [one];
  }
  const kids = node.kids.flatMap((k) => made(k, node.onPicture || over.has(node) ? null : fill, over));
  if (kids.length === 0) {
    if (!seen) return [];
    const fields = {
      type: node.round ? ("ellipse" as const) : ("rect" as const),
      text: "",
      ...fillOf(node),
      ...outline(node),
      radius: radiusOf(node),
      rotation: node.rotation,
    };
    return [{ item: { kind: "shape", ...boxOf(node), fields }, kids: [] }];
  }
  const region = node.clips && node.rotation === 0 ? insideOf(boxOf(node), node.clips, node.line?.width ?? 0) : null;
  // A frame's colour is all its own: over a picture, only a box that has one can be a frame.
  if (fill === null || over.has(node)) {
    if (region) cutOff(region, kids, null);
    return seen
      ? [
          { item: { kind: "shape", ...boxOf(node), fields: { type: "rect", text: "", ...fillOf(node), ...outline(node), radius: radiusOf(node) } }, kids: [] },
          ...kids,
        ]
      : kids;
  }
  // One frame in another of the same size: the inner one, with what's seen of both.
  const only = kids.length === 1 ? kids[0]! : null;
  if (only && isFrame(only) && only.item.w >= size(node.w) && only.item.h >= size(node.h)) {
    // Without what's behind it, a see-through one would be another colour.
    // Nothing is seen of the inner one's own colour: it's the outer one that fades.
    if (only.unseen && node.fade) Object.assign(only.item.fields, fillOf(node));
    else if (only.mixed && node.fill !== null && !only.item.fields.fade) Object.assign(only.item.fields, { fill: only.mixed, fillOpacity: 1 });
    if (seen) only.unseen = false;
    if (seen || region) only.item.fields.radius = Math.max(only.item.fields.radius ?? 0, radiusOf(node));
    if (region) cutOff(region, only.kids, only);
    if (seen && node.line && only.item.fields.strokeWidth === 0) Object.assign(only.item.fields, { stroke: node.line.color, strokeWidth: node.line.width });
    return kids;
  }
  if (seen) {
    const made = frame(node, fill, kids, false);
    if (region) cutOff(region, kids, made);
    return [withLayout(made)];
  }
  if (region) cutOff(region, kids, null);
  if (only) return kids;
  // Nobody would miss it, unless it keeps what's in it in a row or column.
  const group = withLayout(frame(node, fill, kids, true));
  return layoutOf(group) ? [group] : kids;
}

type FrameItem = Extract<PageItem, { kind: "shape" }>;
type PictureItem = Extract<PageItem, { kind: "picture" }>;

/** Leaves of a picture what's in the region: it's cut when it's kept (webPage.ts). */
function cutTo(item: PictureItem, region: Region): void {
  const { x, y, w, h } = item;
  const shows = common({ x, y, w, h, corners: item.cut?.corners ?? SQUARE }, region);
  if (shows.w < 1 || shows.h < 1) return;
  item.cut = { whole: item.cut?.whole ?? { x, y, w, h }, corners: shows.corners };
  Object.assign(item, { x: tenth(shows.x), y: tenth(shows.y), w: pictureSize(shows.w), h: pictureSize(shows.h) });
}

const roundOf = ({ item }: Made): Corners => {
  if (item.kind === "picture") return item.cut?.corners ?? SQUARE;
  const r = item.fields.type === "ellipse" ? Math.min(item.w, item.h) / 2 : (item.fields.radius ?? 0);
  return [r, r, r, r];
};
/** Whether it would show that this is cut off. Words don't count: they're a little wider here than they need to be. */
const isCut = (region: Region, m: Made): boolean =>
  !(m.unseen || (m.item.kind === "shape" && m.item.fields.type === "text")) && sticksOut(region, extent(m.item), roundOf(m), NEAR);

/**
 * Cuts off what sticks out of a region of the page. A frame that's seen does it itself, so its corners can be changed. Otherwise the pictures
 * are cut, as a frame that nobody sees would be in the way of moving them; and so are those that wouldn't be in the frame.
 */
function cutOff(region: Region, kids: readonly Made[], frame: Made | null): void {
  for (const m of kids.flatMap(everything)) {
    if (!isCut(region, m)) continue;
    const { x, y, w, h } = extent(m.item);
    const [cx, cy] = [x + w / 2, y + h / 2];
    const isIn = cx > region.x && cx < region.x + region.w && cy > region.y && cy < region.y + region.h;
    if (frame && isFrame(frame) && !frame.unseen && isIn) {
      frame.item.fields.clips = true;
      frame.region = region;
    } else if (m.item.kind === "picture") cutTo(m.item, region);
  }
}

/** A frame may have something in it that wasn't in its box on the page, such as a label over its corner: that must show whole, so the frame cuts nothing off. */
function withoutStrangers(root: Made): void {
  const all = everything(root);
  for (const frame of all) {
    if (!frame.region) continue;
    const owner = framesOf(all.map((m, i) => laidItem(m, `${i}`, false)));
    const own = new Set(everything(frame));
    const id = `${all.indexOf(frame)}`;
    const isIn = (i: number) => {
      for (let f = owner.get(`${i}`); f !== undefined; f = owner.get(f)) if (f === id) return true;
      return false;
    };
    if (!all.some((m, i) => !own.has(m) && isIn(i) && sticksOut(frame.region!, extent(m.item), roundOf(m), NEAR))) continue;
    if (isFrame(frame)) delete frame.item.fields.clips;
    cutOff(frame.region, frame.kids, null);
    delete frame.region;
  }
}
const isFrame = (m: Made): m is Made & { item: FrameItem } => m.item.kind === "shape" && m.item.fields.type === "frame";
const layoutOf = (m: Made): FrameLayout | null => (m.item.kind === "shape" ? ((m.item.fields.layout as FrameLayout | null | undefined) ?? null) : null);

/** An item's box, with a line's turned the right way up. */
const extent = ({ x, y, w, h }: Box): Box => ({ x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) });

/** An item as the layouts see it. `alone`: without what's in it, so it keeps its size. */
function laidItem({ item }: Made, id: string, alone: boolean): LaidItem {
  const { type, rotation = 0, layout } = item.kind === "shape" ? item.fields : { type: undefined };
  return {
    id,
    ...extent(item),
    frame: type === "frame",
    layout: alone ? null : ((layout as FrameLayout | null | undefined) ?? null),
    stretchy: type !== undefined && canStretch({ type, rotation }),
    clips: item.kind === "shape" && item.fields.clips === true,
  };
}

/** The frame, with the layout that would leave everything in it where it is, if there is one. */
function withLayout(m: Made): Made {
  if (!isFrame(m)) return m;
  const layout = foundLayout(m);
  if (layout) m.item.fields.layout = layout;
  return m;
}

/** The first of the likely layouts that puts a frame's items where they are now: the simplest are tried first. */
function foundLayout(m: Made): FrameLayout | null {
  if (m.kids.length === 0) return null;
  const box = extent(m.item);
  const kids = m.kids.map((k, i) => ({ ...laidItem(k, `k${i}`, true), frame: false }));
  // It would have no place for what wouldn't be in it.
  if (kids.some((k) => !holds({ id: "frame", ...box, frame: true }, k))) return null;
  // Which way they lie: each past the one before.
  for (const direction of ["column", "row"] as const) {
    const row = direction === "row";
    const [at, side, crossAt, crossSide] = row ? (["x", "w", "y", "h"] as const) : (["y", "h", "x", "w"] as const);
    const order = [...kids].sort((a, b) => a[at] - b[at]);
    const gaps = order.slice(1).map((k, i) => k[at] - order[i]![at] - order[i]![side]);
    if (row && kids.length === 1) continue;
    const lines = gaps.some((g) => g < -NEAR);
    if (lines && !(row && kids.length > 2)) continue;
    const [first, last] = [order[0]!, order.at(-1)!];
    const crossStart = Math.min(...kids.map((k) => k[crossAt])) - box[crossAt];
    const crossEnd = box[crossAt] + box[crossSide] - Math.max(...kids.map((k) => k[crossAt] + k[crossSide]));
    const [start, end] = [first[at] - box[at], box[at] + box[side] - last[at] - last[side]];
    const spaces = [...new Set([start, crossStart, end, crossEnd, 0].map((n) => Math.round(n)))].filter((n) => n >= 0 && n <= LIMITS.layoutSpaceMax);
    if (lines) {
      // Several rows, such as a grid of cards: the space between two that are side by side.
      const beside = kids.flatMap((a) => kids.filter((b) => b.x >= a.x + a.w - 0.5 && near(a.y, b.y)).map((b) => b.x - a.x - a.w));
      const gap = Math.round(Math.min(...beside));
      if (beside.length === 0 || gap < 0 || gap > LIMITS.layoutSpaceMax) return null;
      for (const padding of spaces)
        for (const align of ["start", "center"] as const) {
          const layout: FrameLayout = { ...LAYOUT_DEFAULTS, direction, gap, padding, align, length: "fixed", wrap: true };
          if (keepsPlaces(box, layout, kids)) return layout;
        }
      return null;
    }
    const gap = Math.round(gaps.length > 0 ? clamp(Math.min(...gaps), 0, LIMITS.layoutSpaceMax) : 0);
    const ways = [
      ["fit", "start"],
      ["fixed", "start"],
      ["fixed", "center"],
      ["fixed", "end"],
      ["fixed", "between"],
    ] as const;
    // Far apart, such as a name and a menu: at the two ends, rather than with that much space between.
    for (const [length, justify] of row && gap >= FAR ? [ways[4], ...ways] : ways) {
      if (justify !== "between" && gaps.some((g) => !near(g, gap))) continue;
      if (justify === "between" && gaps.length === 0) continue;
      for (const align of ["stretch", "start", "center", "end"] as const)
        for (const padding of spaces) {
          const layout: FrameLayout = { ...LAYOUT_DEFAULTS, direction, gap, padding, align, length, justify };
          if (keepsPlaces(box, layout, kids)) return layout;
        }
    }
  }
  return null;
}

/** Whether a frame with this layout and nothing else round it would leave its size, and these where they are. */
function keepsPlaces(box: Box, layout: FrameLayout, kids: readonly LaidItem[]): boolean {
  const all: LaidItem[] = [{ id: "frame", ...box, frame: true, layout, stretchy: true }, ...kids];
  const laid = layOut(null, all);
  return all.every(({ id }) => {
    const moved = laid.get(id);
    const was = id === "frame" ? box : kids.find((k) => k.id === id)!;
    return !moved || (near(moved.dx, 0) && near(moved.dy, 0) && (!moved.size || (near(moved.size.w, was.w) && near(moved.size.h, was.h))));
  });
}

/** Everything in `m`, itself first. */
const everything = (m: Made): Made[] => [m, ...m.kids.flatMap(everything)];

/** Takes out the unseen frames that have no layout after all, unless the frame round one has: that counts on it. */
function withoutIdle(m: Made): void {
  m.kids.forEach(withoutIdle);
  if (!layoutOf(m)) m.kids = m.kids.flatMap((k) => (k.unseen && !layoutOf(k) ? k.kids : [k]));
}

/** Whether the canvas's layouts would leave all of these where they are. */
function staysPut(all: readonly Made[]): boolean {
  const boxes = all.map((m, i) => laidItem(m, `${i}`, false));
  const laid = layOut(null, boxes);
  return boxes.every(({ w, h }, i) => {
    const to = laid.get(`${i}`);
    return !to || (near(to.dx, 0) && near(to.dy, 0) && (!to.size || (near(to.size.w, w) && near(to.size.h, h))));
  });
}

/** The items a whole page would be: its own frame first, named after it. */
export function pageItems(page: PageBox, name: string): PageItem[] {
  // Without the edges that only the window has: a page whose one part is narrower is that part.
  let body = page;
  for (;;) {
    const only: PageNode | undefined = body.kids.length === 1 ? body.kids[0] : undefined;
    if (only?.kind !== "box" || body.line || body.fade || only.rotation || only.onPicture !== body.onPicture) break;
    // As a body that's only as high as the window, with more below.
    if (!only.clips && only.kids.some((k) => k.y + k.h > only.y + only.h + NEAR)) break;
    if (only.fill !== null && only.fill !== body.fill && !(near(only.w, body.w) && near(only.h, body.h))) break;
    body = { ...only, fill: only.fill ?? body.fill, clear: undefined };
  }
  const over = overPictures(body);
  const fill = body.fill ?? "#ffffff";
  const whole = frame(
    body,
    fill,
    body.kids.flatMap((k) => made(k, body.onPicture ? null : fill, over)),
    false,
  );
  // The window ends where the page does.
  cutOff(insideOf(boxOf(body), body.clips ?? SQUARE, body.line?.width ?? 0), whole.kids, whole);
  const root = withLayout(whole);
  if (!isFrame(root)) return [];
  Object.assign(root.item.fields, { text: name.slice(0, LIMITS.shapeTextMax), ...(!body.line && { stroke: null, strokeWidth: 1 }) });

  // All of it together, as it will be on the canvas. If anything would move, the layouts are tried one at a time, the innermost first.
  const all = everything(root);
  if (!staysPut(all)) {
    const laid = all.flatMap((m) => (isFrame(m) && layoutOf(m) ? [{ fields: m.item.fields, layout: layoutOf(m)! }] : [])).reverse();
    for (const { fields } of laid) fields.layout = null;
    for (const { fields, layout } of laid) {
      fields.layout = layout;
      if (!staysPut(all)) fields.layout = null;
    }
    withoutIdle(root);
  }
  withoutStrangers(root);
  return everything(root).map((m) => m.item);
}
