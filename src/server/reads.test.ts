import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ServerMessage, Thread } from "../shared/protocol.js";
import { Person, sessionOf, TestServer } from "./testkit.js";

/** What people have read (reads.ts), over real connections: kept with an account, the same in all its browsers, and nobody else's business. */

let server: TestServer;
beforeAll(async () => {
  server = await TestServer.start();
  await server.tokens({ Ada: "comment", Bo: "comment" }); // makes them accounts
}, 60_000);
afterEach(() => server.clear());
afterAll(() => server?.stop());

const NOWHERE = { x: 0, y: 0, objectId: null, zoom: 1 };
const people: Person[] = [];
const ada = async (canvasId?: string) => {
  const person = await Person.connect(server.url, "Ada", canvasId, sessionOf("Ada"));
  people.push(person);
  return person;
};
afterEach(() => people.splice(0).forEach((p) => p.leave()));
const threadOf = (msg: ServerMessage): Thread => {
  if (msg.type !== "thread.upsert") throw new Error(JSON.stringify(msg));
  return msg.thread;
};
const start = async (person: Person, body: string) => threadOf(await person.ask({ type: "thread.create", body, anchor: NOWHERE }));
const readsOf = async (person: Person) => (await person.sees("reads")).reads;
const reads = (person: Person) => person.messages.filter((m) => m.type === "reads").length;

/** Olga's canvas with a thread of two comments. */
async function discussion() {
  const canvasId = await server.canvas("Olga");
  const olga = await server.person("Olga", canvasId);
  const { id } = threadOf(await olga.ask({ type: "thread.create", body: "First", anchor: NOWHERE }));
  await new Promise((done) => setTimeout(done, 5)); // at another time than the first
  const thread = threadOf(await olga.ask({ type: "comment.add", threadId: id, parentId: null, body: "Second" }));
  return { canvasId, olga, thread, last: thread.comments[1]!.createdAt };
}

describe("what someone has read", () => {
  it("is the same in all their browsers, and after a restart, and only they are told", async () => {
    const { since } = await readsOf(await ada()); // from now on, things are new for her
    const { canvasId, olga, thread, last } = await discussion();
    const [one, two] = [await ada(canvasId), await ada()];
    expect(since <= new Date().toISOString()).toBe(true);
    const bo = await Person.connect(server.url, "Bo", canvasId, sessionOf("Bo"));
    people.push(bo);
    const from = two.mark();
    expect(await one.ask({ type: "threads.read", read: { [thread.id]: last } })).toMatchObject({
      type: "reads",
      reads: { since, threads: { [thread.id]: last } },
    });
    expect((await two.sees("reads", () => true, from)).reads.threads).toEqual({ [thread.id]: last });
    await bo.settled();
    expect(reads(bo)).toBe(1); // his own, when he came
    await olga.settled();
    expect(reads(olga)).toBe(0);
    // Nothing more to it: only an answer.
    expect((await one.ask({ type: "threads.read", read: { [thread.id]: last } })).type).toBe("ok");

    await server.restart();
    expect(await readsOf(await ada(canvasId))).toEqual({ since, threads: { [thread.id]: last } });
  });

  it("takes only threads there are, and never what's still to come", async () => {
    const { canvasId, thread, last } = await discussion();
    const one = await ada(canvasId);
    const first = thread.comments[0]!.createdAt;
    expect(await one.ask({ type: "threads.read", read: { [thread.id]: first } })).toMatchObject({ reads: { threads: { [thread.id]: first } } });
    const read = { [thread.id]: "2999-01-01T00:00:00.000Z", nothing: last, constructor: last };
    expect(await one.ask({ type: "threads.read", read })).toMatchObject({ type: "reads", reads: { threads: { [thread.id]: last } } });
    for (const wrong of [null, [], "all", Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`t${i}`, last]))])
      expect((await one.ask({ type: "threads.read", read: wrong as unknown as Record<string, string> })).type).toBe("error");
    expect((await one.ask({ type: "threads.read", read: { [thread.id]: 5 as unknown as string } })).type).toBe("ok");
  });

  it("isn't kept for a typed name", async () => {
    const { canvasId, thread, last } = await discussion();
    const eve = await server.person("Eve", canvasId);
    expect((await eve.ask({ type: "threads.read", read: { [thread.id]: last } })).type).toBe("error");
    expect(reads(eve)).toBe(0);
  });

  it("goes with the canvas", async () => {
    const { canvasId, olga, thread, last } = await discussion();
    const one = await ada();
    await one.ask({ type: "threads.read", read: { [thread.id]: last } });
    await olga.ask({ type: "canvas.delete", canvasId });
    expect((await readsOf(await ada())).threads).not.toHaveProperty(thread.id);
  });
});

