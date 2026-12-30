import { describe, expect, it } from "vitest";
import { DEFAULT_CANVAS_OPTIONS, LIMITS, type Anchor, type Canvas, type Thread } from "../shared/protocol.js";
import {
  UserError,
  addComment,
  cleanAnchor,
  cleanAuthor,
  cleanShownName,
  cleanBody,
  cleanColor,
  cleanRequestId,
  cleanThreadIds,
  createThread,
  deleteComment,
  deleteCommentKeeping,
  editComment,
  moveThread,
  resolveThreads,
  restoreComment,
  setResolved,
  toggleLike,
} from "./threads.js";

const ANCHOR: Anchor = { objectId: null, x: 10, y: 20, zoom: 1 };
const DEMO: Canvas = {
  id: "demo",
  name: "Demo canvas",
  template: "demo",
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: null,
  locked: false,
  thumbnail: null,
  robots: 0,
  hiddenItems: [],
  lockedItems: [],
  colours: [],
  ...DEFAULT_CANVAS_OPTIONS,
};

/** A thread by Ann, with comments added in order. Returns the thread and its comment ids, starter first. */
function threadWith(...replies: [author: string, parentIndex: number | null][]): { thread: Thread; ids: string[] } {
  const thread = createThread("Ann", "First", ANCHOR, DEMO);
  for (const [author, parentIndex] of replies) {
    const parentId = parentIndex === null ? null : thread.comments[parentIndex]!.id;
    addComment(thread, author, "Reply", parentId);
  }
  return { thread, ids: thread.comments.map((c) => c.id) };
}

describe("cleanShownName", () => {
  it("takes people and AI assistants, however long their person's name", () => {
    expect(cleanShownName(" Ann \u0007 Lee ")).toBe("Ann Lee");
    const longest = "A".repeat(LIMITS.authorMax);
    for (const name of [`OpenRouter (for ${longest})`, `✨ ${longest}'s assistant`]) expect(cleanShownName(name)).toBe(name);
  });

  it("refuses nothing, and far too much", () => {
    for (const bad of [undefined, "", "  ", "A".repeat(LIMITS.authorMax + 21)]) expect(() => cleanShownName(bad)).toThrow("Give a name");
  });
});

describe("cleanAuthor", () => {
  it("trims and collapses whitespace, and strips control characters", () => {
    expect(cleanAuthor("  Ann \u0007  Lee \n")).toBe("Ann Lee");
  });

  it("keeps names starting with ✨ for AI assistants", () => {
    expect(() => cleanAuthor("✨ Ada's assistant")).toThrow("kept for AI assistants");
    expect(cleanAuthor("Ada ✨")).toBe("Ada ✨");
  });

  it("keeps names like an assistant's reply's for them", () => {
    expect(() => cleanAuthor("Claude (for Ada)")).toThrow("kept for AI assistants' replies");
    expect(cleanAuthor("Claude")).toBe("Claude");
    expect(cleanAuthor("Ada (for now)")).toBe("Ada (for now)");
  });

  it.each([undefined, 42, "", "   ", "\u0001"])("rejects %j", (value) => {
    expect(() => cleanAuthor(value)).toThrow(UserError);
  });

  it("allows the maximum length and rejects one more", () => {
    expect(cleanAuthor("a".repeat(LIMITS.authorMax))).toHaveLength(LIMITS.authorMax);
    expect(() => cleanAuthor("a".repeat(LIMITS.authorMax + 1))).toThrow(UserError);
  });
});

describe("cleanColor", () => {
  it("is optional", () => {
    expect(cleanColor(undefined)).toBeNull();
    expect(cleanColor(null)).toBeNull();
  });

  it("accepts 6-digit hex and lowercases it", () => {
    expect(cleanColor("#A1B2C3")).toBe("#a1b2c3");
  });

  it.each(["red", "#abc", "#abcdefg", 123])("rejects %j", (value) => {
    expect(() => cleanColor(value)).toThrow(UserError);
  });
});

describe("cleanRequestId", () => {
  it("keeps a string up to the maximum length", () => {
    expect(cleanRequestId("r1")).toBe("r1");
    expect(cleanRequestId("a".repeat(LIMITS.requestIdMax))).toHaveLength(LIMITS.requestIdMax);
  });

  it.each([undefined, null, 42, {}, "", "a".repeat(LIMITS.requestIdMax + 1)])("leaves out %j without throwing", (value) => {
    expect(cleanRequestId(value)).toBeUndefined();
  });
});

