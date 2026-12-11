import { describe, expect, it } from "vitest";
import type { Thread, ThreadEvent } from "../shared/protocol.js";
import { type Known, type Pending, knownFrom, pendingChanges, syncKnown, waitingLabel } from "./newArrivals.js";

/** A thread started by `author`; `resolvedBy` resolves it; `events` is its history. */
function thread(id: string, author: string, opts: { resolvedBy?: string; events?: ThreadEvent[] } = {}): Thread {
  return {
    id,
    createdAt: "",
    updatedAt: "",
    anchor: { objectId: null, x: 0, y: 0, zoom: 1 },
    resolved: !!opts.resolvedBy,
    resolvedBy: opts.resolvedBy ?? null,
    resolvedAt: opts.resolvedBy ? "t" : null,
    comments: [{ id: `${id}-c`, parentId: null, author, body: "Hi", createdAt: "", editedAt: null, likes: [], deleted: false }],
    events: opts.events ?? [],
  };
}
const reopenedBy = (by: string): ThreadEvent[] => [
  { type: "resolved", by: "Ann", at: "1" },
  { type: "reopened", by, at: "2" },
];
const known = (entries: [string, boolean][]): Known => new Map(entries);
const joins = (change: Pending["change"]): Pending => ({ change, leaving: false });
const leaves = (change: Pending["change"]): Pending => ({ change, leaving: true });

describe("pendingChanges: new threads", () => {
  it("holds other people's threads the list doesn't know", () => {
    const threads = [thread("new", "Bob"), thread("old", "Bob")];
    expect(pendingChanges(threads, known([["old", false]]), "Ann", "open")).toEqual(new Map([["new", joins("new")]]));
  });

  it("never holds my own", () => {
    expect(pendingChanges([thread("mine", "Ann")], known([]), "Ann", "open")).toEqual(new Map());
  });

  it("holds nothing before the first threads have arrived", () => {
    expect(pendingChanges([thread("a", "Bob")], null, "Ann", "open")).toEqual(new Map());
  });

  it("doesn't hold a new thread the filter doesn't show", () => {
    expect(pendingChanges([thread("new", "Bob")], known([]), "Ann", "resolved")).toEqual(new Map());
  });
});

describe("pendingChanges: status changes", () => {
  it("holds a thread someone else reopened, under Open", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Cat") });
    expect(pendingChanges([t], known([["t", true]]), "Ann", "open")).toEqual(new Map([["t", joins("reopened")]]));
  });

  it("doesn't hold a thread I reopened", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Ann") });
    expect(pendingChanges([t], known([["t", true]]), "Ann", "open")).toEqual(new Map());
  });

  it("holds a thread someone else resolved, under Resolved", () => {
    const t = thread("t", "Bob", { resolvedBy: "Cat" });
    expect(pendingChanges([t], known([["t", false]]), "Ann", "resolved")).toEqual(new Map([["t", joins("resolved")]]));
  });

  it("doesn't hold a thread I resolved", () => {
    const t = thread("t", "Bob", { resolvedBy: "Ann" });
    expect(pendingChanges([t], known([["t", false]]), "Ann", "resolved")).toEqual(new Map());
  });

  it("doesn't hold a status change under All, where the thread stays in the list", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Cat") });
    expect(pendingChanges([t], known([["t", true]]), "Ann", "all")).toEqual(new Map());
  });

  it("keeps a thread someone else resolved in place, under Open", () => {
    const t = thread("t", "Bob", { resolvedBy: "Cat" });
    expect(pendingChanges([t], known([["t", false]]), "Ann", "open")).toEqual(new Map([["t", leaves("resolved")]]));
  });

  it("keeps a thread someone else reopened in place, under Resolved", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Cat") });
    expect(pendingChanges([t], known([["t", true]]), "Ann", "resolved")).toEqual(new Map([["t", leaves("reopened")]]));
  });

  it("lets a thread I resolved leave straight away", () => {
    const t = thread("t", "Bob", { resolvedBy: "Ann" });
    expect(pendingChanges([t], known([["t", false]]), "Ann", "open")).toEqual(new Map());
  });
});

describe("syncKnown", () => {
  it("records the status of threads that aren't held, and keeps the old one for held threads", () => {
    const shown = thread("shown", "Bob", { resolvedBy: "Ann" });
    const held = thread("held", "Bob", { events: reopenedBy("Cat") });
    const fresh = thread("fresh", "Ann");
    const next = syncKnown(known([["shown", false], ["held", true]]), [shown, held, fresh], new Map([["held", joins("reopened")]]));
    expect(next).toEqual(known([["shown", true], ["held", true], ["fresh", false]]));
  });

  it("returns the same map when nothing changed, so the list doesn't render again", () => {
    const before = knownFrom([thread("a", "Bob")]);
    expect(syncKnown(before, [thread("a", "Bob")], new Map())).toBe(before);
  });
});

describe("waitingLabel", () => {
  it.each([
    [["new"], "1 new comment"],
    [["new", "new"], "2 new comments"],
    [["reopened"], "1 reopened thread"],
    [["resolved", "resolved"], "2 resolved threads"],
    [["new", "reopened", "reopened"], "1 new comment · 2 reopened"],
  ] as const)("%j → %s", (arrivals, label) => {
    expect(waitingLabel([...arrivals])).toBe(label);
  });
});
