import { FILL_DEFAULTS } from "../shared/fade.js";
import { describe, expect, it } from "vitest";
import {
  type Anchor,
  type Canvas,
  type CanvasModel,
  type Checklist,
  type Comment,
  type Diagram,
  type Note,
  type OwnField,
  type Stroke,
  type Thread,
  type Video,
  type CanvasImage,
  type Shape,
  type Widget,
  DEFAULT_CANVAS_OPTIONS,
} from "../shared/protocol.js";
import { DEFAULT_SHAPE } from "../shared/modelLibrary.js";
import { type State, type Step, addedStep, inverse, messageFor, pushEntry, undoFor } from "./undo.js";

const ANCHOR: Anchor = { objectId: null, x: 0, y: 0, zoom: 1 };
const CANVAS: Canvas = {
  id: "c1",
  name: "Plan",
  template: "blank",
  ...DEFAULT_CANVAS_OPTIONS,
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: "Ann",
  locked: false,
  thumbnail: null,
  robots: 0,
  hiddenItems: [],
  lockedItems: [],
  colours: [],
};

function comment(id: string, author: string, body: string, extra: Partial<Comment> = {}): Comment {
  return { id, parentId: null, author, body, createdAt: "2026-01-01T00:00:00.000Z", editedAt: null, likes: [], deleted: false, ...extra };
}
function thread(id: string, comments: Comment[], extra: Partial<Thread> = {}): Thread {
  return {
    id,
    canvasId: "c1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    anchor: ANCHOR,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    comments,
    events: [],
    ...extra,
  };
}
const state = (
  threads: Thread[],
  canvas: Canvas | null = CANVAS,
  me = "Ann",
  notes: Note[] = [],
  diagrams: Diagram[] = [],
  widgets: Widget[] = [],
  models: CanvasModel[] = [],
  checklists: Checklist[] = [],
  strokes: Stroke[] = [],
  videos: Video[] = [],
  images: CanvasImage[] = [],
  shapes: Shape[] = [],
): State => ({
  me,
  threads: new Map(threads.map((t) => [t.id, t])),
  notes: new Map(notes.map((n) => [n.id, n])),
  diagrams: new Map(diagrams.map((d) => [d.id, d])),
  widgets: new Map(widgets.map((w) => [w.id, w])),
  models: new Map(models.map((m) => [m.id, m])),
  checklists: new Map(checklists.map((c) => [c.id, c])),
  strokes: new Map(strokes.map((s) => [s.id, s])),
  videos: new Map(videos.map((v) => [v.id, v])),
  images: new Map(images.map((i) => [i.id, i])),
  shapes: new Map(shapes.map((s) => [s.id, s])),
  canvas,
});
function note(id: string, extra: Partial<Note> = {}): Note {
  const at = "2026-01-01T00:00:00.000Z";
  return { id, canvasId: "c1", x: 0, y: 0, text: "", color: "yellow", z: 0, createdBy: "Ann", createdAt: at, updatedBy: "Ann", updatedAt: at, ...extra };
}

describe("undoFor", () => {
  const t1 = thread("t1", [comment("a", "Ann", "Hello", { likes: ["Bob"] })]);

  it("undoes an edit by putting the text back", () => {
    expect(undoFor({ type: "comment.edit", threadId: "t1", commentId: "a", body: "Hi" }, state([t1]))).toEqual({
      step: { kind: "edit", threadId: "t1", commentId: "a", body: "Hello" },
      label: "edit",
    });
  });

  it("undoes a like by setting it back to not liked, and an unlike the other way", () => {
    expect(undoFor({ type: "comment.like", threadId: "t1", commentId: "a" }, state([t1]))).toMatchObject({ step: { liked: false }, label: "like" });
    expect(undoFor({ type: "comment.like", threadId: "t1", commentId: "a" }, state([t1], CANVAS, "Bob"))).toMatchObject({
      step: { liked: true },
      label: "unlike",
    });
  });

  it("undoes a delete by restoring", () => {
    expect(undoFor({ type: "comment.delete", threadId: "t1", commentId: "a" }, state([t1]))).toEqual({
      step: { kind: "restore", threadId: "t1", commentId: "a" },
      label: "delete",
    });
  });

  it("undoes resolving, resolve all (only the threads it changes), moving, renaming and locking", () => {
    const done = thread("t2", [comment("b", "Bob", "Done")], { resolved: true });
    const s = state([t1, done]);
    expect(undoFor({ type: "thread.resolve", threadId: "t1", resolved: true }, s)).toEqual({
      step: { kind: "resolve", threadIds: ["t1"], resolved: false },
      label: "resolve",
    });
    expect(undoFor({ type: "threads.resolve", threadIds: ["t1", "t2"] }, s)).toEqual({
      step: { kind: "resolve", threadIds: ["t1"], resolved: false },
      label: "resolve all",
    });
    expect(undoFor({ type: "thread.move", threadId: "t1", anchor: { ...ANCHOR, x: 5 } }, s)).toEqual({
      step: { kind: "move", threadId: "t1", anchor: ANCHOR },
      label: "move",
    });
    expect(undoFor({ type: "canvas.rename", canvasId: "c1", name: "New" }, s)).toEqual({
      step: { kind: "rename", canvasId: "c1", name: "Plan" },
      label: "rename",
    });
    expect(undoFor({ type: "canvas.lock", canvasId: "c1", locked: true }, s)).toEqual({ step: { kind: "lock", canvasId: "c1", locked: false }, label: "lock" });
    expect(undoFor({ type: "canvas.options", canvasId: "c1", background: "sky" }, s)).toEqual({
      step: { kind: "options", canvasId: "c1", options: { background: "default" } },
      label: "background",
    });
    expect(undoFor({ type: "canvas.options", canvasId: "c1", snap: true }, s)).toEqual({
      step: { kind: "options", canvasId: "c1", options: { snap: false } },
      label: "snap to grid",
    });
    expect(messageFor({ kind: "options", canvasId: "c1", options: { grid: "dots" } }, s)).toBe("unchanged");
    expect(messageFor({ kind: "options", canvasId: "c1", options: { grid: "lines" } }, s)).toEqual({ type: "canvas.options", canvasId: "c1", grid: "lines" });
  });

  it("has nothing for messages that aren't changes", () => {
    expect(undoFor({ type: "history.get" }, state([t1]))).toBeNull();
  });
});

describe("addedStep", () => {
  it("undoes a new comment or reply by deleting the person's new comment", () => {
    const before = thread("t1", [comment("a", "Bob", "Hi")]);
    const after = thread("t1", [comment("a", "Bob", "Hi"), comment("b", "Ann", "Yes"), comment("c", "Cat", "Me too")]);
    expect(addedStep(after, before, "Ann")).toEqual({ step: { kind: "delete", threadId: "t1", commentId: "b" }, label: "reply" });
    expect(addedStep(before, undefined, "Bob")).toEqual({ step: { kind: "delete", threadId: "t1", commentId: "a" }, label: "new comment" });
    expect(addedStep(after, after, "Ann")).toBeNull();
  });
});

