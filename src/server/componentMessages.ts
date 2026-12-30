import { randomUUID } from "node:crypto";
import { cameFrom, componentRefusal, componentsOn, followed, ownAfter, ownFieldsOf, widthRefusal, withNames } from "../shared/components.js";
import type { LaidItem } from "../shared/autoLayout.js";
import { type AddedItem, type Canvas, type ClientMessage, type HistoryType, LIMITS } from "../shared/protocol.js";
import { cleanCopies, cleanOwn, cleanOwnChanges, isComponent, newPart } from "./components.js";
import type { SharedItems } from "./sharedItems.js";
import type { StoredShape } from "./shapes.js";
import type { ShapeStore } from "./store.js";
import { UserError } from "./threads.js";

/**
 * What the server does with people's messages about components and their linked copies: making and unmaking one, adding
 * copies, detaching one, and what a copy has of its own. The copies follow after any change, not only these
 * (followOriginals() in index.ts). What it needs from the rest of the server is given to it. See DECISIONS.md (156, 162).
 */

export type ComponentMessage = Extract<ClientMessage, { type: `component.${string}` }>;
export const isComponentMessage = (msg: ClientMessage): msg is ComponentMessage => msg.type.startsWith("component.");

export interface ComponentServer<To> {
  requireCanvas(to: To): Canvas;
  readonly shapes: Pick<SharedItems<StoredShape, To>, "require">;
  readonly store: Pick<ShapeStore, "all" | "find" | "put">;
  /** Every item on the canvas that isn't deleted, by id, and their boxes for its layouts, with their links. */
  itemsOn(canvasId: string): ReadonlyMap<string, AddedItem>;
  boxesOn(canvasId: string): LaidItem[];
  /** An item of any kind, deleted ones too. */
  find(canvasId: string, id: string): { item: AddedItem; deleted: boolean } | undefined;
  /** Changes an item by its kind's rules, tells everyone and records it. */
  update(item: AddedItem, fields: Record<string, unknown>, author: string): Promise<unknown>;
  /** To everyone on the canvas; the one who asked gets their answer with it. */
  publish(shape: StoredShape, to?: To): void;
  /** Sends a copy's frame with what follows from this change, once that's worked out. */
  sendAfter(copy: StoredShape): void;
  /** Puts new shapes on the canvas, tells everyone, and records it as `said` of `about`. Answered with items.added. */
  add(canvasId: string, author: string, made: readonly AddedItem[], to: To, said: HistoryType, about: StoredShape): Promise<void>;
  /** Records a change to a shape. */
  record(shape: StoredShape, type: HistoryType, by: string): Promise<void>;
}

type LinkFields = Partial<Pick<StoredShape, "component" | "copyOf" | "parts">>;

/** Saves a change to a frame's links, tells everyone and records it. */
export async function changeLink<To>(
  server: Pick<ComponentServer<To>, "store" | "publish" | "record">,
  frame: StoredShape,
  fields: LinkFields,
  type: HistoryType,
  author: string,
  to?: To,
): Promise<void> {
  Object.assign(frame, fields, { updatedBy: author, updatedAt: new Date().toISOString() });
  await server.store.put(frame);
  server.publish(frame, to);
  await server.record(frame, type, author);
}

/** Makes a frame a component, or says why it can't be one. False if it was already. */
export async function makeComponent<To>(
  server: Pick<ComponentServer<To>, "store" | "publish" | "record" | "itemsOn" | "boxesOn">,
  frame: StoredShape,
  author: string,
  to?: To,
): Promise<boolean> {
  if (frame.component) return false;
  const refusal = componentRefusal(frame, server.boxesOn(frame.canvasId), server.itemsOn(frame.canvasId));
  if (refusal) throw new UserError(refusal);
  await changeLink(server, frame, { component: true }, "component.made", author, to);
  return true;
}

/** Does one message, or throws a UserError that says why not. */
export async function handleComponentMessage<To>(server: ComponentServer<To>, msg: ComponentMessage, author: string, to: To): Promise<void> {
  const canvasId = server.requireCanvas(to).id;
  if (msg.type === "component.copy") return addCopies(server, canvasId, msg.copies, author, to);
  const frame = server.shapes.require(canvasId, msg.shapeId);
  /** Saves a change to the frame's links, tells everyone and records it. */
  const change = (fields: LinkFields, type: HistoryType) => changeLink(server, frame, fields, type, author, to);
  switch (msg.type) {
    case "component.make":
      await makeComponent(server, frame, author, to);
      return; // answered with ok if it was one already
    case "component.unmake":
      if (!frame.component) return;
      return change({ component: false }, "component.unmade");
    case "component.detach":
      if (frame.copyOf === null) return;
      return change({ copyOf: null }, "component.detached"); // its parts are kept, to link it again
    case "component.attach": {
      if (frame.copyOf !== null) return;
      const from = cameFrom(frame);
      if (from === null || frame.component) throw new UserError("That frame can't be linked to its component again.");
      const parts = Object.values(frame.parts!).flatMap(({ id }) => server.find(canvasId, id)?.item.item ?? []);
      if (parts.some((p) => p.id !== frame.id && p.updatedAt > frame.updatedAt && p.updatedBy !== author))
        throw new UserError("Someone has changed what's in that frame since, so it stays detached.");
      return change({ copyOf: from }, "component.attached");
    }
    case "component.own": {
      if (frame.copyOf === null) throw new UserError("That isn't a linked copy any more.");
      const changes = cleanOwnChanges(msg.parts, frame, (id) => server.find(canvasId, id));
      let reset = false;
      for (const { item, own, follow } of changes) {
        if (Object.keys(own).length > 0) await server.update(item, own, author);
        const part = Object.values(frame.parts ?? {}).find((p) => p.id === item.item.id);
        if (!part?.own.some((key) => follow.includes(key))) continue;
        part.own = part.own.filter((key) => !follow.includes(key));
        if (!part.own.includes("w")) delete part.w;
        reset = true;
      }
      if (!reset) return;
      server.sendAfter(frame);
      return server.record(frame, "component.reset", author);
    }
  }
}

