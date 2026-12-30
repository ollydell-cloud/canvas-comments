import { type Canvas, LIMITS, type NamedColour, type Shape, SHAPE_COLOR } from "../shared/protocol.js";
import { byName, COLOUR_FIELDS, type ColourField, NAME_FIELD, type NameField, sameName, usesOf } from "../shared/colours.js";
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

/**
 * A canvas's named colours with those that came with items, as a web page's do. One that can't be there, as its name is another's
 * by now or the canvas is full, is left out: what has it keeps the plain colour. Null when there's nothing to add.
 */
export function withBrought(now: readonly NamedColour[], brought: readonly NamedColour[]): NamedColour[] | null {
  const colours = [...now];
  for (const colour of brought) {
    const fits = colours.length < LIMITS.coloursMax && !colours.some((c) => c.id === colour.id || sameName(c.name, colour.name));
    if (fits) colours.push(colour);
  }
  return colours.length > now.length ? colours : null;
}

/** A canvas's named colours without those of `ids` that no shape or frame uses any more. Null when they all stay. */
export function withoutUnused(now: readonly NamedColour[], ids: readonly unknown[], shapes: readonly Shape[]): NamedColour[] | null {
  const uses = usesOf(shapes, now);
  const inFrames = new Set(shapes.flatMap((s) => Object.keys(s.ownColours ?? {})));
  const colours = now.filter((c) => !ids.includes(c.id) || uses.get(c.id)! > 0 || inFrames.has(c.id));
  return colours.length < now.length ? colours : null;
}

/** The named colours that come with several items (items.create, items.restore). */
export function cleanBrought(value: unknown): NamedColour[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIMITS.coloursMax) throw new UserError(`At most ${LIMITS.coloursMax} named colours can come with items.`);
  return value.map(cleanNamedColour);
}

/** The named colour an assistant means by its name, whatever the capitals. */
export function colourNamed(name: string, colours: readonly NamedColour[]): NamedColour {
  const found = colours.find((c) => sameName(c.name, name.trim()));
  if (found) return found;
  const names = byName(colours).map((c) => c.name);
  throw new UserError(
    `There's no colour called ${name} on this canvas${names.length > 0 ? `, only ${names.join(", ")}` : ""}. Give a colour like #3b82f6, or add the name with set_colours first.`,
  );
}

/** An assistant's fields, where a colour given by its name is that colour, from that name. */
export function withNamed<F extends { [K in ColourField]?: string | null } & { [K in NameField]?: string | null }>(
  fields: F,
  colours: readonly NamedColour[],
): F {
  const named = COLOUR_FIELDS.flatMap((key) => {
    const given = fields[key];
    if (typeof given !== "string" || given.startsWith("#")) return [];
    const { id, value } = colourNamed(given, colours);
    return [[key, value] as const, [NAME_FIELD[key], id] as const];
  });
  return named.length === 0 ? fields : { ...fields, ...Object.fromEntries(named) };
}

/** What an assistant asks of a canvas's named colours (set_colours): one of them added, changed, renamed or deleted. */
export interface ColourEdit {
  name: string;
  /** Needed for a new one. */
  color?: string;
  newName?: string;
  remove?: boolean;
  /** The colours that become this one, wherever a shape has one and it comes from no name. Left out: for a new one, its own. */
  replace?: string[];
  /** Only in this frame. */
  in?: string;
}

/** A colour that takes the place of others: which, and in what frame. */
export interface Taking {
  colour: NamedColour;
  replace: readonly string[];
  in?: string;
}

/** A canvas's named colours after an assistant's edits, in the order given: all of them, or an error that says which is wrong. */
export function editedColours(now: readonly NamedColour[], edits: readonly ColourEdit[], newId: () => string): { colours: NamedColour[]; taking: Taking[] } {
  let colours = [...now];
  const taking: Taking[] = [];
  for (const { name, color, newName, remove, replace, in: frame } of edits) {
    const was = colours.find((c) => sameName(c.name, name.trim()));
    if (remove) {
      const gone = colourNamed(name, colours);
      colours = colours.filter((c) => c !== gone);
      continue;
    }
    if (!was && color === undefined) throw new UserError(`There's no colour called ${name} yet: give its color too, like #3b82f6.`);
    const colour = cleanNamedColour({ id: was?.id ?? newId(), name: newName ?? was?.name ?? name, value: color ?? was?.value });
    const others = colours.filter((c) => c !== was);
    refuseColour(colour, others);
    colours = was ? colours.map((c) => (c === was ? colour : c)) : [...colours, colour];
    const these = (replace ?? (was ? [] : [colour.value])).map((c) => c.toLowerCase());
    if (these.length > 0) taking.push({ colour, replace: these, in: frame });
  }
  // As they are in the end: one may be there twice.
  return { colours, taking: taking.flatMap((t) => colours.filter((c) => c.id === t.colour.id).map((colour) => ({ ...t, colour }))) };
}
