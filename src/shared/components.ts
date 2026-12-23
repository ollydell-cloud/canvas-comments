import { type Framed, framesOf } from "./frames.js";
import { byLayer } from "./layers.js";
import { type CopyParts, LIMITS, OWN_FIELDS, type OwnField, type Shape } from "./protocol.js";

/**
 * Components: a frame made a component has linked copies that follow it. A copy's items are ordinary shapes, each
 * standing for one of the component's (`parts` on the copy's frame). After every change the server makes each copy look
 * like its component again (followOriginals() in index.ts), apart from the words and colours an item has of its own.
 * What to change is worked out here from how things are now, not from what happened, so it doesn't matter who
 * changed what first, and doing it again changes nothing. Pure. See DECISIONS.md (162).
 */

/** What a copy's item takes from the component's, besides its place in the frame. */
const LOOK = [
  "type",
  "w",
  "h",
  "rotation",
  "fill",
  "stroke",
  "strokeWidth",
  "radius",
  "text",
  "fontSize",
  "fontWeight",
  "align",
  "textColor",
  "layout",
  "points",
  "curves",
  "closed",
] as const satisfies readonly (keyof Shape)[];

/** A linked copy that follows, or could: `of` is the component's item that `id` stands for. */
export interface Link<S extends Shape = Shape> {
  copy: S;
  of: string;
}

const tenth = (v: number) => Math.round(v * 10) / 10;
export const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const isOwnField = (key: string): key is OwnField => (OWN_FIELDS as readonly string[]).includes(key);

/** The linked copy an item belongs to, as its frame or in it, if any. */
export function linkOf<S extends Shape>(shapes: Iterable<S>, id: string): Link<S> | null {
  for (const copy of shapes) {
    if (copy.copyOf === null || !copy.parts) continue;
    for (const [of, part] of Object.entries(copy.parts)) if (part.id === id) return { copy, of };
  }
  return null;
}

/** The items of every linked copy, by their ids, with the copy each is in. */
export function linkedParts<S extends Shape>(shapes: Iterable<S>): Map<string, S> {
  const parts = new Map<string, S>();
  for (const copy of shapes) if (copy.copyOf !== null) for (const { id } of Object.values(copy.parts ?? {})) parts.set(id, copy);
  return parts;
}

/** The component a detached copy came from, by its id; null for one that wasn't a copy. */
export const cameFrom = (frame: Shape): string | null => Object.entries(frame.parts ?? {}).find(([, part]) => part.id === frame.id)?.[0] ?? null;

type Boxed = Omit<Framed, "frame"> & { frame?: boolean; layout?: unknown; follows?: unknown; own?: unknown; stretchy?: boolean };

/**
 * The canvas's items for its frames and layouts, with what linked copies need: their items stay theirs, whatever they lie
 * on, and their places come from the component, so their own layouts do nothing, and nor does one round them stretch them.
 */
export function withLinks<T extends Boxed>(items: readonly T[], shapes: Iterable<Shape>): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const linked = new Map<string, Partial<T>>();
  for (const copy of shapes) {
    if (copy.copyOf === null || !byId.has(copy.id)) continue;
    const parts = Object.values(copy.parts ?? {}).flatMap(({ id }) => byId.get(id) ?? []);
    const inside = framesOf(parts.map((p) => ({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h, frame: p.frame === true })));
    for (const p of parts) {
      const none = p.frame ? { layout: null, follows: p.layout, own: null } : {};
      linked.set(p.id, (p.id === copy.id ? { ...none, stretchy: false } : { ...none, holder: inside.get(p.id) ?? copy.id }) as Partial<T>);
    }
  }
  return linked.size === 0 ? [...items] : items.map((i) => ({ ...i, ...linked.get(i.id) }));
}

/**
 * The shapes in a component that its copies get, the frame itself left out, bottom first: what lies in it, but not other
 * components and linked copies with what's in those. `others`: how many more items lie in it that copies don't get.
 */
export function insideOf<S extends Shape>(frame: S, items: readonly Framed[], shapes: ReadonlyMap<string, S>): { shapes: S[]; others: number } {
  const owner = framesOf(items);
  const isLinked = (id: string) => {
    const s = shapes.get(id);
    return s !== undefined && (s.component || s.copyOf !== null);
  };
  const found: S[] = [];
  let others = 0;
  for (const { id } of items) {
    let f = owner.get(id);
    while (f !== undefined && f !== frame.id && !isLinked(f)) f = owner.get(f);
    if (f !== frame.id) continue;
    const shape = shapes.get(id);
    if (shape && !isLinked(id)) found.push(shape);
    else others++;
  }
  return { shapes: found.sort(byLayer), others };
}

