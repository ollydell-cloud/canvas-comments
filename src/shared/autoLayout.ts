import { type Framed, framesOf } from "./frames.js";
import type { FrameLayout, OwnSizes, Shape } from "./protocol.js";

/**
 * Auto-layout: a frame with a `layout` keeps what's in it in a row or a column, or in several when it wraps. The server
 * works out the places after every change (relayout() in index.ts), so everyone sees the same. Their order isn't
 * stored: it's where the items are, and an item that's moved goes where it was dropped. A stretched item's own size
 * is kept by its frame (`own`), and it gets it back when it's no longer stretched. Pure. See DECISIONS.md (157, 161).
 */

export interface LaidItem extends Framed {
  /** A frame's layout; null or left out for others. */
  layout?: FrameLayout | null;
  /** The layout a linked copy's frame has from its component: what's in it lies in that order, but isn't laid out here (withLinks()). */
  follows?: FrameLayout | null;
  /** A frame's: the sizes the items it stretches had of their own. */
  own?: OwnSizes | null;
  /** Left where it is by a layout, though it's in the frame: a highlighter stroke, drawn over the others. */
  loose?: boolean;
  /** Can be stretched: canStretch(). Others keep their size, and stand at the start. */
  stretchy?: boolean;
}

/** Where an item that's put in a frame by name goes: its place in the order, from 0, or last. */
export interface Join {
  frame: string;
  index?: number;
}

export const LAYOUT_DEFAULTS = { gap: 24, padding: 24, align: "start", length: "fit", justify: "start", wrap: false } as const satisfies Omit<
  FrameLayout,
  "direction"
>;

/**
 * A layout with what's `given` changed, and the defaults for what neither has. Wrapping, and a `justify` that
 * needs room to spare, only mean something in a fixed length, so they bring one along.
 */
export function mergedLayout(old: Partial<FrameLayout> | null | undefined, given: Partial<FrameLayout>): Partial<FrameLayout> {
  const { direction, gap, padding, align, length, justify, wrap } = { ...LAYOUT_DEFAULTS, ...old, ...given };
  const needsRoom = given.wrap === true || (given.justify !== undefined && given.justify !== "start");
  const kept = given.length ?? (needsRoom ? "fixed" : length);
  return { direction, gap, padding, align, length: kept, justify, wrap: wrap && kept === "fixed" };
}

/** A side of a new laid out frame that nobody gave: small, since it grows with what's put in it. */
export const newFrameSide = (layout: Partial<FrameLayout>): number => Math.max(1, 2 * (layout.padding ?? LAYOUT_DEFAULTS.padding));

/** Whether a layout can stretch a shape: boxes, text and frames. A line or freeform shape would change its form, and a turned one leave its place. */
export const canStretch = (shape: Pick<Shape, "type" | "rotation">): boolean => shape.type !== "line" && shape.type !== "path" && shape.rotation === 0;

/** A stretched item gets no smaller than this, or its own size if that's smaller still. */
const STRETCHED_MIN = 40;
/** The sizes a frame keeps for items that aren't on the canvas now, at most: they may be brought back. */
const GONE_MAX = 200;
/** Up to so many items in a frame, one that's dropped tries every place in the order. */
const TRY_MAX = 200;

const tenth = (v: number) => Math.round(v * 10) / 10;
const near = (a: number, b: number) => Math.abs(a - b) < 0.2;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** A box along a layout's direction (`at`, `size`) and across it. */
const along = (b: Omit<Framed, "id" | "frame">, l: FrameLayout) =>
  l.direction === "row" ? { at: b.x, size: b.w, crossAt: b.y, crossSize: b.h } : { at: b.y, size: b.h, crossAt: b.x, crossSize: b.w };

