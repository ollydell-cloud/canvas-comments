import { describe, expect, it } from "vitest";
import { AiError, DEFAULT_MODELS, MAX_TOOL_CALLS, type ProviderTool, answer, checkKey, modelFor } from "./aiProviders.js";
import { AI_MODELS, AI_PROVIDERS, modelPrice } from "../shared/ai.js";

interface Seen {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

/** A fetch that records each request and answers with `reply`. */
function fakeFetch(reply: (seen: Seen) => Response) {
  const seen: Seen[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const text = request.body ? await request.text() : "";
    const s = { url: request.url, method: request.method, headers: request.headers, body: text ? JSON.parse(text) : null };
    seen.push(s);
    return reply(s);
  }) as typeof fetch;
  return { fn, seen };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Claude's streamed answer, as server-sent events. */
function claudeStream(text: string, stopReason = "end_turn", model = "claude-opus-5-5") {
  const events: [string, unknown][] = [
    [
      "message_start",
      {
        type: "message_start",
        message: { id: "msg_1", type: "message", role: "assistant", model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } },
      },
    ],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: stopReason, stop_details: null }, usage: { output_tokens: 5 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

/** Claude's streamed answer asking to use a tool. */
function claudeToolUse(id: string, name: string, input: unknown) {
  const events: [string, unknown][] = [
    [
      "message_start",
      {
        type: "message_start",
        message: {
          id: "msg_t",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-5",
          content: [],
          stop_reason: null,
          usage: { input_tokens: 10, output_tokens: 0 },
        },
      },
    ],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id, name, input: {} } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_details: null }, usage: { output_tokens: 5 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

/** A tool that records what it was called with. */
function noteTool(calls: unknown[], fail = false): ProviderTool {
  return {
    name: "add_item",
    description: "Adds an item.",
    schema: { type: "object", properties: { x: { type: "number" } } },
    run: async (args) => {
      calls.push(args);
      return fail ? { text: "No room.", isError: true } : { text: '{"id":"n9"}', isError: false };
    },
  };
}

const conversation = {
  system: "Answer about the canvas.",
  turns: [
    { role: "user" as const, text: "First?" },
    { role: "assistant" as const, text: "One." },
    { role: "user" as const, text: "What's on it?" },
  ],
};

describe("modelFor", () => {
  it("defaults to each provider's cheapest listed model", () => {
    for (const p of AI_PROVIDERS) {
      const cheapest = [...AI_MODELS[p]].sort((a, b) => a.price[0] + a.price[1] - (b.price[0] + b.price[1]))[0]!;
      expect(DEFAULT_MODELS[p]).toBe(AI_MODELS[p][0]!.id);
      expect(AI_MODELS[p][0]!.price[0] + AI_MODELS[p][0]!.price[1]).toBe(cheapest.price[0] + cheapest.price[1]);
    }
    expect(DEFAULT_MODELS.anthropic).toBe("claude-haiku-5-5");
  });

  it("shows prices with cents only when there are some", () => {
    expect(modelPrice({ id: "a", name: "A", price: [0.1, 0.5] })).toBe("$0.10 / $0.50");
    expect(modelPrice({ id: "b", name: "B", price: [2, 10] })).toBe("$2 / $10");
    expect(modelPrice({ id: "c", name: "C", price: [1.5, 7.5] })).toBe("$1.50 / $7.50");
  });

  it("uses the environment's model when it looks like one", () => {
    expect(modelFor("openai", null, {})).toBe(DEFAULT_MODELS.openai);
    expect(modelFor("openai", null, { AI_MODEL_OPENAI: " gpt-x-1 " })).toBe("gpt-x-1");
    expect(modelFor("gemini", null, { AI_MODEL_GEMINI: "../../evil?x" })).toBe(DEFAULT_MODELS.gemini);
  });

  it("uses a person's choice while the server offers it, and any id for OpenRouter", () => {
    expect(modelFor("anthropic", "claude-sonnet-5-5", {})).toBe("claude-sonnet-5-5");
    expect(modelFor("anthropic", "claude-retired-1", {})).toBe(DEFAULT_MODELS.anthropic);
    expect(modelFor("openai", "gpt-x-1", { AI_MODEL_OPENAI: "gpt-x-1" })).toBe("gpt-x-1");
    expect(modelFor("openrouter", "meta/some-new-model:free", {})).toBe("meta/some-new-model:free");
    expect(modelFor("openrouter", "bad model", {})).toBe(DEFAULT_MODELS.openrouter);
  });
});

describe("checkKey", () => {
  it("accepts a key the provider lists models for, sent the provider's way", async () => {
    const openai = fakeFetch(() => json({ data: [] }));
    expect(await checkKey("openai", "sk-test", openai.fn)).toBeNull();
    expect(openai.seen[0]!.url).toBe("https://api.openai.com/v1/models");
    expect(openai.seen[0]!.headers.get("authorization")).toBe("Bearer sk-test");

    const gemini = fakeFetch(() => json({ models: [] }));
    expect(await checkKey("gemini", "AIza-test", gemini.fn)).toBeNull();
    expect(gemini.seen[0]!.headers.get("x-goog-api-key")).toBe("AIza-test");
    expect(gemini.seen[0]!.url).not.toContain("AIza-test");

    const openrouter = fakeFetch(() => json({ data: { label: "sk-or-…", limit: null } }));
    expect(await checkKey("openrouter", "sk-or-test", openrouter.fn)).toBeNull();
    expect(openrouter.seen[0]!.url).toBe("https://openrouter.ai/api/v1/key");
    expect(openrouter.seen[0]!.headers.get("authorization")).toBe("Bearer sk-or-test");

    const claude = fakeFetch(() => json({ data: [], has_more: false, first_id: null, last_id: null }));
    expect(await checkKey("anthropic", "sk-ant-test", claude.fn)).toBeNull();
    expect(claude.seen[0]!.url).toContain("/v1/models");
    expect(claude.seen[0]!.headers.get("authorization")).toBe("Bearer sk-ant-test");
  });

  it("says when a key is refused, or the provider can't be reached, without the key", async () => {
    const refused = await checkKey("openai", "sk-secret", fakeFetch(() => json({ error: {} }, 401)).fn);
    expect(refused).toMatch(/OpenAI didn't accept that key/);
    expect(refused).not.toContain("sk-secret");
    expect(await checkKey("gemini", "x", fakeFetch(() => json({}, 400)).fn)).toMatch(/Google didn't accept/);
    expect(await checkKey("anthropic", "x", fakeFetch(() => json({ type: "error", error: { type: "authentication_error", message: "no" } }, 401)).fn)).toMatch(
      /Anthropic didn't accept/,
    );
    const offline = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await checkKey("openai", "x", offline)).toMatch(/Couldn't reach OpenAI/);
    expect(await checkKey("openrouter", "x", fakeFetch(() => json({ error: {} }, 401)).fn)).toMatch(/OpenRouter didn't accept/);
  });
});

describe("answer", () => {
  it("asks Claude with adaptive thinking, fallbacks and the whole conversation", async () => {
    const claude = fakeFetch(() => claudeStream("Three notes."));
    expect(await answer("anthropic", "sk-ant-test", conversation, claude.fn)).toEqual({ text: "Three notes.", model: "claude-opus-5-5" });
    const sent = claude.seen[0]!;
    expect(sent.url).toContain("/v1/messages");
    expect(sent.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(sent.body).toMatchObject({
      model: "claude-haiku-5-5",
      stream: true,
      thinking: { type: "adaptive" },
      fallbacks: "default",
      system: "Answer about the canvas.",
      messages: [
        { role: "user", content: "First?" },
        { role: "assistant", content: "One." },
        { role: "user", content: "What's on it?" },
      ],
    });
  });

  it("asks with the model it's given, and names it when the provider doesn't know it", async () => {
    const claude = fakeFetch(() => claudeStream("Hi."));
    await answer("anthropic", "k", conversation, claude.fn, [], "claude-sonnet-5-5");
    expect(claude.seen[0]!.body).toMatchObject({ model: "claude-sonnet-5-5" });
    await expect(answer("openai", "k", conversation, fakeFetch(() => json({}, 404)).fn, [], "gpt-6.1-terra")).rejects.toThrow(
      "OpenAI doesn't know the model gpt-6.1-terra for this key.",
    );
  });

  it("asks OpenRouter's chat completions with the system message first", async () => {
    const openrouter = fakeFetch(() =>
      json({ model: "deepseek/deepseek-v4.1-flash", choices: [{ finish_reason: "stop", message: { role: "assistant", content: " Two. " } }] }),
    );
    expect(await answer("openrouter", "sk-or-k", conversation, openrouter.fn, [], "deepseek/deepseek-v4.1-flash")).toEqual({
      text: "Two.",
      model: "deepseek/deepseek-v4.1-flash",
    });
    const sent = openrouter.seen[0]!;
    expect(sent.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(sent.headers.get("authorization")).toBe("Bearer sk-or-k");
    expect(sent.body).toMatchObject({
      model: "deepseek/deepseek-v4.1-flash",
      messages: [
        { role: "system", content: "Answer about the canvas." },
        { role: "user", content: "First?" },
        { role: "assistant", content: "One." },
        { role: "user", content: "What's on it?" },
      ],
    });
    expect(sent.body).not.toHaveProperty("tools");
  });

  it("turns OpenRouter's errors into problems, also when it answers 200", async () => {
    await expect(answer("openrouter", "k", conversation, fakeFetch(() => json({}, 402)).fn)).rejects.toThrow(/run out of credit/);
    await expect(answer("openrouter", "k", conversation, fakeFetch(() => json({ error: { code: 502, message: "upstream" } })).fn)).rejects.toThrow(
      "OpenRouter couldn't answer just now (it said 502). Try again in a moment.",
    );
  });

  it("turns Claude's refusal into a problem", async () => {
    await expect(answer("anthropic", "k", conversation, fakeFetch(() => claudeStream("", "refusal")).fn)).rejects.toThrow("Claude declined to answer that.");
  });

  it("asks OpenAI's Responses API and reads its output text", async () => {
    const openai = fakeFetch(() =>
      json({ model: "gpt-x", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "Hello" }] }] }),
    );
    expect(await answer("openai", "sk-test", conversation, openai.fn)).toEqual({ text: "Hello", model: "gpt-x" });
    expect(openai.seen[0]!.url).toBe("https://api.openai.com/v1/responses");
    expect(openai.seen[0]!.body).toMatchObject({
      instructions: "Answer about the canvas.",
      store: false,
      input: [{ role: "user", content: "First?" }, {}, {}],
    });
  });

  it("asks Gemini, as user and model turns, and leaves out its thoughts", async () => {
    const gemini = fakeFetch(() =>
      json({ modelVersion: "gemini-x", candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: "Answer" }] } }] }),
    );
    expect(await answer("gemini", "AIza", conversation, gemini.fn)).toEqual({ text: "Answer", model: "gemini-x" });
    expect(gemini.seen[0]!.url).toMatch(/\/v1beta\/models\/[^/]+:generateContent$/);
    expect(gemini.seen[0]!.body).toMatchObject({
      systemInstruction: { parts: [{ text: "Answer about the canvas." }] },
      contents: [{ role: "user" }, { role: "model" }, { role: "user", parts: [{ text: "What's on it?" }] }],
    });
  });

