import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type ClientMessage, LIMITS, type ServerMessage, type Thread } from "../shared/protocol.js";
import { type Message, type Person, sessionOf, TestServer } from "./testkit.js";

/**
 * People's messages about comments and threads (threadMessages.ts), over real connections to the whole
 * server: who's told, what's saved, what the history says and who's refused. The rules themselves,
 * such as what a comment may hold, are tested in threads.test.ts.
 */

let server: TestServer;
let adasToken: string;
beforeAll(async () => {
  server = await TestServer.start();
  adasToken = (await server.tokens({ Ada: "comment" })).Ada!;
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const at = (x: number, y: number) => ({ x, y, objectId: null, zoom: 1 });
const errorOf = (msg: ServerMessage) => (msg.type === "error" ? msg.message : `no error, but ${msg.type}`);
const typesSince = (person: Person, from: number) => person.messages.slice(from).map((m) => m.type);
/** The history's lines a person was sent since a mark(). */
const lines = (person: Person, from: number) => person.messages.slice(from).flatMap((m) => (m.type === "history.add" ? [m.entry] : []));

async function changed(answer: Promise<ServerMessage>): Promise<Thread> {
  const msg = await answer;
  if (msg.type !== "thread.upsert") throw new Error(JSON.stringify(msg));
  return msg.thread;
}
const start = (person: Person, body = "Is this right?", x = 10, y = 20) => changed(person.ask({ type: "thread.create", body, anchor: at(x, y) }));
const reply = (person: Person, thread: Thread, body: string, parentId: string | null = null) =>
  changed(person.ask({ type: "comment.add", threadId: thread.id, parentId, body }));

/** Olga's canvas, with Bo and Eve on it. */
async function together() {
  const canvasId = await server.canvas("Olga");
  const [bo, eve] = [await server.person("Bo", canvasId), await server.person("Eve", canvasId)];
  return { canvasId, bo, eve };
}
/** A canvas's threads, as someone opening it now is told, oldest first. */
async function opened(canvasId: string): Promise<Thread[]> {
  const visitor = await server.person("Visitor", canvasId);
  const { threads } = await visitor.sees("snapshot");
  visitor.leave();
  return threads.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

describe("a comment", () => {
  it("starts a thread, for everyone on the canvas and the dashboard's counts, and is recorded", async () => {
    const { canvasId, bo, eve } = await together();
    const [elsewhere, dashboard] = [await server.person("Kim", await server.canvas("Olga")), await server.person("Lea")];
    await Promise.all([bo, eve, elsewhere, dashboard].map((p) => p.settled()));
    const [b, e, k, l] = [bo, eve, elsewhere, dashboard].map((p) => p.mark()) as [number, number, number, number];

    const thread = await start(bo);
    expect(thread).toMatchObject({ canvasId, resolved: false, anchor: at(10, 20), comments: [{ author: "Bo", body: "Is this right?", parentId: null }] });
    const told = await eve.sees("thread.upsert", undefined, e);
    expect(told.thread).toEqual(thread);
    expect(told).not.toHaveProperty("requestId");
    await bo.settled();
    expect(typesSince(bo, b).filter((t) => t === "thread.upsert")).toHaveLength(1); // told once: by the answer
    expect(lines(bo, b)).toMatchObject([{ type: "thread.created", by: "Bo", threadId: thread.id, subject: "Is this right?", at: thread.createdAt }]);
    const { canvases } = await dashboard.sees("canvases", (m) => JSON.stringify(m).includes(canvasId), l);
    expect(canvases.find((c) => c.id === canvasId)).toMatchObject({ threads: 1, open: 1 });
    await elsewhere.settled();
    expect(typesSince(elsewhere, k)).toEqual(["ok"]);
    expect(await opened(canvasId)).toEqual([thread]);
  });

  it("is a reply to the thread or to a comment, and its writer isn't typing any more", async () => {
    const { bo, eve } = await together();
    const thread = await start(bo);
    eve.send({ type: "typing", threadId: thread.id });
    await bo.sees("typing", (m) => m.typing[thread.id]?.includes("Eve") === true);
    await bo.settled();
    const from = bo.mark();
    const first = await reply(eve, thread, "Yes,\nit is");
    await bo.sees("typing", (m) => !m.typing[thread.id], from);
    const second = await reply(bo, thread, "Thanks", first.comments[1]!.id);
    expect(second.comments.map((c) => [c.author, c.body, c.parentId])).toEqual([
      ["Bo", "Is this right?", null],
      ["Eve", "Yes,\nit is", null],
      ["Bo", "Thanks", first.comments[1]!.id],
    ]);
    await bo.settled();
    const added = { type: "comment.added", threadId: thread.id, subject: "Is this right?" };
    expect(lines(bo, from)).toMatchObject([
      { ...added, by: "Eve", to: "Yes, it is", at: second.comments[1]!.createdAt },
      { ...added, by: "Bo", to: "Thanks", at: second.comments[2]!.createdAt },
    ]);
  });

  it("is edited by its author only, and an edit that changes nothing tells nobody", async () => {
    const { bo, eve } = await together();
    const thread = await start(bo);
    const edit = (person: Person, body: string) => person.ask({ type: "comment.edit", threadId: thread.id, commentId: thread.comments[0]!.id, body });
    await eve.settled();
    const from = eve.mark();
    expect(errorOf(await edit(eve, "No"))).toBe("You can only edit your own comments.");
    expect((await edit(bo, "Is this right?")).type).toBe("ok");
    await eve.settled();
    expect(typesSince(eve, from)).toEqual(["error", "ok"]);
    const edited = await changed(edit(bo, "Is this wrong?"));
    expect(edited.comments[0]).toMatchObject({ body: "Is this wrong?" });
    expect((await eve.sees("thread.upsert", undefined, from)).thread).toEqual(edited);
    await eve.settled();
    const at = edited.comments[0]!.editedAt;
    expect(lines(eve, from)).toMatchObject([{ type: "comment.edited", by: "Bo", subject: "Is this wrong?", to: "Is this wrong?", at }]);
  });

  it("is liked and unliked by anyone, without a line in the history", async () => {
    const { bo, eve } = await together();
    const thread = await start(bo);
    await bo.settled();
    const from = bo.mark();
    const like = () => changed(eve.ask({ type: "comment.like", threadId: thread.id, commentId: thread.comments[0]!.id }));
    expect((await like()).comments[0]!.likes).toEqual(["Eve"]);
    expect((await bo.sees("thread.upsert", undefined, from)).thread.comments[0]!.likes).toEqual(["Eve"]);
    expect((await like()).comments[0]!.likes).toEqual([]);
    await bo.settled();
    expect(lines(bo, from)).toEqual([]);
  });

  it("with replies leaves its place when it's deleted, and gets its words back", async () => {
    const { canvasId, bo, eve } = await together();
    const thread = await start(bo);
    await reply(eve, thread, "Yes", thread.comments[0]!.id);
    await eve.settled();
    const from = eve.mark();
    const about = { threadId: thread.id, commentId: thread.comments[0]!.id };
    expect(errorOf(await eve.ask({ type: "comment.delete", ...about }))).toBe("You can only delete your own comments.");
    const without = await changed(bo.ask({ type: "comment.delete", ...about }));
    expect(without.comments.map((c) => [c.body, c.deleted])).toEqual([
      ["", true],
      ["Yes", false],
    ]);
    expect((await bo.ask({ type: "comment.delete", ...about })).type).toBe("ok"); // already deleted
    expect(errorOf(await eve.ask({ type: "comment.restore", ...about }))).toBe("You can only bring back comments you deleted.");
    const back = await changed(bo.ask({ type: "comment.restore", ...about }));
    expect(back.comments.map((c) => [c.body, c.deleted])).toEqual([
      ["Is this right?", false],
      ["Yes", false],
    ]);
    expect(errorOf(await bo.ask({ type: "comment.restore", ...about }))).toBe("That comment can no longer be brought back."); // once
    await eve.settled();
    const { threadId } = about;
    expect(lines(eve, from)).toMatchObject([
      { type: "comment.deleted", by: "Bo", threadId, subject: "Is this right?" }, // what it said before
      { type: "comment.restored", by: "Bo", threadId, subject: "Is this right?" },
    ]);
    expect(await opened(canvasId)).toEqual([back]);
  });

  it("that's the last in its thread takes the thread with it, and brings it back", async () => {
    const { canvasId, bo, eve } = await together();
    const thread = await start(bo);
    await eve.settled();
    const from = eve.mark();
    const about = { threadId: thread.id, commentId: thread.comments[0]!.id };
    expect(await bo.ask({ type: "comment.delete", ...about })).toMatchObject({ type: "thread.remove", threadId: thread.id, by: "Bo" });
    expect(await eve.sees("thread.remove", undefined, from)).toEqual({ type: "thread.remove", threadId: thread.id, by: "Bo" });
    expect(await opened(canvasId)).toEqual([]);
    expect(errorOf(await eve.ask({ type: "comment.add", threadId: thread.id, parentId: null, body: "Yes" }))).toBe("That thread no longer exists.");
    // Only from the canvas it was on, and for its own thread.
    const elsewhere = await server.person("Bo", await server.canvas("Olga"));
    for (const asked of [elsewhere.ask({ type: "comment.restore", ...about }), bo.ask({ type: "comment.restore", ...about, threadId: "another" })])
      expect(errorOf(await asked)).toBe("That comment can no longer be brought back.");
    const back = await changed(bo.ask({ type: "comment.restore", ...about }));
    expect(back).toMatchObject({ id: thread.id, comments: thread.comments });
    expect((await eve.sees("thread.upsert", undefined, from)).thread).toEqual(back);
    await eve.settled();
    expect(lines(eve, from).map((l) => [l.type, l.subject])).toEqual([
      ["thread.deleted", "Is this right?"],
      ["thread.restored", "Is this right?"],
    ]);
  });

  it("that asks an assistant is posted, and says why none can answer", async () => {
    const { bo, eve } = await together();
    const from = bo.mark();
    const thread = await start(bo, "@Claude, is this right?");
    const why = "This server can't use API keys, so Claude can't answer here. Your comment was posted.";
    expect(await bo.sees("error", undefined, from)).toEqual({ type: "error", message: why });
    const again = bo.mark();
    await reply(bo, thread, "@Claude?");
    expect(await bo.sees("error", undefined, again)).toEqual({ type: "error", message: why });
    await eve.settled();
    expect(typesSince(eve, 0)).not.toContain("error");
  });

  it("that mentions its writer's own agent waits for it, and reopens the thread", async () => {
    const canvasId = await server.canvas("Olga");
    const [ada, bo] = [await server.signedIn("Ada", canvasId), await server.person("Bo", canvasId)];
    const headers = { "content-type": "application/json", origin: server.url, cookie: sessionOf("Ada") };
    const made = await fetch(`${server.url}/api/tokens`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Cursor", scope: "comment", handle: "Cursor" }),
    });
    const { token } = (await made.json()) as { token: string };
    const [cursor, other] = [await server.assistant(token), await server.assistant(adasToken)];
    const mentions = async (agent = cursor) => JSON.stringify(await agent.call("get_mentions", { canvasId, waitSeconds: 0 }));

    const thread = await start(ada, "@Cursor, look at this");
    await ada.settled();
    expect(await mentions()).toContain(thread.comments[0]!.id);
    await changed(bo.ask({ type: "thread.resolve", threadId: thread.id, resolved: true }));
    await reply(bo, thread, "@Cursor, and this"); // not Bo's agent
    await bo.settled();
    expect((await opened(canvasId))[0]!.resolved).toBe(true);
    await ada.settled();
    const from = bo.mark();
    const asked = await reply(ada, thread, "@Cursor, once more");
    await bo.settled();
    expect((await opened(canvasId))[0]!.resolved).toBe(false);
    expect(lines(bo, from).map((l) => [l.type, l.by])).toEqual([
      ["comment.added", "Ada"],
      ["thread.reopened", "Ada"],
    ]);
    const waiting = await mentions();
    expect(waiting).toContain(asked.comments.at(-1)!.id);
    expect(await mentions(other)).not.toContain(asked.comments.at(-1)!.id);
    await Promise.all([cursor.leave(), other.leave()]);
  });
});

describe("a thread", () => {
  it("is resolved and reopened by anyone, and only a change is told and recorded", async () => {
    const { bo, eve } = await together();
    const thread = await start(bo);
    const resolve = (resolved: boolean) => eve.ask({ type: "thread.resolve", threadId: thread.id, resolved });
    await bo.settled();
    const from = bo.mark();
    expect((await resolve(false)).type).toBe("ok");
    const resolved = await changed(resolve(true));
    expect(resolved).toMatchObject({ resolved: true, resolvedBy: "Eve" });
    expect((await resolve(true)).type).toBe("ok");
    const reopened = await changed(resolve(false));
    await bo.settled();
    expect(typesSince(bo, from).filter((t) => t === "thread.upsert")).toHaveLength(2);
    expect(lines(bo, from)).toMatchObject([
      { type: "thread.resolved", by: "Eve", threadId: thread.id, subject: "Is this right?", at: resolved.events.at(-1)!.at },
      { type: "thread.reopened", by: "Eve", threadId: thread.id, at: reopened.events.at(-1)!.at },
    ]);
  });

  it("is moved by whoever started it or the canvas's owner", async () => {
    const { canvasId, bo, eve } = await together();
    const olga = await server.person("Olga", canvasId);
    const thread = await start(bo);
    const move = (person: Person, x: number) => person.ask({ type: "thread.move", threadId: thread.id, anchor: at(x, 20) });
    await eve.settled();
    const from = eve.mark();
    expect(errorOf(await move(eve, 50))).toMatch(/^Only the person who started this thread/);
    expect((await changed(move(bo, 10))).events).toEqual([]); // where it was: only the sender is answered
    await eve.settled();
    expect(typesSince(eve, from)).toEqual(["error", "ok"]);
    expect((await changed(move(bo, 50))).anchor).toEqual(at(50, 20));
    const moved = await changed(move(olga, 60));
    await eve.settled();
    expect(typesSince(eve, from).filter((t) => t === "thread.upsert")).toHaveLength(2);
    expect(lines(eve, from)).toMatchObject([
      { type: "thread.moved", by: "Bo", threadId: thread.id, subject: "Is this right?" },
      { type: "thread.moved", by: "Olga", at: moved.events.at(-1)!.at },
    ]);
  });

  it("is resolved with others in one message and one line, those of another canvas left out", async () => {
    const { bo, eve } = await together();
    const elsewhere = await server.person("Kim", await server.canvas("Olga"));
    const [one, two, three, other] = [await start(bo), await start(bo, "Two"), await start(bo, "Three"), await start(elsewhere)];
    const ids = [one.id, two.id, three.id, other.id, "nothing"];
    const all = async (threadIds: string[], resolved?: boolean) => {
      const answer = await bo.ask({ type: "threads.resolve", threadIds, ...(resolved !== undefined && { resolved }) });
      if (answer.type !== "threads.upsert") throw new Error(JSON.stringify(answer));
      await bo.settled();
      return answer.threads.map((t) => [t.id, t.resolved]);
    };
    await changed(bo.ask({ type: "thread.resolve", threadId: one.id, resolved: true }));
    await eve.settled();
    const from = eve.mark();
    expect(await all(ids)).toEqual([
      [two.id, true],
      [three.id, true],
    ]);
    expect(await all(ids)).toEqual([]);
    expect(await all([two.id], false)).toEqual([[two.id, false]]);
    expect(await all([two.id, three.id], false)).toEqual([[three.id, false]]);
    expect(await all([two.id, three.id])).toHaveLength(2);
    expect(await all([two.id, three.id], false)).toHaveLength(2);
    expect(await all([two.id])).toEqual([[two.id, true]]);
    await eve.settled();
    expect(typesSince(eve, from).filter((t) => t === "threads.upsert")).toHaveLength(6);
    expect(lines(eve, from).map((l) => [l.type, l.by, l.count ?? l.subject])).toEqual([
      ["threads.resolved", "Bo", 2],
      ["thread.reopened", "Bo", "Two"],
      ["thread.reopened", "Bo", "Three"],
      ["threads.resolved", "Bo", 2],
      ["threads.reopened", "Bo", 2],
      ["thread.resolved", "Bo", "Two"],
    ]);
    await elsewhere.settled();
    expect(typesSince(elsewhere, 0)).not.toContain("threads.upsert");
  });

  it("can't be changed on a canvas someone else locked, from another canvas, or once it's gone", async () => {
    const { canvasId, bo } = await together();
    const [olga, elsewhere] = [await server.person("Olga", canvasId), await server.person("Bo", await server.canvas("Olga"))];
    const thread = await start(bo);
    const kept = await start(bo, "Kept");
    const about = (threadId: string) => ({ threadId, commentId: thread.comments[0]!.id });
    const changes = (threadId: string): ClientMessage[] => [
      { type: "comment.add", threadId, parentId: null, body: "More" },
      { type: "comment.edit", ...about(threadId), body: "Other" },
      { type: "comment.like", ...about(threadId) },
      { type: "comment.delete", ...about(threadId) },
      { type: "thread.resolve", threadId, resolved: true },
      { type: "thread.move", threadId, anchor: at(0, 0) },
    ];
    const gone = await start(bo, "Gone");
    const lost = { threadId: gone.id, commentId: gone.comments[0]!.id };
    await bo.ask({ type: "comment.delete", ...lost });
    for (const msg of changes(thread.id)) expect(errorOf(await elsewhere.ask(msg)), msg.type).toBe("That thread no longer exists.");
    for (const msg of changes("nothing")) expect(errorOf(await bo.ask(msg)), msg.type).toBe("That thread no longer exists.");

    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    const all: ClientMessage[] = [
      ...changes(thread.id),
      { type: "thread.create", body: "New", anchor: at(0, 0) },
      { type: "threads.resolve", threadIds: [thread.id] },
      { type: "comment.restore", ...lost },
    ];
    for (const msg of all) expect(errorOf(await bo.ask(msg)), msg.type).toMatch(/locked/);
    expect(await opened(canvasId)).toEqual([thread, kept]); // none of them did anything
    expect((await reply(olga, thread, "Mine")).comments).toHaveLength(2); // its owner still can
  });

  it("shows who's writing in it, to those who may", async () => {
    const { canvasId, bo, eve } = await together();
    const olga = await server.person("Olga", canvasId);
    const thread = await start(bo);
    const elsewhere = await start(await server.person("Kim", await server.canvas("Olga")));
    const typing = async (person: Person, threadId: string | null) => {
      const from = eve.mark();
      person.send({ type: "typing", threadId });
      await person.settled();
      await eve.settled();
      return eve.messages
        .slice(from)
        .filter((m): m is Message<"typing"> => m.type === "typing")
        .map((m) => m.typing);
    };
    expect(await typing(bo, thread.id)).toEqual([{ [thread.id]: ["Bo"] }]);
    expect(await typing(bo, thread.id)).toEqual([]); // still
    expect(await typing(bo, elsewhere.id)).toEqual([{}]); // not here: he's stopped
    expect(await typing(bo, "nothing")).toEqual([]);
    expect(await typing(bo, thread.id)).toHaveLength(1);
    expect(await typing(bo, null)).toEqual([{}]);
    await olga.ask({ type: "canvas.lock", canvasId, locked: true });
    expect(await typing(bo, thread.id)).toEqual([]);
    expect(await typing(olga, thread.id)).toEqual([{ [thread.id]: ["Olga"] }]);
  });

  it("is as it was after a restart, each change to it kept, and a deleted comment can still come back", async () => {
    const { canvasId, bo, eve } = await together();
    const threads: Thread[] = [];
    for (const body of ["Reply", "Edit", "Like", "Resolve", "Move", "Several", "Delete", "Restore"])
      threads.push(await start(await server.person("Bo", canvasId), body)); // each from an address of its own, for the rate limit
    const [replied, edited, liked, resolved, moved, several, deleted, restored] = threads as [Thread, Thread, Thread, Thread, Thread, Thread, Thread, Thread];
    const first = (thread: Thread) => ({ threadId: thread.id, commentId: thread.comments[0]!.id });
    await reply(eve, deleted, "Yes");
    await reply(eve, restored, "Yes");
    await reply(bo, replied, "More");
    await bo.ask({ type: "comment.edit", ...first(edited), body: "Edited" });
    await bo.ask({ type: "comment.like", ...first(liked) });
    await bo.ask({ type: "thread.resolve", threadId: resolved.id, resolved: true });
    await bo.ask({ type: "thread.move", threadId: moved.id, anchor: at(500, 500) });
    await bo.ask({ type: "threads.resolve", threadIds: [several.id] });
    await bo.ask({ type: "comment.delete", ...first(restored) });
    await bo.ask({ type: "comment.restore", ...first(restored) });
    await bo.ask({ type: "comment.delete", ...first(deleted) });
    const gone = await start(bo, "Gone");
    expect((await bo.ask({ type: "comment.delete", ...first(gone) })).type).toBe("thread.remove");
    await bo.settled();
    const before = await opened(canvasId);
    expect(before).toHaveLength(8);

    await server.restart();
    expect(await opened(canvasId)).toEqual(before);
    const again = await server.person("Bo", canvasId);
    expect((await changed(again.ask({ type: "comment.restore", ...first(deleted) }))).comments).toHaveLength(2);
    expect(await changed(again.ask({ type: "comment.restore", ...first(gone) }))).toMatchObject({ id: gone.id, comments: gone.comments });
    expect(errorOf(await again.ask({ type: "comment.restore", ...first(restored) }))).toBe("That comment can no longer be brought back.");
  }, 60_000);
});

it("a message that isn't as it should be changes nothing", async () => {
  const { canvasId, bo } = await together();
  const thread = await start(bo);
  const bad = [
    { type: "thread.create", body: " ", anchor: at(0, 0) },
    { type: "thread.create", body: "Here" },
    { type: "thread.resolve", threadId: thread.id, resolved: "yes" },
    { type: "thread.move", threadId: thread.id, anchor: { x: "0", y: 0 } },
    { type: "comment.add", threadId: thread.id, parentId: null, body: "x".repeat(LIMITS.bodyMax + 1) },
    { type: "comment.edit", threadId: thread.id, commentId: "nothing", body: "Other" },
    { type: "threads.resolve", threadIds: "all" },
  ] as unknown as ClientMessage[];
  for (const msg of bad) expect((await bo.ask(msg)).type, JSON.stringify(msg).slice(0, 80)).toBe("error");
  expect(await opened(canvasId)).toEqual([thread]);
});