/** The items as they lie along a layout, first to last; when it wraps, line by line. */
export function inOrder<T extends Framed>(items: readonly T[], l: FrameLayout): T[] {
  const byPlace = (list: readonly T[]) =>
    [...list].sort((a, b) => along(a, l).at - along(b, l).at || along(a, l).crossAt - along(b, l).crossAt || (a.id < b.id ? -1 : 1));
  if (!l.wrap) return byPlace(items);
  const lines: T[][] = [];
  let end = -Infinity;
  for (const item of [...items].sort((a, b) => along(a, l).crossAt - along(b, l).crossAt)) {
    const { crossAt, crossSize } = along(item, l);
    if (crossAt >= end - 0.2) lines.push([]);
    lines.at(-1)!.push(item);
    end = Math.max(end, crossAt + crossSize);
  }
  return lines.flatMap(byPlace);
}

/** What a frame would be: its size, the least it could be, and where each item in it goes, from its corner. `fw`, `fh`: a stretched one's size. */
interface Solved {
  w: number;
  h: number;
  needW: number;
  needH: number;
  kids: { id: string; dx: number; dy: number; fw?: number; fh?: number }[];
}

/**
 * Works out sizes and places from what's in each frame (`lists`: laid out ones, in order; `contents`: what's in
 * the others). `sizeOf`: an item's own size; `known`: whether its frame has stretched it before, on that side.
 */
class Solver {
  private readonly done = new Map<string, Solved>();
  constructor(
    private readonly items: ReadonlyMap<string, LaidItem>,
    private readonly sizeOf: (id: string) => { w: number; h: number },
    private readonly lists: ReadonlyMap<string, readonly string[]>,
    private readonly contents: ReadonlyMap<string, readonly string[]>,
    private readonly known: (frame: string, id: string, side: "w" | "h") => boolean,
  ) {}

  /** An item's size, given a width or height by the frame it's in, or not. */
  size(id: string, fw?: number, fh?: number): Solved {
    const list = this.lists.get(id);
    if (list?.length) {
      const key = `${id}|${fw}|${fh}`;
      let solved = this.done.get(key);
      if (!solved) this.done.set(key, (solved = this.solve(id, list, fw, fh)));
      return solved;
    }
    const own = this.sizeOf(id);
    let [needW, needH] = [Math.min(own.w, STRETCHED_MIN), Math.min(own.h, STRETCHED_MIN)];
    // A frame without a layout reaches round what's in it.
    const frame = this.items.get(id)!;
    for (const c of this.contents.get(id) ?? []) {
      const inside = this.items.get(c)!;
      needW = Math.max(needW, Math.min(own.w, inside.x + inside.w - frame.x));
      needH = Math.max(needH, Math.min(own.h, inside.y + inside.h - frame.y));
    }
    return { w: fw === undefined ? own.w : Math.max(fw, needW), h: fh === undefined ? own.h : Math.max(fh, needH), needW, needH, kids: [] };
  }

