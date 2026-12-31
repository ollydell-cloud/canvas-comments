import { type LaidItem, layOut } from "./autoLayout.js";
import { type Framed, framesOf } from "./frames.js";
import { FILL_PARTS } from "./fade.js";
import { COLOUR_FIELDS, NAME_FIELD, NAME_FIELDS, sameField, sameOwn, withoutName } from "./colours.js";
import { byLayer, type Layered } from "./layers.js";
import { PENDING_ASSET } from "./modelLibrary.js";
import { type AddedItem, type CopyParts, LIMITS, OWN_FIELDS, type OwnField, type OwnSizes, type OwnValues, type Shape } from "./protocol.js";

/**
 * Components: a frame made a component has linked copies that follow it. A copy's items are ordinary items, each
 * standing for one of the component's (`parts` on the copy's frame). After every change the server makes each copy look
 * like its component again (followOriginals() in index.ts), apart from the words and colours an item has of its own, and
 * a width of the copy's own. What to change is worked out here from how things are now, not from what happened, so it
 * doesn't matter who changed what first, and doing it again changes nothing. Pure. See DECISIONS.md (162, 164).
 */

export type Kind = AddedItem["kind"];
/** Any item's fields, by name. */
type Fields = Readonly<Record<string, unknown>>;
const fieldsOf = (item: AddedItem["item"]) => item as unknown as Fields;

/** What a copy's item takes from the component's, besides its place in the frame and its layer. */
const LOOK: Record<Kind, readonly string[]> = {
  shape:
    "type w h rotation fill fillOpacity fade fadeName fadeOpacity fadeAngle fadeFrom fadeTo stroke strokeWidth radius text fontSize fontWeight align textColor fillName strokeName textColorName ownColours layout scales clips points curves starts closed".split(
      " ",
    ),
  note: ["text", "color"],
  checklist: ["w", "title", "tasks"],
  diagram: ["w", "h", "source"],
  image: ["w", "h", "file", "name"],
  video: ["w", "h", "url"],
  widget: ["w", "h", "feedId", "view", "key"],
  model: "w h assetId name generation part piece color finish materials wireframe explode shape orientation".split(" "),
  stroke: ["w", "h", "points", "color", "width"],
};

/** The linked copy an item is in: `of` is the component's item that it stands for. */
export interface Link<S extends Shape = Shape> {
  copy: S;
  of: string;
}

const tenth = (v: number) => Math.round(v * 10) / 10;
export const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What an item in a linked copy can have of its own; `isFrame`: the copy's own frame, which also has a width, and values for named colours. */
export const ownFieldsOf = (kind: Kind, isFrame: boolean): readonly OwnField[] => (isFrame ? [...OWN_FIELDS.shape, "w", "ownColours"] : OWN_FIELDS[kind]);

/** These fields, each colour with the name it comes from, and a fill with how solid it is and its fade: they go together. */
export const withNames = (keys: readonly OwnField[]): (keyof OwnValues)[] =>
  keys.flatMap((key) => {
    if (!COLOUR_FIELDS.includes(key as never)) return [key];
    return [key, NAME_FIELD[key as (typeof COLOUR_FIELDS)[number]], ...(key === "fill" ? FILL_PARTS : [])];
  });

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

type Boxed = Omit<Framed, "frame"> & { frame?: boolean; layout?: unknown; follows?: unknown; own?: unknown; stretchy?: boolean; clips?: boolean };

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
    const inside = framesOf(parts.map((p) => ({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h, frame: p.frame === true, clips: p.clips, layout: p.layout })));
    for (const p of parts) {
      const none = p.frame ? { layout: null, follows: p.layout, own: null } : {};
      linked.set(p.id, (p.id === copy.id ? { ...none, stretchy: false } : { ...none, holder: inside.get(p.id) ?? copy.id }) as Partial<T>);
    }
  }
  return linked.size === 0 ? [...items] : items.map((i) => ({ ...i, ...linked.get(i.id) }));
}

