import { describe, expect, it } from "vitest";
import { MAX_WAITING, MENTION_TTL_MS, MentionInbox, PICKED_TTL_MS } from "./mentionInbox.js";

const at = (threadId: string, canvasId = "c1", tokenId = "t1") => ({ tokenId, owner: "Ada", canvasId, threadId, commentId: `${threadId}-c` });

describe("MentionInbox", () => {
  it("gives a token its mentions once, oldest first, on a canvas if asked", () => {
    const inbox = new MentionInbox(() => 0);
    inbox.add(at("a"));
    inbox.add(at("b", "c2"));
    inbox.add(at("x", "c1", "other"));
    expect(inbox.take("t1", "c2").map((m) => m.threadId)).toEqual(["b"]);
    expect(inbox.take("t1").map((m) => m.threadId)).toEqual(["a"]);
    expect(inbox.take("t1")).toEqual([]);
  });

  it("waits for a new mention, and stops at the time limit or when aborted", async () => {
    const inbox = new MentionInbox();
    const waiting = inbox.wait("t1", undefined, 5000);
    setTimeout(() => inbox.add(at("late")), 20);
    expect((await waiting).map((m) => m.threadId)).toEqual(["late"]);
    expect(await inbox.wait("t1", undefined, 30)).toEqual([]);
    const stop = new AbortController();
    const aborted = inbox.wait("t1", undefined, 5000, stop.signal);
    stop.abort();
    expect(await aborted).toEqual([]);
  });

  it("clears a mention only for its own token, and when its agent replies in the thread", () => {
    const inbox = new MentionInbox(() => 0);
    const a = inbox.add(at("a"));
    inbox.add(at("b"));
    inbox.take("t1");
    expect(inbox.mark("other", a.id)).toBeNull();
    expect(inbox.mark("t1", a.id)?.threadId).toBe("a");
    expect(inbox.mark("t1", a.id)).toBeNull();
    expect(inbox.answered("Ada", "b").map((m) => m.threadId)).toEqual(["b"]);
  });

  it("drops old ones, telling which picked-up ones stopped", () => {
    let now = 0;
    const inbox = new MentionInbox(() => now);
    inbox.add(at("waiting"));
    inbox.add(at("picked", "c2"));
    inbox.take("t1", "c2");
    now = PICKED_TTL_MS;
    expect(inbox.sweep().map((m) => m.threadId)).toEqual(["picked"]);
    now = MENTION_TTL_MS;
    expect(inbox.sweep()).toEqual([]);
    expect(inbox.take("t1")).toEqual([]);
  });

  it("keeps at most MAX_WAITING per token", () => {
    const inbox = new MentionInbox(() => 0);
    for (let i = 0; i <= MAX_WAITING; i++) inbox.add(at(`t${i}`));
    const got = inbox.take("t1");
    expect(got).toHaveLength(MAX_WAITING);
    expect(got[0]!.threadId).toBe("t1");
  });
});