describe("cleanThreadIds", () => {
  it("keeps the ids and removes duplicates", () => {
    expect(cleanThreadIds(["a", "b", "a"])).toEqual(["a", "b"]);
  });

  it("allows the maximum and rejects one more", () => {
    expect(cleanThreadIds(Array.from({ length: LIMITS.batchMax }, (_, i) => `t${i}`))).toHaveLength(LIMITS.batchMax);
    expect(() => cleanThreadIds(Array.from({ length: LIMITS.batchMax + 1 }, (_, i) => `t${i}`))).toThrow(UserError);
  });

  it.each([undefined, "a", [], [1], ["a", null]])("rejects %j", (value) => {
    expect(() => cleanThreadIds(value)).toThrow(UserError);
  });
});

describe("cleanBody", () => {
  it("trims and strips control characters, but keeps new lines", () => {
    expect(cleanBody("  one\ntwo\u0000 ")).toBe("one\ntwo");
  });

  it.each([undefined, "", "  \n "])("rejects %j", (value) => {
    expect(() => cleanBody(value)).toThrow(UserError);
  });

  it("allows the maximum length and rejects one more", () => {
    expect(cleanBody("a".repeat(LIMITS.bodyMax))).toHaveLength(LIMITS.bodyMax);
    expect(() => cleanBody("a".repeat(LIMITS.bodyMax + 1))).toThrow(UserError);
  });
});

describe("cleanAnchor", () => {
  it("is required", () => {
    expect(() => cleanAnchor(undefined)).toThrow("A comment needs a position on the canvas.");
    expect(() => cleanAnchor(null)).toThrow(UserError);
  });

  it("keeps a valid anchor, defaulting objectId and zoom to null", () => {
    expect(cleanAnchor({ x: 1, y: -2 })).toEqual({ objectId: null, x: 1, y: -2, zoom: null });
    expect(cleanAnchor({ objectId: "note", x: 1, y: 2, zoom: 2 })).toEqual({ objectId: "note", x: 1, y: 2, zoom: 2 });
  });

  it("drops unknown fields", () => {
    expect(cleanAnchor({ x: 1, y: 2, extra: "x" })).not.toHaveProperty("extra");
  });

  it.each([
    ["a string", "here"],
    ["no x", { y: 1 }],
    ["x not finite", { x: Infinity, y: 1 }],
    ["y not a number", { x: 1, y: "2" }],
    ["objectId not a string", { x: 1, y: 2, objectId: 5 }],
    ["objectId too long", { x: 1, y: 2, objectId: "a".repeat(LIMITS.objectIdMax + 1) }],
    ["zoom below the range", { x: 1, y: 2, zoom: LIMITS.zoomMin / 2 }],
    ["zoom above the range", { x: 1, y: 2, zoom: LIMITS.zoomMax * 2 }],
    ["zoom not finite", { x: 1, y: 2, zoom: NaN }],
  ])("rejects %s", (_name, value) => {
    expect(() => cleanAnchor(value)).toThrow(UserError);
  });
});

describe("createThread", () => {
  it("starts open, with one comment by the author", () => {
    const thread = createThread("Ann", "Hello", ANCHOR, DEMO);
    expect(thread).toMatchObject({ anchor: ANCHOR, resolved: false, resolvedBy: null, resolvedAt: null });
    expect(thread.comments).toHaveLength(1);
    expect(thread.comments[0]).toMatchObject({ author: "Ann", body: "Hello", parentId: null, deleted: false, likes: [] });
  });
});

describe("addComment", () => {
  it("adds a top-level comment or a reply", () => {
    const { thread, ids } = threadWith(["Bob", null], ["Cat", 0]);
    expect(thread.comments.map((c) => c.parentId)).toEqual([null, null, ids[0]]);
  });

  it("stops at the maximum number of comments in a thread", () => {
    const { thread } = threadWith();
    for (let i = 1; i < LIMITS.commentsPerThreadMax; i++) addComment(thread, "Bob", "More", null);
    expect(thread.comments).toHaveLength(LIMITS.commentsPerThreadMax);
    expect(() => addComment(thread, "Bob", "One too many", null)).toThrow(/This thread is full/);
  });

  it("rejects a reply to a comment that doesn't exist", () => {
    const { thread } = threadWith();
    expect(() => addComment(thread, "Bob", "Hi", "missing")).toThrow("That comment no longer exists.");
  });

  it("rejects a reply to a deleted comment", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    deleteComment(thread, "Ann", ids[0]); // has a reply, so it stays as a placeholder
    expect(() => addComment(thread, "Cat", "Hi", ids[0])).toThrow("You can't reply to a deleted comment.");
  });
});