/** A change to one item of a copy: its new fields, and whether it's new or comes back. */
export interface Following {
  id: string;
  /** The component's item it stands for. */
  of: string;
  fields: Partial<Shape>;
  state: "new" | "back" | "changed";
}

export interface Followed {
  /** What to change, bottom first; nothing when the copy is like its component already. */
  changes: Following[];
  /** Items to delete: what they stand for isn't in the component now. */
  removed: string[];
  /** The copy's `parts` now, or null if they haven't changed. Items deleted keep their entry, so they come back as themselves. */
  parts: CopyParts | null;
}

/**
 * What makes `copy` like its component again. `inside`: what's in the component, bottom first (insideOf()). `find`: an item
 * by its id, deleted ones too. `top`: a layer above everything, for new items. `room`: how many items there's room for.
 */
export function followed(
  component: Shape,
  inside: readonly Shape[],
  copy: Shape,
  { find, newId, top, room }: { find: (id: string) => { shape: Shape; deleted: boolean } | undefined; newId: () => string; top: number; room: number },
): Followed {
  const was = copy.parts ?? {};
  const parts: CopyParts = {};
  const all = [component, ...inside];
  const wanted = new Set(all.map((s) => s.id));
  const removed: string[] = [];
  let left = room;
  const pairs: { from: Shape; id: string; now: Shape | null; state: Following["state"]; own: readonly OwnField[] }[] = [];
  for (const from of all) {
    const entry = was[from.id];
    const found = entry && find(entry.id);
    if (!found || found.deleted) {
      if (left <= 0) {
        if (entry) parts[from.id] = entry;
        continue;
      }
      left--;
    }
    const id = found ? entry!.id : newId();
    const own = found ? entry!.own : [];
    parts[from.id] = { id, own };
    pairs.push({ from, id, now: found?.shape ?? null, state: !found ? "new" : found.deleted ? "back" : "changed", own });
  }
  for (const [of, entry] of Object.entries(was)) {
    if (wanted.has(of)) continue;
    const found = find(entry.id);
    if (!found) continue; // gone for good
    parts[of] = entry;
    if (!found.deleted) removed.push(entry.id);
  }

  const zs = layers(pairs.map(({ now }, i) => now?.z ?? top + i));
  const changes: Following[] = [];
  pairs.forEach(({ from, id, now, state, own }, i) => {
    const place = { x: tenth(copy.x + from.x - component.x), y: tenth(copy.y + from.y - component.y) };
    const look = Object.fromEntries(LOOK.flatMap((key) => (isOwnField(key) && own.includes(key) ? [] : [[key, from[key]]])));
    const want: Partial<Shape> = { ...look, ...(id === copy.id ? {} : place), ownSizes: ownSizesOf(from, parts), z: zs[i]! };
    const fields = now
      ? (Object.fromEntries(Object.entries(want).filter(([key, value]) => !sameValue(now[key as keyof Shape], value))) as Partial<Shape>)
      : want;
    if (state !== "changed" || Object.keys(fields).length > 0) changes.push({ id, of: from.id, fields, state });
  });
  return { changes, removed, parts: sameParts(was, parts) ? null : parts };
}

/** Layers for items that must lie in this order: the ones they have, shared out again only if they don't already. */
function layers(zs: readonly number[]): number[] {
  if (zs.every((z, i) => i === 0 || z > zs[i - 1]!)) return [...zs];
  const sorted = [...zs].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) if (sorted[i]! <= sorted[i - 1]!) sorted[i] = sorted[i - 1]! + 1;
  return sorted;
}

/** The sizes a layout keeps for what it stretches, by the copy's own items. */
function ownSizesOf(from: Shape, parts: CopyParts): Shape["ownSizes"] {
  const sizes = Object.entries(from.ownSizes ?? {}).flatMap(([id, size]) => (parts[id] ? [[parts[id].id, size] as const] : []));
  return sizes.length > 0 ? Object.fromEntries(sizes) : null;
}

const sameParts = (a: CopyParts, b: CopyParts): boolean => {
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k]?.id === b[k]!.id && a[k].own.length === b[k]!.own.length);
};