  it("says what went wrong in words, never with the key", async () => {
    const err = await answer("openai", "sk-secret", conversation, fakeFetch(() => json({}, 429)).fn).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as Error).message).toMatch(/rate limit or run out of credit/);
    expect((err as Error).message).not.toContain("sk-secret");
    await expect(answer("gemini", "k", conversation, fakeFetch(() => json({}, 403)).fn)).rejects.toThrow(/refused the API key/);
  });
});

describe("answer with tools", () => {
  it("lets Claude call a tool, sends back the result, and says which calls worked", async () => {
    const calls: unknown[] = [];
    let round = 0;
    const claude = fakeFetch(() => (round++ === 0 ? claudeToolUse("tu_1", "add_item", { x: 5 }) : claudeStream("Added a note.")));
    const got = await answer("anthropic", "k", conversation, claude.fn, [noteTool(calls)]);
    expect(got).toEqual({ text: "Added a note.", model: "claude-opus-5-5", used: ["add_item"] });
    expect(calls).toEqual([{ x: 5 }]);
    expect(claude.seen[0]!.body).toMatchObject({ tools: [{ name: "add_item", description: "Adds an item.", input_schema: { type: "object" } }] });
    const second = claude.seen[1]!.body as { messages: { role: string; content: unknown }[] };
    expect(second.messages.at(-2)).toMatchObject({ role: "assistant", content: [{ type: "tool_use", id: "tu_1", name: "add_item" }] });
    expect(second.messages.at(-1)).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: '{"id":"n9"}', is_error: false }] });
  });

  it("lets ChatGPT call a tool through the Responses API, with its output sent back", async () => {
    const calls: unknown[] = [];
    let round = 0;
    const openai = fakeFetch(() =>
      round++ === 0
        ? json({
            model: "gpt-x",
            output: [
              { type: "reasoning", encrypted_content: "enc" },
              { type: "function_call", call_id: "call_1", name: "add_item", arguments: '{"x":7}' },
            ],
          })
        : json({ model: "gpt-x", output: [{ type: "message", content: [{ type: "output_text", text: "Done." }] }] }),
    );
    const got = await answer("openai", "sk", conversation, openai.fn, [noteTool(calls, true)]);
    expect(got).toEqual({ text: "Done.", model: "gpt-x", used: [] }); // the call failed, so nothing worked
    expect(calls).toEqual([{ x: 7 }]);
    expect(openai.seen[0]!.body).toMatchObject({
      tools: [{ type: "function", name: "add_item", parameters: { type: "object" } }],
      include: ["reasoning.encrypted_content"],
      store: false,
    });
    const input = (openai.seen[1]!.body as { input: unknown[] }).input;
    expect(input.slice(-3)).toEqual([
      { type: "reasoning", encrypted_content: "enc" },
      { type: "function_call", call_id: "call_1", name: "add_item", arguments: '{"x":7}' },
      { type: "function_call_output", call_id: "call_1", output: "Error: No room." },
    ]);
  });

  it("lets Gemini call a tool, with its turn and the function's response sent back", async () => {
    const calls: unknown[] = [];
    let round = 0;
    const call = { functionCall: { id: "f1", name: "add_item", args: { x: 3 } }, thoughtSignature: "sig" };
    const gemini = fakeFetch(() =>
      round++ === 0
        ? json({ modelVersion: "gemini-x", candidates: [{ content: { role: "model", parts: [call] } }] })
        : json({ modelVersion: "gemini-x", candidates: [{ content: { parts: [{ text: "Added it." }] } }] }),
    );
    const got = await answer("gemini", "AIza", conversation, gemini.fn, [noteTool(calls)]);
    expect(got).toEqual({ text: "Added it.", model: "gemini-x", used: ["add_item"] });
    expect(calls).toEqual([{ x: 3 }]);
    expect(gemini.seen[0]!.body).toMatchObject({ tools: [{ functionDeclarations: [{ name: "add_item", parametersJsonSchema: { type: "object" } }] }] });
    const contents = (gemini.seen[1]!.body as { contents: unknown[] }).contents;
    expect(contents.slice(-2)).toEqual([
      { role: "model", parts: [call] },
      { role: "user", parts: [{ functionResponse: { id: "f1", name: "add_item", response: { result: '{"id":"n9"}' } } }] },
    ]);
  });

  it("stops a provider that keeps calling tools, after MAX_TOOL_CALLS", async () => {
    const calls: unknown[] = [];
    let round = 0;
    const openai = fakeFetch(() => {
      round++;
      return json({ model: "gpt-x", output: [{ type: "function_call", call_id: `c${round}`, name: "add_item", arguments: "{}" }] });
    });
    const got = await answer("openai", "sk", conversation, openai.fn, [noteTool(calls)]);
    expect(calls).toHaveLength(MAX_TOOL_CALLS);
    expect(openai.seen.length).toBe(MAX_TOOL_CALLS + 2); // one more to be told to stop, then it ends
    expect(got.used).toHaveLength(MAX_TOOL_CALLS);
    expect(got.text).toBe("");
  });

  it("answers without tools when the provider won't take them", async () => {
    let round = 0;
    const gemini = fakeFetch(() =>
      round++ === 0 ? json({ error: { message: "Unknown field" } }, 400) : json({ candidates: [{ content: { parts: [{ text: "Plain answer" }] } }] }),
    );
    const got = await answer("gemini", "AIza", conversation, gemini.fn, [noteTool([])]);
    expect(got).toMatchObject({ text: "Plain answer", used: [] });
    expect(gemini.seen).toHaveLength(2);
    expect(gemini.seen[1]!.body).not.toHaveProperty("tools");
  });
});