describe("editComment", () => {
  it("changes the body and marks it edited", () => {
    const { thread, ids } = threadWith();
    editComment(thread, "Ann", ids[0], "Changed");
    expect(thread.comments[0]!.body).toBe("Changed");
    expect(thread.comments[0]!.editedAt).not.toBeNull();
  });

  it("doesn't mark it edited when the text is the same", () => {
    const { thread, ids } = threadWith();
    editComment(thread, "Ann", ids[0], "First");
    expect(thread.comments[0]!.editedAt).toBeNull();
  });

  it("only lets the author edit", () => {
    const { thread, ids } = threadWith();
    expect(() => editComment(thread, "Bob", ids[0], "Mine now")).toThrow("You can only edit your own comments.");
  });
});

describe("resolveThreads", () => {
  it("resolves the open threads, skips resolved and missing ones, and returns those it changed", () => {
    const open = threadWith().thread;
    const done = threadWith().thread;
    setResolved(done, "Bob", true);
    const changed = resolveThreads([open, undefined, done], "Cat");
    expect(changed).toEqual([open]);
    expect(open).toMatchObject({ resolved: true, resolvedBy: "Cat" });
    expect(done.resolvedBy).toBe("Bob");
    expect(done.events).toHaveLength(1);
  });

  it("returns nothing when there's nothing to resolve", () => {
    expect(resolveThreads([undefined], "Cat")).toEqual([]);
  });

  it("reopens resolved threads with resolved false, skipping open ones", () => {
    const open = threadWith().thread;
    const done = threadWith().thread;
    setResolved(done, "Bob", true);
    expect(resolveThreads([open, done], "Cat", false)).toEqual([done]);
    expect(done).toMatchObject({ resolved: false, resolvedBy: null });
    expect(done.events.at(-1)).toMatchObject({ type: "reopened", by: "Cat" });
  });
});

describe("setResolved", () => {
  it("records who resolved it, and clears that when reopened", () => {
    const { thread } = threadWith();
    setResolved(thread, "Bob", true);
    expect(thread).toMatchObject({ resolved: true, resolvedBy: "Bob" });
    expect(thread.resolvedAt).not.toBeNull();
    setResolved(thread, "Cat", false);
    expect(thread).toMatchObject({ resolved: false, resolvedBy: null, resolvedAt: null });
  });

  it("adds an event to the conversation each time it changes", () => {
    const { thread } = threadWith();
    expect(thread.events).toEqual([]);
    setResolved(thread, "Bob", true);
    setResolved(thread, "Cat", false);
    expect(thread.events.map((e) => [e.type, e.by])).toEqual([
      ["resolved", "Bob"],
      ["reopened", "Cat"],
    ]);
    expect(thread.events[1]!.at).toBe(thread.updatedAt);
  });

  it("adds no event when nothing changes", () => {
    const { thread } = threadWith();
    setResolved(thread, "Bob", false);
    setResolved(thread, "Bob", true);
    setResolved(thread, "Cat", true);
    expect(thread.events).toHaveLength(1);
  });

  it("keeps the original resolver when resolved again", () => {
    const { thread } = threadWith();
    setResolved(thread, "Bob", true);
    setResolved(thread, "Cat", true);
    expect(thread.resolvedBy).toBe("Bob");
  });

  it("rejects a value that isn't true or false", () => {
    const { thread } = threadWith();
    expect(() => setResolved(thread, "Bob", "yes")).toThrow(UserError);
  });
});

describe("toggleLike", () => {
  it("likes, then unlikes", () => {
    const { thread, ids } = threadWith();
    toggleLike(thread, "Bob", ids[0]);
    toggleLike(thread, "Cat", ids[0]);
    expect(thread.comments[0]!.likes).toEqual(["Bob", "Cat"]);
    toggleLike(thread, "Bob", ids[0]);
    expect(thread.comments[0]!.likes).toEqual(["Cat"]);
  });

  it("rejects liking a deleted comment", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    deleteComment(thread, "Ann", ids[0]);
    expect(() => toggleLike(thread, "Cat", ids[0])).toThrow("You can't like a deleted comment.");
  });
});

