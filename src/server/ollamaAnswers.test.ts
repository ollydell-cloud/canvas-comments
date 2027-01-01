import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ClientConfig } from "../shared/config.js";
import { FakeAi, type Person, TestServer } from "./testkit.js";

/** Asking a server's own Ollama, on a real server with a stand-in for it: who may, and what happens without one. */
let ai: FakeAi;
beforeAll(async () => {
  ai = await FakeAi.start();
});
afterEach(() => {
  ai.answer = () => ({ text: "Done." });
  ai.asked.length = 0;
  ai.callsTools = true;
});
afterAll(() => ai.stop());

const configOf = async (server: TestServer) => (await (await fetch(`${server.url}/api/config`)).json()) as ClientConfig;
const mention = async (person: Person, body: string): Promise<string> => {
  const made = await person.ask({ type: "thread.create", body, anchor: { x: 0, y: 0, objectId: null, zoom: 1 } });
  if (made.type !== "thread.upsert") throw new Error(JSON.stringify(made));
  return made.thread.id;
};
const reply = async (person: Person, thread: string) =>
  (await person.sees("thread.upsert", (m) => m.thread.id === thread && m.thread.comments.length > 1)).thread.comments[1]!;
/** Asks in the canvas's panel. */
const ask = async (person: Person, question: string) => {
  const made = await person.ask({ type: "assistant.create", x: 0, y: 0, provider: "ollama" });
  if (made.type !== "assistant.upsert") throw new Error(JSON.stringify(made));
  return person.ask({ type: "assistant.ask", assistantId: made.assistant.id, question });
};
const note = { calls: [{ name: "add_item", args: { kind: "note", text: "From Ollama", x: 0, y: 0 } }] };

describe("a server with an Ollama and no way to sign in", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await TestServer.start({ env: { OLLAMA_URL: ai.url, OLLAMA_API_KEY: "hidden" } });
  }, 60_000);
  afterEach(() => server.clear());
  afterAll(() => server?.stop());

  it("answers anyone's mention, and changes the canvas for them", async () => {
    const ada = await server.person("Ada", await server.canvas("Olga"));
    ai.answer = (a) => (a.results.length === 0 ? note : { text: "I added a note." });
    const got = await reply(ada, await mention(ada, "@ollama add a note"));
    expect(got).toMatchObject({ author: "Ollama (for Ada)", body: expect.stringContaining("I added a note.") as string });
    expect((await ada.sees("note.upsert")).note).toMatchObject({ text: "From Ollama", createdBy: "Ada" });
    expect(ai.asked[0]!.tools).toContain("add_item");
    expect(ai.asked[0]!.system).toContain("In this thread you are Ollama.");
  });

  it("marks the item it's asked about as being worked on only when its model can change it", async () => {
    const ada = await server.person("Ada", await server.canvas("Olga"));
    for (const [callsTools, marked] of [
      [true, true],
      [false, false],
    ] as const) {
      ai.callsTools = callsTools;
      const made = await ada.ask({ type: "note.create", x: 0, y: 0, color: "yellow", text: "Buy milk" });
      const objectId = made.type === "note.upsert" ? made.note.id : "";
      const asked = await ada.ask({ type: "thread.create", body: "@Ollama what's this?", anchor: { x: 0, y: 0, objectId, zoom: 1 } });
      await reply(ada, asked.type === "thread.upsert" ? asked.thread.id : "");
      expect(ada.messages.some((m) => m.type === "claims" && m.claims.some((c) => c.itemId === objectId))).toBe(marked);
    }
  });

  it("answers a question in the panel, naming the model", async () => {
    const ada = await server.person("Ada", await server.canvas("Olga"));
    ai.answer = () => ({ text: "Nothing yet." });
    expect(await ask(ada, "What's here?")).toMatchObject({ type: "assistant.upsert", assistant: { pending: { by: "Ada" } } });
    const { assistant } = await ada.sees("assistant.upsert", (m) => m.assistant.messages.length > 1);
    expect(assistant.messages[1]).toMatchObject({ role: "answer", text: "Nothing yet.", provider: "ollama", model: "test:1b" });
  });

  it("says when Ollama has a problem, as its reply", async () => {
    const ada = await server.person("Ada", await server.canvas("Olga"));
    ai.answer = () => ({ status: 404 });
    expect((await reply(ada, await mention(ada, "@Ollama hello"))).body).toContain("doesn't have the model test:1b");
  });

  it("tells the browser it's there, and nothing about where", async () => {
    expect(await configOf(server)).toMatchObject({ apiKeys: false, ollama: "anyone" });
    const text = await (await fetch(`${server.url}/api/config`)).text();
    expect(text).not.toContain(new URL(ai.url).port);
    expect(text).not.toContain("hidden");
  });

  it("still refuses the services that need a key", async () => {
    const ada = await server.person("Ada", await server.canvas("Olga"));
    const thread = await mention(ada, "@Claude and @Ollama hello");
    expect((await ada.sees("error")).message).toBe("This server can't use API keys, so Claude can't answer here. Your comment was posted.");
    expect((await reply(ada, thread)).author).toBe("Ollama (for Ada)");
  });
});

describe("a server with an Ollama where people can sign in", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await TestServer.start({ ai, env: { OLLAMA_URL: ai.url, GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "made up" } });
    await server.tokens({ Bo: "edit" });
  }, 60_000);
  afterEach(() => server.clear());
  afterAll(() => server?.stop());

  it("answers only those who have", async () => {
    expect((await configOf(server)).ollama).toBe("signed-in");
    const canvas = await server.canvas("Olga");
    const eve = await server.person("Eve", canvas);
    await mention(eve, "@Ollama hello");
    expect((await eve.sees("error")).message).toContain("Sign in with Google or GitHub to ask Ollama.");
    expect(await ask(eve, "Hello?")).toMatchObject({ type: "error", message: "Sign in with Google or GitHub to ask Ollama." });
    expect(ai.asked).toEqual([]);

    const bo = await server.signedIn("Bo", canvas);
    expect((await reply(bo, await mention(bo, "@Ollama hello"))).author).toBe("Ollama (for Bo)");
  });

  it("can be handed over to by another assistant", async () => {
    const bo = await server.signedIn("Bo", await server.canvas("Olga"));
    ai.answer = (a) => ({ text: a.system.includes("you are Ollama") ? "My turn is done." : "@Ollama please check this." });
    const thread = await mention(bo, "@ChatGPT ask Ollama to check this");
    const { thread: ended } = await bo.sees("thread.upsert", (m) => m.thread.id === thread && m.thread.comments.length > 2);
    expect(ended.comments.map((c) => c.author)).toEqual(["Bo", "ChatGPT (for Bo)", "Ollama (for Bo)"]);
  });
});

describe("a server without an Ollama", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await TestServer.start();
  }, 60_000);
  afterAll(() => server?.stop());

  it("says so, and keeps the comment", async () => {
    expect((await configOf(server)).ollama).toBeNull();
    const ada = await server.person("Ada", await server.canvas("Olga"));
    await mention(ada, "@Ollama hello");
    expect((await ada.sees("error")).message).toBe("This server has no Ollama set up, so it can't answer here. Your comment was posted.");
    expect(await ask(ada, "Hello?")).toMatchObject({ type: "error", message: "This server has no Ollama set up, so it can't answer here." });
  });
});
