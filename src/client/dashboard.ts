import type { CanvasSummary } from "../shared/protocol.js";

export const SORTS = {
  active: "Last active",
  name: "Name",
  created: "Date created",
} as const;
export type Sort = keyof typeof SORTS;

export const OWNERS = {
  anyone: "Owned by anyone",
  me: "Owned by me",
} as const;
export type Owner = keyof typeof OWNERS;

/** The canvases to show, in the chosen order: most recent first, or by name. */
export function arrange(canvases: readonly CanvasSummary[], me: string, owner: Owner, sort: Sort): string[] {
  const shown = owner === "me" ? canvases.filter((c) => c.createdBy === me) : [...canvases];
  const by: Record<Sort, (a: CanvasSummary, b: CanvasSummary) => number> = {
    active: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
  };
  return shown.sort((a, b) => by[sort](a, b) || a.id.localeCompare(b.id)).map((c) => c.id);
}

/**
 * Keeps the order on screen while the list changes underneath it, so nothing moves under the
 * pointer: canvases already shown keep their places (minus any that went), and new ones go at
 * the end. The order is re-sorted only when the person changes the sort or filter, or reloads.
 */
export function keepOrder(shown: readonly string[], arranged: readonly string[]): string[] {
  const now = new Set(arranged);
  const kept = shown.filter((id) => now.has(id));
  const had = new Set(kept);
  return [...kept, ...arranged.filter((id) => !had.has(id))];
}

/** Same ids in the same order. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
