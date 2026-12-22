import { describe, expect, it } from "vitest";
import { type ClientMessage, LIMITS } from "../shared/protocol.js";
import { createCanvas } from "./canvases.js";
import { cleanFlagChanges, itemsChangedBy, refuseLocked, setFlags } from "./flags.js";

const canvas = () => createCanvas("Ann", "Plan", "blank");
const here = () => true;

describe("cleanFlagChanges", () => {
  it("keeps the last change of each item, with only its flags", () => {
    expect(
      cleanFlagChanges([
        { id: "a", hidden: true, x: 4 },
        { id: "b", locked: false },
        { id: "a", locked: true },
      ]),
    ).toEqual([
      { id: "a", locked: true },
      { id: "b", locked: false },
    ]);
  });
  it("refuses anything else", () => {
    for (const bad of [undefined, [], [null], [{ hidden: true }], [{ id: "a" }], [{ id: "a", hidden: 1 }], [{ id: "x".repeat(101), hidden: true }]])
      expect(() => cleanFlagChanges(bad)).toThrow();
    expect(() => cleanFlagChanges(Array.from({ length: LIMITS.batchMax + 1 }, (_, i) => ({ id: `${i}`, hidden: true })))).toThrow(/At most/);
  });
});

describe("setFlags", () => {
  it("hides, shows, locks and unlocks, and says what changed", () => {
    const c = canvas();
    expect(
      setFlags(
        c,
        "Bo",
        [
          { id: "a", hidden: true, locked: true },
          { id: "b", hidden: false },
        ],
        here,
      ),
    ).toEqual({
      "items.hidden": ["a"],
      "items.shown": [],
      "items.locked": ["a"],
      "items.unlocked": [],
    });
    expect([c.hiddenItems, c.lockedItems]).toEqual([["a"], ["a"]]);
    expect(setFlags(c, "Bo", [{ id: "a", hidden: false }], here)["items.shown"]).toEqual(["a"]);
    expect([c.hiddenItems, c.lockedItems]).toEqual([[], ["a"]]);
  });
  it("skips items that aren't there, and forgets those gone for good", () => {
    const c = canvas();
    c.lockedItems = ["gone", "a"];
    expect(setFlags(c, "Ann", [{ id: "nope", hidden: true }], (id) => id !== "nope")["items.hidden"]).toEqual([]);
    setFlags(c, "Ann", [{ id: "b", locked: true }], (id) => id !== "gone");
    expect(c.lockedItems).toEqual(["a", "b"]);
  });
  it("is only for the owner on a locked canvas", () => {
    const c = canvas();
    c.locked = true;
    expect(() => setFlags(c, "Bo", [{ id: "a", hidden: true }], here)).toThrow(/locked/);
    setFlags(c, "Ann", [{ id: "a", hidden: true }], here);
    expect(c.hiddenItems).toEqual(["a"]);
  });
});

describe("a locked item", () => {
  const changed = (msg: object) => itemsChangedBy(msg as ClientMessage);
  it("isn't changed, moved, ticked, taken apart or deleted", () => {
    expect(changed({ type: "note.update", noteId: "n", text: "Hi" })).toEqual(["n"]);
    expect(changed({ type: "shape.update", shapeId: "s", x: 1, y: 2, z: 3 })).toEqual(["s"]);
    expect(changed({ type: "checklist.tick", checklistId: "c", taskId: "t", done: true })).toEqual(["c"]);
    expect(changed({ type: "model.extract", modelId: "m", parts: [] })).toEqual(["m"]);
    expect(changed({ type: "image.delete", imageId: "i" })).toEqual(["i"]);
    expect(changed({ type: "strokes.swap", restore: ["a"], remove: ["b"] })).toEqual(["b"]);
  });
  it("can still change layer, and other messages don't touch items", () => {
    expect(changed({ type: "note.update", noteId: "n", z: 4, requestId: "r" })).toEqual([]);
    expect(changed({ type: "note.create", x: 0, y: 0 })).toEqual([]);
    expect(changed({ type: "video.restore", videoId: "v" })).toEqual([]);
    expect(changed({ type: "canvas.rename", canvasId: "c", name: "x" })).toEqual([]);
    expect(changed({ type: "items.update", items: [] })).toEqual([]);
  });
  it("is refused by name of where to unlock it", () => {
    expect(() => refuseLocked({ lockedItems: ["a"] }, ["a"])).toThrow("That item is locked. Unlock it in Layers to change it.");
    expect(() => refuseLocked({ lockedItems: ["a"] }, ["a", "b"])).toThrow(/Some of those items are locked/);
    expect(() => refuseLocked({ lockedItems: ["a"] }, ["b"])).not.toThrow();
  });
});
