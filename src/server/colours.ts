import { type Canvas, LIMITS, type NamedColour, SHAPE_COLOR } from "../shared/protocol.js";
import { sameName } from "../shared/colours.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/** Rules for a canvas's named colours (shared/colours.ts): colour.put and colour.delete, and those in a canvas file. */

const COLOUR_ID = /^[\w-]{1,64}$/;
export const isColourId = (value: unknown): value is string => typeof value === "string" && COLOUR_ID.test(value);

/** A named colour from a message or a file, checked on its own. */
export function cleanNamedColour(value: unknown): NamedColour {
  const { id, name, value: colour } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (!isColourId(id)) throw new UserError("A named colour needs an id: letters, digits, - and _.");
  const words = typeof name === "string" ? name.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim() : "";
  if (!words) throw new UserError("Give the colour a name.");
  if (words.length > LIMITS.colourNameMax) throw new UserError(`A colour's name can be at most ${LIMITS.colourNameMax} characters.`);
  if (typeof colour !== "string" || !SHAPE_COLOR.test(colour.toLowerCase())) throw new UserError("A named colour is a colour like #3b82f6.");
  return { id, name: words, value: colour.toLowerCase() };
}

/** Refuses a colour that a canvas with `others` can't have. */
export function refuseColour(colour: NamedColour, others: readonly NamedColour[]): void {
  if (others.length >= LIMITS.coloursMax) throw new UserError(`A canvas can have at most ${LIMITS.coloursMax} named colours.`);
  const same = others.find((c) => sameName(c.name, colour.name));
  if (same) throw new UserError(`There's a colour called ${same.name} already.`);
}

/** What colour.put did, for the history. */
export type ColourChange = "colour.added" | "colour.changed" | "colour.renamed";

/** Adds a colour to a canvas, or changes the one with its id. Null when it was like that already. */
export function putColour(canvas: Canvas, colour: NamedColour): { change: ColourChange; from: NamedColour | null } | null {
  const from = canvas.colours.find((c) => c.id === colour.id) ?? null;
  if (from && from.name === colour.name && from.value === colour.value) return null;
  refuseColour(
    colour,
    canvas.colours.filter((c) => c !== from),
  );
  canvas.colours = from ? canvas.colours.map((c) => (c === from ? colour : c)) : [...canvas.colours, colour];
  return { change: !from ? "colour.added" : from.value !== colour.value ? "colour.changed" : "colour.renamed", from };
}