describe("deleteComment", () => {
  it("removes a comment without replies", () => {
    const { thread, ids } = threadWith(["Bob", null]);
    expect(deleteComment(thread, "Bob", ids[1])).toBe(true);
    expect(thread.comments.map((c) => c.id)).toEqual([ids[0]]);
  });

  it("leaves a placeholder for a comment with replies, clearing its text and likes", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    toggleLike(thread, "Bob", ids[0]);
    expect(deleteComment(thread, "Ann", ids[0])).toBe(true);
    expect(thread.comments[0]).toMatchObject({ id: ids[0], deleted: true, body: "", likes: [] });
    expect(thread.comments).toHaveLength(2);
  });

  it("removes placeholders left with no replies, up the chain", () => {
    // Ann ← Bob ← Cat: delete Ann and Bob (both placeholders), then Cat removes all three.
    const { thread, ids } = threadWith(["Bob", 0], ["Cat", 1]);
    deleteComment(thread, "Ann", ids[0]);
    deleteComment(thread, "Bob", ids[1]);
    expect(thread.comments.filter((c) => c.deleted)).toHaveLength(2);
    expect(deleteComment(thread, "Cat", ids[2])).toBe(false);
    expect(thread.comments).toEqual([]);
  });

  it("keeps a placeholder that still has other replies", () => {
    const { thread, ids } = threadWith(["Bob", 0], ["Cat", 0]);
    deleteComment(thread, "Ann", ids[0]);
    deleteComment(thread, "Bob", ids[1]);
    expect(thread.comments.map((c) => c.id)).toEqual([ids[0], ids[2]]);
  });

  it("says the thread is empty when its only comment goes", () => {
    const { thread, ids } = threadWith();
    expect(deleteComment(thread, "Ann", ids[0])).toBe(false);
  });

  it("lets someone delete their assistant's reply to them, but not another's", () => {
    const { thread, ids } = threadWith();
    addComment(thread, "Claude (for Ann)", "Done: it's blue now.", ids[0]);
    addComment(thread, "✨ Ann's assistant", "An earlier reply.", ids[0]);
    const [reply, older] = thread.comments.slice(-2).map((c) => c.id);
    expect(() => deleteComment(thread, "Bob", reply)).toThrow("You can only delete your own comments.");
    expect(deleteComment(thread, "Ann", reply)).toBe(true);
    expect(deleteComment(thread, "Ann", older)).toBe(true);
    expect(thread.comments.some((c) => c.id === reply || c.id === older)).toBe(false);
  });

  it("only lets the author delete", () => {
    const { thread, ids } = threadWith();
    expect(() => deleteComment(thread, "Bob", ids[0])).toThrow("You can only delete your own comments.");
  });

  it("does nothing to a comment that is already deleted", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    deleteComment(thread, "Ann", ids[0]);
    const before = structuredClone(thread);
    expect(deleteComment(thread, "Ann", ids[0])).toBe(true);
    expect(thread).toEqual(before);
  });
});

describe("moveThread", () => {
  const OWNED: Canvas = { ...DEMO, id: "00000000-0000-4000-8000-000000000001", createdBy: "Olu" };
  const TO: Anchor = { objectId: "sticky", x: 300, y: -40, zoom: 2.5 };

  it("lets the thread's starter move it, and records who and when", () => {
    const { thread } = threadWith(["Bob", 0]);
    expect(moveThread(thread, OWNED, "Ann", TO)).toBe(true);
    expect(thread.anchor).toEqual(TO);
    expect(thread.events).toEqual([{ type: "moved", by: "Ann", at: thread.updatedAt }]);
  });

  it("lets the canvas's owner move anyone's thread", () => {
    const { thread } = threadWith();
    expect(moveThread(thread, OWNED, "Olu", TO)).toBe(true);
    expect(thread.events[0]?.by).toBe("Olu");
  });

  it("refuses anyone else, including repliers, and anyone on the default canvas, which has no owner", () => {
    const { thread } = threadWith(["Bob", 0]);
    expect(() => moveThread(thread, OWNED, "Bob", TO)).toThrow(UserError);
    expect(() => moveThread(thread, DEMO, "Bob", TO)).toThrow(UserError);
    expect(thread.anchor).toEqual(ANCHOR);
    expect(thread.events).toEqual([]);
  });

  it("keeps a deleted starter's right to move it", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    deleteComment(thread, "Ann", ids[0]);
    expect(moveThread(thread, OWNED, "Ann", TO)).toBe(true);
  });

  it("keeps a pin on an item on a blank canvas, where people add notes and shapes", () => {
    const { thread } = threadWith();
    moveThread(thread, { ...OWNED, template: "blank" }, "Ann", { ...TO, objectId: "shape-1" });
    expect(thread.anchor.objectId).toBe("shape-1");
  });

  it("does nothing when the anchor is the same", () => {
    const { thread } = threadWith();
    expect(moveThread(thread, OWNED, "Ann", { ...ANCHOR })).toBe(false);
    expect(thread.events).toEqual([]);
  });
});