  /** A laid out frame with these in it, in this order. */
  solve(id: string, list: readonly string[], fw?: number, fh?: number): Solved {
    const l = this.items.get(id)!.layout!;
    const row = l.direction === "row";
    const [side, crossSide] = row ? (["w", "h"] as const) : (["h", "w"] as const);
    const [forced, forcedCross] = row ? [fw, fh] : [fh, fw];
    const own = this.sizeOf(id);
    const fits = l.length === "fit" && !l.wrap && forced === undefined;
    const fills = l.justify === "stretch" && !fits;
    /** An item as this frame sees it: along (`main`) and across (`cross`). */
    const sized = (kid: string, main?: number, cross?: number) => {
      const s = row ? this.size(kid, main, cross) : this.size(kid, cross, main);
      return row ? { main: s.w, cross: s.h, needMain: s.needW, needCross: s.needH } : { main: s.h, cross: s.w, needMain: s.needH, needCross: s.needW };
    };
    const stretches = l.align === "stretch";
    const kids = list.map((kid) => ({ id: kid, stretchy: this.items.get(kid)!.stretchy === true, ...sized(kid) }));
    /** The room an item needs across: a stretched one what it can't do without, but its own size when it's new, so the frame grows for it. */
    const needsAcross = (k: { id: string; stretchy: boolean }, s: { cross: number; needCross: number }) =>
      stretches && !l.wrap && k.stretchy && this.known(id, k.id, crossSide) ? s.needCross : s.cross;
    if (stretches && !l.wrap) {
      // How long a row of cards is depends on how wide it's made: a wrapping frame in a column.
      const across = Math.max(Math.ceil(forcedCross ?? own[crossSide]) - 2 * l.padding, ...kids.map((k) => needsAcross(k, k)));
      for (const k of kids) if (k.stretchy && this.lists.get(k.id)?.length) Object.assign(k, sized(k.id, undefined, Math.floor(across)));
    }
    const least = kids.map((k) => (fills && k.stretchy ? k.needMain : k.main));

    // Along: as long as it needs, or as it's been made. Always a little longer than a frame that's alone in it, or neither would hold the other.
    const edges = 2 * l.padding + (l.padding === 0 && kids.length === 1 && this.items.get(kids[0]!.id)!.frame ? 1 : 0);
    const need = Math.ceil(edges + (l.wrap ? Math.max(...least) : sum(least) + l.gap * (kids.length - 1)));
    const length = fits ? need : Math.max(Math.ceil(forced ?? own[side]), need);
    const room = length - edges;
    const lines: number[][] = [[]];
    let used = 0;
    kids.forEach((k, i) => {
      if (l.wrap && lines.at(-1)!.length > 0 && used + l.gap + k.main > room + 0.01) lines.push([]);
      const line = lines.at(-1)!;
      used = line.length === 0 ? k.main : used + l.gap + k.main;
      line.push(i);
    });
    const mains = kids.map((k) => k.main);
    if (fills) {
      let most = Infinity;
      for (const line of lines) {
        const stretched = line.filter((i) => kids[i]!.stretchy);
        const free = room - l.gap * (line.length - 1) - sum(line.filter((i) => !kids[i]!.stretchy).map((i) => mains[i]!));
        const shares = shared(
          free,
          stretched.map((i) => least[i]!),
          most,
        );
        stretched.forEach((i, k) => (mains[i] = shares[k]!));
        // A last line with fewer isn't stretched wider than those above, so a grid stays a grid.
        if (shares.length > 0) most = Math.min(most, Math.max(...shares));
      }
    }

    // Across: a wrapping frame fits its lines; another keeps its size, and grows for what needs the room.
    const at = kids.map((k, i) => sized(k.id, fills && k.stretchy ? mains[i] : undefined));
    const crosses = lines.map((line) => Math.max(...line.map((i) => needsAcross(kids[i]!, at[i]!))));
    const needCross = Math.ceil(2 * l.padding + sum(crosses) + l.gap * (lines.length - 1));
    const cross = l.wrap && forcedCross === undefined ? needCross : Math.max(Math.ceil(forcedCross ?? own[crossSide]), needCross);
    if (!l.wrap) crosses[0] = cross - 2 * l.padding;

    const placed: Solved["kids"] = [];
    let crossAt = l.padding;
    lines.forEach((line, n) => {
      const free = Math.max(0, room - sum(line.map((i) => mains[i]!)) - l.gap * (line.length - 1));
      let mainAt = l.padding + (fits ? 0 : l.justify === "center" ? free / 2 : l.justify === "end" ? free : 0);
      const gap = l.gap + (!fits && l.justify === "between" && line.length > 1 ? free / (line.length - 1) : 0);
      for (const i of line) {
        const k = kids[i]!;
        const fm = fills && k.stretchy ? mains[i] : undefined;
        const fc = stretches && k.stretchy ? Math.floor(crosses[n]!) : undefined;
        const spare = crosses[n]! - at[i]!.cross;
        const across = tenth(crossAt + (l.align === "center" ? spare / 2 : l.align === "end" ? spare : 0));
        placed.push(row ? { id: k.id, dx: tenth(mainAt), dy: across, fw: fm, fh: fc } : { id: k.id, dx: across, dy: tenth(mainAt), fw: fc, fh: fm });
        mainAt += mains[i]! + gap;
      }
      crossAt += crosses[n]! + l.gap;
    });
    return row ? { w: length, h: cross, needW: need, needH: needCross, kids: placed } : { w: cross, h: length, needW: needCross, needH: need, kids: placed };
  }