/** What a component's copies get. */
export interface Contents {
  /** The items in it, its frame left out, bottom first: also linked copies of others, with what's in those. */
  inside: AddedItem[];
  /** How many items lie in it that copies don't get: other components, what would be a copy of itself, and 3D models still being made. */
  others: number;
  /** The components it has linked copies of. */
  uses: ReadonlySet<string>;
}

/** Whether component `a` is `b`, or has a linked copy of it in it, by a detour or not. `uses`: the components each has copies of. */
export function reaches(uses: ReadonlyMap<string, ReadonlySet<string>>, a: string, b: string, seen = new Set<string>()): boolean {
  if (a === b) return true;
  if (seen.has(a)) return false;
  seen.add(a);
  return [...(uses.get(a) ?? [])].some((next) => reaches(uses, next, b, seen));
}

/** What's in every component. `boxes`: the items' boxes, with their links (withLinks()). `loops`: one is in itself, by a detour or not. */
export function componentsOn(boxes: readonly Framed[], items: ReadonlyMap<string, AddedItem>): { contents: Map<string, Contents>; loops: boolean } {
  const shapeAt = (id: string) => {
    const found = items.get(id);
    return found?.kind === "shape" ? found.item : undefined;
  };
  const components = boxes.filter((b) => b.frame && shapeAt(b.id)?.component).map((b) => b.id);
  const contents = new Map<string, Contents>();
  if (components.length === 0) return { contents, loops: false };
  const owner = framesOf(boxes);
  /** The component each item is in: the first one round it. */
  const homes = new Map<string, string>();
  for (const { id } of boxes) {
    let f = owner.get(id);
    while (f !== undefined && !shapeAt(f)?.component) f = owner.get(f);
    if (f !== undefined) homes.set(id, f);
  }
  const uses = new Map(components.map((id) => [id, new Set<string>()]));
  for (const [id, home] of homes) {
    const of = shapeAt(id)?.copyOf;
    if (of && uses.has(of)) uses.get(home)!.add(of);
  }
  let loops = false;
  /** Linked copies left out, as what's in them is. */
  const looped = new Set<string>();
  for (const [id, home] of homes) {
    const of = shapeAt(id)?.copyOf;
    if (of && uses.has(of) && reaches(uses, of, home)) looped.add(id);
  }
  if (looped.size > 0) loops = true;
  const inLoop = (id: string): boolean => {
    for (let f: string | undefined = id; f !== undefined; f = owner.get(f)) if (looped.has(f)) return true;
    return false;
  };
  for (const id of components) contents.set(id, { inside: [], others: 0, uses: uses.get(id)! });
  for (const [id, home] of homes) {
    const c = contents.get(home)!;
    const item = items.get(id);
    const left = !item || shapeAt(id)?.component || (loops && inLoop(id)) || (item.kind === "model" && item.item.assetId === PENDING_ASSET);
    if (left) c.others++;
    else c.inside.push(item);
  }
  for (const c of contents.values()) c.inside.sort((a, b) => byLayer(a.item as Layered, b.item as Layered));
  return { contents, loops };
}

/** The components, those that others have copies of first: what's in a copy inside one must follow before that one's copies do. */
export function inOrderOfUse(contents: ReadonlyMap<string, Contents>): string[] {
  const order = new Set<string>();
  const visiting = new Set<string>();
  const add = (id: string) => {
    if (order.has(id) || visiting.has(id)) return;
    visiting.add(id);
    for (const used of contents.get(id)?.uses ?? []) if (contents.has(used)) add(used);
    order.add(id);
  };
  for (const id of contents.keys()) add(id);
  return [...order];
}

/** Why copies of a component can't have a width of their own; null if they can. */
export const widthRefusal = ({ layout }: Shape): string | null =>
  !layout
    ? "A linked copy can have a width of its own only if its component is a row or a column. Change the component, or detach the copy."
    : layout.direction === "row" && layout.length !== "fixed"
      ? "This linked copy is as wide as what's in it, like its component. Give the component a fixed width first, or detach the copy."
      : null;

