import { FILL_PARTS } from "./fade.js";
import type { NamedColour, Shape } from "./protocol.js";

/**
 * Named colours: a canvas has a list of them (`colours`), and a shape's fill, outline, text colour and what its fill fades to can each come from
 * one. The shape keeps the real colour too, so all that draws or reads shapes needs to know nothing of names: after every
 * change the server gives it the colour its name has now (followColours() in index.ts): the canvas's value, or that of the
 * nearest frame round it with a value of its own (`ownColours`). A name that has been deleted
 * stays on the shape and counts for nothing, so its colour is an ordinary one, and Undo brings the name back to all that
 * had it. Pure. See DECISIONS.md (176, 177).
 */

/** Each of a shape's colours, and the field with the name it comes from: a named colour's id, or null. */
export const NAME_FIELD = { fill: "fillName", stroke: "strokeName", textColor: "textColorName", fade: "fadeName" } as const;
export type ColourField = keyof typeof NAME_FIELD;
export type NameField = (typeof NAME_FIELD)[ColourField];
export const COLOUR_FIELDS = Object.keys(NAME_FIELD) as ColourField[];
export const NAME_FIELDS = Object.values(NAME_FIELD);

type Colours = Partial<Pick<Shape, ColourField | NameField>>;

const isColourField = (key: string): key is ColourField => Object.hasOwn(NAME_FIELD, key);
const isFillPart = (key: string): boolean => (FILL_PARTS as readonly string[]).includes(key);
/** What a linked copy can have of its own that a field goes with: a name's colour, or the fill for all that's part of it; any other is itself. */
export const withoutName = (key: string): string => (isFillPart(key) ? "fill" : (COLOUR_FIELDS.find((field) => NAME_FIELD[field] === key) ?? key));

type Fill = Partial<Pick<Shape, (typeof FILL_PARTS)[number]>>;
/** Whether two items have the same value for something a linked copy can have of its own: a fill is how solid it is and its fade too. */
export const sameOwn = (key: string, a: Fill & object, b: Fill & object): boolean =>
  sameField(key, a, b) &&
  (key !== "fill" || FILL_PARTS.every((part) => part === "fadeName" || a[part] === undefined || b[part] === undefined || sameField(part, a, b)));

/** A shape's change with a fill to be seen: one chosen for a frame that's all see-through makes it solid. */
export const shownFill = <F extends { fill?: string | null; fillOpacity?: number }>(shape: Pick<Shape, "fillOpacity">, fields: F): F =>
  shape.fillOpacity === 0 && fields.fill && fields.fillOpacity === undefined ? { ...fields, fillOpacity: 1 } : fields;

/** A colour as it's drawn, `#rrggbb` or `#rrggbbaa`: `opacity` is how solid it is, to 1. */
export const seeThrough = (colour: string, opacity: number): string =>
  opacity >= 1
    ? colour
    : colour +
      Math.round(opacity * 255)
        .toString(16)
        .padStart(2, "0");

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

/** A frame's own values for named colours, by their ids. */
export type OwnColours = Readonly<Record<string, string>>;
/** A change to them: null takes one away. Null for the whole takes them all away. */
export type OwnColoursPatch = Readonly<Record<string, string | null>> | null;

/** A frame's own values after a change, always in the same order; null for none. */
export function patched(now: OwnColours | null, patch: OwnColoursPatch): Record<string, string> | null {
  const all = Object.entries({ ...(patch && now), ...patch }).flatMap(([id, value]) => (value === null ? [] : [[id, value] as const]));
  return all.length === 0 ? null : Object.fromEntries(all.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The change that makes one frame's own values another's. */
export const patchTo = (now: OwnColours | null, wanted: OwnColours | null): Record<string, string | null> => ({
  ...Object.fromEntries(Object.keys(now ?? {}).map((id) => [id, null])),
  ...wanted,
});

type Framing = { id: string; ownColours: OwnColours | null };

/**
 * The canvas's named colours with the values they have for an item, by its id: those of the nearest frame round it (or itself)
 * that has its own, or else the canvas's. `owner`: each item's frame (framesOf()).
 */
export function coloursAt(colours: readonly NamedColour[], shapes: Iterable<Framing>, owner: ReadonlyMap<string, string>) {
  const own = new Map([...shapes].flatMap((s) => (s.ownColours ? [[s.id, s.ownColours] as const] : [])));
  const known = new Map<string, readonly NamedColour[]>();
  const at = (id: string | undefined): readonly NamedColour[] => {
    if (id === undefined || own.size === 0) return colours;
    const had = known.get(id);
    if (had) return had;
    const round = at(owner.get(id));
    const values = own.get(id);
    const here = values ? round.map((c) => (Object.hasOwn(values, c.id) ? { ...c, value: values[c.id]! } : c)) : round;
    known.set(id, here);
    return here;
  };
  return at;
}

/** The frame that says what a named colour is for an item: the nearest with a value of its own. Null when it's the canvas. */
export function settingFrame(id: string, colourId: string, shapes: Iterable<Framing>, owner: ReadonlyMap<string, string>): string | null {
  const own = new Set([...shapes].flatMap((s) => (s.ownColours && Object.hasOwn(s.ownColours, colourId) ? [s.id] : [])));
  for (let at: string | undefined = id; at !== undefined; at = owner.get(at)) if (own.has(at)) return at;
  return null;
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

/** A shape's colours for reading: the name where one comes from a named colour, or else the colour. */
export const readable = (shape: Colours, colours: readonly NamedColour[]): Partial<Pick<Shape, ColourField>> =>
  Object.fromEntries(COLOUR_FIELDS.flatMap((key) => (shape[key] === undefined ? [] : [[key, nameOf(shape, key, colours)?.name ?? shape[key]] as const])));

export const sameName = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** As they're shown: by name. */
export const byName = (colours: readonly NamedColour[]): NamedColour[] =>
  [...colours].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1));

/**
 * Shapes' fields for pasting them on another canvas: a name goes on as the one there with the same name and value, or not at
 * all. A colour that isn't its name's value there keeps its name only if it's the value of a frame pasted with it.
 */
export function namesThere<F extends Colours & { ownColours?: OwnColoursPatch }>(
  all: readonly F[],
  from: readonly NamedColour[],
  there: readonly NamedColour[],
): F[] {
  const same = new Map(from.flatMap((c) => there.flatMap((t) => (sameName(t.name, c.name) && t.value === c.value ? [[c.id, t] as const] : []))));
  const inFrames = new Set(all.flatMap(({ ownColours }) => Object.entries(ownColours ?? {}).map((entry) => entry.join())));
  return all.map((fields) => {
    const names = COLOUR_FIELDS.flatMap((key) => {
      const id = fields[NAME_FIELD[key]];
      if (!id) return [];
      const to = same.get(id);
      const looksRight = to?.value === fields[key] || inFrames.has(`${id},${fields[key]}`);
      return [[NAME_FIELD[key], (looksRight && to?.id) || null] as const];
    });
    const own = Object.entries(fields.ownColours ?? {}).flatMap(([id, value]) => (same.has(id) ? [[same.get(id)!.id, value] as const] : []));
    if (names.length === 0 && !fields.ownColours) return fields;
    return { ...fields, ...Object.fromEntries(names), ...(fields.ownColours && { ownColours: Object.fromEntries(own) }) };
  });
}