describe("messageFor", () => {
  const t1 = thread("t1", [comment("a", "Ann", "Hello")]);

  it("sends the change when it's needed", () => {
    const s = state([t1]);
    expect(messageFor({ kind: "edit", threadId: "t1", commentId: "a", body: "Hi" }, s)).toEqual({
      type: "comment.edit",
      threadId: "t1",
      commentId: "a",
      body: "Hi",
    });
    expect(messageFor({ kind: "delete", threadId: "t1", commentId: "a" }, s)).toEqual({ type: "comment.delete", threadId: "t1", commentId: "a" });
    expect(messageFor({ kind: "like", threadId: "t1", commentId: "a", liked: true }, s)).toEqual({ type: "comment.like", threadId: "t1", commentId: "a" });
  });

  it("restores a comment that's gone, or a placeholder", () => {
    expect(messageFor({ kind: "restore", threadId: "t9", commentId: "z" }, state([t1]))).toEqual({ type: "comment.restore", threadId: "t9", commentId: "z" });
    const placeholder = thread("t1", [comment("a", "Ann", "", { deleted: true })]);
    expect(messageFor({ kind: "restore", threadId: "t1", commentId: "a" }, state([placeholder]))).toMatchObject({ type: "comment.restore" });
  });

  it("is unchanged when someone else already made it that way", () => {
    const s = state([t1]);
    expect(messageFor({ kind: "edit", threadId: "t1", commentId: "a", body: "Hello" }, s)).toBe("unchanged");
    expect(messageFor({ kind: "restore", threadId: "t1", commentId: "a" }, s)).toBe("unchanged");
    expect(messageFor({ kind: "resolve", threadIds: ["t1"], resolved: false }, s)).toBe("unchanged");
    expect(messageFor({ kind: "move", threadId: "t1", anchor: ANCHOR }, s)).toBe("unchanged");
    expect(messageFor({ kind: "like", threadId: "t1", commentId: "a", liked: false }, s)).toBe("unchanged");
    expect(messageFor({ kind: "rename", canvasId: "c1", name: "Plan" }, s)).toBe("unchanged");
  });

  it("reopens several threads with one message, skipping those already open", () => {
    const r = (id: string, resolved: boolean) => thread(id, [comment(`${id}c`, "Ann", "x")], { resolved });
    const s = state([r("t1", true), r("t2", false), r("t3", true)]);
    expect(messageFor({ kind: "resolve", threadIds: ["t1", "t2", "t3"], resolved: false }, s)).toEqual({
      type: "threads.resolve",
      threadIds: ["t1", "t3"],
      resolved: false,
    });
  });

  it("still sends a step about a thread that has gone, so the server says why", () => {
    expect(messageFor({ kind: "resolve", threadIds: ["t9"], resolved: true }, state([]))).toEqual({ type: "thread.resolve", threadId: "t9", resolved: true });
  });
});

describe("inverse", () => {
  it("pairs deleting and restoring", () => {
    const del: Step = { kind: "delete", threadId: "t1", commentId: "a" };
    expect(inverse(del, state([]))).toEqual({ kind: "restore", threadId: "t1", commentId: "a" });
    expect(inverse({ kind: "restore", threadId: "t1", commentId: "a" }, state([]))).toEqual(del);
  });

  it("redoes back to the present, keeping what someone else changed in between", () => {
    // Ann renamed "Plan" to "Draft"; Bob later renamed it "Final"; Ann undoes, then redoes.
    const undo: Step = { kind: "rename", canvasId: "c1", name: "Plan" };
    const now = state([], { ...CANVAS, name: "Final" });
    const redo = inverse(undo, now);
    expect(redo).toEqual({ kind: "rename", canvasId: "c1", name: "Final" }); // back to Bob's name, not Ann's
  });

  it("has nothing to go back to when the thread has gone", () => {
    expect(inverse({ kind: "edit", threadId: "t9", commentId: "a", body: "x" }, state([]))).toBeNull();
    expect(inverse({ kind: "move", threadId: "t9", anchor: ANCHOR }, state([]))).toBeNull();
  });
});

describe("pushEntry", () => {
  it("keeps the latest entries", () => {
    const e = (n: number) => ({ step: { kind: "lock" as const, canvasId: "c1", locked: n % 2 === 0 }, label: String(n) });
    expect(pushEntry([e(1), e(2)], e(3), 2).map((x) => x.label)).toEqual(["2", "3"]);
  });
});

describe("sticky notes", () => {
  const n1 = note("n1", { text: "Idea", color: "pink", x: 10, y: 20 });
  const withNote = (n: Note | null) => state([], CANVAS, "Ann", n ? [n] : []);

  it("undo a change by setting the changed fields back", () => {
    expect(undoFor({ type: "note.update", noteId: "n1", text: "Better idea" }, withNote(n1))).toEqual({
      step: { kind: "note", noteId: "n1", fields: { text: "Idea" } },
      label: "note text",
    });
    expect(undoFor({ type: "note.update", noteId: "n1", color: "blue" }, withNote(n1))).toMatchObject({
      step: { fields: { color: "pink" } },
      label: "note colour",
    });
    expect(undoFor({ type: "note.update", noteId: "n1", x: 50, y: 60 }, withNote(n1))).toMatchObject({
      step: { fields: { x: 10, y: 20 } },
      label: "move note",
    });
  });

  it("undo deleting by restoring, and restoring by deleting", () => {
    expect(undoFor({ type: "note.delete", noteId: "n1" }, withNote(n1))).toEqual({ step: { kind: "noteRestore", noteId: "n1" }, label: "delete note" });
    expect(inverse({ kind: "noteRestore", noteId: "n1" }, withNote(null))).toEqual({ kind: "noteDelete", noteId: "n1" });
  });

  it("send only the fields that differ, with x and y together", () => {
    expect(messageFor({ kind: "note", noteId: "n1", fields: { text: "Idea", x: 99 } }, withNote(n1))).toEqual({
      type: "note.update",
      noteId: "n1",
      x: 99,
      y: 20,
    });
    expect(messageFor({ kind: "note", noteId: "n1", fields: { text: "Idea" } }, withNote(n1))).toBe("unchanged");
    expect(messageFor({ kind: "noteRestore", noteId: "n1" }, withNote(n1))).toBe("unchanged");
    expect(messageFor({ kind: "noteDelete", noteId: "n1" }, withNote(null))).toBe("unchanged");
  });

  it("make typing in a note one step", () => {
    const typed = (text: string) => ({ step: { kind: "note" as const, noteId: "n1", fields: { text } }, label: "note text", merge: "n1:s1" });
    const list = pushEntry(pushEntry(pushEntry([], typed(""), 10), typed("I"), 10), typed("Id"), 10);
    expect(list).toEqual([typed("")]);
    expect(pushEntry(list, { ...typed("x"), merge: "n1:s2" }, 10)).toHaveLength(2); // a new editing session
  });
});

describe("layer order", () => {
  it("undoes bringing a note forward, labelled as such", () => {
    const n = note("n1", { z: 1 });
    const entry = undoFor({ type: "note.update", noteId: "n1", z: 5 }, state([], CANVAS, "Ann", [n]));
    expect(entry).toMatchObject({ label: "layer order", step: { kind: "note", noteId: "n1", fields: { z: 1 } } });
  });
});