/** A change to one item of a copy: its new fields, and whether it's new or comes back. */
export interface Following {
  id: string;
  kind: Kind;
  /** The component's item it stands for. */
  of: string;
  fields: Record<string, unknown>;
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

export interface FollowWith {
  /** An item by its id, deleted ones too. */
  find: (id: string) => { item: AddedItem; deleted: boolean } | undefined;
  newId: () => string;
  /** A layer above everything, for new items. */
  top: number;
  /** Takes room for one more of a kind, if there is any. */
  room: (kind: Kind) => boolean;
  /** The canvas's items for its layouts, with their links, by id: for a copy with a width of its own. */
  boxes: ReadonlyMap<string, LaidItem>;
}

/** What makes `copy` like its component again. `inside`: what's in the component, bottom first (componentsOn()). */
export function followed(component: Shape, inside: readonly AddedItem[], copy: Shape, { find, newId, top, room, boxes }: FollowWith): Followed {
  const was = copy.parts ?? {};
  const parts: CopyParts = {};
  const all: AddedItem[] = [{ kind: "shape", item: component }, ...inside];
  const wanted = new Set(all.map((f) => f.item.id));
  const removed: string[] = [];
  const pairs: { from: AddedItem; id: string; now: Fields | null; state: Following["state"]; own: readonly OwnField[] }[] = [];
  for (const from of all) {
    const of = from.item.id;
    const entry = was[of];
    const found = entry && find(entry.id);
    const kept = found?.item.kind === from.kind ? found : undefined;
    if ((!kept || kept.deleted) && !room(from.kind)) {
      if (entry) parts[of] = entry;
      continue;
    }
    parts[of] = kept ? entry! : { id: newId(), own: [] };
    const { id, own } = parts[of];
    pairs.push({ from, id, now: kept ? fieldsOf(kept.item.item) : null, state: !kept ? "new" : kept.deleted ? "back" : "changed", own });
  }
  for (const [of, entry] of Object.entries(was)) {
    if (wanted.has(of)) continue;
    const found = find(entry.id);
    if (!found) continue; // gone for good
    parts[of] = entry;
    if (!found.deleted) removed.push(entry.id);
  }

  const wide = was[component.id]?.own.includes("w") ? was[component.id]!.w : undefined;
  const laid = wide === undefined ? null : asWide(component, all, wide, boxes);
  const zs = layers(pairs.map(({ now }, i) => (now?.z as number | undefined) ?? top + i));
  const changes: Following[] = [];
  pairs.forEach(({ from, id, now, state, own }, i) => {
    const given = fieldsOf(from.item);
    const at = laid?.get(from.item.id);
    const isFrame = id === copy.id;
    const want: Record<string, unknown> = Object.fromEntries(
      LOOK[from.kind].flatMap((key) => (key !== "w" && own.includes(withoutName(key) as OwnField) ? [] : [[key, given[key]]])),
    );
    Object.assign(want, at?.size, { z: zs[i]! });
    if (from.kind === "shape") want.ownSizes = ownSizesOf(at?.own === undefined ? from.item.ownSizes : at.own, parts);
    if (!isFrame) {
      want.x = tenth(copy.x + from.item.x + (at?.dx ?? 0) - component.x);
      want.y = tenth(copy.y + from.item.y + (at?.dy ?? 0) - component.y);
    }
    const fields = now ? Object.fromEntries(Object.entries(want).filter(([key]) => !sameField(key, now, want))) : want;
    if (state !== "changed" || Object.keys(fields).length > 0) changes.push({ id, kind: from.kind, of: from.item.id, fields, state });
  });
  return { changes, removed, parts: sameParts(was, parts) ? null : parts };
}

/** How the component's items would lie if its frame were `w` wide: what its layouts would change. */
function asWide(component: Shape, all: readonly AddedItem[], w: number, boxes: ReadonlyMap<string, LaidItem>) {
  const items = all.flatMap(({ item }) => boxes.get(item.id) ?? []);
  // On its own: what's round the component doesn't matter to its copies.
  const alone = items.map((i) => (i.id === component.id ? { ...i, stretchy: false } : i));
  const wider = alone.map((i) => (i.id === component.id ? { ...i, w } : i));
  const laid = layOut(alone, wider);
  const frame = laid.get(component.id);
  return laid.set(component.id, { dx: 0, dy: 0, ...frame, size: frame?.size ?? { w, h: component.h } });
}

/** Layers for items that must lie in this order: the ones they have, shared out again only if they don't already. */
function layers(zs: readonly number[]): number[] {
  if (zs.every((z, i) => i === 0 || z > zs[i - 1]!)) return [...zs];
  const sorted = [...zs].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) if (sorted[i]! <= sorted[i - 1]!) sorted[i] = sorted[i - 1]! + 1;
  return sorted;
}

