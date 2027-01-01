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
