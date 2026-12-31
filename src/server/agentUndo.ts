/**
 * Undoing one assistant's change to an item that others may have changed since: only what it changed
 * goes back, and only where nobody has changed that again. Pure, over an item's fields as the item
 * tools name them (fieldsOf() in index.ts). See DECISIONS.md (143) and docs-site/docs/technical/mcp.md, Undo.
 */

import { NAME_FIELD, sameField } from "../shared/colours.js";

type Fields = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Fields that only make sense together: one changed since means both stay. */
const TOGETHER = [
  ["x", "y"],
  ["w", "h"],
  ["points", "curves", "starts"],
];
/** A shape's colours, each with the name it comes from (shared/colours.ts). */
const COLOURS = Object.entries(NAME_FIELD).map(([colour, name]) => [colour, name]);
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
    if (keys.every((k) => sameField(k, from, was))) return; // not part of the change
    if (!keys.every((k) => sameField(k, now, was))) {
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
    if (key === "ownColours") {
      // Each of a frame's own values by itself, as a change to them: null takes one away.
      const [from, was, now] = [b[key], a[key], c[key]].map((own) => (own ?? {}) as Fields) as [Fields, Fields, Fields];
      const inner: Fields = {};
      for (const k of new Set([...Object.keys(from), ...Object.keys(was)]))
        putBack([k], { [k]: from[k] ?? null }, { [k]: was[k] ?? null }, { [k]: now[k] ?? null }, inner);
      delete target[key];
      if (Object.keys(inner).length > 0) target[key] = inner;
      continue;
    }
    if (!NESTED.includes(key)) {
      putBack([key], b, a, c, target);
      continue;
    }
    const inner = { ...(c[key] as Fields) };
    const alone = Object.keys(a[key] as Fields).filter((k) => !COLOURS.some((pair) => pair.includes(k)));
    for (const keys of [...alone.map((k) => [k]), ...COLOURS]) putBack(keys, b[key] as Fields, a[key] as Fields, c[key] as Fields, inner);
    target[key] = inner;
  }
  return { fields: undone ? (target as F) : null, kept };
}

/** Whether an item is as a change left it, whoever saved it last: undoing a later change puts it back to this. */
export function unchangedSince(after: object, current: object): boolean {
  const content = (item: object) => ({ ...item, updatedAt: null, updatedBy: null });
  return same(content(after), content(current));
}

interface Step<I> {
  before: { item: I } | null;
  after: { item: I };
}

/**
 * Several changes as one per item, oldest first: an item added and then edited was just added, looking as it
 * does now. Only changes that follow on from each other are joined: if someone else changed the item in
 * between, theirs would look like part of it. What was added and deleted again isn't there at all.
 */
export function netSteps<I extends { id: string; deletedAt: string | null }, S extends Step<I>>(steps: readonly S[]): S[] {
  const net: S[] = [];
  const latest = new Map<string, number>();
  for (const step of steps) {
    const { id } = step.after.item;
    const at = latest.get(id);
    const last = at === undefined ? undefined : net[at]!;
    if (last && step.before && unchangedSince(last.after.item, step.before.item)) net[at!] = { ...step, before: last.before };
    else latest.set(id, net.push(step) - 1);
  }
  return net.filter((s) => (s.before !== null && s.before.item.deletedAt === null) || s.after.item.deletedAt === null);
}
