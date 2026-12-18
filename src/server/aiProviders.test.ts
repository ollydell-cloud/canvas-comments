import { describe, expect, it } from "vitest";
import { AiError, DEFAULT_MODELS, answer, checkKey, modelFor } from "./aiProviders.js";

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

const conversation = {
  system: "Answer about the canvas.",
  turns: [
    { role: "user" as const, text: "First?" },
    { role: "assistant" as const, text: "One." },
    { role: "user" as const, text: "What's on it?" },
  ],
};

describe("modelFor", () => {
  it("uses the environment's model when it looks like one", () => {
    expect(modelFor("openai", {})).toBe(DEFAULT_MODELS.openai);
    expect(modelFor("openai", { AI_MODEL_OPENAI: " gpt-x-1 " })).toBe("gpt-x-1");
    expect(modelFor("gemini", { AI_MODEL_GEMINI: "../../evil?x" })).toBe(DEFAULT_MODELS.gemini);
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
      model: "claude-opus-5-5",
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
