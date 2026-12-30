import type { NamedColour, Shape } from "./protocol.js";

/**
 * Named colours: a canvas has a list of them (`colours`), and a shape's fill, outline and text colour can each come from
 * one. The shape keeps the real colour too, so all that draws or reads shapes needs to know nothing of names: after every
 * change the server gives it the colour its name has now (followColours() in index.ts). A name that has been deleted
 * stays on the shape and counts for nothing, so its colour is an ordinary one, and Undo brings the name back to all that
 * had it. Pure. See DECISIONS.md (176).
 */

/** Each of a shape's colours, and the field with the name it comes from: a named colour's id, or null. */
export const NAME_FIELD = { fill: "fillName", stroke: "strokeName", textColor: "textColorName" } as const;
export type ColourField = keyof typeof NAME_FIELD;
export type NameField = (typeof NAME_FIELD)[ColourField];
export const COLOUR_FIELDS = Object.keys(NAME_FIELD) as ColourField[];
export const NAME_FIELDS = Object.values(NAME_FIELD);

type Colours = Partial<Pick<Shape, ColourField | NameField>>;

const isColourField = (key: string): key is ColourField => Object.hasOwn(NAME_FIELD, key);
/** The colour a name field goes with; any other field is itself. */
export const withoutName = (key: string): string => COLOUR_FIELDS.find((field) => NAME_FIELD[field] === key) ?? key;

/** Whether two items have the same value for a field: a colour that comes from a name is the same as one from that name, whatever it looks like now. */
export function sameField(key: string, a: object, b: object): boolean {
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  if (isColourField(key)) {
    const [from, to] = [x[NAME_FIELD[key]] ?? null, y[NAME_FIELD[key]] ?? null];
    if (from !== to || from !== null) return from === to;
  }
  return x[key] === y[key] || JSON.stringify(x[key]) === JSON.stringify(y[key]);
}

/** A change's fields, where a new colour given without a name takes the shape off the one it had. One it has already changes nothing. */
export function offNames<F extends Colours>(shape: Colours, fields: F): F {
  const off = COLOUR_FIELDS.filter((key) => fields[key] !== undefined && fields[key] !== shape[key] && fields[NAME_FIELD[key]] === undefined);
  return off.length === 0 ? fields : { ...fields, ...Object.fromEntries(off.map((key) => [NAME_FIELD[key], null])) };
}

/** The named colour a shape's colour comes from, if that's still there. */
export function nameOf(shape: Colours, key: ColourField, colours: readonly NamedColour[]): NamedColour | undefined {
  const id = shape[NAME_FIELD[key]];
  return id ? colours.find((c) => c.id === id) : undefined;
}

/** The colours a shape should have by its names and doesn't yet; null when it's as it should be. */
export function recoloured(shape: Colours, colours: readonly NamedColour[]): Partial<Pick<Shape, ColourField>> | null {
  const wrong = COLOUR_FIELDS.flatMap((key) => {
    const colour = nameOf(shape, key, colours);
    return colour && colour.value !== shape[key] ? [[key, colour.value] as const] : [];
  });
  return wrong.length > 0 ? Object.fromEntries(wrong) : null;
}

/** The colours a shape has now, where it takes them from the same names as `was` did: they've changed with those, not by anyone's hand. */
export const withTheirNames = (was: Colours, now: Colours): Colours =>
  Object.fromEntries(COLOUR_FIELDS.filter((key) => was[NAME_FIELD[key]] && was[NAME_FIELD[key]] === now[NAME_FIELD[key]]).map((key) => [key, now[key]]));

/** Which of a shape's colours look like this and come from no name: those a new name for it can take. */
export const unnamed = (shape: Colours, value: string, colours: readonly NamedColour[]): ColourField[] =>
  COLOUR_FIELDS.filter((key) => shape[key] === value && !nameOf(shape, key, colours));

/** How many shapes use each named colour, by its id. */
export function usesOf(shapes: Iterable<Colours>, colours: readonly NamedColour[]): Map<string, number> {
  const uses = new Map(colours.map((c) => [c.id, 0]));
  for (const shape of shapes) {
    const ids = new Set(NAME_FIELDS.flatMap((field) => shape[field] ?? []));
    for (const id of ids) if (uses.has(id)) uses.set(id, uses.get(id)! + 1);
  }
  return uses;
}

export const sameName = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** As they're shown: by name. */
export const byName = (colours: readonly NamedColour[]): NamedColour[] =>
  [...colours].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1));

/** Shapes' fields pasted on another canvas: a name goes on as the one there with the same name and colour, or not at all. */
export function namesThere<F extends Colours>(fields: F, from: readonly NamedColour[], there: readonly NamedColour[]): F {
  const names = COLOUR_FIELDS.flatMap((key) => {
    const field = NAME_FIELD[key];
    if (!fields[field]) return [];
    const was = nameOf(fields, key, from);
    const same = was && there.find((c) => sameName(c.name, was.name) && c.value === fields[key]);
    return [[field, same?.id ?? null] as const];
  });
  return names.length === 0 ? fields : { ...fields, ...Object.fromEntries(names) };
}