/** What an item of a copy has of its own once its words or colours change: what's the same as the component's follows it. */
export function ownAfter(own: readonly OwnField[], before: Shape, after: Shape, from: Shape | undefined): OwnField[] {
  return OWN_FIELDS.filter((key) => (sameValue(before[key], after[key]) ? own.includes(key) : !from || !sameValue(after[key], from[key])));
}

/** A change to one item, as its fields; `gone`: it's deleted. */
export interface Edit {
  id: string;
  fields?: Record<string, unknown>;
  gone?: boolean;
}

/** The fields of a change that would make the item different. */
const differs = (shape: Shape, fields: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.entries(fields).some(
    ([key, value]) => value !== undefined && !allowed.includes(key) && !sameValue(shape[(key === "shapeType" ? "type" : key) as keyof Shape], value),
  );

/** How a change goes further than a linked copy lets it: into the `frame` itself, or a `part` of it. */
export type Trespass<S extends Shape> = { copy: S; on: "frame" | "part" };

/**
 * The changes only the component can have: an item of a copy moved, resized, layered or deleted without the copy, or
 * anything but the words and colours of one changed. `shapes`: deleted ones too, as a deleted copy's items may still be here.
 */
export function trespasses<S extends Shape>(shapes: readonly S[], edits: readonly Edit[]): Trespass<S>[] {
  const copies = shapes.filter((s) => s.copyOf !== null);
  if (copies.length === 0) return [];
  const byPart = linkedParts(copies);
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const edited = new Set(edits.map((e) => e.id));
  const found: Trespass<S>[] = [];
  for (const { id, fields = {}, gone } of edits) {
    const copy = byPart.get(id);
    const shape = byId.get(id);
    if (!copy || !shape) continue;
    const whole = edited.has(copy.id);
    const allowed = whole ? [...OWN_FIELDS, "x", "y", "z"] : OWN_FIELDS;
    if ((gone && !whole) || differs(shape, fields, allowed)) found.push({ copy, on: id === copy.id ? "frame" : "part" });
  }
  return found;
}

/** A copied canvas's shape with its links going to the copy's own items. `ids`: each item's new id by its old one. */
export function relinked<S extends Shape>(shape: S, ids: ReadonlyMap<string, string>): S {
  const copyOf = shape.copyOf === null ? null : (ids.get(shape.copyOf) ?? null);
  if (!copyOf) return { ...shape, copyOf: null, parts: null };
  const parts = Object.entries(shape.parts ?? {}).flatMap(([of, { id, own }]) => {
    const [newOf, newId] = [ids.get(of), ids.get(id)];
    return newOf && newId ? [[newOf, { id: newId, own: [...own] }] as const] : [];
  });
  return { ...shape, copyOf, parts: Object.fromEntries(parts) };
}

/** Why a frame can't be made a component; null if it can. `inside`: insideOf(). */
export function componentRefusal(frame: Shape, inside: number, items: readonly Framed[], shapes: ReadonlyMap<string, Shape>): string | null {
  if (frame.type !== "frame") return "Only a frame can be a component. Put a frame round it first.";
  if (frame.copyOf !== null) return "That's a linked copy. Detach it to make it a component of its own.";
  const owner = framesOf(items);
  for (let f = owner.get(frame.id); f !== undefined; f = owner.get(f)) {
    const round = shapes.get(f);
    if (round?.component || round?.copyOf) return "It's inside a component. A component can't have another in it yet.";
  }
  if ([...owner.keys()].some((id) => (shapes.get(id)?.component || shapes.get(id)?.copyOf) && isIn(id, frame.id, owner)))
    return "It has a component or a linked copy inside. A component can't have another in it yet.";
  if (inside + 1 > LIMITS.componentItemsMax) return `A component can have at most ${LIMITS.componentItemsMax} items, with its frame, not ${inside + 1}.`;
  return null;
}

const isIn = (id: string, frame: string, owner: ReadonlyMap<string, string>): boolean => {
  for (let f = owner.get(id); f !== undefined; f = owner.get(f)) if (f === frame) return true;
  return false;
};

/** Shapes as boxes, with their links: enough to tell what's in a component. */
export const shapeBoxes = (shapes: readonly Shape[]): Framed[] =>
  withLinks(
    shapes.map((s) => ({
      id: s.id,
      x: Math.min(s.x, s.x + s.w),
      y: Math.min(s.y, s.y + s.h),
      w: Math.abs(s.w),
      h: Math.abs(s.h),
      frame: s.type === "frame",
    })),
    shapes,
  );
