import { NAME_FIELD, unnamed } from "../shared/colours.js";
import { type Canvas, type ClientMessage, type HistoryType, type ServerMessage } from "../shared/protocol.js";
import { cleanNamedColour, putColour } from "./colours.js";
import type { StoredShape } from "./shapes.js";
import { UserError } from "./threads.js";

/**
 * What the server does with people's messages about a canvas's named colours. What uses one follows after any change, not
 * only these (followColours() in index.ts). What it needs from the rest of the server is given to it. See DECISIONS.md (156, 176).
 */

export type ColourMessage = Extract<ClientMessage, { type: `colour.${string}` }>;
export const isColourMessage = (msg: ClientMessage): msg is ColourMessage => msg.type.startsWith("colour.");

export interface ColourServer<To> {
  requireCanvas(to: To): Canvas;
  saveCanvas(canvas: Canvas): Promise<void>;
  /** The canvas's shapes that aren't deleted. */
  shapesOn(canvasId: string): StoredShape[];
  /** Saves shapes that take a name for a colour they have, and tells everyone: they look the same, so it's no change of theirs. */
  sendNames(canvasId: string, shapes: readonly StoredShape[], author: string): Promise<void>;
  /** To everyone on the canvas; the one who asked gets their answer with it. */
  publish(canvasId: string, change: Extract<ServerMessage, { type: "canvas.upsert" }>, to: To): void;
  /** Records a change to a colour, unless the history's last line already says so. */
  record(canvasId: string, type: HistoryType, by: string, name: string): Promise<void>;
}

/** Does one message, or throws a UserError that says why not. One that changes nothing is answered with "ok" by the caller. */
export async function handleColourMessage<To>(server: ColourServer<To>, msg: ColourMessage, author: string, to: To): Promise<void> {
  const canvas = server.requireCanvas(to);
  switch (msg.type) {
    case "colour.put": {
      const colour = cleanNamedColour(msg.colour);
      const isNew = !canvas.colours.some((c) => c.id === colour.id);
      const takers = isNew ? takersOf(server.shapesOn(canvas.id), msg.use, colour.value, canvas) : [];
      const put = putColour(canvas, colour);
      if (!put) return;
      for (const { shape, fields } of takers) for (const key of fields) shape[NAME_FIELD[key]] = colour.id;
      await server.saveCanvas(canvas);
      server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
      if (takers.length > 0) {
        await server.sendNames(
          canvas.id,
          takers.map((t) => t.shape),
          author,
        );
      }
      return server.record(canvas.id, put.change, author, colour.name);
    }
    case "colour.delete": {
      const colour = canvas.colours.find((c) => c.id === msg.colourId);
      if (!colour) return; // someone else got there first
      canvas.colours = canvas.colours.filter((c) => c !== colour);
      await server.saveCanvas(canvas);
      server.publish(canvas.id, { type: "canvas.upsert", canvas }, to);
      return server.record(canvas.id, "colour.deleted", author, colour.name);
    }
    default:
      msg satisfies never;
  }
}

/** The shapes, and which of their colours, that take a new name at once. */
function takersOf(
  shapes: readonly StoredShape[],
  use: Extract<ColourMessage, { type: "colour.put" }>["use"],
  value: string,
  { colours }: Canvas,
): { shape: StoredShape; fields: ReturnType<typeof unnamed> }[] {
  if (use === undefined) return [];
  if (use === "everywhere") return shapes.map((shape) => ({ shape, fields: unnamed(shape, value, colours) })).filter((t) => t.fields.length > 0);
  const { shapeId, field } = (use ?? {}) as Partial<Exclude<typeof use, "everywhere">>;
  if (field === undefined || !Object.hasOwn(NAME_FIELD, field)) throw new UserError("Say which of the shape's colours takes the name.");
  const shape = shapes.find((s) => s.id === shapeId);
  if (!shape) throw new UserError("That shape no longer exists.");
  // Its colour may have changed meanwhile: then it's not this one.
  return shape[field] === value ? [{ shape, fields: [field] }] : [];
}
