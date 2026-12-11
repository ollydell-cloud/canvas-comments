import { describe, expect, it } from "vitest";
import { type Canvas, LIMITS, type Thread } from "../shared/protocol.js";
import { canvasSummaries, cleanCanvasName, cleanTemplate, createCanvas, renameCanvas, requireOwner, requireUnlocked, setLocked } from "./canvases.js";
import { UserError, createThread } from "./threads.js";

const DEMO: Canvas = { id: "demo", name: "Demo canvas", template: "demo", createdAt: "2026-01-01T00:00:00.000Z", createdBy: null, locked: false };
const ANCHOR = { objectId: "sticky", x: 1, y: 2, zoom: 1 };

describe("cleanCanvasName", () => {
  it("trims, collapses whitespace and removes control characters", () => {
    expect(cleanCanvasName("  Launch\n  review\u0007 ")).toBe("Launch review");
  });

  it("refuses empty names, names that aren't text, and names that are too long", () => {
    for (const value of ["", "   ", "\u0000", 42, null, undefined]) expect(() => cleanCanvasName(value)).toThrow(UserError);
    expect(cleanCanvasName("x".repeat(LIMITS.canvasNameMax))).toHaveLength(LIMITS.canvasNameMax);
    expect(() => cleanCanvasName("x".repeat(LIMITS.canvasNameMax + 1))).toThrow(UserError);
  });
});

describe("cleanTemplate", () => {
  it("accepts blank and demo only", () => {
    expect(cleanTemplate("blank")).toBe("blank");
    expect(cleanTemplate("demo")).toBe("demo");
    for (const value of ["Blank", "", null, 1]) expect(() => cleanTemplate(value)).toThrow(UserError);
  });
});

describe("createCanvas and renameCanvas", () => {
  it("creates a canvas with a new id, recording who made it", () => {
    const a = createCanvas("Ann", "One", "blank");
    const b = createCanvas("Ann", "One", "blank");
    expect(a).toMatchObject({ name: "One", template: "blank", createdBy: "Ann", locked: false });
    expect(a.id).not.toBe(b.id);
  });

  it("renames, and reports whether the name changed", () => {
    const canvas = { ...DEMO };
    expect(renameCanvas(canvas, "Bob", "Demo canvas")).toBe(false);
    expect(renameCanvas(canvas, "Bob", "Launch review")).toBe(true);
    expect(canvas.name).toBe("Launch review");
  });
});

describe("owners and locks", () => {
  const owned = () => ({ ...createCanvas("Ann", "Mine", "blank") });

  it("lets only the owner lock and unlock, and reports changes", () => {
    const canvas = owned();
    expect(() => setLocked(canvas, "Bob", true)).toThrow("Only Ann, who created this canvas, can do that.");
    expect(setLocked(canvas, "Ann", true)).toBe(true);
    expect(setLocked(canvas, "Ann", true)).toBe(false);
    expect(canvas.locked).toBe(true);
    expect(() => setLocked(canvas, "Ann", "yes")).toThrow(UserError);
    expect(setLocked(canvas, "Ann", false)).toBe(true);
  });

  it("refuses owner actions on the default canvas, which has no owner", () => {
    expect(() => requireOwner({ ...DEMO }, "Ann")).toThrow("no owner");
    expect(() => setLocked({ ...DEMO }, "Ann", true)).toThrow(UserError);
  });

  it("on a locked canvas, lets only the owner change things, renaming included", () => {
    const canvas = owned();
    expect(() => requireUnlocked(canvas, "Bob")).not.toThrow();
    setLocked(canvas, "Ann", true);
    expect(() => requireUnlocked(canvas, "Bob")).toThrow("This canvas is locked. Only Ann can change it.");
    expect(() => requireUnlocked(canvas, "Ann")).not.toThrow();
    expect(() => renameCanvas(canvas, "Bob", "Theirs")).toThrow(UserError);
    expect(renameCanvas(canvas, "Ann", "Still mine")).toBe(true);
  });
});

describe("createThread on a canvas", () => {
  it("records the canvas, and keeps the item on a demo canvas", () => {
    expect(createThread("Ann", "Hi", ANCHOR, DEMO)).toMatchObject({ canvasId: "demo", anchor: { objectId: "sticky" } });
  });

  it("drops the item on a blank canvas, which has none", () => {
    const blank = { ...DEMO, id: "b", template: "blank" as const };
    expect(createThread("Ann", "Hi", ANCHOR, blank)).toMatchObject({ canvasId: "b", anchor: { objectId: null, x: 1, y: 2 } });
  });
});

describe("canvasSummaries", () => {
  const at = (canvas: Canvas, updatedAt: string, resolved = false): Thread => ({
    ...createThread("Ann", "Hi", ANCHOR, canvas),
    updatedAt,
    resolved,
  });

  it("counts threads and open threads, and sorts by creation, then name", () => {
    const quiet = { ...DEMO, id: "q", name: "Quiet", createdAt: "2026-02-01T00:00:00.000Z" };
    const also = { ...DEMO, id: "a", name: "Also quiet", createdAt: "2026-02-01T00:00:00.000Z" };
    const threads = [at(DEMO, "2026-03-01T00:00:00.000Z"), at(DEMO, "2026-01-05T00:00:00.000Z", true), at({ ...DEMO, id: "gone" }, "2027-01-01T00:00:00.000Z")];
    expect(canvasSummaries([quiet, DEMO, also], threads).map((s) => [s.id, s.threads, s.open, s.updatedAt])).toEqual([
      ["demo", 2, 1, "2026-03-01T00:00:00.000Z"],
      ["a", 0, 0, "2026-02-01T00:00:00.000Z"],
      ["q", 0, 0, "2026-02-01T00:00:00.000Z"],
    ]);
  });

  it("lists who has each canvas open, and no one for the others", () => {
    const other = { ...DEMO, id: "o", name: "Other" };
    const summaries = canvasSummaries([DEMO, other], [], new Map([["demo", ["Ann", "Bob"]]]));
    expect(Object.fromEntries(summaries.map((s) => [s.id, s.online]))).toEqual({ demo: ["Ann", "Bob"], o: [] });
  });
});