/** Adds linked copies of components, or of other copies with what those have of their own: all or none. */
async function addCopies<To>(server: ComponentServer<To>, canvasId: string, wanted: unknown, author: string, to: To): Promise<void> {
  const { made, first } = makeCopies(server, canvasId, cleanCopies(wanted), author);
  await server.add(canvasId, author, made, to, "component.copied", first);
}

/** A linked copy to make: where, and what it has of its own: words and colours, by the component's item each is for, and a width. */
export interface NewCopy {
  shapeId: string;
  x: number;
  y: number;
  w?: number;
  own?: { of: string; fields: Record<string, unknown> }[];
}

/** New linked copies' items, each frame before what's in it, not on the canvas yet. `first`: the first one's component. */
export function makeCopies(
  server: Pick<ComponentServer<unknown>, "shapes" | "store" | "itemsOn" | "boxesOn">,
  canvasId: string,
  places: readonly NewCopy[],
  author: string,
): { made: AddedItem[]; frames: StoredShape[]; first: StoredShape } {
  const items = server.itemsOn(canvasId);
  const boxes = server.boxesOn(canvasId);
  const { contents } = componentsOn(boxes, items);
  const laid = new Map(boxes.map((b) => [b.id, b]));
  const added = new Map<string, number>();
  const made: AddedItem[] = [];
  const frames: StoredShape[] = [];
  let first: StoredShape | undefined;
  for (const { shapeId, x, y, w, own: wantedOwn = [] } of places) {
    const like = server.shapes.require(canvasId, shapeId);
    const component = like.copyOf === null ? like : server.store.find(canvasId, like.copyOf);
    if (!isComponent(component))
      throw new UserError(like.copyOf === null ? "Make that frame a component first." : "That linked copy's component has been deleted.");
    const count = (added.get(component.id) ?? 0) + 1;
    added.set(component.id, count);
    const here = [...items.values()].filter((f) => f.kind === "shape" && f.item.copyOf === component.id).length;
    if (here + count > LIMITS.componentCopiesMax) throw new UserError(`A component can have at most ${LIMITS.componentCopiesMax} linked copies.`);
    first ??= component;
    // As wide as it's asked to be, or as the copy it's like.
    const wide = w ?? like.parts?.[component.id]?.w;
    if (wide !== undefined && w !== undefined) {
      const refusal = widthRefusal(component);
      if (refusal) throw new UserError(refusal);
      if (!Number.isFinite(w) || w < 1 || w > LIMITS.shapeSizeMax) throw new UserError(`A linked copy's width must be from 1 to ${LIMITS.shapeSizeMax}.`);
    }
    const id = randomUUID();
    const inside = contents.get(component.id)?.inside ?? [];
    const byId = new Map<string, AddedItem>([{ kind: "shape", item: component } as AddedItem, ...inside].map((f) => [f.item.id, f]));
    const start = {
      x,
      y,
      ownSizes: null,
      copyOf: component.id,
      parts: { [component.id]: { id, own: wide === undefined ? [] : ["w"], ...(wide !== undefined && { w: wide }) } },
    };
    const root = newPart(byId.get(component.id)!, id, start, author);
    const frame = root.item as StoredShape;
    const { changes, parts } = followed(component, inside, frame, {
      find: (partId) => (partId === id ? { item: root, deleted: false } : undefined),
      newId: randomUUID,
      top: frame.z + 1,
      room: () => true,
      boxes: laid,
    });
    frame.parts = structuredClone(parts ?? frame.parts!);
    const mine = new Map<string, AddedItem>([[id, root]]);
    for (const c of changes) {
      if (c.id === id) Object.assign(frame, structuredClone(c.fields));
      else mine.set(c.id, newPart(byId.get(c.of)!, c.id, c.fields, author));
    }
    made.push(...mine.values());
    frames.push(frame);
    // Like another copy: the same words and colours of its own.
    for (const [of, part] of Object.entries(frame.parts)) {
      const theirs = like.copyOf === null ? undefined : like.parts?.[of];
      const from = theirs && items.get(theirs.id);
      const words = theirs?.own.filter((key) => key !== "w") ?? [];
      if (!from || words.length === 0) continue;
      part.own = [...words, ...part.own];
      Object.assign(
        mine.get(part.id)!.item,
        structuredClone(Object.fromEntries(withNames(words).map((key) => [key, (from.item as unknown as Record<string, unknown>)[key]]))),
      );
    }
    for (const { of, fields } of wantedOwn) {
      const part = frame.parts[of];
      const item = part && mine.get(part.id);
      if (!item) throw new UserError(`There's no item ${of} in that component. Give the ids of the component's own items, or of its frame.`);
      const before = { ...item.item };
      const isFrame = part.id === id;
      Object.assign(item.item, cleanOwn(item, isFrame, fields));
      part.own = ownAfter(part.own, ownFieldsOf(item.kind, isFrame), before, item.item, byId.get(of)?.item);
    }
  }
  return { made, frames, first: first! };
}