describe("diagrams", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const d1: Diagram = {
    id: "d1",
    canvasId: "demo",
    z: 0,
    x: 10,
    y: 20,
    w: 480,
    h: 320,
    source: "graph TD\n  A --> B",
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
  };
  const withDiagram = (d: Diagram | null) => state([], CANVAS, "Ann", [], d ? [d] : []);

  it("undo a change by setting the changed fields back", () => {
    expect(undoFor({ type: "diagram.update", diagramId: "d1", source: "graph LR" }, withDiagram(d1))).toEqual({
      step: { kind: "diagram", diagramId: "d1", fields: { source: d1.source } },
      label: "diagram text",
    });
    expect(undoFor({ type: "diagram.update", diagramId: "d1", x: 50, y: 60 }, withDiagram(d1))).toMatchObject({
      step: { fields: { x: 10, y: 20 } },
      label: "move diagram",
    });
    expect(undoFor({ type: "diagram.update", diagramId: "d1", w: 600, h: 400 }, withDiagram(d1))).toMatchObject({
      step: { fields: { w: 480, h: 320 } },
      label: "resize diagram",
    });
  });

  it("undo deleting by restoring, and restoring by deleting", () => {
    expect(undoFor({ type: "diagram.delete", diagramId: "d1" }, withDiagram(d1))).toEqual({
      step: { kind: "diagramRestore", diagramId: "d1" },
      label: "delete diagram",
    });
    expect(inverse({ kind: "diagramRestore", diagramId: "d1" }, withDiagram(null))).toEqual({ kind: "diagramDelete", diagramId: "d1" });
    expect(messageFor({ kind: "diagramRestore", diagramId: "d1" }, withDiagram(d1))).toBe("unchanged");
  });

  it("send only the fields that differ, with pairs together", () => {
    expect(messageFor({ kind: "diagram", diagramId: "d1", fields: { source: d1.source, x: 99, w: 500 } }, withDiagram(d1))).toEqual({
      type: "diagram.update",
      diagramId: "d1",
      x: 99,
      y: 20,
      w: 500,
      h: 320,
    });
    expect(messageFor({ kind: "diagram", diagramId: "d1", fields: { source: d1.source } }, withDiagram(d1))).toBe("unchanged");
  });
});

describe("widgets", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const w1: Widget = {
    id: "w1",
    canvasId: "c1",
    x: 0,
    y: 0,
    w: 480,
    h: 280,
    feedId: "sim.prices",
    view: "chart",
    key: null,
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
  };
  const withWidget = (w: Widget | null) => state([], CANVAS, "Ann", [], [], w ? [w] : []);

  it("undoes a change of view by putting back the whole setup: feed, view and key", () => {
    expect(undoFor({ type: "widget.update", widgetId: "w1", view: "kpi", key: "NORD" }, withWidget(w1))).toEqual({
      step: { kind: "widget", widgetId: "w1", fields: { feedId: "sim.prices", view: "chart", key: null } },
      label: "widget setup",
    });
    expect(undoFor({ type: "widget.update", widgetId: "w1", x: 5, y: 6 }, withWidget(w1))).toMatchObject({ label: "move widget" });
    expect(undoFor({ type: "widget.update", widgetId: "w1", w: 500, h: 300 }, withWidget(w1))).toMatchObject({ label: "resize widget" });
  });

  it("sends feed and view together, so the server can check they suit each other", () => {
    const now = { ...w1, feedId: "sim.vehicles", view: "map" as const };
    expect(messageFor({ kind: "widget", widgetId: "w1", fields: { feedId: "sim.prices", view: "chart", key: null } }, withWidget(now))).toEqual({
      type: "widget.update",
      widgetId: "w1",
      feedId: "sim.prices",
      view: "chart",
      key: null,
    });
    expect(messageFor({ kind: "widget", widgetId: "w1", fields: { view: "chart" } }, withWidget(w1))).toBe("unchanged");
  });

  it("undoes a delete by restoring it, and the reverse", () => {
    expect(undoFor({ type: "widget.delete", widgetId: "w1" }, withWidget(w1))).toEqual({
      step: { kind: "widgetRestore", widgetId: "w1" },
      label: "delete widget",
    });
    expect(inverse({ kind: "widgetRestore", widgetId: "w1" }, withWidget(null))).toEqual({ kind: "widgetDelete", widgetId: "w1" });
    expect(messageFor({ kind: "widgetRestore", widgetId: "w1" }, withWidget(w1))).toBe("unchanged");
    expect(messageFor({ kind: "widgetDelete", widgetId: "w1" }, withWidget(null))).toBe("unchanged");
  });
});

describe("3D models", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const m1: CanvasModel = {
    id: "m1",
    canvasId: "c1",
    x: 0,
    y: 0,
    w: 280,
    h: 280,
    assetId: "cube",
    name: null,
    generation: null,
    part: null,
    piece: null,
    color: "#f59f00",
    finish: "matte",
    materials: {},
    wireframe: false,
    explode: 0,
    shape: { ...DEFAULT_SHAPE },
    orientation: { x: 25, y: -30, z: 0 },
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
  };
  const withModel = (m: CanvasModel | null) => state([], CANVAS, "Ann", [], [], [], m ? [m] : []);

  it("undoes a new colour, finish, library shape or reshaping by setting them back, each with its label", () => {
    expect(undoFor({ type: "model.update", modelId: "m1", color: "#000000" }, withModel(m1))).toEqual({
      step: { kind: "model", modelId: "m1", fields: { color: "#f59f00" } },
      label: "model colour",
    });
    expect(undoFor({ type: "model.update", modelId: "m1", finish: "metal" }, withModel(m1))).toMatchObject({ label: "model finish" });
    expect(undoFor({ type: "model.update", modelId: "m1", assetId: "gear" }, withModel(m1))).toMatchObject({
      step: { fields: { assetId: "cube", part: null, piece: null } },
      label: "model shape",
    });
    expect(undoFor({ type: "model.update", modelId: "m1", shape: { ...DEFAULT_SHAPE, twist: 90 } }, withModel(m1))).toEqual({
      step: { kind: "model", modelId: "m1", fields: { shape: DEFAULT_SHAPE } },
      label: "reshape model",
    });
    expect(undoFor({ type: "model.update", modelId: "m1", orientation: { x: 0, y: 90, z: 0 } }, withModel(m1))).toEqual({
      step: { kind: "model", modelId: "m1", fields: { orientation: { x: 25, y: -30, z: 0 } } },
      label: "turn model",
    });
    expect(undoFor({ type: "model.update", modelId: "m1", x: 5, y: 6 }, withModel(m1))).toMatchObject({ label: "move model" });
    expect(undoFor({ type: "model.update", modelId: "m1", wireframe: true }, withModel(m1))).toEqual({
      step: { kind: "model", modelId: "m1", fields: { wireframe: false } },
      label: "wireframe",
    });
    expect(undoFor({ type: "model.update", modelId: "m1", explode: 0.6 }, withModel(m1))).toEqual({
      step: { kind: "model", modelId: "m1", fields: { explode: 0 } },
      label: "explode model",
    });
    const chair: CanvasModel = { ...m1, assetId: "dining-chair", materials: { frame: "oak", legs: "oak", seat: "mustard" } };
    expect(undoFor({ type: "model.update", modelId: "m1", materials: { frame: "oak", legs: "brass", seat: "mustard" } }, withModel(chair))).toEqual({
      step: { kind: "model", modelId: "m1", fields: { materials: { frame: "oak", legs: "oak", seat: "mustard" } } },
      label: "model materials",
    });

    expect(undoFor({ type: "model.update", modelId: "m1", w: 400, h: 400 }, withModel(m1))).toMatchObject({ label: "resize model" });
  });

  it("brings back the part a replaced model showed, whatever it's replaced with", () => {
    const seat: CanvasModel = { ...m1, assetId: "bar-stool", part: "seat", piece: null, materials: { seat: "oak", legs: "brass", footrest: "brass" } };
    const undone = undoFor({ type: "model.update", modelId: "m1", assetId: "gear", part: null, piece: null, materials: {} }, withModel(seat));
    expect(undone?.step).toEqual({
      kind: "model",
      modelId: "m1",
      fields: { assetId: "bar-stool", part: "seat", piece: null, materials: seat.materials },
    });
    const gear: CanvasModel = { ...m1, assetId: "gear", materials: {} };
    expect(messageFor(undone!.step, withModel(gear))).toEqual({
      type: "model.update",
      modelId: "m1",
      assetId: "bar-stool",
      part: "seat",
      piece: null,
      materials: seat.materials,
    });
    expect(messageFor(undone!.step, withModel(seat))).toBe("unchanged");
  });

  it("compares a shape by its values, and sends x with y", () => {
    expect(messageFor({ kind: "model", modelId: "m1", fields: { shape: { ...DEFAULT_SHAPE } } }, withModel(m1))).toBe("unchanged");
    expect(messageFor({ kind: "model", modelId: "m1", fields: { orientation: { x: 25, y: -30, z: 0 } } }, withModel(m1))).toBe("unchanged");
    expect(messageFor({ kind: "model", modelId: "m1", fields: { x: 9 } }, withModel(m1))).toEqual({ type: "model.update", modelId: "m1", x: 9, y: 0 });
  });

  it("undoes a delete by restoring, and skips what's already so", () => {
    expect(undoFor({ type: "model.delete", modelId: "m1" }, withModel(m1))).toEqual({ step: { kind: "modelRestore", modelId: "m1" }, label: "delete model" });
    expect(inverse({ kind: "modelRestore", modelId: "m1" }, withModel(null))).toEqual({ kind: "modelDelete", modelId: "m1" });
    expect(messageFor({ kind: "modelRestore", modelId: "m1" }, withModel(m1))).toBe("unchanged");
    expect(messageFor({ kind: "modelDelete", modelId: "m1" }, withModel(null))).toBe("unchanged");
  });

  it("undoes taking a model apart by swapping its parts back for it, and redoes it the other way", () => {
    const step = { kind: "modelSwap" as const, restore: ["m1"], remove: ["p1", "p2"] };
    const parts = (...ids: string[]) =>
      state(
        [],
        CANVAS,
        "Ann",
        [],
        [],
        [],
        ids.map((id) => ({ ...m1, id, part: "seat" })),
      );
    expect(messageFor(step, parts("p1", "p2"))).toEqual({ type: "models.swap", restore: ["m1"], remove: ["p1", "p2"] });
    // Someone deleted a part since: only the other goes.
    expect(messageFor(step, parts("p2"))).toEqual({ type: "models.swap", restore: ["m1"], remove: ["p2"] });
    expect(messageFor(step, withModel(m1))).toBe("unchanged");
    expect(inverse(step, parts("p1", "p2"))).toEqual({ kind: "modelSwap", restore: ["p1", "p2"], remove: ["m1"] });
  });
});