describe("what's new on the dashboard", () => {
  const ALL = { since: "2000-01-01T00:00:00.000Z", threads: {} };

  it("is counted for a typed name by what it says it has read, and again when that or the comments change", async () => {
    const { canvasId, olga, thread } = await discussion();
    const gus = await server.person("Gus");
    expect(await gus.ask({ type: "news.watch", reads: ALL })).toMatchObject({ type: "news", news: {} });
    const from = gus.mark();
    const asked = threadOf(await olga.ask({ type: "comment.add", threadId: thread.id, parentId: null, body: "And you, @gus?" }));
    expect((await gus.sees("news", () => true, from)).news).toEqual({ [canvasId]: 1 });
    // Something that isn't news to him isn't sent.
    const quiet = gus.mark();
    await olga.ask({ type: "comment.add", threadId: thread.id, parentId: null, body: "Or anyone" });
    await gus.settled();
    expect(gus.messages.slice(quiet).filter((m) => m.type === "news")).toEqual([]);
    const reads = { since: ALL.since, threads: { [thread.id]: asked.comments.at(-1)!.createdAt } };
    expect(await gus.ask({ type: "news.watch", reads })).toMatchObject({ type: "news", news: {} });
  });

  it("is counted by the account for someone who signed in, and goes down when they read on another device", async () => {
    await readsOf(await ada()); // from now on, things are new for her
    const { canvasId, olga, thread } = await discussion();
    const [dashboard, canvas] = [await ada(), await ada(canvasId)];
    const last = threadOf(await olga.ask({ type: "comment.add", threadId: thread.id, parentId: null, body: "@Ada?" })).comments.at(-1)!.createdAt;
    // What she says she's read doesn't count: the account knows.
    expect(await dashboard.ask({ type: "news.watch", reads: { since: "2999", threads: {} } })).toMatchObject({ news: { [canvasId]: 1 } });
    const from = dashboard.mark();
    await canvas.ask({ type: "threads.read", read: { [thread.id]: last } });
    expect((await dashboard.sees("news", () => true, from)).news).toEqual({});
  });

  it("is only for the dashboard, and refuses what isn't a list", async () => {
    const { canvasId, olga } = await discussion();
    expect((await olga.ask({ type: "news.watch", reads: ALL })).type).toBe("error");
    const gus = await server.person("Gus");
    const many = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`t${i}`, "2027"]));
    for (const reads of [
      undefined,
      null,
      [],
      { since: 1, threads: {} },
      { since: "", threads: [] },
      { since: "", threads: { a: 1 } },
      { since: "", threads: many },
    ])
      expect((await gus.ask({ type: "news.watch", reads } as never)).type).toBe("error");
    // Having left the dashboard, he's told no more.
    await gus.ask({ type: "news.watch", reads: ALL });
    gus.send({ type: "hello", author: "Gus", canvasId });
    await gus.sees("snapshot");
    const from = gus.mark();
    await start(olga, "Gus, @Gus!");
    await gus.settled();
    expect(gus.messages.slice(from).filter((m) => m.type === "news")).toEqual([]);
  });
});
