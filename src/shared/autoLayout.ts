import { type Framed, framesOf } from "./frames.js";
import type { FrameLayout } from "./protocol.js";

/**
 * Auto-layout: a frame with a `layout` keeps what's in it in a row or a column. The server works out the places after
 * every change (relayout() in index.ts), so everyone sees the same. Their order isn't stored: it's where the
 * items are, and an item that's moved goes where it was dropped. The frame grows and shrinks along the row or
 * column with what's in it, and grows across it when something needs the room. Pure. See DECISIONS.md (150).
 */

export interface LaidItem extends Framed {
  /** A frame's layout; null or left out for others. */
  layout?: FrameLayout | null;
  /** Left where it is by a layout, though it's in the frame: a highlighter stroke, drawn over the others. */
  loose?: boolean;
}

/** Where an item that's put in a frame by name goes: its place in the order, from 0, or last. */
export interface Join {
  frame: string;
  index?: number;
}

export const LAYOUT_DEFAULTS = { gap: 24, padding: 24, align: "start" } as const satisfies Omit<FrameLayout, "direction">;

const tenth = (v: number) => Math.round(v * 10) / 10;
const near = (a: number, b: number) => Math.abs(a - b) < 0.2;

/** A box along a layout's direction (`at`, `size`) and across it. */
const along = (b: Framed, l: FrameLayout) =>
  l.direction === "row" ? { at: b.x, size: b.w, crossAt: b.y, crossSize: b.h } : { at: b.y, size: b.h, crossAt: b.x, crossSize: b.w };

/** The items as they lie along a layout, first to last. */
const inOrder = <T extends Framed>(items: readonly T[], l: FrameLayout): T[] =>
  [...items].sort((a, b) => along(a, l).at - along(b, l).at || along(a, l).crossAt - along(b, l).crossAt || (a.id < b.id ? -1 : 1));

/** Where the item at `index` of these, laid out in `frame`, starts. */
function startOf(frame: Framed, l: FrameLayout, sizes: readonly number[], index: number): number {
  return along(frame, l).at + l.padding + sizes.slice(0, index).reduce((sum, s) => sum + s + l.gap, 0);
}

/** Puts `item` among `list`, where it starts nearest to where it is now: for undo, exactly where it was. */
function insertByPlace(list: LaidItem[], item: LaidItem, frame: Framed, l: FrameLayout): void {
  const sizes = list.map((i) => along(i, l).size);
  const { at } = along(item, l);
  let best = 0;
  for (let k = 1; k <= list.length; k++) if (Math.abs(startOf(frame, l, sizes, k) - at) < Math.abs(startOf(frame, l, sizes, best) - at)) best = k;
  list.splice(best, 0, item);
}

/** Whether an item stayed where it was, or only went where its frame did. */
function stayed(i: string, f: string, before: ReadonlyMap<string, LaidItem>, now: ReadonlyMap<string, LaidItem>): boolean {
  const [a, b, fa, fb] = [before.get(i), now.get(i), before.get(f), now.get(f)];
  if (!a || !b || !fa || !fb) return false;
  return (near(a.x, b.x) && near(a.y, b.y)) || (near(b.x - a.x, fb.x - fa.x) && near(b.y - a.y, fb.y - fa.y));
}

/** Each item's box after layout, for the ones that change: how far it moves, and a frame's new size. */
export interface LaidOut {
  dx: number;
  dy: number;
  size?: { w: number; h: number };
}

/**
 * What the layouts change, given the items `before` a change (null: not known) and `after` it, and items put in a
 * frame by name (`joins`). Nothing when all is in place already.
 */