/** The sizes a layout keeps for what it stretches, by the copy's own items. */
function ownSizesOf(own: OwnSizes | null, parts: CopyParts): OwnSizes | null {
  const sizes = Object.entries(own ?? {}).flatMap(([id, size]) => (parts[id] ? [[parts[id].id, size] as const] : []));
  return sizes.length > 0 ? Object.fromEntries(sizes) : null;
}

const sameParts = (a: CopyParts, b: CopyParts): boolean => {
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k] !== undefined && sameValue(a[k], b[k]));
};

/** What an item of a copy has of its own once it changes: what's the same as the component's follows it. `fields`: ownFieldsOf(). */
export function ownAfter(own: readonly OwnField[], fields: readonly OwnField[], before: object, after: object, from: object | undefined): OwnField[] {
  const [b, a, f] = [before as Fields, after as Fields, from as Fields | undefined];
  // Ticks change a checklist's tasks where they are, so `before` has them too.
  return fields.filter((key) => (key !== "tasks" && sameOwn(key, b, a) ? own.includes(key) : !f || !sameOwn(key, a, f)));
}

/** A change to one item, as its fields; `gone`: it's deleted. */
export interface Edit {
  id: string;
  fields?: Record<string, unknown>;
  gone?: boolean;
}

/** The fields of a change that would make the item different, but for those `allowed`. */
const differing = (item: Fields, fields: Record<string, unknown>, allowed: readonly string[]): string[] =>
  Object.entries(fields).flatMap(([key, value]) =>
    value === undefined || allowed.includes(key) || sameValue(item[key === "shapeType" ? "type" : key], value) ? [] : [key],
  );

/** How a change goes further than a linked copy lets it: into the `frame` itself, only its `width`, or a `part` of it. */
export type Trespass<S extends Shape> = { copy: S; on: "frame" | "width" | "part" };

/**
 * The changes only the component can have: an item of a copy moved, resized, layered or deleted without the copy, or
 * anything but the words and colours of one changed. `shapes`: deleted ones too, as a deleted copy's items may still be
 * here. `find`: any item, by its id.
 */
export function trespasses<S extends Shape>(shapes: readonly S[], edits: readonly Edit[], find: (id: string) => AddedItem | undefined): Trespass<S>[] {
  const copies = shapes.filter((s) => s.copyOf !== null);
  if (copies.length === 0) return [];
  const byPart = linkedParts(copies);
  const edited = new Set(edits.map((e) => e.id));
  const found: Trespass<S>[] = [];
  for (const { id, fields = {}, gone } of edits) {
    const copy = byPart.get(id);
    const item = copy && find(id);
    if (!item) continue;
    const isFrame = copy.id === id;
    const whole = edited.has(copy.id);
    // `ticks`: an assistant's, with a checklist's tasks.
    const changed = differing(fieldsOf(item.item), fields, [
      ...OWN_FIELDS[item.kind],
      ...NAME_FIELDS,
      ...(item.kind === "shape" ? FILL_PARTS : []),
      "ticks",
      ...(isFrame ? ["ownColours"] : []),
      ...(whole ? ["x", "y", "z"] : []),
    ]);
    if (gone && !whole) found.push({ copy, on: "part" });
    else if (changed.length > 0) found.push({ copy, on: !isFrame ? "part" : changed.every((key) => key === "w") ? "width" : "frame" });
  }
  return found;
}

