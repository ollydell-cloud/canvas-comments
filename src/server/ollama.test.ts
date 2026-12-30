import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderTool } from "./aiProviders.js";
import { DEFAULT_CONTEXT, type OllamaMessage, type OllamaSettings, answerWithOllama, fitMessages, ollamaSettings } from "./ollama.js";

afterEach(() => vi.restoreAllMocks());

describe("ollamaSettings", () => {
  const warned: string[] = [];
  const read = (env: Record<string, string>) => {
    warned.length = 0;
    return ollamaSettings(env, (problem) => warned.push(problem));
  };

  it("is off without an address", () => {
    expect(read({ OLLAMA_MODEL: "qwen3" })).toBeNull();
    expect(read({ OLLAMA_URL: "  " })).toBeNull();
    expect(warned).toEqual([]);
  });

  it("takes an address as people write it", () => {
    for (const url of ["http://localhost:11434", "localhost:11434", "http://localhost:11434/", "http://localhost:11434/v1", "http://localhost:11434/api/"]) {
      expect(read({ OLLAMA_URL: url })).toEqual({ url: "http://localhost:11434", model: null, apiKey: null, context: DEFAULT_CONTEXT, threads: null });
    }
    expect(read({ OLLAMA_URL: "http://ollama.railway.internal:11434" })?.url).toBe("http://ollama.railway.internal:11434");
    expect(read({ OLLAMA_URL: "https://example.com/ollama/" })?.url).toBe("https://example.com/ollama");
  });

  it("is off, and says so, with an address it can't use", () => {
    for (const url of ["ftp://localhost", "http://", "http://ada:secret@localhost:11434"]) {
      expect(read({ OLLAMA_URL: url })).toBeNull();
      expect(warned).toEqual([expect.stringContaining("OLLAMA_URL")]);
      expect(warned[0]).not.toContain("secret");
    }
  });

  it("takes the other settings, and ignores ones that make no sense", () => {
    const set = { OLLAMA_URL: "localhost:11434", OLLAMA_MODEL: "qwen3:8b", OLLAMA_API_KEY: "k", OLLAMA_CONTEXT: "8192", OLLAMA_THREADS: "8" };
    expect(read(set)).toMatchObject({ model: "qwen3:8b", apiKey: "k", context: 8192, threads: 8 });
    expect(warned).toEqual([]);
    expect(read({ ...set, OLLAMA_MODEL: "not a model", OLLAMA_CONTEXT: "100", OLLAMA_THREADS: "many" })).toMatchObject({
      model: null,
      context: DEFAULT_CONTEXT,
      threads: null,
    });
    expect(warned).toHaveLength(3);
  });
});