  /** Where `id` would be in `frame`, from its corner, put at `index` of `list`. `forced`: the frame is stretched itself, to its size now. */
  placeAt(frame: LaidItem, list: readonly string[], id: string, index: number, forced: boolean): { dx: number; dy: number } {
    const withIt = [...list.slice(0, index), id, ...list.slice(index)];
    const row = frame.layout!.direction === "row";
    return this.solve(frame.id, withIt, forced && row ? frame.w : undefined, forced && !row ? frame.h : undefined).kids[index]!;
  }
}

/** `room` shared evenly in whole units, none below its `least` or above `most`. */
function shared(room: number, least: readonly number[], most: number): number[] {
  const out = least.map(() => -1);
  let left = room;
  // Those that need more than an even share get what they need, and the rest share what's left.
  for (;;) {
    const open = out.flatMap((v, i) => (v < 0 ? [i] : []));
    if (open.length === 0) return out;
    const even = left / open.length;
    const big = open.filter((i) => least[i]! > even);
    if (big.length > 0) {
      for (const i of big) left -= out[i] = least[i]!;
      continue;
    }
    const whole = Math.floor(even);
    const over = Math.floor(left - whole * open.length + 0.01);
    open.forEach((i, k) => (out[i] = Math.min(most, whole + (k < over ? 1 : 0))));
    return out.map((v, i) => Math.max(v, least[i]!));
  }
}

/** Whether an item stayed where it was, or only went where its frame did. */
function stayed(i: string, f: string, before: ReadonlyMap<string, LaidItem>, now: ReadonlyMap<string, LaidItem>): boolean {
  const [a, b, fa, fb] = [before.get(i), now.get(i), before.get(f), now.get(f)];
  if (!a || !b || !fa || !fb) return false;
  return (near(a.x, b.x) && near(a.y, b.y)) || (near(b.x - a.x, fb.x - fa.x) && near(b.y - a.y, fb.y - fa.y));
}

/** The places an item left that are remembered, at most. */
const HOMES_MAX = 30;

/**
 * Where items were when they were taken out of a laid out frame, or moved in it. Undo puts an item back exactly there, but something
 * else may lie there by then: another item, or a frame that would take it in. This says which frame it belongs to, and where in its order.
 */
export class Homes {
  private readonly left = new Map<string, Map<string, Required<Join>>>();

  /** Remembers what a change took out of its place. */
  record(before: readonly LaidItem[], after: readonly LaidItem[]): void {
    const [was, now] = [new Map(before.map((i) => [i.id, i])), new Map(after.map((i) => [i.id, i]))];
    for (const [frame, order] of flowOrders(before))
      order.forEach((id, index) => {
        const { x, y } = was.get(id)!;
        const item = now.get(id);
        if (item && ((near(item.x, x) && near(item.y, y)) || stayed(id, frame, was, now))) return;
        const places = this.left.get(id) ?? new Map<string, Required<Join>>();
        const place = placeKey(x, y);
        places.delete(place); // the latest last
        places.set(place, { frame, index });
        if (places.size > HOMES_MAX) places.delete(places.keys().next().value!);
        this.left.set(id, places);
      });
  }

  /** The frame an item that's put here was in when it lay here before. */
  at(id: string, x: number, y: number): Required<Join> | undefined {
    return this.left.get(id)?.get(placeKey(x, y));
  }
}

const placeKey = (x: number, y: number) => `${tenth(x)},${tenth(y)}`;

