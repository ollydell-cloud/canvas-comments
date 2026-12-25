import { randomUUID } from "node:crypto";
import { type Join, type LaidItem, layOut } from "../shared/autoLayout.js";
import { type Edit, linkedParts, ownAfter, ownFieldsOf } from "../shared/components.js";
import { carried, frameContents, framesOf } from "../shared/frames.js";
import { byLayer, type Layered } from "../shared/layers.js";
import { PENDING_ASSET } from "../shared/modelLibrary.js";
import { type AddedItem, LIMITS } from "../shared/protocol.js";
import { newPart } from "./components.js";
import type { ItemChanges } from "./mcp.js";
import type { StoredShape } from "./shapes.js";
import { UserError } from "./threads.js";

/**
 * Copies of a frame with what's in it, each with changes of its own: versions of a design, for an assistant's copy_frame.
 * Each is changed and laid out here, before anything is on the canvas, so a mistake adds nothing. They're ordinary items:
 * a component, or a linked copy, is copied as a frame like any other, but linked copies in it go on following their
 * component. See docs-site/docs/technical/mcp.md, Copies of a frame, and DECISIONS.md (174).
 */

/** How far apart the copies are, and from the frame they're of: room for their names. */
export const COPY_GAP = 96;

/** One copy to make. Every id is an item's in the frame that's copied. */
export interface FrameCopy {
  name: string;
  changes: CopyChange[];
  leaveOut: string[];
}
/** What's different about one item: update_item's fields, x and y as they'd be in the frame that's copied. `index`: its place in the order of its frame. */
export interface CopyChange {
  item: string;
  index?: number;
  fields: ItemChanges;
}

/** What copying needs to know of the canvas, and its rules. */
export interface CopyWith {
  items: ReadonlyMap<string, AddedItem>;
  boxes: readonly LaidItem[];
  hidden: ReadonlySet<string>;
  /** The boxes of items that aren't on the canvas, with their links. */
  boxesOf(items: readonly AddedItem[]): LaidItem[];
  /** Changes an item by its kind's rules, or throws a UserError. */
  change(item: AddedItem, fields: ItemChanges): void;
  /** Refuses what only a linked copy's component can have. */
  refuse(edits: readonly Edit[]): void;
  /** Makes text boxes as high as their words need. */
  fit(texts: readonly StoredShape[], before: readonly LaidItem[], after: readonly LaidItem[], joins: ReadonlyMap<string, Join>): void;
}

/** A copy's items, its frame first and the rest from the lowest up, where the frame that's copied is; `of`: what each is a copy of, by its id. */
export interface MadeCopy {
  frame: StoredShape;
  items: AddedItem[];
  of: ReadonlyMap<string, string>;
}

const shapeOf = (f: AddedItem | undefined) => (f?.kind === "shape" ? (f.item as StoredShape) : undefined);