describe("checklists", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const list = (extra: Partial<Checklist> = {}): Checklist => ({
    id: "k1",
    canvasId: "c1",
    x: 0,
    y: 0,
    w: 280,
    title: "Launch",
    tasks: [
      { id: "a", text: "Write", done: true },
      { id: "b", text: "Test", done: false },
    ],
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
    ...extra,
  });
  const on = (c: Checklist) => state([], CANVAS, "Ann", [], [], [], [], [c]);

  it("undoes adding a task by putting the old list back, ticks included", () => {
    const entry = undoFor({ type: "checklist.update", checklistId: "k1", tasks: [...list().tasks, { id: "c", text: "" }] }, on(list()));
    expect(entry).toEqual({ step: { kind: "checklist", checklistId: "k1", fields: { tasks: list().tasks } }, label: "checklist text" });
    // Applying it after the task was added sends the old list.
    const now = list({ tasks: [...list().tasks, { id: "c", text: "Ship", done: false }] });
    expect(messageFor(entry!.step, on(now))).toEqual({ type: "checklist.update", checklistId: "k1", tasks: list().tasks });
  });

  it("leaves a list as it is when only a tick differs: ticks are their own steps", () => {
    const step: Step = { kind: "checklist", checklistId: "k1", fields: { tasks: list().tasks.map((t) => ({ ...t, done: !t.done })) } };
    expect(messageFor(step, on(list()))).toBe("unchanged");
  });

  it("undoes a tick by unticking", () => {
    const entry = undoFor({ type: "checklist.tick", checklistId: "k1", taskId: "b", done: true }, on(list()));
    expect(entry).toEqual({ step: { kind: "checklistTick", checklistId: "k1", taskId: "b", done: false }, label: "tick" });
    expect(messageFor(entry!.step, on(list()))).toBe("unchanged");
    const ticked = list({ tasks: [list().tasks[0]!, { id: "b", text: "Test", done: true }] });
    expect(messageFor(entry!.step, on(ticked))).toEqual({ type: "checklist.tick", checklistId: "k1", taskId: "b", done: false });
    expect(inverse(entry!.step, on(ticked))).toEqual({ kind: "checklistTick", checklistId: "k1", taskId: "b", done: true });
  });

  it("undoes a move with both coordinates, and a delete by restoring", () => {
    expect(undoFor({ type: "checklist.update", checklistId: "k1", x: 5, y: 6 }, on(list()))).toMatchObject({
      step: { fields: { x: 0, y: 0 } },
      label: "move checklist",
    });
    expect(undoFor({ type: "checklist.delete", checklistId: "k1" }, on(list()))).toEqual({
      step: { kind: "checklistRestore", checklistId: "k1" },
      label: "delete checklist",
    });
    expect(messageFor({ kind: "checklistRestore", checklistId: "k1" }, on(list()))).toBe("unchanged");
    expect(inverse({ kind: "checklistDelete", checklistId: "k1" }, on(list()))).toEqual({ kind: "checklistRestore", checklistId: "k1" });
  });
});