/** Each item's box after layout, for the ones that change: how far it moves, its new size, and a frame's items' own sizes. */
export interface LaidOut {
  dx: number;
  dy: number;
  size?: { w: number; h: number };
  own?: OwnSizes | null;
}

/**
 * What the layouts change, given the items `before` a change (null: not known) and `after` it, and items put in a
 * frame by name (`joins`). `homes`: where items lay before, for one that's put back. Nothing when all is in place already.
 */
export function layOut(
  before: readonly LaidItem[] | null,
  after: readonly LaidItem[],
  joins: ReadonlyMap<string, Join> = new Map(),
  homes?: Homes,
): Map<string, LaidOut> {
  const total = layOnce(before, after, joins, homes);
  // A frame makes room for something new it stretches only once, which can leave those round it with less to do: they settle then.
  let laid = after;
  let last = total;
  for (let n = 0; n < 3 && [...last.values()].some((c) => c.own); n++) {
    laid = laid.map((i) => {
      const c = last.get(i.id);
      return c ? { ...i, x: tenth(i.x + c.dx), y: tenth(i.y + c.dy), ...c.size, ...(c.own !== undefined && { own: c.own }) } : i;
    });
    last = layOnce(laid, laid);
    for (const [id, c] of last) {
      const t = total.get(id);
      total.set(id, { ...t, ...c, dx: tenth((t?.dx ?? 0) + c.dx), dy: tenth((t?.dy ?? 0) + c.dy) });
    }
  }
  return total;
}