describe("answer with tools through OpenRouter", () => {
  it("runs the model's tool calls and sends their results back as tool messages", async () => {
    const calls: unknown[] = [];
    let turn = 0;
    const openrouter = fakeFetch(() =>
      json(
        turn++ === 0
          ? {
              model: "anthropic/claude-haiku-5.5",
              choices: [
                {
                  finish_reason: "tool_calls",
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [{ id: "call_1", type: "function", function: { name: "add_item", arguments: '{"x":4}' } }],
                  },
                },
              ],
            }
          : { model: "anthropic/claude-haiku-5.5", choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Added a note." } }] },
      ),
    );
    const got = await answer("openrouter", "k", conversation, openrouter.fn, [noteTool(calls)], "anthropic/claude-haiku-5.5");
    expect(got).toEqual({ text: "Added a note.", model: "anthropic/claude-haiku-5.5", used: ["add_item"] });
    expect(calls).toEqual([{ x: 4 }]);
    expect(openrouter.seen[0]!.body).toMatchObject({
      tools: [{ type: "function", function: { name: "add_item", description: "Adds an item.", parameters: { type: "object" } } }],
    });
    const second = openrouter.seen[1]!.body as { messages: unknown[] };
    expect(second.messages.slice(-2)).toEqual([
      { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "add_item", arguments: '{"x":4}' } }] },
      { role: "tool", tool_call_id: "call_1", content: '{"id":"n9"}' },
    ]);
  });
});
