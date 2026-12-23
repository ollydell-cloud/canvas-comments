import { LIMITS } from "../shared/protocol.js";

/**
 * What a person has selected on the canvas, as one value, so two kinds can't be selected at once by mistake: one
 * item, or several, or nothing. The rules for changing it, pure; useSelection.ts keeps it for the canvas page.
 */

/** The kinds of item there are to select. */
export type SelectKind = "note" | "diagram" | "widget" | "model" | "checklist" | "video" | "image" | "shape" | "stroke";

export interface Selection {
  /** The one selected item. */
  one: { kind: SelectKind; id: string } | null;
  /** Several selected at once: their ids, whatever their kinds. */
  several: readonly string[];
  /** The shape or text box being written in. */
  writing: string | null;
  /** The selected 3D model's editor is open. */
  modelEditor: boolean;
}

export const NOTHING: Selection = { one: null, several: [], writing: null, modelEditor: false };

/** Selects one item, in place of whatever was selected. With no id, lets go of the selected one if it's of this kind. */
export function withOne(was: Selection, kind: SelectKind, id: string | null): Selection {
  if (id === null) return was.one?.kind === kind ? { ...NOTHING, several: was.several } : was;
  if (was.one?.id === id) return was;
  return { ...NOTHING, one: { kind, id } };
}

/** Selects several items at once. Kept as they are given: ones that aren't on the canvas (yet) are left out when it's shown. */
export const withSeveral = (ids: readonly string[]): Selection => ({ ...NOTHING, several: ids });

/** Selects these items: two or more together, one on its own, none for nothing. Only ones with a kind that aren't locked, which would hold the others back. */
export function withThese(was: Selection, ids: readonly string[], kinds: ReadonlyMap<string, SelectKind>, locked: ReadonlySet<string>): Selection {
  const found = ids.filter((id) => kinds.has(id) && !locked.has(id)).slice(0, LIMITS.batchMax);
  if (found.length >= 2) return withSeveral(found);
  return found.length === 1 ? withOne(was, kinds.get(found[0]!)!, found[0]!) : NOTHING;
}

/** The ids with one more, or without it if it was there. */
export const toggled = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