function layOnce(
  before: readonly LaidItem[] | null,
  after: readonly LaidItem[],
  joins: ReadonlyMap<string, Join> = new Map(),
  homes?: Homes,
): Map<string, LaidOut> {
  const out = new Map<string, LaidOut>();
  const frames = after.filter((i) => i.frame && i.layout);
  const was = new Map((before ?? []).map((i) => [i.id, i]));
  const now = new Map(after.map((i) => [i.id, { ...i }]));
  const wasIn = framesOf(before ?? []);
  /** The frame that keeps each stretched item's own size, a frame that's gone since included. */
  const keeper = new Map<string, LaidItem>();
  for (const f of [...after, ...(before ?? []).filter((i) => !now.has(i.id))])
    for (const id of Object.keys(f.own ?? {})) if (now.has(id) && (!keeper.has(id) || wasIn.get(id) === f.id)) keeper.set(id, f);
  if (frames.length === 0 && keeper.size === 0) return out;

  /** An item's own size, whatever it's stretched to. */
  const sizeOf = (id: string) => {
    const { w, h } = now.get(id)!;
    return { w, h, ...keeper.get(id)?.own?.[id] };
  };
  /**
   * An item as it's told where it is: one that's moved, or whose frame no longer stretches it, by its own size. Stretched, it would
   * still lie half in the frame it was taken out of.
   */
  const held = (item: LaidItem): LaidItem => {
    const f = keeper.get(item.id);
    if (!f || (now.get(f.id)?.layout && (!was.has(item.id) || stayed(item.id, f.id, was, now)))) return item;
    return { ...item, ...sizeOf(item.id) };
  };

  /** Frames added straight into another: they have no place of their own yet, so nothing lies in them but what's put there by name. */
  const placeless = new Set(after.filter((i) => i.frame && joins.has(i.id) && !was.has(i.id)).map((i) => i.id));
  const owner = framesOf(
    after.filter((i) => !placeless.has(i.id)),
    held,
  );
  /** Whether frame `a` is `of` or round it. */
  const isRound = (a: string | undefined, of: string): boolean => {
    for (let f: string | undefined = of; f !== undefined; f = owner.get(f)) if (f === a) return true;
    return false;
  };

  /** Items put back where they lay in a laid out frame. */
  const back = new Map<string, Required<Join>>();
  if (homes)
    for (const { id, x, y } of after) {
      const b = was.get(id);
      const home = joins.has(id) || (b && near(b.x, x) && near(b.y, y)) ? undefined : homes.at(id, x, y);
      if (home && now.get(home.frame)?.layout) back.set(id, home);
    }
  for (const [id, { frame }] of back) if (!isRound(id, frame)) owner.set(id, frame);

  // Only made larger or smaller where it lies: still in its frame, also when its middle is now over the frame beside it.
  for (const item of after) {
    const [f, at, old] = [wasIn.get(item.id), owner.get(item.id), was.get(item.id)];
    if (!old || f === undefined || at === undefined || at === f || joins.has(item.id) || back.has(item.id)) continue;
    if ((old.w === item.w && old.h === item.h) || !now.get(f)?.layout || isRound(f, at) || isRound(item.id, f)) continue;
    if (stayed(item.id, f, was, now)) owner.set(item.id, f);
  }

  // 1. What's in each laid out frame. Inner frames first, so an item goes to the innermost.
  for (const f of [...frames].sort((a, b) => a.w * a.h - b.w * b.h)) {
    if (placeless.has(f.id)) continue;
    const l = f.layout!;
    const tail: LaidItem[] = [];
    const box = along(f, l);
    let end = box.at + l.padding;
    for (const item of after) {
      if (item.id === f.id || joins.has(item.id) || back.has(item.id)) continue;
      const at = owner.get(item.id);
      if (at !== f.id) {
        // Only from outside, or from a frame round this one; never a frame this one is in.
        if (at !== undefined && !isRound(at, f.id)) continue;
        if (item.frame && isRound(item.id, f.id)) continue;
        // Outgrown its frame, or the frame made smaller: still in it.
        if (wasIn.get(item.id) === f.id && stayed(item.id, f.id, was, now)) owner.set(item.id, f.id);
        else if (!item.loose) tail.push(held(item));
        if (owner.get(item.id) !== f.id) continue;
      }
      if (!item.loose) end = Math.max(end, along(item, l).at + along(item, l).size + l.gap);
    }
    // Dropped (or brought back by undo) where the next one would go, which may be just past the frame's end: a wrapping frame's next line.
    let nextLine = box.crossAt + box.crossSize - l.padding + l.gap;
    for (const item of inOrder(tail, l)) {
      const { at, size, crossAt, crossSize } = along(item, l);
      const middle = crossAt + crossSize / 2;
      if (l.wrap) {
        if (at < box.at || at + size > box.at + box.size || crossAt < box.crossAt + l.padding - 1 || crossAt > nextLine + 1) continue;
      } else if (at < box.at || at > end + 1 || crossSize > box.crossSize || middle < box.crossAt || middle >= box.crossAt + box.crossSize) continue;
      if (was.has(item.id) && stayed(item.id, f.id, was, now) && was.has(f.id)) continue; // it was lying there already
      owner.set(item.id, f.id);
      end = Math.max(end, at + size + l.gap);
      nextLine = Math.max(nextLine, crossAt + crossSize + l.gap);
    }
  }
  for (const [id, join] of joins) if (now.has(id) && now.has(join.frame) && !isRound(id, join.frame)) owner.set(id, join.frame);

  // 2. Their order in each, innermost first: an inner frame's size is known when it's put in another.
  const contents = contentsOf(owner);
  const lists = new Map<string, string[]>();
  const known = (frame: string, id: string, side: "w" | "h") => now.get(frame)?.own?.[id]?.[side] !== undefined;
  for (const { id, layout } of byDepth(frames, owner)) {
    const l = layout!;
    const frame = now.get(id)!;
    const inside = (contents.get(id) ?? []).map((c) => now.get(c)!).filter((i) => !i.loose);
    const old = was.get(id);
    const settled = inside.filter((i) => !joins.has(i.id) && (!old || (wasIn.get(i.id) === id && stayed(i.id, id, was, now))));
    // Those that stayed keep the order they had, whatever their new sizes.
    const list: string[] = inOrder(old ? settled.map((i) => was.get(i.id)!) : settled, old?.layout ?? l).map((i) => i.id);
    const settledIds = new Set(list);
    const homed = inside.filter((i) => back.get(i.id)?.frame === id).sort((a, b) => back.get(a.id)!.index - back.get(b.id)!.index);
    for (const { id: h } of homed) if (!settledIds.has(h)) list.splice(Math.min(back.get(h)!.index, list.length), 0, h);
    const added = inOrder(
      inside.filter((i) => !settledIds.has(i.id) && !joins.has(i.id) && !homed.includes(i)),
      l,
    );
    if (list.length === 0) list.push(...added.map((i) => i.id));
    else {
      const solver = new Solver(now, sizeOf, lists, contents, known);
      const forced = isForced(keeper.get(id), id, l);
      for (const item of added) list.splice(placeFor(solver, frame, list, item, forced), 0, item.id);
    }
    for (const [joined, { index }] of joins)
      if (inside.some((i) => i.id === joined)) list.splice(index === undefined ? list.length : Math.min(index, list.length), 0, joined);
    lists.set(id, list);
  }

  // 3. Everything in its place, from the outside in.
  const solver = new Solver(new Map([...now].map(([id, i]) => [id, { ...i }])), sizeOf, lists, contents, known);
  const owns = new Map<string, OwnSizes>();
  const put = (id: string, x: number, y: number, fw?: number, fh?: number) => {
    const item = now.get(id)!;
    const [dx, dy] = [x - item.x, y - item.y];
    const solved = solver.size(id, fw, fh);
    Object.assign(item, { x, y, w: solved.w, h: solved.h });
    const placed = new Set(solved.kids.map((k) => k.id));
    for (const child of contents.get(id) ?? []) if (!placed.has(child)) put(child, now.get(child)!.x + dx, now.get(child)!.y + dy);
    if (item.layout) {
      const own: OwnSizes = {};
      for (const k of solved.kids) {
        // A section made in the frame has had no other size worth going back to: it keeps the one it's given.
        const madeHere = placeless.has(k.id) && now.get(k.id)!.layout;
        const { w, h } = madeHere ? { ...sizeOf(k.id), ...(k.fw && { w: k.fw }), ...(k.fh && { h: k.fh }) } : sizeOf(k.id);
        if (k.fw !== undefined || k.fh !== undefined) own[k.id] = { ...(k.fw !== undefined && { w }), ...(k.fh !== undefined && { h }) };
      }
      owns.set(id, own);
    }
    for (const k of solved.kids) put(k.id, x + k.dx, y + k.dy, k.fw, k.fh);
  };
  for (const item of after) if (!owner.has(item.id)) put(item.id, item.x, item.y);

  for (const item of after) {
    const laid = now.get(item.id)!;
    const [dx, dy] = [tenth(laid.x - item.x), tenth(laid.y - item.y)];
    const size = tenth(laid.w) !== tenth(item.w) || tenth(laid.h) !== tenth(item.h) ? { w: laid.w, h: laid.h } : undefined;
    let own: OwnSizes | null | undefined;
    if (item.frame && (item.own || owns.has(item.id))) {
      const gone = Object.entries(item.own ?? {})
        .filter(([id]) => !now.has(id))
        .slice(-GONE_MAX);
      const next = { ...Object.fromEntries(gone), ...owns.get(item.id) };
      if (!sameOwn(next, item.own ?? {})) own = Object.keys(next).length > 0 ? next : null;
    }
    if (dx !== 0 || dy !== 0 || size || own !== undefined) out.set(item.id, { dx, dy, ...(size && { size }), ...(own !== undefined && { own }) });
  }
  return out;
}