describe("highlighter strokes", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const line = (extra: Partial<Stroke> = {}): Stroke => ({
    id: "s1",
    canvasId: "c1",
    x: 10,
    y: 20,
    w: 112,
    h: 12,
    points: [6, 6, 106, 6],
    color: "yellow",
    width: 12,
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
    ...extra,
  });
  const on = (s: Stroke | null) => state([], CANVAS, "Ann", [], [], [], [], [], s ? [s] : []);

  it("undoes a recolour by putting the old colour back", () => {
    const entry = undoFor({ type: "stroke.update", strokeId: "s1", color: "pink" }, on(line()));
    expect(entry).toEqual({ step: { kind: "stroke", strokeId: "s1", fields: { color: "yellow" } }, label: "highlight colour" });
    expect(messageFor(entry!.step, on(line({ color: "pink" })))).toEqual({ type: "stroke.update", strokeId: "s1", color: "yellow" });
    expect(messageFor(entry!.step, on(line()))).toBe("unchanged");
  });

  it("undoes a move with both coordinates", () => {
    const entry = undoFor({ type: "stroke.update", strokeId: "s1", x: 50, y: 60 }, on(line()));
    expect(entry).toEqual({ step: { kind: "stroke", strokeId: "s1", fields: { x: 10, y: 20 } }, label: "move highlight" });
    expect(messageFor(entry!.step, on(line({ x: 50, y: 60 })))).toEqual({ type: "stroke.update", strokeId: "s1", x: 10, y: 20 });
  });

  it("undoes a delete by restoring, and skips what's already so", () => {
    expect(undoFor({ type: "stroke.delete", strokeId: "s1" }, on(line()))).toEqual({
      step: { kind: "strokeRestore", strokeId: "s1" },
      label: "delete highlight",
    });
    expect(messageFor({ kind: "strokeRestore", strokeId: "s1" }, on(line()))).toBe("unchanged");
    expect(messageFor({ kind: "strokeDelete", strokeId: "s1" }, on(null))).toBe("unchanged");
    expect(messageFor({ kind: "strokeDelete", strokeId: "s1" }, on(line()))).toEqual({ type: "stroke.delete", strokeId: "s1" });
    expect(inverse({ kind: "strokeDelete", strokeId: "s1" }, on(line()))).toEqual({ kind: "strokeRestore", strokeId: "s1" });
  });

  it("undoes an erase by swapping the pieces back for the whole stroke, and redoes it the other way", () => {
    const step = { kind: "strokeSwap" as const, restore: ["s1"], remove: ["p1", "p2"] };
    const pieces = state([], CANVAS, "Ann", [], [], [], [], [], [line({ id: "p1" }), line({ id: "p2" })]);
    expect(messageFor(step, pieces)).toEqual({ type: "strokes.swap", restore: ["s1"], remove: ["p1", "p2"] });
    // Someone deleted a piece since: only the other goes.
    expect(messageFor(step, state([], CANVAS, "Ann", [], [], [], [], [], [line({ id: "p2" })]))).toEqual({
      type: "strokes.swap",
      restore: ["s1"],
      remove: ["p2"],
    });
    expect(messageFor(step, on(line()))).toBe("unchanged");
    expect(inverse(step, pieces)).toEqual({ kind: "strokeSwap", restore: ["p1", "p2"], remove: ["s1"] });
  });
});

describe("videos", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const URL1 = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const clip = (extra: Partial<Video> = {}): Video => ({
    id: "v1",
    canvasId: "c1",
    x: 10,
    y: 20,
    w: 480,
    h: 302,
    url: URL1,
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
    ...extra,
  });
  const on = (video: Video | null) => state([], CANVAS, "Ann", [], [], [], [], [], [], video ? [video] : []);

  it("undoes a new link, a move and a resize by setting them back", () => {
    expect(undoFor({ type: "video.update", videoId: "v1", url: "https://vimeo.com/1" }, on(clip()))).toEqual({
      step: { kind: "video", videoId: "v1", fields: { url: URL1 } },
      label: "video link",
    });
    expect(undoFor({ type: "video.update", videoId: "v1", x: 50, y: 60 }, on(clip()))).toMatchObject({ label: "move video" });
    const resize = undoFor({ type: "video.update", videoId: "v1", w: 640, h: 400 }, on(clip()));
    expect(resize).toEqual({ step: { kind: "video", videoId: "v1", fields: { w: 480, h: 302 } }, label: "resize video" });
    // x goes with y, and w with h.
    expect(messageFor({ kind: "video", videoId: "v1", fields: { x: 99, w: 500 } }, on(clip()))).toEqual({
      type: "video.update",
      videoId: "v1",
      x: 99,
      y: 20,
      w: 500,
      h: 302,
    });
    expect(messageFor({ kind: "video", videoId: "v1", fields: { url: URL1 } }, on(clip()))).toBe("unchanged");
  });

  it("undoes a delete by restoring, and skips what's already so", () => {
    expect(undoFor({ type: "video.delete", videoId: "v1" }, on(clip()))).toEqual({ step: { kind: "videoRestore", videoId: "v1" }, label: "delete video" });
    expect(messageFor({ kind: "videoRestore", videoId: "v1" }, on(clip()))).toBe("unchanged");
    expect(messageFor({ kind: "videoDelete", videoId: "v1" }, on(null))).toBe("unchanged");
    expect(inverse({ kind: "videoRestore", videoId: "v1" }, on(null))).toEqual({ kind: "videoDelete", videoId: "v1" });
  });
});

