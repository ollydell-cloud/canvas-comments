import { describe, expect, it } from "vitest";
import { LIMITS, type Thread } from "../shared/protocol.js";
import {
  cleanNoteColor,
  cleanNoteCoordinate,
  cleanNoteFields,
  cleanNoteText,
  createNote,
  moveNoteThreads,
  publicNote,
  restorable,
  updateNote,
} from "./notes.js";
import { UserError } from "./threads.js";

const NOW = new Date("2026-12-13T12:00:00.000Z");

describe("cleaning note fields", () => {
  it("keeps new lines, strips control characters, and limits the length", () => {
    expect(cleanNoteText("Line one\r\nLine two\u0007")).toBe("Line one\nLine two");
    expect(cleanNoteText("")).toBe("");
    expect(() => cleanNoteText("x".repeat(LIMITS.noteTextMax + 1))).toThrow(UserError);
    expect(() => cleanNoteText(42)).toThrow(UserError);
  });

  it("accepts only the six colours", () => {
    expect(cleanNoteColor("pink")).toBe("pink");
    expect(() => cleanNoteColor("red")).toThrow(UserError);
  });

  it("rounds coordinates and refuses ones off the canvas", () => {
    expect(cleanNoteCoordinate(12.345)).toBe(12.3);
    expect(() => cleanNoteCoordinate(Number.NaN)).toThrow(UserError);
    expect(() => cleanNoteCoordinate(LIMITS.noteRange + 1)).toThrow(UserError);
    expect(() => cleanNoteCoordinate("5")).toThrow(UserError);
  });

  it("takes only the fields given, and needs x and y together", () => {
    expect(cleanNoteFields({ text: "Hi" })).toEqual({ text: "Hi" });
    expect(cleanNoteFields({ x: 1, y: 2, color: "blue" })).toEqual({ color: "blue", x: 1, y: 2 });
    expect(cleanNoteFields({ z: -2.5 })).toEqual({ z: -2.5 });
    for (const z of [Infinity, Number.NaN, "1", 2e15]) expect(() => cleanNoteFields({ z })).toThrow(UserError);
    expect(() => cleanNoteFields({ x: 1 })).toThrow(UserError);
  });
});

describe("notes", () => {
  it("start empty, by their creator", () => {
    const note = createNote("demo", "Ann", 10, 20, "yellow", "", NOW);
    expect(note).toMatchObject({ canvasId: "demo", x: 10, y: 20, text: "", color: "yellow", createdBy: "Ann", updatedBy: "Ann", deletedAt: null });
  });

  it("can start with text, for a pasted copy", () => {
    expect(createNote("demo", "Ann", 0, 0, "pink", "Ship it", NOW)).toMatchObject({ text: "Ship it", color: "pink" });
  });

  it("say when only their layer order changed", () => {
    const note = createNote("demo", "Ann", 0, 0, "yellow", "", NOW);
    expect(updateNote(note, { z: note.z + 1 }, "Bob", NOW)).toEqual(["order"]);
    expect(updateNote(note, { z: note.z }, "Bob", NOW)).toEqual([]);
  });

  it("say what changed, and who changed it last", () => {
    const note = createNote("demo", "Ann", 0, 0, "yellow", "", NOW);
    const later = new Date("2026-12-13T12:05:00.000Z");
    expect(updateNote(note, { text: "Idea", color: "yellow", x: 0, y: 0 }, "Bob", later)).toEqual(["text"]);
    expect(note).toMatchObject({ text: "Idea", updatedBy: "Bob", updatedAt: later.toISOString() });
    expect(updateNote(note, { color: "green", x: 5, y: 0 }, "Cy", later)).toEqual(["color", "position"]);
    expect(updateNote(note, { text: "Idea" }, "Dee", later)).toEqual([]);
    expect(note.updatedBy).toBe("Cy"); // nothing changed: not Dee's
  });

  it("are sent to clients without their deleted fields", () => {
    const note = createNote("demo", "Ann", 0, 0, "yellow", "", NOW);
    expect(publicNote(note)).not.toHaveProperty("deletedAt");
    expect(publicNote(note)).not.toHaveProperty("deletedBy");
  });

  it("can be restored for a day after deleting", () => {
    const note = { ...createNote("demo", "Ann", 0, 0, "yellow", "", NOW), deletedAt: NOW.toISOString(), deletedBy: "Ann" };
    expect(restorable(note, NOW.getTime() + LIMITS.trashTtlMs)).toBe(true);
    expect(restorable(note, NOW.getTime() + LIMITS.trashTtlMs + 1)).toBe(false);
    expect(restorable({ ...note, deletedAt: null }, NOW.getTime())).toBe(false);
  });

  it("take the comments pinned to them along when moved", () => {
    const thread = (id: string, objectId: string | null) => ({ id, anchor: { objectId, x: 10, y: 10, zoom: 1 } }) as Thread;
    const threads = [thread("a", "n1"), thread("b", "n2"), thread("c", null)];
    expect(moveNoteThreads(threads, "n1", 5, -2.25).map((t) => t.id)).toEqual(["a"]);
    expect(threads.map((t) => [t.anchor.x, t.anchor.y])).toEqual([
      [15, 7.8],
      [10, 10],
      [10, 10],
    ]);
  });
});