const sameOwn = (a: OwnSizes, b: OwnSizes): boolean => {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => a[id]!.w === b[id]?.w && a[id]!.h === b[id]?.h);
};

/** Whether a frame's length is what the frame round it gives it. */
const isForced = (keeper: LaidItem | undefined, id: string, l: FrameLayout) => keeper?.own?.[id]?.[l.direction === "row" ? "w" : "h"] !== undefined;

/** What's directly in each frame. */
function contentsOf(owner: ReadonlyMap<string, string>): Map<string, string[]> {
  const contents = new Map<string, string[]>();
  for (const [id, f] of owner) {
    const list = contents.get(f);
    if (list) list.push(id);
    else contents.set(f, [id]);
  }
  return contents;
}

/** Frames with the innermost first. */
function byDepth(frames: readonly LaidItem[], owner: ReadonlyMap<string, string>): LaidItem[] {
  const depth = (id: string) => {
    let n = 0;
    for (let f = owner.get(id); f !== undefined; f = owner.get(f)) n++;
    return n;
  };
  return [...frames].sort((a, b) => depth(b.id) - depth(a.id));
}

/** The index in `list` where `item` would start nearest to where it is now: for undo, exactly where it was. */
function placeFor(solver: Solver, frame: LaidItem, list: readonly string[], item: LaidItem, forced: boolean): number {
  const l = frame.layout!;
  const [x, y] = [item.x - frame.x, item.y - frame.y];
  const distance = (at: { dx: number; dy: number }) =>
    l.wrap ? Math.hypot(at.dx - x, at.dy - y) : l.direction === "row" ? Math.abs(at.dx - x) : Math.abs(at.dy - y);
  let best = 0;
  let least = Infinity;
  const consider = (k: number, at: { dx: number; dy: number }) => {
    if (distance(at) < least) [best, least] = [k, distance(at)];
  };
  if (list.length > TRY_MAX || (l.length === "fit" && !l.wrap && !forced)) {
    // Where each starts now, and where one after the last would: nothing before a place depends on what's put there.
    const { kids } = solver.solve(frame.id, [...list, item.id]);
    kids.forEach((at, k) => consider(k, at));
  } else for (let k = 0; k <= list.length; k++) consider(k, solver.placeAt(frame, list, item.id, k, forced));
  return best;
}

