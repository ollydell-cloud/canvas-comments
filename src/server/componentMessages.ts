import { randomUUID } from "node:crypto";
import { cameFrom, componentRefusal, followed, insideOf, ownAfter, shapeBoxes } from "../shared/components.js";
import { type Canvas, type ClientMessage, type HistoryType, LIMITS, OWN_FIELDS } from "../shared/protocol.js";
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
  readonly shapes: Pick<SharedItems<StoredShape, To>, "require" | "update">;
  readonly store: Pick<ShapeStore, "all" | "find" | "put" | "count">;
  /** To everyone on the canvas; the one who asked gets their answer with it. */
  publish(shape: StoredShape, to?: To): void;
  /** Sends a copy's frame with what follows from this change, once that's worked out. */
  sendAfter(copy: StoredShape): void;
  /** Puts new shapes on the canvas, tells everyone, and records it as `said` of `about`. Answered with items.added. */
  add(canvasId: string, author: string, made: readonly StoredShape[], to: To, said: HistoryType, about: StoredShape): Promise<void>;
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
  server: Pick<ComponentServer<To>, "store" | "publish" | "record">,
  frame: StoredShape,
  author: string,
  to?: To,
): Promise<boolean> {
  if (frame.component) return false;
  const live = liveShapes(server, frame.canvasId);
  const boxes = shapeBoxes([...live.values()]);
  const refusal = componentRefusal(frame, insideOf(frame, boxes, live).shapes.length, boxes, live);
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
      const parts = Object.values(frame.parts!).flatMap(({ id }) => server.store.find(canvasId, id) ?? []);
      if (parts.some((s) => s !== frame && s.updatedAt > frame.updatedAt && s.updatedBy !== author))
        throw new UserError("Someone has changed what's in that frame since, so it stays detached.");
      return change({ copyOf: from }, "component.attached");
    }
    case "component.own": {
      if (frame.copyOf === null) throw new UserError("That isn't a linked copy any more.");
      const changes = cleanOwnChanges(msg.parts, frame, (id) => server.store.find(canvasId, id));
      let reset = false;
      for (const { shape, own, follow } of changes) {
        if (Object.keys(own).length > 0) await server.shapes.update(shape, { ...own }, author);
        const part = Object.values(frame.parts ?? {}).find((p) => p.id === shape.id);
        if (!part?.own.some((key) => follow.includes(key))) continue;
        part.own = part.own.filter((key) => !follow.includes(key));
        reset = true;
      }
      if (!reset) return;
      server.sendAfter(frame);
      return server.record(frame, "component.reset", author);
    }
  }
}

const liveShapes = (server: Pick<ComponentServer<unknown>, "store">, canvasId: string) =>
  new Map(server.store.all(canvasId).flatMap((s) => (s.deletedAt === null ? [[s.id, s] as const] : [])));

/** Adds linked copies of components, or of other copies with what those have of their own: all or none. */
async function addCopies<To>(server: ComponentServer<To>, canvasId: string, wanted: unknown, author: string, to: To): Promise<void> {
  const { made, first } = makeCopies(server, canvasId, cleanCopies(wanted), author);
  await server.add(canvasId, author, made, to, "component.copied", first);
}

/** A linked copy to make: where, and words and colours of its own, by the component's item each is for. */
export interface NewCopy {
  shapeId: string;
  x: number;
  y: number;
  own?: { of: string; fields: Record<string, unknown> }[];
}

/** New linked copies' shapes, each frame before its items, not on the canvas yet. `first`: the first one's component. */
export function makeCopies(
  server: Pick<ComponentServer<unknown>, "shapes" | "store">,
  canvasId: string,
  places: readonly NewCopy[],
  author: string,
): { made: StoredShape[]; frames: StoredShape[]; first: StoredShape } {
  const live = liveShapes(server, canvasId);
  const boxes = shapeBoxes([...live.values()]);
  const added = new Map<string, number>();
  const made: StoredShape[] = [];
  const frames: StoredShape[] = [];
  let first: StoredShape | undefined;
  for (const { shapeId, x, y, own: wantedOwn = [] } of places) {
    const like = server.shapes.require(canvasId, shapeId);
    const component = like.copyOf === null ? like : server.store.find(canvasId, like.copyOf);
    if (!isComponent(component))
      throw new UserError(like.copyOf === null ? "Make that frame a component first." : "That linked copy's component has been deleted.");
    const count = (added.get(component.id) ?? 0) + 1;
    added.set(component.id, count);
    const here = [...live.values()].filter((s) => s.copyOf === component.id).length;
    if (here + count > LIMITS.componentCopiesMax) throw new UserError(`A component can have at most ${LIMITS.componentCopiesMax} linked copies.`);
    first ??= component;
    const id = randomUUID();
    const frame = newPart(component, id, { x, y, ownSizes: null, copyOf: component.id, parts: { [component.id]: { id, own: [] } } }, author);
    const inside = insideOf(component, boxes, live).shapes;
    const byId = new Map<string, StoredShape>([component, ...inside].map((s) => [s.id, s]));
    const { changes, parts } = followed(component, inside, frame, {
      find: (partId) => (partId === id ? { shape: frame, deleted: false } : undefined),
      newId: randomUUID,
      top: frame.z + 1,
      room: Infinity,
    });
    frame.parts = parts ?? frame.parts;
    made.push(frame);
    frames.push(frame);
    for (const c of changes) {
      if (c.id === id) Object.assign(frame, c.fields);
      else made.push(newPart(byId.get(c.of)!, c.id, c.fields, author));
    }
    // Like another copy: the same words and colours of its own.
    for (const [of, part] of Object.entries(frame.parts!)) {
      const theirs = like.copyOf === null ? undefined : like.parts?.[of];
      const from = theirs && live.get(theirs.id);
      if (!from || theirs.own.length === 0) continue;
      part.own = [...theirs.own];
      Object.assign(
        made.find((s) => s.id === part.id)!,
        Object.fromEntries(OWN_FIELDS.flatMap((key) => (part.own.includes(key) ? [[key, from[key]]] : []))),
      );
    }
    for (const { of, fields } of wantedOwn) {
      const part = frame.parts![of];
      const shape = part && made.find((s) => s.id === part.id);
      if (!shape) throw new UserError(`There's no item ${of} in that component. Give the ids of the component's own items, or of its frame.`);
      const before = { ...shape };
      Object.assign(shape, cleanOwn(fields, shape.type));
      part.own = ownAfter(part.own, before, shape, byId.get(of));
    }
  }
  return { made, frames, first: first! };
}