describe("fitMessages", () => {
  const size = (messages: OllamaMessage[]) => messages.reduce((sum, m) => sum + m.content.length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
  const system = (canvas: string): OllamaMessage => ({ role: "system", content: `Rules.\n\n<canvas_content>\n${canvas}\n</canvas_content>\n\nMore rules.` });
  const user = (content: string): OllamaMessage => ({ role: "user", content });
  const said = (content: string): OllamaMessage => ({ role: "assistant", content });
  const call: OllamaMessage = { role: "assistant", content: "", tool_calls: [{ function: { name: "get_canvas", arguments: {} } }] };
  const result = (content: string): OllamaMessage => ({ role: "tool", tool_name: "get_canvas", content });

  it("leaves what fits as it is", () => {
    const messages = [system("A note"), user("Hi"), said("Hello"), user("Why?")];
    expect(fitMessages(messages, size(messages))).toEqual(messages);
  });

  it("gives up earlier tool results first, and keeps the latest", () => {
    const messages = [system("A note"), user("Go"), call, result("a".repeat(3000)), call, result("b".repeat(3000))];
    const fitted = fitMessages(messages, 4000);
    expect(fitted[3]!.content).toBe("[Left out to make room.]");
    expect(fitted[5]!.content).toBe("b".repeat(3000));
    expect(fitted[0]).toEqual(messages[0]);
    expect(messages[3]!.content).toHaveLength(3000); // the originals are untouched
  });

  it("then cuts the canvas to half the room, and says so", () => {
    const messages = [system("c".repeat(9000)), user("Go")];
    const fitted = fitMessages(messages, 6000);
    expect(size(fitted)).toBeLessThanOrEqual(6000);
    expect(size(fitted)).toBeGreaterThan(5900);
    expect(fitted[0]!.content).toMatch(
      /^Rules\.\n\n<canvas_content>\nc+\n\n\[The rest of the canvas was left out[^\]]*\]\n<\/canvas_content>\n\nMore rules\.$/,
    );
  });

  it("then drops the oldest turns, an answer with its question, and never the last question", () => {
    const messages = [system("c".repeat(5000)), user("1".repeat(2000)), said("2".repeat(2000)), user("3".repeat(1000)), said("4"), user("The question")];
    const fitted = fitMessages(messages, 5000);
    expect(fitted.map((m) => m.content[0])).toEqual(["R", "3", "4", "T"]);
    expect(size(fitted)).toBeLessThanOrEqual(5000);
    expect((fitted[0]!.content.match(/c/g) ?? []).length).toBeGreaterThan(2400);
    // Enough without the first question: its answer goes too.
    const first = [system("A note"), user("1".repeat(2000)), said("2".repeat(100)), user("The question")];
    expect(fitMessages(first, 1000).map((m) => m.content[0])).toEqual(["R", "T"]);
  });

  it("then cuts the latest tool results, the longest first, and the rest of the canvas", () => {
    const messages = [system("c".repeat(5000)), user("Go"), call, result("short"), result("b".repeat(20_000))];
    const fitted = fitMessages(messages, 4000);
    expect(size(fitted)).toBeLessThanOrEqual(4000);
    expect(fitted[3]!.content).toBe("short");
    expect(fitted[4]!.content).toMatch(/^b{500,}\n\[The rest was left out/);
    // Cut twice, the canvas still says so once.
    const twice = fitMessages([system("c".repeat(5000)), user("q".repeat(1500)), call, result("b".repeat(700))], 2300);
    expect(twice[0]!.content.match(/was left out/g)).toHaveLength(1);
    expect(size(twice)).toBeLessThanOrEqual(2600);
  });

  it("keeps the instructions and the question whatever happens", () => {
    const fitted = fitMessages([system("c".repeat(500)), user("q".repeat(900))], 100);
    expect(fitted[0]!.content).toMatch(/^Rules\.[\s\S]*More rules\.$/);
    expect(fitted[1]!.content).toBe("q".repeat(900));
  });
});

describe("answerWithOllama", () => {
  const settings: OllamaSettings = { url: "http://ollama:11434", model: "qwen3:8b", apiKey: null, context: 32_768, threads: null };
  interface Sent {
    url: string;
    headers: Record<string, string>;
    body: {
      model: string;
      messages: OllamaMessage[];
      tools?: { function: { name: string } }[];
      options: Record<string, number>;
      stream: boolean;
      truncate: boolean;
      shift: boolean;
    };
  }
  /** An Ollama that gives `rounds` in turn, each the lines of a streamed answer, or a refusal. */
  function ollama(rounds: (object[] | { status: number; error: string })[], { capabilities = ["completion", "tools"], models = [] as object[] } = {}) {
    const chats: Sent[] = [];
    const paths: string[] = [];
    const fetchFn = ((url: string, init: { headers: Record<string, string>; body?: string }) => {
      paths.push(new URL(url).pathname);
      if (url.endsWith("/api/tags")) return Promise.resolve(Response.json({ models }));
      if (url.endsWith("/api/show")) return Promise.resolve(Response.json({ capabilities }));
      chats.push({ url, headers: init.headers, body: JSON.parse(init.body!) as Sent["body"] });
      const round = rounds.shift()!;
      if (!Array.isArray(round)) return Promise.resolve(Response.json({ error: round.error }, { status: round.status }));
      // In pieces that end anywhere, as a network has them.
      const bytes = new TextEncoder().encode(round.map((line) => `${JSON.stringify(line)}\n`).join(""));
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
          controller.close();
        },
      });
      return Promise.resolve(new Response(stream));
    }) as unknown as typeof fetch;
    return { fetchFn, chats, paths };
  }
  const done = (reason = "stop") => ({ message: { role: "assistant", content: "" }, done: true, done_reason: reason });
  const words = (...parts: string[]) => [...parts.map((content) => ({ message: { role: "assistant", content }, done: false })), done()];
  const conversation = (withTools: boolean) => ({ system: withTools ? "You have tools." : "No tools.", turns: [{ role: "user" as const, text: "Hi" }] });
  const tool = (run: ProviderTool["run"] = () => Promise.resolve({ text: "added", isError: false }), description = "Adds an item"): ProviderTool => ({
    name: "add_item",
    description,
    schema: { type: "object", properties: {} },
    run,
  });
  const tooLong = { status: 400, error: "the prompt is longer than the context length currently available to the model" };

  it("asks with the settings, and joins the pieces of the answer", async () => {
    const { fetchFn, chats } = ollama([words("Vi ", "sågs på ", "kaféet.")]);
    expect(await answerWithOllama({ ...settings, apiKey: "secret", threads: 8 }, conversation, fetchFn)).toEqual({
      text: "Vi sågs på kaféet.",
      model: "qwen3:8b",
      used: [],
    });
    expect(chats[0]!.url).toBe("http://ollama:11434/api/chat");
    expect(chats[0]!.headers.authorization).toBe("Bearer secret");
    expect(chats[0]!.body).toEqual({
      model: "qwen3:8b",
      stream: true,
      truncate: false,
      shift: false,
      options: { num_ctx: 32_768, num_predict: 8192, num_thread: 8 },
      messages: [
        { role: "system", content: "No tools." },
        { role: "user", content: "Hi" },
      ],
    });
  });

  it("sends no key or threads unless they're set", async () => {
    const { fetchFn, chats } = ollama([words("Hello")]);
    await answerWithOllama({ ...settings, context: 4096 }, conversation, fetchFn);
    expect(chats[0]!.headers).not.toHaveProperty("authorization");
    expect(chats[0]!.body.options).toEqual({ num_ctx: 4096, num_predict: 1024 });
  });

  it("runs tool calls, and sends each result back with the model's own turn", async () => {
    const calls = [
      { message: { role: "assistant", content: "", thinking: "A note, " }, done: false },
      { message: { role: "assistant", content: "", thinking: "then." }, done: false },
      { message: { tool_calls: [{ id: "c1", function: { name: "add_item", arguments: { kind: "note" } } }] }, done: false },
      { message: { tool_calls: [{ function: { name: "add_item", arguments: { kind: "bad" } } }] }, done: false },
      done(),
    ];
    const { fetchFn, chats } = ollama([calls, words("Added.")]);
    const run = vi.fn((args: unknown) => Promise.resolve({ text: "result", isError: (args as { kind: string }).kind === "bad" }));
    expect(await answerWithOllama(settings, conversation, fetchFn, [tool(run)])).toEqual({ text: "Added.", model: "qwen3:8b", used: ["add_item"] });
    expect(run.mock.calls).toEqual([[{ kind: "note" }], [{ kind: "bad" }]]);
    expect(chats[0]!.body.messages[0]!.content).toBe("You have tools.");
    expect(chats[0]!.body.tools!.map((t) => t.function.name)).toEqual(["add_item"]);
    expect(chats[1]!.body.messages.slice(2)).toEqual([
      {
        role: "assistant",
        content: "",
        thinking: "A note, then.",
        tool_calls: [{ id: "c1", function: { name: "add_item", arguments: { kind: "note" } } }, { function: { name: "add_item", arguments: { kind: "bad" } } }],
      },
      { role: "tool", tool_name: "add_item", tool_call_id: "c1", content: "result" },
      { role: "tool", tool_name: "add_item", content: "Error: result" },
    ]);
  });

  it("stops a model that never stops calling tools", async () => {
    const again = [{ message: { tool_calls: [{ function: { name: "add_item", arguments: {} } }] }, done: false }, done()];
    const { fetchFn, chats } = ollama(Array.from({ length: 40 }, () => again));
    const got = await answerWithOllama(settings, conversation, fetchFn, [tool()]);
    expect(got.used).toHaveLength(25);
    expect(chats.length).toBeLessThan(28);
  });

  it("gives no tools to a model that can't call them, or that they leave too little room, and tells it so", async () => {
    const cannot = ollama([words("Hello")], { capabilities: ["completion"] });
    await answerWithOllama(settings, conversation, cannot.fetchFn, [tool()]);
    expect(cannot.chats[0]!.body).not.toHaveProperty("tools");
    expect(cannot.chats[0]!.body.messages[0]!.content).toBe("No tools.");

    const big = tool(undefined, "x".repeat(54_000)); // as large as the assistant's own tools together
    const small = ollama([words("Hello")]);
    await answerWithOllama({ ...settings, context: 16_384 }, conversation, small.fetchFn, [big]);
    expect(small.chats[0]!.body).not.toHaveProperty("tools");
    const enough = ollama([words("Hello")]);
    await answerWithOllama({ ...settings, context: DEFAULT_CONTEXT }, conversation, enough.fetchFn, [big]);
    expect(enough.chats[0]!.body.tools).toHaveLength(1);
  });

  it("counts the tools in what must fit", async () => {
    const long = () => ({ system: `<canvas_content>\n${"c".repeat(200_000)}\n</canvas_content>`, turns: [{ role: "user" as const, text: "Hi" }] });
    const { fetchFn, chats } = ollama([words("Hello")]);
    await answerWithOllama(settings, long, fetchFn, [tool(undefined, "x".repeat(50_000))]);
    expect(JSON.stringify(chats[0]!.body).length).toBeLessThan((32_768 - 8192) * 3.5 + 500);
  });

  it("uses the model last pulled when none is set, but not one that sends questions to Ollama's cloud", async () => {
    const models = [{ name: "big:cloud", remote_host: "https://ollama.com" }, { name: "llama3.2:3b" }, { name: "old:1b" }];
    const { fetchFn, chats } = ollama([words("Hello")], { models });
    expect((await answerWithOllama({ ...settings, model: null }, conversation, fetchFn)).model).toBe("llama3.2:3b");
    expect(chats[0]!.body.model).toBe("llama3.2:3b");
    await expect(answerWithOllama({ ...settings, model: null }, conversation, ollama([]).fetchFn)).rejects.toThrow("has no models yet");
  });

  it("asks again with less when it was too long, and says when nothing helps", async () => {
    const long = () => ({ system: `<canvas_content>\n${"漢".repeat(60_000)}\n</canvas_content>`, turns: [{ role: "user" as const, text: "Hi" }] });
    const { fetchFn, chats } = ollama([tooLong, tooLong, words("Hello")]);
    expect((await answerWithOllama(settings, long, fetchFn)).text).toBe("Hello");
    const sizes = chats.map((c) => c.body.messages[0]!.content.length);
    expect(sizes[1]).toBeLessThan(sizes[0]! * 0.75);
    expect(sizes[2]).toBeLessThan(sizes[1]! * 0.55);
    // Also when it says so halfway.
    const late = ollama([[{ error: tooLong.error }], words("Hello")]);
    expect((await answerWithOllama(settings, long, late.fetchFn)).text).toBe("Hello");
    const never = ollama(Array.from({ length: 9 }, () => tooLong));
    await expect(answerWithOllama(settings, long, never.fetchFn)).rejects.toThrow("more than Ollama's model can hold");
    expect(never.chats).toHaveLength(4);
  });

  it("leaves out thinking a model writes into its answer", async () => {
    const { fetchFn } = ollama([words("<think>Hmm.\nWell.</think>\n\nTen notes. <think> isn't a tag here.")]);
    expect((await answerWithOllama(settings, conversation, fetchFn)).text).toBe("Ten notes. <think> isn't a tag here.");
  });

  it("says in plain words what went wrong, and keeps Ollama's own for the server's log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const why = (round: object[] | { status: number; error: string }) => answerWithOllama(settings, conversation, ollama([round]).fetchFn).then(String, String);
    expect(await why({ status: 404, error: "model 'qwen3:8b' not found" })).toContain("doesn't have the model qwen3:8b");
    expect(await why({ status: 401, error: "unauthorized" })).toContain("refused this server's key");
    expect(await why({ status: 503, error: "server busy" })).toContain("too many questions waiting");
    const secret = "model requires more system memory (9 GiB) at /root/.ollama";
    expect(await why({ status: 500, error: secret })).toBe("Error: Ollama couldn't answer just now. Try again in a moment.");
    expect(await why([{ message: { content: "Half an" }, done: false }, { error: secret }])).toBe(
      "Error: Ollama couldn't answer just now. Try again in a moment.",
    );
    expect(warn.mock.calls.flat().join("\n")).toContain(secret);
    expect(await why([{ message: { content: "Cut off" }, done: false }])).toContain("couldn't answer just now");
    expect(await why([done("length")])).toContain("ran out of room");
    expect(await why([done()])).toContain("gave no answer");
  });

  describe("one that may be asleep", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const refused = new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
    /** An Ollama whose first requests fail, each with one of `failures`, and which then answers. */
    const waking = (failures: (Error | number)[]) => {
      const awake = ollama([words("Awake")]);
      const at: number[] = [];
      const fetchFn = ((...args: Parameters<typeof fetch>) => {
        at.push(Date.now());
        const failure = failures.shift();
        if (failure === undefined) return awake.fetchFn(...args);
        return typeof failure === "number" ? Promise.resolve(new Response("", { status: failure })) : Promise.reject(failure);
      }) as typeof fetch;
      return { fetchFn, at };
    };
    const asked = async (from: OllamaSettings, fetchFn: typeof fetch) => {
      const said = answerWithOllama(from, conversation, fetchFn).then((a) => a.text, String);
      await vi.advanceTimersByTimeAsync(200_000);
      return said;
    };

    it("is asked again until it's awake", async () => {
      const { fetchFn, at } = waking([refused, 502, refused]);
      expect(await asked(settings, fetchFn)).toBe("Awake");
      expect(at).toHaveLength(4);
      expect(at[3]! - at[0]!).toBeGreaterThan(3000);
    });

    it("is given up on after a minute, whatever it says", async () => {
      for (const [failure, why] of [
        [refused, "Couldn't reach Ollama"],
        [502, "couldn't answer just now"],
      ] as const) {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const { fetchFn, at } = waking(Array.from({ length: 500 }, () => failure));
        expect(await asked(settings, fetchFn)).toContain(why);
        expect(at.at(-1)! - at[0]!).toBeGreaterThan(55_000);
        expect(at.at(-1)! - at[0]!).toBeLessThan(65_000);
      }
    });

    it("isn't waited for on this computer, when it's stopped, or when it's only slow", async () => {
      for (const url of ["http://localhost:11434", "http://127.0.0.1:11434", "http://[::1]:11434"]) {
        const local = waking([refused]);
        expect(await asked({ ...settings, url }, local.fetchFn)).toContain("Couldn't reach Ollama");
        expect(local.at).toHaveLength(1);
      }
      const near = waking([refused]);
      expect(await asked({ ...settings, url: "http://localhost.example.com" }, near.fetchFn)).toBe("Awake");
      const stopped = waking([new DOMException("stopped", "AbortError")]);
      await asked(settings, stopped.fetchFn);
      expect(stopped.at).toHaveLength(1);
      const slow = waking([new DOMException("timed out", "TimeoutError")]);
      expect(await asked(settings, slow.fetchFn)).toContain("took too long");
      expect(slow.at).toHaveLength(1);
    });
  });

  it("tells one it can't reach from one that's too slow", async () => {
    const local = { ...settings, url: "http://localhost:11434" };
    const failing = (err: unknown) => (() => Promise.reject(err as Error)) as unknown as typeof fetch;
    const why = (err: unknown) => answerWithOllama(local, conversation, failing(err)).then(String, String);
    expect(await why(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }))).toContain("Couldn't reach Ollama");
    expect(await why(new DOMException("timed out", "TimeoutError"))).toContain("took too long");
    expect(await why(new TypeError("fetch failed", { cause: { code: "UND_ERR_HEADERS_TIMEOUT" } }))).toContain("took too long");
  });
});