export function layOut(before: readonly LaidItem[] | null, after: readonly LaidItem[], joins: ReadonlyMap<string, Join> = new Map()): Map<string, LaidOut> {
  const out = new Map<string, LaidOut>();
  const frames = after.filter((i) => i.frame && i.layout);
  if (frames.length === 0) return out;

  const was = new Map((before ?? []).map((i) => [i.id, i]));
  const wasIn = framesOf(before ?? []);
  const now = new Map(after.map((i) => [i.id, { ...i }]));
  /** Frames added straight into another: they have no place of their own yet, so nothing lies in them but what's put there by name. */
  const placeless = new Set(after.filter((i) => i.frame && joins.has(i.id) && !was.has(i.id)).map((i) => i.id));
  const owner = framesOf(after.filter((i) => !placeless.has(i.id)));
  /** Whether frame `a` is `of` or round it. */
  const isRound = (a: string | undefined, of: string): boolean => {
    for (let f: string | undefined = of; f !== undefined; f = owner.get(f)) if (f === a) return true;
    return false;
  };

  // 1. What's in each laid out frame. Inner frames first, so an item goes to the innermost.
  for (const f of [...frames].sort((a, b) => a.w * a.h - b.w * b.h)) {
    if (placeless.has(f.id)) continue;
    const l = f.layout!;
    const tail: LaidItem[] = [];
    let end = along(f, l).at + l.padding;
    for (const item of after) {
      if (item.id === f.id || joins.has(item.id)) continue;
      const at = owner.get(item.id);
      if (at !== f.id) {
        // Only from outside, or from a frame round this one; never a frame this one is in.
        if (at !== undefined && !isRound(at, f.id)) continue;
        if (item.frame && isRound(item.id, f.id)) continue;
        // Outgrown its frame, or the frame made smaller: still in it.
        if (wasIn.get(item.id) === f.id && stayed(item.id, f.id, was, now)) owner.set(item.id, f.id);
        else if (!item.loose) tail.push(item);
        if (owner.get(item.id) !== f.id) continue;
      }
      if (!item.loose) end = Math.max(end, along(item, l).at + along(item, l).size + l.gap);
    }
    // Dropped (or brought back by undo) where the next one would go, which may be just past the frame's end.
    const box = along(f, l);
    for (const item of inOrder(tail, l)) {
      const { at, size, crossAt, crossSize } = along(item, l);
      const middle = crossAt + crossSize / 2;
      if (at < box.at || at > end + 1 || crossSize > box.crossSize || middle < box.crossAt || middle >= box.crossAt + box.crossSize) continue;
      if (was.has(item.id) && stayed(item.id, f.id, was, now) && was.has(f.id)) continue; // it was lying there already
      owner.set(item.id, f.id);
      end = Math.max(end, at + size + l.gap);
    }
  }
  for (const [id, join] of joins) if (now.has(id) && now.has(join.frame) && !isRound(id, join.frame)) owner.set(id, join.frame);

  const children = new Map<string, string[]>();
  for (const [id, f] of owner) children.set(f, [...(children.get(f) ?? []), id]);
  const depth = (id: string) => {
    let n = 0;
    for (let f = owner.get(id); f !== undefined; f = owner.get(f)) n++;
    return n;
  };
  const shift = (id: string, dx: number, dy: number) => {
    const item = now.get(id)!;
    item.x += dx;
    item.y += dy;
    if (item.frame) for (const child of children.get(id) ?? []) shift(child, dx, dy);
  };

  // 2. Each frame, innermost first: its size is known when the one round it is laid out.
  for (const { id, layout } of [...frames].sort((a, b) => depth(b.id) - depth(a.id))) {
    const l = layout!;
    const frame = now.get(id)!;
    const inside = (children.get(id) ?? []).map((c) => now.get(c)!).filter((i) => !i.loose);
    if (inside.length === 0) continue;
    const old = was.get(id);
    const settled = inside.filter((i) => !joins.has(i.id) && (!old || (wasIn.get(i.id) === id && stayed(i.id, id, was, now))));
    // Those that stayed keep the order they had, whatever their new sizes.
    const list = inOrder(old ? settled.map((i) => was.get(i.id)!) : settled, old?.layout ?? l).map((i) => now.get(i.id)!);
    const settledIds = new Set(settled.map((i) => i.id));
    for (const item of inOrder(
      inside.filter((i) => !settledIds.has(i.id) && !joins.has(i.id)),
      l,
    ))
      insertByPlace(list, item, frame, l);
    for (const [joined, { index }] of joins) {
      const item = inside.find((i) => i.id === joined);
      if (item) list.splice(index === undefined ? list.length : Math.min(index, list.length), 0, item);
    }
    const box = along(frame, l);
    const sizes = list.map((i) => along(i, l).size);
    const size = Math.max(1, 2 * l.padding + sizes.reduce((sum, s) => sum + s, 0) + l.gap * (list.length - 1));
    const cross = Math.max(box.crossSize, 2 * l.padding + Math.max(...list.map((i) => along(i, l).crossSize)));
    list.forEach((item, k) => {
      const { at, crossAt, crossSize } = along(item, l);
      const free = cross - 2 * l.padding - crossSize;
      const main = startOf(frame, l, sizes, k) - at;
      const across = box.crossAt + l.padding + (l.align === "start" ? 0 : l.align === "center" ? free / 2 : free) - crossAt;
      shift(item.id, l.direction === "row" ? main : across, l.direction === "row" ? across : main);
    });
    [frame.w, frame.h] = l.direction === "row" ? [size, cross] : [cross, size];
  }

  for (const item of after) {
    const laid = now.get(item.id)!;
    const [dx, dy] = [tenth(laid.x - item.x), tenth(laid.y - item.y)];
    const size =
      item.frame && (tenth(laid.w) !== tenth(item.w) || tenth(laid.h) !== tenth(item.h)) ? { w: Math.ceil(laid.w), h: Math.ceil(laid.h) } : undefined;
    if (dx !== 0 || dy !== 0 || size) out.set(item.id, { dx, dy, ...(size && { size }) });
  }
  return out;
}

/** What's in each laid out frame, in order; loose items left out. */
export function flowOrders(items: readonly LaidItem[]): Map<string, string[]> {
  const orders = new Map<string, string[]>();
  const owner = framesOf(items);
  for (const f of items) {
    if (!f.frame || !f.layout) continue;
    const inside = items.filter((i) => !i.loose && owner.get(i.id) === f.id);
    orders.set(
      f.id,
      inOrder(inside, f.layout).map((i) => i.id),
    );
  }
  return orders;
}

/** How far to move `id` so its frame's layout puts it at `index` of the others, from 0. Null if it isn't in a laid out frame. */
export function shiftToIndex(items: readonly LaidItem[], id: string, index: number): { dx: number; dy: number } | null {
  const owner = framesOf(items);
  const frame = items.find((i) => i.id === owner.get(id));
  if (!frame?.layout) return null;
  const l = frame.layout;
  const others = inOrder(
    items.filter((i) => !i.loose && i.id !== id && owner.get(i.id) === frame.id),
    l,
  );
  const by =
    startOf(
      frame,
      l,
      others.map((i) => along(i, l).size),
      Math.max(0, Math.min(index, others.length)),
    ) -
    along(
      items.find((i) => i.id === id)!,
      l,
    ).at;
  return l.direction === "row" ? { dx: by, dy: 0 } : { dx: 0, dy: by };
}