export function copyOfFrame(frame: StoredShape, wanted: FrameCopy, author: string, canvas: CopyWith): MadeCopy {
  const { items, boxes } = canvas;
  const contents = frameContents(boxes);
  const inside = contents.get(frame.id) ?? [];
  const known = new Set([frame.id, ...inside]);
  const need = (id: string) => {
    if (!known.has(id)) throw new UserError(`There's no item ${id} in that frame. Give the ids of what's in the frame you're copying.`);
  };
  wanted.leaveOut.forEach(need);
  if (wanted.leaveOut.includes(frame.id)) throw new UserError("The frame itself can't be left out.");
  // What's in a frame that's left out goes with it.
  const out = new Set(wanted.leaveOut.flatMap((id) => [id, ...(contents.get(id) ?? [])]));
  const changed = new Set<string>();
  for (const { item, index, fields } of wanted.changes) {
    need(item);
    if (out.has(item)) throw new UserError(`${item} is left out, so it can't be changed too.`);
    if (changed.has(item)) throw new UserError(`${item} is there twice: give all its changes at once.`);
    changed.add(item);
    if ((fields.x === undefined) !== (fields.y === undefined)) throw new UserError("Give x and y together.");
    if (index !== undefined && fields.x !== undefined) throw new UserError("Give an item x and y, or its place in the order: one or the other.");
    if (item === frame.id && (index !== undefined || fields.x !== undefined))
      throw new UserError("The copies are placed for you: leave out the frame's x, y and index.");
  }

  // In a linked copy that's copied itself, everything can be changed: the copy has let go of its component.
  const theirs = linkedParts([...items.values()].flatMap((f) => shapeOf(f) ?? []));
  const bound = (id: string) => theirs.has(id) && theirs.get(id)!.id !== frame.id && known.has(theirs.get(id)!.id);
  canvas.refuse([
    ...wanted.changes.filter((c) => bound(c.item)).map((c) => ({ id: c.item, fields: updateOf(c.fields) })),
    ...[...out].filter(bound).map((id) => ({ id, gone: true })),
  ]);

  const kept = inside
    .filter((id) => !out.has(id) && !canvas.hidden.has(id))
    .flatMap((id) => items.get(id) ?? [])
    .filter((f) => !(f.kind === "model" && f.item.assetId === PENDING_ASSET))
    .sort((a, b) => byLayer(a.item as Layered, b.item as Layered));
  const ids = new Map([frame.id, ...kept.map((f) => f.item.id)].map((id) => [id, randomUUID() as string]));
  const made = new Map([{ kind: "shape", item: frame } as AddedItem, ...kept].map((f) => [f.item.id, newPart(f, ids.get(f.item.id)!, {}, author)]));
  for (const [id, f] of made) {
    const shape = shapeOf(f);
    const was = shapeOf(items.get(id));
    if (!shape || !was) continue;
    const sizes = Object.entries(was.ownSizes ?? {}).flatMap(([of, size]) => (ids.has(of) ? [[ids.get(of)!, { ...size }] as const] : []));
    shape.ownSizes = sizes.length > 0 ? Object.fromEntries(sizes) : null;
    if (id === frame.id || was.copyOf === null || !shapeOf(items.get(was.copyOf))?.component) continue;
    shape.copyOf = was.copyOf;
    shape.parts = Object.fromEntries(
      Object.entries(was.parts ?? {}).flatMap(([of, part]) =>
        ids.has(part.id) ? [[of, { ...part, id: ids.get(part.id)!, own: [...part.own] }] as const] : [],
      ),
    );
  }
  const all = [...made.values()];
  const before = canvas.boxesOf(all);

  // A frame that's moved takes what's in it along, but for what has a place of its own.
  const shifts = new Map(
    wanted.changes.flatMap(({ item, fields: { x, y } }) => {
      const now = made.get(item)?.item;
      return now && x !== undefined && y !== undefined ? [[ids.get(item)!, { dx: x - now.x, dy: y - now.y }] as const] : [];
    }),
  );
  const moved = carried(before, shifts);
  for (const { item } of all) {
    const by = moved.get(item.id);
    if (by) Object.assign(item, { x: item.x + by.dx, y: item.y + by.dy });
  }
  const texts: StoredShape[] = [];
  const links = linkedParts(all.flatMap((f) => shapeOf(f) ?? []));
  for (const { item: id, fields } of wanted.changes) {
    const f = made.get(id);
    if (!f) throw new UserError(`${id} is hidden, or a 3D model still being made, so it isn't copied.`);
    const was = { ...f.item };
    canvas.change(f, fields);
    const copy = links.get(f.item.id);
    if (copy) {
      const [of, part] = Object.entries(copy.parts!).find(([, p]) => p.id === f.item.id)!;
      part.own = ownAfter(part.own, ownFieldsOf(f.kind, copy.id === f.item.id), was, f.item, items.get(of)?.item);
      if (part.own.includes("w")) part.w = (f.item as StoredShape).w;
      else delete part.w;
    } else if (f.kind === "shape" && f.item.type === "text" && fields.h === undefined && (fields.text ?? fields.style ?? fields.w) !== undefined)
      texts.push(f.item as StoredShape);
  }
  (made.get(frame.id)!.item as StoredShape).text = wanted.name;

  // Laid out by itself, with the places in the order that were asked for, from the first on.
  const owner = framesOf(before);
  const joins = new Map(
    wanted.changes
      .flatMap(({ item, index }) => (index === undefined ? [] : [{ id: ids.get(item)!, index }]))
      .sort((a, b) => a.index - b.index)
      .map(({ id, index }): [string, Join] => {
        const round = shapeOf(all.find((f) => f.item.id === owner.get(id)));
        if (round && links.has(round.id)) throw new UserError("That item is in a linked copy: its place comes from the component.");
        if (!round?.layout)
          throw new UserError("That item isn't in a frame with a layout, so it has no place in an order. Give the frame a layout too, or the item x and y.");
        return [id, { frame: round.id, index }];
      }),
  );
  canvas.fit(texts, before, canvas.boxesOf(all), joins);
  const laid = layOut(before, canvas.boxesOf(all), joins);
  for (const f of all) {
    const to = laid.get(f.item.id);
    if (!to) continue;
    Object.assign(f.item, { x: f.item.x + to.dx, y: f.item.y + to.dy, ...to.size });
    if (to.own !== undefined) (f.item as StoredShape).ownSizes = to.own;
  }
  return { frame: made.get(frame.id)!.item as StoredShape, items: all, of: new Map([...ids].map(([of, id]) => [id, of])) };
}

/** A change's fields as the items have them, to tell what a linked copy can't have: a style's one by one, and a diagram's source. */
const updateOf = ({ style, mermaid, ...fields }: ItemChanges): Record<string, unknown> => ({
  ...fields,
  ...style,
  ...(mermaid !== undefined && { source: mermaid }),
});

/** Refuses copies that would give a component more linked copies than it can have. */
export function refuseTooManyLinks(added: readonly AddedItem[], items: Iterable<AddedItem>): void {
  const count = new Map<string, number>();
  for (const f of [...items, ...added]) {
    const of = shapeOf(f)?.copyOf;
    if (of) count.set(of, (count.get(of) ?? 0) + 1);
  }
  if (added.some((f) => (count.get(shapeOf(f)?.copyOf ?? "") ?? 0) > LIMITS.componentCopiesMax))
    throw new UserError(`A component can have at most ${LIMITS.componentCopiesMax} linked copies.`);
}
