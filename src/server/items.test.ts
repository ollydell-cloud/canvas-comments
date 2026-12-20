import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { cleanItemIds, cleanPlacementChanges, forEachItem, itemMessage, updateMessage } from "./items.js";
import { UserError } from "./threads.js";

describe("cleanItemIds", () => {
  it("keeps each id once, in order", () => {
    expect(cleanItemIds(["a", "b", "a"])).toEqual(["a", "b"]);
  });
  it("refuses none, too many, and ids that aren't strings", () => {
    expect(() => cleanItemIds([])).toThrow(UserError);
    expect(() => cleanItemIds("a")).toThrow(UserError);
    expect(() => cleanItemIds([1])).toThrow(UserError);
    expect(() => cleanItemIds([""])).toThrow(UserError);
    expect(() => cleanItemIds(Array.from({ length: LIMITS.batchMax + 1 }, (_, i) => `i${i}`))).toThrow(UserError);
  });
});

describe("cleanPlacementChanges", () => {
  it("keeps x with y, z, or both", () => {
    expect(
      cleanPlacementChanges([
        { id: "a", x: 1, y: 2 },
        { id: "b", z: 3 },
        { id: "c", x: 0, y: 0, z: -1 },
      ]),
    ).toEqual([
      { id: "a", x: 1, y: 2 },
      { id: "b", z: 3 },
      { id: "c", x: 0, y: 0, z: -1 },
    ]);
  });
  it("keeps the last change for an id", () => {
    expect(
      cleanPlacementChanges([
        { id: "a", x: 1, y: 2 },
        { id: "a", x: 5, y: 6 },
      ]),
    ).toEqual([{ id: "a", x: 5, y: 6 }]);
  });
  it("drops fields other than x, y and z", () => {
    expect(cleanPlacementChanges([{ id: "a", z: 1, text: "hi" }])).toEqual([{ id: "a", z: 1 }]);
  });
  it("refuses x without y, nothing to change, and a missing id", () => {
    expect(() => cleanPlacementChanges([{ id: "a", x: 1 }])).toThrow(UserError);
    expect(() => cleanPlacementChanges([{ id: "a" }])).toThrow(UserError);
    expect(() => cleanPlacementChanges([{ x: 1, y: 1 }])).toThrow(UserError);
    expect(() => cleanPlacementChanges([null])).toThrow(UserError);
    expect(() => cleanPlacementChanges([])).toThrow(UserError);
  });
});

describe("item messages", () => {
  it("are the kind's own", () => {
    expect(updateMessage("shape", { id: "s", x: 1, y: 2 })).toEqual({ type: "shape.update", shapeId: "s", x: 1, y: 2 });
    expect(updateMessage("note", { id: "n", z: 4 })).toEqual({ type: "note.update", noteId: "n", z: 4 });
    expect(itemMessage("image", "delete", "i")).toEqual({ type: "image.delete", imageId: "i" });
    expect(itemMessage("model", "restore", "m")).toEqual({ type: "model.restore", modelId: "m" });
  });
});

describe("forEachItem", () => {
  it("carries on past a failure and counts what was done", async () => {
    const seen: number[] = [];
    const done = await forEachItem([1, 2, 3], async (n) => {
      seen.push(n);
      if (n === 2) throw new UserError("gone");
      return true;
    });
    expect(seen).toEqual([1, 2, 3]);
    expect(done).toBe(2);
  });
  it("throws the first failure when nothing could be done", async () => {
    await expect(
      forEachItem([1, 2], async (n) => {
        throw new UserError(`no ${n}`);
      }),
    ).rejects.toThrow("no 1");
  });
  it("doesn't count skipped items", async () => {
    expect(await forEachItem([1, 2], async (n) => n === 1)).toBe(1);
  });
});
