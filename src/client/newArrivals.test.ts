import { describe, expect, it } from "vitest";
import type { Thread, ThreadEvent } from "../shared/protocol.js";
import { type Known, type Pending, knownFrom, pendingChanges, syncKnown, waitingLabel } from "./newArrivals.js";

/** A thread started by `author`; `resolvedBy` resolves it; `events` is its history. */
function thread(id: string, author: string, opts: { resolvedBy?: string; events?: ThreadEvent[] } = {}): Thread {
  return {
    id,
    canvasId: "demo",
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
/** What the list knew: open or resolved threads by Bob. */
const known = (entries: [string, boolean][]): Known => knownFrom(entries.map(([id, resolved]) => thread(id, "Bob", resolved ? { resolvedBy: "Ann" } : {})));
/** The pending changes as id → "change" or "change, leaving". */
const summary = (pending: Map<string, Pending>) => Object.fromEntries([...pending].map(([id, p]) => [id, p.leaving ? `${p.change}, leaving` : p.change]));

describe("pendingChanges: new threads", () => {
  it("holds other people's threads the list doesn't know", () => {
    const threads = [thread("new", "Bob"), thread("old", "Bob")];
    expect(summary(pendingChanges(threads, known([["old", false]]), "Ann", "open"))).toEqual({ new: "new" });
  });

  it("never holds my own", () => {
    expect(summary(pendingChanges([thread("mine", "Ann")], known([]), "Ann", "open"))).toEqual({});
  });

  it("holds nothing before the first threads have arrived", () => {
    expect(summary(pendingChanges([thread("a", "Bob")], null, "Ann", "open"))).toEqual({});
  });

  it("doesn't hold a new thread the filter doesn't show", () => {
    expect(summary(pendingChanges([thread("new", "Bob")], known([]), "Ann", "resolved"))).toEqual({});
  });
});

describe("pendingChanges: status changes", () => {
  it("holds a thread someone else reopened, under Open", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Cat") });
    expect(summary(pendingChanges([t], known([["t", true]]), "Ann", "open"))).toEqual({ t: "reopened" });
  });

  it("doesn't hold a thread I reopened", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Ann") });
    expect(summary(pendingChanges([t], known([["t", true]]), "Ann", "open"))).toEqual({});
  });

  it("holds a thread someone else resolved, under Resolved", () => {
    const t = thread("t", "Bob", { resolvedBy: "Cat" });
    expect(summary(pendingChanges([t], known([["t", false]]), "Ann", "resolved"))).toEqual({ t: "resolved" });
  });

  it("doesn't hold a thread I resolved", () => {
    const t = thread("t", "Bob", { resolvedBy: "Ann" });
    expect(summary(pendingChanges([t], known([["t", false]]), "Ann", "resolved"))).toEqual({});
  });

  it("doesn't hold a status change under All, where the thread stays in the list", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Cat") });
    expect(summary(pendingChanges([t], known([["t", true]]), "Ann", "all"))).toEqual({});
  });

  it("keeps a thread someone else resolved in place, under Open", () => {
    const t = thread("t", "Bob", { resolvedBy: "Cat" });
    expect(summary(pendingChanges([t], known([["t", false]]), "Ann", "open"))).toEqual({ t: "resolved, leaving" });
  });

  it("keeps a thread someone else reopened in place, under Resolved", () => {
    const t = thread("t", "Bob", { events: reopenedBy("Cat") });
    expect(summary(pendingChanges([t], known([["t", true]]), "Ann", "resolved"))).toEqual({ t: "reopened, leaving" });
  });

  it("lets a thread I resolved leave straight away", () => {
    const t = thread("t", "Bob", { resolvedBy: "Ann" });
    expect(summary(pendingChanges([t], known([["t", false]]), "Ann", "open"))).toEqual({});
  });
});

describe("pendingChanges: deleted threads", () => {
  it("keeps a thread someone else deleted in place, as it was last shown", () => {
    const before = known([
      ["gone", false],
      ["kept", false],
    ]);
    const pending = pendingChanges([thread("kept", "Bob")], before, "Ann", "open", { gone: "Cat" });
    expect(summary(pending)).toEqual({ gone: "deleted, leaving" });
    expect(pending.get("gone")!.thread).toBe(before.get("gone"));
  });

  it("lets a thread I deleted go straight away", () => {
    expect(summary(pendingChanges([], known([["gone", false]]), "Ann", "open", { gone: "Ann" }))).toEqual({});
  });

  it("keeps a deleted thread when it isn't known who deleted it (removed while offline)", () => {
    expect(summary(pendingChanges([], known([["gone", false]]), "Ann", "open"))).toEqual({ gone: "deleted, leaving" });
  });

  it("ignores a deleted thread the filter wasn't showing", () => {
    expect(summary(pendingChanges([], known([["gone", true]]), "Ann", "open", { gone: "Cat" }))).toEqual({});
  });
});

describe("syncKnown", () => {
  it("takes the current version of threads without a pending change, and keeps the old one for pending ones", () => {
    const shown = thread("shown", "Bob", { resolvedBy: "Ann" });
    const held = thread("held", "Bob", { events: reopenedBy("Cat") });
    const fresh = thread("fresh", "Ann");
    const before = known([
      ["shown", false],
      ["held", true],
    ]);
    const pending = new Map<string, Pending>([["held", { change: "reopened", leaving: false, thread: held }]]);
    const next = syncKnown(before, [shown, held, fresh], pending);
    expect(next.get("shown")).toBe(shown);
    expect(next.get("held")).toBe(before.get("held"));
    expect(next.get("fresh")).toBe(fresh);
  });

  it("forgets deleted threads, unless they're pending", () => {
    const before = known([["gone", false]]);
    const gone = before.get("gone")!;
    expect([...syncKnown(before, [], new Map()).keys()]).toEqual([]);
    const pending = new Map<string, Pending>([["gone", { change: "deleted", leaving: true, thread: gone }]]);
    expect([...syncKnown(before, [], pending).keys()]).toEqual(["gone"]);
  });

  it("returns the same map when nothing changed, so the list doesn't render again", () => {
    const a = thread("a", "Bob");
    const before = knownFrom([a]);
    expect(syncKnown(before, [a], new Map())).toBe(before);
  });
});

describe("waitingLabel", () => {
  it.each([
    [["new"], "1 new comment"],
    [["new", "new"], "2 new comments"],
    [["reopened"], "1 reopened thread"],
    [["resolved", "resolved"], "2 resolved threads"],
    [["deleted"], "1 deleted thread"],
    [["new", "reopened", "reopened", "deleted"], "1 new comment · 2 reopened · 1 deleted"],
  ] as const)("%j → %s", (arrivals, label) => {
    expect(waitingLabel([...arrivals])).toBe(label);
  });
});