/** What's in each laid out frame, in order; loose items left out. */
export function flowOrders(items: readonly LaidItem[]): Map<string, string[]> {
  const orders = new Map<string, string[]>();
  const owner = framesOf(items);
  for (const f of items) {
    const layout = f.layout ?? f.follows;
    if (!f.frame || !layout) continue;
    const inside = items.filter((i) => !i.loose && owner.get(i.id) === f.id);
    orders.set(
      f.id,
      inOrder(inside, layout).map((i) => i.id),
    );
  }
  return orders;
}

/** How far to move `id` so its frame's layout puts it at `index` of the others, from 0. Null if it isn't in a laid out frame. */
export function shiftToIndex(items: readonly LaidItem[], id: string, index: number): { dx: number; dy: number } | null {
  const owner = framesOf(items);
  const all = new Map(items.map((i) => [i.id, i]));
  const [frame, item] = [all.get(owner.get(id) ?? ""), all.get(id)];
  if (!frame?.layout || !item) return null;
  const orders = flowOrders(items);
  const keeper = (of: string) => all.get(owner.get(of) ?? "");
  const solver = new Solver(
    all,
    (of) => ({ w: all.get(of)!.w, h: all.get(of)!.h, ...keeper(of)?.own?.[of] }),
    orders,
    contentsOf(owner),
    (f, of, side) => all.get(f)?.own?.[of]?.[side] !== undefined,
  );
  const others = orders.get(frame.id)!.filter((i) => i !== id);
  const at = solver.placeAt(frame, others, id, Math.max(0, Math.min(index, others.length)), isForced(keeper(frame.id), frame.id, frame.layout));
  const [dx, dy] = [frame.x + at.dx - item.x, frame.y + at.dy - item.y];
  if (frame.layout.wrap) return { dx, dy };
  return frame.layout.direction === "row" ? { dx, dy: 0 } : { dx: 0, dy };
}
