import { describe, expect, it } from "vitest";
import type { Anchor, Canvas, Comment, Thread } from "../shared/protocol.js";
import { type State, type Step, addedStep, inverse, messageFor, pushEntry, undoFor } from "./undo.js";

const ANCHOR: Anchor = { objectId: null, x: 0, y: 0, zoom: 1 };
const CANVAS: Canvas = { id: "c1", name: "Plan", template: "blank", createdAt: "2026-01-01T00:00:00.000Z", createdBy: "Ann", locked: false, thumbnail: null, robots: 0 };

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
const state = (threads: Thread[], canvas: Canvas | null = CANVAS, me = "Ann"): State => ({ me, threads: new Map(threads.map((t) => [t.id, t])), canvas });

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
    expect(undoFor({ type: "comment.like", threadId: "t1", commentId: "a" }, state([t1], CANVAS, "Bob"))).toMatchObject({ step: { liked: true }, label: "unlike" });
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
    expect(undoFor({ type: "thread.resolve", threadId: "t1", resolved: true }, s)).toEqual({ step: { kind: "resolve", threadIds: ["t1"], resolved: false }, label: "resolve" });
    expect(undoFor({ type: "threads.resolve", threadIds: ["t1", "t2"] }, s)).toEqual({ step: { kind: "resolve", threadIds: ["t1"], resolved: false }, label: "resolve all" });
    expect(undoFor({ type: "thread.move", threadId: "t1", anchor: { ...ANCHOR, x: 5 } }, s)).toEqual({ step: { kind: "move", threadId: "t1", anchor: ANCHOR }, label: "move" });
    expect(undoFor({ type: "canvas.rename", canvasId: "c1", name: "New" }, s)).toEqual({ step: { kind: "rename", canvasId: "c1", name: "Plan" }, label: "rename" });
    expect(undoFor({ type: "canvas.lock", canvasId: "c1", locked: true }, s)).toEqual({ step: { kind: "lock", canvasId: "c1", locked: false }, label: "lock" });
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
    expect(messageFor({ kind: "edit", threadId: "t1", commentId: "a", body: "Hi" }, s)).toEqual({ type: "comment.edit", threadId: "t1", commentId: "a", body: "Hi" });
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
    expect(messageFor({ kind: "resolve", threadIds: ["t1", "t2", "t3"], resolved: false }, s)).toEqual({ type: "threads.resolve", threadIds: ["t1", "t3"], resolved: false });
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