describe("deleteCommentKeeping and restoreComment", () => {
  const body = (thread: Thread) => thread.comments.map((c) => (c.deleted ? "(deleted)" : `${c.author}: ${c.body}`));

  it("keeps a removed reply and puts it back in its place", () => {
    const { thread, ids } = threadWith(["Bob", 0], ["Cat", 0]);
    const { remains, trash } = deleteCommentKeeping(thread, "Bob", ids[1]);
    expect(remains).toBe(true);
    expect(trash).toMatchObject({ id: ids[1], threadId: thread.id, canvasId: "demo", by: "Bob", thread: null });
    expect(thread.comments.map((c) => c.id)).toEqual([ids[0], ids[2]]);
    restoreComment(thread, trash!, "Bob");
    expect(thread.comments.map((c) => c.id)).toEqual(ids);
    expect(body(thread)).toEqual(["Ann: First", "Bob: Reply", "Cat: Reply"]);
  });

  it("gives a placeholder back its text and likes", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    toggleLike(thread, "Bob", ids[0]);
    const { trash } = deleteCommentKeeping(thread, "Ann", ids[0]);
    expect(body(thread)).toEqual(["(deleted)", "Bob: Reply"]);
    addComment(thread, "Cat", "Later", ids[1]); // a change since the delete is kept
    restoreComment(thread, trash!, "Ann");
    expect(body(thread)).toEqual(["Ann: First", "Bob: Reply", "Cat: Later"]);
    expect(thread.comments[0]!.likes).toEqual(["Bob"]);
  });

  it("keeps the whole thread when its last comment goes, and brings it back", () => {
    const { thread } = threadWith();
    setResolved(thread, "Bob", true);
    const { remains, trash } = deleteCommentKeeping(thread, "Ann", thread.comments[0]!.id);
    expect(remains).toBe(false);
    expect(trash!.thread).toMatchObject({ id: thread.id, resolved: true, comments: [{ body: "First" }] });
    const restored = restoreComment(undefined, trash!, "Ann");
    expect(restored).toMatchObject({ id: thread.id, resolved: true, comments: [{ author: "Ann", body: "First" }] });
  });

  it("brings back the deleted placeholders a reply's delete removed with it", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    deleteComment(thread, "Ann", ids[0]); // a placeholder now: it has Bob's reply
    const { trash } = deleteCommentKeeping(thread, "Bob", ids[1]);
    expect(trash!.removed.map((c) => c.id)).toEqual(ids);
    expect(trash!.thread).not.toBeNull(); // the thread went too
    expect(body(restoreComment(undefined, trash!, "Bob"))).toEqual(["(deleted)", "Bob: Reply"]);
  });

  it("makes a reply top-level when its parent has gone since", () => {
    const { thread, ids } = threadWith(["Bob", 0], ["Cat", 1], ["Dan", 0]);
    const { trash } = deleteCommentKeeping(thread, "Cat", ids[2]);
    deleteComment(thread, "Bob", ids[1]); // no replies left: removed
    restoreComment(thread, trash!, "Cat");
    expect(thread.comments.find((c) => c.id === ids[2])).toMatchObject({ parentId: null, body: "Reply" });
  });

  it("keeps nothing when the comment was already deleted", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    deleteComment(thread, "Ann", ids[0]);
    expect(deleteCommentKeeping(thread, "Ann", ids[0]).trash).toBeNull();
  });

  it("only lets whoever deleted it restore it, within the time kept", () => {
    const { thread, ids } = threadWith(["Bob", 0]);
    const { trash } = deleteCommentKeeping(thread, "Bob", ids[1]);
    expect(() => restoreComment(thread, trash!, "Cat")).toThrow("You can only bring back comments you deleted.");
    const later = Date.parse(trash!.at) + LIMITS.trashTtlMs + 1;
    expect(() => restoreComment(thread, trash!, "Bob", later)).toThrow("can no longer be brought back");
    expect(() => restoreComment(thread, undefined, "Bob")).toThrow("can no longer be brought back");
  });
});