/** A copied canvas's shape with its links going to the copy's own items. `ids`: each item's new id by its old one. */
export function relinked<S extends Shape>(shape: S, ids: ReadonlyMap<string, string>): S {
  const copyOf = shape.copyOf === null ? null : (ids.get(shape.copyOf) ?? null);
  if (!copyOf) return { ...shape, copyOf: null, parts: null };
  const parts = Object.entries(shape.parts ?? {}).flatMap(([of, part]) => {
    const [newOf, id] = [ids.get(of), ids.get(part.id)];
    return newOf && id ? [[newOf, { ...part, id, own: [...part.own] }] as const] : [];
  });
  return { ...shape, copyOf, parts: Object.fromEntries(parts) };
}

/** Why a frame can't be made a component; null if it can. `boxes` with their links; `items`: the canvas's, by id. */
export function componentRefusal(frame: Shape, boxes: readonly Framed[], items: ReadonlyMap<string, AddedItem>): string | null {
  if (frame.type !== "frame") return "Only a frame can be a component. Put a frame round it first.";
  if (frame.copyOf !== null) return "That's a linked copy. Detach it to make it a component of its own.";
  const owner = framesOf(boxes);
  const shapeAt = (id: string) => {
    const found = items.get(id);
    return found?.kind === "shape" ? found.item : undefined;
  };
  for (let f = owner.get(frame.id); f !== undefined; f = owner.get(f)) {
    if (shapeAt(f)?.component) return "It's inside a component. Move it out first, then put a linked copy of it there.";
    if (shapeAt(f)?.copyOf) return "It's inside a linked copy. Move it out first.";
  }
  const isIn = (id: string) => {
    for (let f = owner.get(id); f !== undefined; f = owner.get(f)) if (f === frame.id) return true;
    return false;
  };
  if ([...owner.keys()].some((id) => shapeAt(id)?.component && isIn(id)))
    return "It has a component inside. Move that out, and put a linked copy of it here instead.";
  const as = new Map(items).set(frame.id, { kind: "shape", item: { ...frame, component: true } });
  const { inside } = componentsOn(boxes, as).contents.get(frame.id)!;
  if (inside.length + 1 > LIMITS.componentItemsMax)
    return `A component can have at most ${LIMITS.componentItemsMax} items, with its frame, not ${inside.length + 1}.`;
  return null;
}

/** How many items of each kind. */
export type Counts = Map<Kind, number>;

/**
 * How many more items of each kind the linked copies on a canvas would get to be like their components, and each
 * component's size once the copies in it have followed too: before anything's added.
 */
export function needsOf(contents: ReadonlyMap<string, Contents>, items: ReadonlyMap<string, AddedItem>): { more: Counts; sizes: Map<string, number> } {
  const full = new Map<string, Counts>();
  const add = (to: Counts, kind: Kind, n = 1) => to.set(kind, (to.get(kind) ?? 0) + n);
  const partsHere = (copy: Shape) => Object.values(copy.parts ?? {}).flatMap(({ id }) => items.get(id) ?? []);
  const copies = [...items.values()].flatMap((f) => (f.kind === "shape" && f.item.copyOf !== null && contents.has(f.item.copyOf) ? [f.item] : []));
  /** What a copy lacks. */
  const lacking = (copy: Shape): Counts => {
    const lacks = new Map(full.get(copy.copyOf!));
    for (const { kind } of partsHere(copy)) add(lacks, kind, -1);
    return lacks;
  };
  for (const id of inOrderOfUse(contents)) {
    const counts: Counts = new Map([["shape", 1]]);
    for (const f of contents.get(id)!.inside) {
      add(counts, f.kind);
      if (f.kind === "shape" && f.item.copyOf !== null && full.has(f.item.copyOf)) for (const [kind, n] of lacking(f.item)) add(counts, kind, n);
    }
    full.set(id, counts);
  }
  const more: Counts = new Map();
  for (const copy of copies) for (const [kind, n] of lacking(copy)) add(more, kind, n);
  return { more, sizes: new Map([...full].map(([id, counts]) => [id, [...counts.values()].reduce((a, b) => a + b, 0)])) };
}