describe("shapes", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const shape = (extra: Partial<Shape> = {}): Shape => ({
    id: "s1",
    canvasId: "c1",
    type: "rect",
    x: 10,
    y: 20,
    w: 200,
    h: 120,
    rotation: 0,
    fill: "#dbeafe",
    fillOpacity: 1,
    fade: null,
    fadeName: null,
    fadeOpacity: 1,
    fadeAngle: 180,
    fadeFrom: 0,
    fadeTo: 100,
    stroke: "#3b82f6",
    strokeWidth: 2,
    radius: 8,
    layout: null,
    ownSizes: null,
    component: false,
    copyOf: null,
    parts: null,
    points: null,
    curves: null,
    starts: null,
    scales: false,
    clips: false,
    closed: false,
    text: "Plan",
    fontSize: 20,
    fontWeight: 400,
    align: "center",
    textColor: null,
    fillName: null,
    strokeName: null,
    textColorName: null,
    ownColours: null,
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
    ...extra,
  });
  const on = (s: Shape | null) => state([], CANVAS, "Ann", [], [], [], [], [], [], [], [], s ? [s] : []);

  it("undoes how see-through a fill is by itself, and not when it's that already", () => {
    const { step } = undoFor({ type: "shape.update", shapeId: "s1", fillOpacity: 0.4 }, on(shape()))!;
    expect(step).toEqual({ kind: "shape", shapeId: "s1", fields: { fillOpacity: 1 } });
    // Another colour since stays.
    expect(messageFor(step, on(shape({ fill: "#00ff00", fillOpacity: 0.4 })))).toEqual({ type: "shape.update", shapeId: "s1", fillOpacity: 1 });
    expect(messageFor(step, on(shape()))).toBe("unchanged");
  });

  it("compares a freeform shape's points by their values", () => {
    const now = shape({ type: "path", points: [0, 0, 5, 5], closed: false });
    const undo = undoFor({ type: "shape.update", shapeId: "s1", points: [0, 0, 9, 9], curves: null, starts: null }, on(now))!;
    expect(undo.step).toEqual({ kind: "shape", shapeId: "s1", fields: { points: [0, 0, 5, 5], curves: null, starts: null } });
    expect(messageFor(undo.step, on({ ...now, points: [0, 0, 5, 5] }))).toBe("unchanged");
    expect(messageFor(undo.step, on({ ...now, points: [0, 0, 9, 9] }))).toEqual({
      type: "shape.update",
      shapeId: "s1",
      points: [0, 0, 5, 5],
      curves: null,
      starts: null,
    });
    // The same points, but as two outlines since, or curved: that goes back too.
    expect(messageFor(undo.step, on({ ...now, starts: [1] }))).toMatchObject({ points: [0, 0, 5, 5], starts: null });
    const curves = [0, 0, 0, 3, 0, 3, 0, 0];
    expect(messageFor(undo.step, on({ ...now, curves }))).toMatchObject({ points: [0, 0, 5, 5], curves: null });
  });

  it("undoes a change by setting back the fields it changed, its type as shapeType", () => {
    expect(undoFor({ type: "shape.update", shapeId: "s1", x: 50, y: 60 }, on(shape()))).toEqual({
      step: { kind: "shape", shapeId: "s1", fields: { x: 10, y: 20 } },
      label: "move shape",
    });
    expect(undoFor({ type: "shape.update", shapeId: "s1", shapeType: "ellipse", fill: null }, on(shape()))).toEqual({
      step: { kind: "shape", shapeId: "s1", fields: { shapeType: "rect", fill: "#dbeafe", fillName: null } },
      label: "shape type",
    });
    expect(undoFor({ type: "shape.update", shapeId: "s1", text: "Go" }, on(shape()))?.label).toBe("shape text");
    expect(messageFor({ kind: "shape", shapeId: "s1", fields: { shapeType: "ellipse", x: 99 } }, on(shape()))).toEqual({
      type: "shape.update",
      shapeId: "s1",
      shapeType: "ellipse",
      x: 99,
      y: 20,
    });
    expect(messageFor({ kind: "shape", shapeId: "s1", fields: { shapeType: "rect", fill: "#dbeafe" } }, on(shape()))).toBe("unchanged");
  });

  it("undoes deleting by bringing it back, and redoes by deleting again", () => {
    expect(undoFor({ type: "shape.delete", shapeId: "s1" }, on(shape()))).toEqual({ step: { kind: "shapeRestore", shapeId: "s1" }, label: "delete shape" });
    expect(messageFor({ kind: "shapeRestore", shapeId: "s1" }, on(null))).toEqual({ type: "shape.restore", shapeId: "s1" });
    expect(inverse({ kind: "shapeRestore", shapeId: "s1" }, on(null))).toEqual({ kind: "shapeDelete", shapeId: "s1" });
  });

  /** A component, a linked copy of it with an item of its own words, and what stands for that in the component. */
  const linked = (own: OwnField[], text = "Mine", component = true) => {
    const frame = { type: "frame", layout: null } as const;
    const parts = { card: { id: "copy", own: [] }, title: { id: "mine", own } };
    const all = [
      shape({ id: "card", ...frame, component }),
      shape({ id: "title" }),
      shape({ id: "copy", ...frame, copyOf: "card", parts }),
      shape({ id: "mine", text }),
    ];
    return state([], CANVAS, "Ann", [], [], [], [], [], [], [], [], all);
  };

  it("undoes the first words of a linked copy's own by following the component again, whatever it says by then", () => {
    const undo = undoFor({ type: "shape.update", shapeId: "mine", text: "Mine" }, linked([], "Plan"))!;
    expect(undo.step).toEqual({ kind: "own", copyId: "copy", parts: [{ id: "mine", own: {}, follow: ["text"], was: { text: "Plan" } }] });
    const change = { type: "component.own", shapeId: "copy", parts: [{ id: "mine", own: {}, follow: ["text"] }] };
    expect(messageFor(undo.step, linked(["text"]))).toEqual(change);
    expect(messageFor(undo.step, linked([]))).toBe("unchanged"); // reset by someone since
    // Redoing gives it its own again.
    const redo = inverse(undo.step, linked(["text"]))!;
    expect(messageFor(redo, linked([], "Plan"))).toMatchObject({ parts: [{ id: "mine", own: { text: "Mine" } }] });
    // It doesn't follow any more, so the words go back themselves.
    expect(messageFor(undo.step, linked(["text"], "Mine", false))).toEqual({ type: "shape.update", shapeId: "mine", text: "Plan" });
  });

  it("undoes later words of its own by the ones before, and a reset by giving them back", () => {
    const undo = undoFor({ type: "shape.update", shapeId: "mine", text: "Newer" }, linked(["text"]))!;
    expect(messageFor(undo.step, linked(["text"], "Newer"))).toMatchObject({ type: "component.own", parts: [{ id: "mine", own: { text: "Mine" } }] });
    const reset = undoFor({ type: "component.own", shapeId: "copy", parts: [{ id: "mine", follow: ["text"] }] }, linked(["text"]))!;
    expect(reset.label).toBe("reset");
    expect(messageFor(reset.step, linked([], "Plan"))).toMatchObject({ parts: [{ id: "mine", own: { text: "Mine" } }] });
  });

  it("undoes adding a linked copy with all it has by then, and moves one like any frame", () => {
    const step = { kind: "itemsDelete", itemIds: ["copy"] } as const;
    expect(messageFor({ ...step, itemIds: ["copy"] }, linked([]))).toEqual({ type: "items.delete", itemIds: ["copy", "mine"] });
    expect(inverse({ ...step, itemIds: ["copy"] }, linked([]))).toEqual({ kind: "itemsRestore", itemIds: ["copy", "mine"] });
    expect(undoFor({ type: "shape.update", shapeId: "copy", x: 0, y: 0 }, linked([]))?.step).toMatchObject({ kind: "shape", fields: { x: 10, y: 20 } });
  });

  it("undoes what other kinds of item, and the copy's width, have of their own", () => {
    const at = "2026-01-01T00:00:00.000Z";
    const who = { canvasId: "c1", z: 0, createdBy: "Ann", createdAt: at, updatedBy: "Ann", updatedAt: at };
    const withNote = (own: OwnField[], color: Note["color"], done: boolean, ownTasks: OwnField[] = [], component = true, w?: number) => {
      const root = { id: "copy", own: w === undefined ? [] : (["w"] as OwnField[]), ...(w !== undefined && { w }) };
      const parts = { card: root, sticky: { id: "mine", own }, list: { id: "tasks", own: ownTasks } };
      const frames = [
        shape({ id: "card", type: "frame", component }),
        shape({ id: "copy", type: "frame", copyOf: "card", parts, ...(w !== undefined && { w }) }),
      ];
      const note: Note = { ...who, id: "mine", x: 0, y: 0, text: "Hi", color };
      const list: Checklist = { ...who, id: "tasks", x: 0, y: 0, w: 240, title: "", tasks: [{ id: "t", text: "One", done }] };
      return state([], CANVAS, "Ann", [note], [], [], [], [list], [], [], [], frames);
    };
    const colour = undoFor({ type: "note.update", noteId: "mine", color: "blue" }, withNote([], "yellow", false))!;
    expect(colour.label).toBe("note colour");
    expect(messageFor(colour.step, withNote(["color"], "blue", false))).toEqual({
      type: "component.own",
      shapeId: "copy",
      parts: [{ id: "mine", own: {}, follow: ["color"] }],
    });
    // Detached, or the component's gone: the note itself goes back, and can be redone.
    const left = withNote(["color"], "blue", false, [], false);
    expect(messageFor(colour.step, left)).toEqual({ type: "note.update", noteId: "mine", color: "yellow" });
    expect(undoFor({ type: "note.update", noteId: "mine", x: 5, y: 5 }, withNote([], "yellow", false))!.step).toMatchObject({ kind: "note" });

    const tick = undoFor({ type: "checklist.tick", checklistId: "tasks", taskId: "t", done: true }, withNote([], "yellow", false))!;
    expect(messageFor(tick.step, withNote([], "yellow", true, ["tasks"]))).toMatchObject({ parts: [{ id: "tasks", follow: ["tasks"] }] });
    const redo = inverse(tick.step, withNote([], "yellow", true, ["tasks"]))!;
    expect(messageFor(redo, withNote([], "yellow", false))).toMatchObject({ parts: [{ id: "tasks", own: { tasks: [{ id: "t", text: "One", done: true }] } }] });

    const wider = undoFor({ type: "shape.update", shapeId: "copy", w: 500 }, withNote([], "yellow", false))!;
    expect(messageFor(wider.step, withNote([], "yellow", false, [], true, 500))).toMatchObject({ parts: [{ id: "copy", follow: ["w"] }] });
    const wider2 = undoFor({ type: "shape.update", shapeId: "copy", w: 700 }, withNote([], "yellow", false, [], true, 500))!;
    expect(messageFor(wider2.step, withNote([], "yellow", false, [], true, 700))).toMatchObject({ parts: [{ id: "copy", own: { w: 500 } }] });
    // Adding a copy is undone with everything in it.
    expect(messageFor({ kind: "itemsDelete", itemIds: ["copy"] }, withNote([], "yellow", false))).toEqual({
      type: "items.delete",
      itemIds: ["copy", "mine", "tasks"],
    });
  });

  it("takes the names a page brought away with it, and brings them back as they were by then", () => {
    const colours = [{ id: "b", name: "Brand", value: "#ff0000" }];
    const step = { kind: "itemsDelete", itemIds: ["s1"], colours } as const;
    const state = on(shape({}));
    expect(messageFor({ ...step, itemIds: ["s1"], colours }, state)).toEqual({ type: "items.delete", itemIds: ["s1"], colourIds: ["b"] });
    const renamed = [{ ...colours[0]!, name: "House red" }];
    const redo = inverse({ ...step, itemIds: ["s1"], colours }, { ...state, canvas: { colours: renamed } as unknown as Canvas })!;
    expect(redo).toEqual({ kind: "itemsRestore", itemIds: ["s1"], colours: renamed });
    expect(messageFor(redo, on(shape({ id: "gone" })))).toEqual({ type: "items.restore", itemIds: ["s1"], colours: renamed });
    expect(inverse(redo, on(shape({ id: "gone" })))).toEqual({ kind: "itemsDelete", itemIds: ["s1"], colours: renamed });
    expect(inverse({ ...step, itemIds: ["s1"], colours }, on(shape({ id: "gone" })))).toMatchObject({ colours });
  });

  it("undoes a colour with the name it comes from, and leaves one from that name already", () => {
    const named = (extra: Partial<Shape> = {}) => on(shape({ fill: "#ff0000", fillName: "brand", ...extra }));
    const undo = undoFor({ type: "shape.update", shapeId: "s1", fill: "#00ff00" }, named())!.step;
    expect(undo).toEqual({ kind: "shape", shapeId: "s1", fields: { fill: "#ff0000", fillName: "brand" } });
    const plain = on(shape({ fill: "#00ff00" }));
    expect(messageFor(undo, plain)).toEqual({ type: "shape.update", shapeId: "s1", fill: "#ff0000", fillName: "brand" });
    expect(inverse(undo, plain)).toEqual({ kind: "shape", shapeId: "s1", fields: { fill: "#00ff00", fillName: null } });
    // The name's colour is another one by now: nothing to do.
    expect(messageFor(undo, named({ fill: "#0000ff" }))).toBe("unchanged");
    // The same colour, but from no name any more.
    expect(messageFor(undo, on(shape({ fill: "#ff0000" })))).toMatchObject({ fillName: "brand" });
    // Taking a name off a colour that stays is undone too.
    expect(undoFor({ type: "shape.update", shapeId: "s1", fillName: null }, named())!.step).toEqual(undo);
  });

  it("undoes a frame's own value for a named colour, and leaves its others as they are by then", () => {
    const framed = (ownColours: Record<string, string> | null) => on(shape({ type: "frame", ownColours }));
    const undo = undoFor({ type: "shape.update", shapeId: "s1", ownColours: { b: "#0000ff" } }, framed(null))!;
    expect(undo).toEqual({ step: { kind: "shape", shapeId: "s1", fields: { ownColours: { b: null } } }, label: "frame colours" });
    const since = framed({ b: "#0000ff", i: "#222222" });
    expect(messageFor(undo.step, since)).toEqual({ type: "shape.update", shapeId: "s1", ownColours: { b: null } });
    expect(messageFor(undo.step, framed({ i: "#222222" }))).toBe("unchanged");
    expect(inverse(undo.step, since)).toEqual({ kind: "shape", shapeId: "s1", fields: { ownColours: { b: "#0000ff" } } });
  });

  it("undoes a linked copy's own values, and a reset of them", () => {
    const withOwn = (own: OwnField[], ownColours: Record<string, string> | null, component = true) => {
      const all = linked([], "Plan", component);
      const copy = all.shapes.get("copy")!;
      (all.shapes as Map<string, Shape>).set("copy", { ...copy, ownColours, parts: { ...copy.parts, card: { id: "copy", own } } });
      return all;
    };
    const undo = undoFor({ type: "shape.update", shapeId: "copy", ownColours: { b: "#0000ff" } }, withOwn([], null))!.step;
    expect(messageFor(undo, withOwn(["ownColours"], { b: "#0000ff" }))).toMatchObject({
      type: "component.own",
      parts: [{ id: "copy", follow: ["ownColours"] }],
    });
    expect(messageFor(undo, withOwn(["ownColours"], { b: "#0000ff" }, false))).toMatchObject({ type: "shape.update", ownColours: { b: null } });
    const reset = undoFor(
      { type: "component.own", shapeId: "copy", parts: [{ id: "copy", follow: ["ownColours"] }] },
      withOwn(["ownColours"], { b: "#0000ff" }),
    )!;
    // The component's own by then goes, as the copy's had only the one.
    expect(messageFor(reset.step, withOwn([], { i: "#222222" }))).toMatchObject({ parts: [{ id: "copy", own: { ownColours: { i: null, b: "#0000ff" } } }] });
  });

  it("undoes a linked copy's own colour with its name", () => {
    const withFill = (own: OwnField[], fill: string, fillName: string | null, component = true) => {
      const all = linked(own, "Plan", component);
      (all.shapes as Map<string, Shape>).set("mine", shape({ id: "mine", fill, fillName }));
      return all;
    };
    const first = undoFor({ type: "shape.update", shapeId: "mine", fill: "#ff0000", fillName: "brand" }, withFill([], "#00ff00", null))!.step;
    expect(first).toMatchObject({ kind: "own", parts: [{ follow: ["fill"], was: { fill: "#00ff00", fillName: null } }] });
    expect(messageFor(first, withFill(["fill"], "#ff0000", "brand"))).toEqual({
      type: "component.own",
      shapeId: "copy",
      parts: [{ id: "mine", own: {}, follow: ["fill"] }],
    });
    const redo = inverse(first, withFill(["fill"], "#ff0000", "brand"))!;
    expect(messageFor(redo, withFill([], "#00ff00", null))).toMatchObject({ parts: [{ own: { fill: "#ff0000", fillName: "brand" } }] });
    // Detached since: the colour goes back itself, with its name.
    expect(messageFor(first, withFill(["fill"], "#ff0000", "brand", false))).toEqual({
      type: "shape.update",
      shapeId: "mine",
      fill: "#00ff00",
      fillName: null,
      ...FILL_DEFAULTS,
    });
    const reset = undoFor({ type: "component.own", shapeId: "copy", parts: [{ id: "mine", follow: ["fill"] }] }, withFill(["fill"], "#ff0000", "brand"))!;
    expect(reset.step).toMatchObject({ parts: [{ own: { fill: "#ff0000", fillName: "brand" } }] });
  });

  it("undoes making a component and detaching a copy, and redoes them", () => {
    const made = undoFor({ type: "component.make", shapeId: "card" }, linked([], "Plan", false))!.step;
    expect(messageFor(made, linked([]))).toEqual({ type: "component.unmake", shapeId: "card" });
    expect(messageFor(made, linked([], "Plan", false))).toBe("unchanged");
    expect(messageFor(inverse(made, linked([]))!, linked([], "Plan", false))).toEqual({ type: "component.make", shapeId: "card" });
    const detached = undoFor({ type: "component.detach", shapeId: "copy" }, linked([]))!.step;
    expect(messageFor(detached, linked([]))).toBe("unchanged");
    expect(messageFor(detached, on(shape({ id: "copy", type: "frame" })))).toEqual({ type: "component.attach", shapeId: "copy" });
    expect(messageFor(inverse(detached, linked([]))!, linked([]))).toEqual({ type: "component.detach", shapeId: "copy" });
  });
});

