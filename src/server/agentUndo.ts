/**
 * Undoing one assistant's change to an item that others may have changed since: only what it changed
 * goes back, and only where nobody has changed that again. Pure, over an item's fields as the item
 * tools name them (fieldsOf() in index.ts). See DECISIONS.md (143) and docs-site/docs/technical/mcp.md, Undo.
 */

type Fields = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Fields that only make sense together: one changed since means both stay. */
const TOGETHER = [
  ["x", "y"],
  ["w", "h"],
];
/** Fields that hold others, each undone on its own: a shape's look, a 3D model's look. */
const NESTED = ["style", "look"];
/** Which 3D model it is. Another one has its own parts and materials, so its look goes back with it. */
const MODEL = ["model", "part", "piece"];

/**
 * What to set to undo the change from `before` to `after` on an item that's now `current`: all its fields, so
 * nothing else shifts, or null if there's nothing left to undo. `kept`: some of the change stays, because it was
 * changed again since.
 */
export function undoFields<F extends object>(before: F, after: F, current: F): { fields: F | null; kept: boolean } {
  const [b, a, c] = [before as Fields, after as Fields, current as Fields];
  const target: Fields = { ...c };
  let undone = false;
  let kept = false;
  const putBack = (keys: readonly string[], from: Fields, was: Fields, now: Fields, into: Fields) => {
    if (keys.every((k) => same(from[k], was[k]))) return; // not part of the change
    if (!keys.every((k) => same(now[k], was[k]))) {
      kept = true;
      return;
    }
    for (const k of keys) into[k] = from[k];
    undone = true;
  };

  const replaced = MODEL.some((k) => !same(b[k], a[k]));
  const groups = [...TOGETHER, ...(replaced ? [[...MODEL, "look"]] : [])];
  const grouped = new Set(groups.flat());
  for (const keys of groups) putBack(keys, b, a, c, target);
  for (const key of Object.keys(a)) {
    if (grouped.has(key)) continue;
    if (!NESTED.includes(key)) {
      putBack([key], b, a, c, target);
      continue;
    }
    const inner = { ...(c[key] as Fields) };
    for (const k of Object.keys(a[key] as Fields)) putBack([k], b[key] as Fields, a[key] as Fields, c[key] as Fields, inner);
    target[key] = inner;
  }
  return { fields: undone ? (target as F) : null, kept };
}

/** Whether an item is as a change left it, whoever saved it last: undoing a later change puts it back to this. */
export function unchangedSince(after: object, current: object): boolean {
  const content = (item: object) => ({ ...item, updatedAt: null, updatedBy: null });
  return same(content(after), content(current));
}