describe("pictures", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const picture = (extra: Partial<CanvasImage> = {}): CanvasImage => ({
    id: "i1",
    canvasId: "c1",
    x: 10,
    y: 20,
    w: 400,
    h: 300,
    file: `${"a".repeat(64)}.png`,
    name: "Plan.png",
    z: 0,
    createdBy: "Ann",
    createdAt: at,
    updatedBy: "Ann",
    updatedAt: at,
    ...extra,
  });
  const on = (image: CanvasImage | null) => state([], CANVAS, "Ann", [], [], [], [], [], [], [], image ? [image] : []);

  it("undoes a move and a resize by setting them back, both coordinates and both sizes together", () => {
    expect(undoFor({ type: "image.update", imageId: "i1", x: 50, y: 60 }, on(picture()))).toEqual({
      step: { kind: "image", imageId: "i1", fields: { x: 10, y: 20 } },
      label: "move picture",
    });
    expect(undoFor({ type: "image.update", imageId: "i1", w: 800, h: 600 }, on(picture()))).toEqual({
      step: { kind: "image", imageId: "i1", fields: { w: 400, h: 300 } },
      label: "resize picture",
    });
    expect(messageFor({ kind: "image", imageId: "i1", fields: { x: 99, w: 500 } }, on(picture()))).toEqual({
      type: "image.update",
      imageId: "i1",
      x: 99,
      y: 20,
      w: 500,
      h: 300,
    });
    expect(messageFor({ kind: "image", imageId: "i1", fields: { x: 10 } }, on(picture()))).toBe("unchanged");
  });

  it("undoes deleting by bringing it back, and redoes by deleting again", () => {
    expect(undoFor({ type: "image.delete", imageId: "i1" }, on(picture()))).toEqual({ step: { kind: "imageRestore", imageId: "i1" }, label: "delete picture" });
    expect(messageFor({ kind: "imageRestore", imageId: "i1" }, on(picture()))).toBe("unchanged");
    expect(messageFor({ kind: "imageRestore", imageId: "i1" }, on(null))).toEqual({ type: "image.restore", imageId: "i1" });
    expect(inverse({ kind: "imageRestore", imageId: "i1" }, on(null))).toEqual({ kind: "imageDelete", imageId: "i1" });
  });

  it("undoes choosing a background picture", () => {
    expect(undoFor({ type: "canvas.options", canvasId: "c1", wallpaper: "aurora" }, on(null))).toEqual({
      step: { kind: "options", canvasId: "c1", options: { wallpaper: null } },
      label: "background picture",
    });
  });
});

describe("named colours", () => {
  const brand = { id: "b", name: "Brand", value: "#ff0000" };
  const having = (...colours: (typeof brand)[]) => state([], { ...CANVAS, colours });

  it("undoes naming one by deleting it, and redoes it with the same id, for what had it", () => {
    const undo = undoFor({ type: "colour.put", colour: brand, use: "everywhere" }, having())!;
    expect(undo).toEqual({ step: { kind: "colourDelete", colourId: "b" }, label: "name colour" });
    expect(messageFor(undo.step, having(brand))).toEqual({ type: "colour.delete", colourId: "b" });
    expect(messageFor(undo.step, having())).toBe("unchanged");
    expect(messageFor(inverse(undo.step, having(brand))!, having())).toEqual({ type: "colour.put", colour: brand });
  });

  it("undoes changing, renaming and deleting one", () => {
    const blue = { ...brand, value: "#0000ff" };
    const undo = undoFor({ type: "colour.put", colour: blue }, having(brand))!;
    expect(undo).toEqual({ step: { kind: "colour", colour: brand }, label: "change colour" });
    expect(messageFor(undo.step, having(blue))).toEqual({ type: "colour.put", colour: brand });
    expect(messageFor(undo.step, having(brand))).toBe("unchanged");
    expect(inverse(undo.step, having(blue))).toEqual({ kind: "colour", colour: blue });
    expect(undoFor({ type: "colour.put", colour: { ...brand, name: "Ink" } }, having(brand))!.label).toBe("rename colour");
    expect(undoFor({ type: "colour.delete", colourId: "b" }, having(brand))).toEqual({ step: { kind: "colour", colour: brand }, label: "delete colour" });
    expect(undoFor({ type: "colour.delete", colourId: "b" }, having())).toBeNull();
  });
});

describe("hiding and locking items", () => {
  const canvas = { ...CANVAS, hiddenItems: ["a"], lockedItems: ["b"] };
  it("undoes only what changed, each item to what it was", () => {
    const entry = undoFor(
      {
        type: "items.flags",
        items: [
          { id: "a", hidden: true },
          { id: "b", hidden: true },
          { id: "c", hidden: true },
        ],
      },
      state([], canvas),
    );
    expect(entry).toEqual({
      step: {
        kind: "flags",
        canvasId: "c1",
        items: [
          { id: "b", hidden: false },
          { id: "c", hidden: false },
        ],
      },
      label: "hide",
    });
    const after = state([], { ...canvas, hiddenItems: ["a", "b", "c"] });
    expect(messageFor(entry!.step, after)).toEqual({ type: "items.flags", items: (entry!.step as { items: unknown }).items });
    expect(messageFor(entry!.step, state([], canvas))).toBe("unchanged");
  });
});

describe("a frame's layout", () => {
  const layout = { direction: "column", gap: 24, padding: 24, align: "start", length: "fit", justify: "start", wrap: false } as const;
  const frame = (extra: Partial<Shape>) => ({ id: "f", type: "frame", x: 0, y: 0, w: 400, h: 300, layout: null, ...extra }) as Shape;
  const inside = (x: number) => ({ id: "a", x, y: 5 }) as Shape;
  const on = (...shapes: Shape[]) => state([], CANVAS, "Ann", [], [], [], [], [], [], [], [], shapes);
  it("is undone with the places it moved, and redone", () => {
    const undo = inverse({ kind: "layout", shapeId: "f", layout, items: [{ id: "a", x: 0, y: 0 }] }, on(frame({}), inside(90)))!;
    expect(undo).toEqual({ kind: "layout", shapeId: "f", layout: null, w: 400, h: 300, items: [{ id: "a", x: 90, y: 5 }] });
    const laid = on(frame({ layout, h: 98 }), inside(24));
    expect(messageFor(undo, laid)).toEqual({ type: "frame.layout", shapeId: "f", layout: null, w: 400, h: 300, items: [{ id: "a", x: 90, y: 5 }] });
    expect(inverse(undo, laid)).toMatchObject({ layout, h: 98, items: [{ id: "a", x: 24 }] });
    expect(messageFor(undo, on(frame({})))).toBe("unchanged");
  });
});
