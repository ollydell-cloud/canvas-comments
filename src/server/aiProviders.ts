import Anthropic, { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { AI_MODELS, AI_PROVIDER_INFO, type AiProvider, customModels, defaultModel, isModelId } from "../shared/ai.js";

/**
 * The AI services the canvas's AI assistant answers with, each called with the asking person's own
 * key (apiKeys.ts): Anthropic through its SDK, OpenAI (the Responses API), Google Gemini
 * (generateContent) and OpenRouter (its OpenAI-style chat completions) over HTTPS. `checkKey()` asks a
 * service whether a key works, without spending anything (it lists the service's models, or reads
 * the key's limits); `answer()` sends the conversation.
 *
 * Each person picks a model per key (AI_MODELS in shared/ai.ts, cheapest first). Without a choice,
 * a provider answers with `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI`, `AI_MODEL_GEMINI` or
 * `AI_MODEL_OPENROUTER`, or else its cheapest listed model. Nothing here logs or returns a key:
 * errors carry only the service's HTTP status, turned into words for people.
 */

/** Each provider's model when nobody chose one and no environment variable is set: its cheapest listed. */
export const DEFAULT_MODELS = Object.fromEntries(Object.keys(AI_MODELS).map((p) => [p, defaultModel(p as AiProvider)])) as Record<AiProvider, string>;

/** A provider's default model: its environment variable when that looks like a model id, or DEFAULT_MODELS. */
export function serverDefaultModel(provider: AiProvider, env: Record<string, string | undefined> = process.env): string {
  const set = env[`AI_MODEL_${provider.toUpperCase()}`]?.trim();
  return isModelId(set) ? set : DEFAULT_MODELS[provider];
}

/**
 * The model a provider answers with: the person's choice while it's one this server offers (any id
 * for OpenRouter), or the default. A choice that's no longer offered falls back to the default.
 */
export function modelFor(provider: AiProvider, chosen?: string | null, env: Record<string, string | undefined> = process.env): string {
  const fallback = serverDefaultModel(provider, env);
  if (!isModelId(chosen)) return fallback;
  return customModels(provider) || chosen === fallback || AI_MODELS[provider].some((m) => m.id === chosen) ? chosen : fallback;
}

/** The most an answer may be, in tokens: room for a long answer, and a cap on what one question can cost. */
const MAX_OUTPUT_TOKENS = 16_000;
/** How long to wait for an answer: thinking models can take a while. */
const TIMEOUT_MS = 180_000;
/** How long to wait to hear whether a key works. */
const CHECK_TIMEOUT_MS = 15_000;

/** A conversation for a provider: instructions, then turns, the last the person's question. */
export interface Conversation {
  system: string;
  turns: { role: "user" | "assistant"; text: string }[];
}

export interface Answer {
  text: string;
  /** The model that answered, as the provider named it. */
  model: string;
  /** With tools: the names of the tool calls that worked, in order. */
  used?: string[];
}

/**
 * A tool the provider may call while answering (assistantTools.ts): a JSON Schema for its
 * arguments, and what running it answers, as text for the model.
 */
export interface ProviderTool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  run(args: unknown): Promise<{ text: string; isError: boolean }>;
}

/** The most tool calls one question may make: room for a real piece of work, and a cap on what it can cost and change. */
export const MAX_TOOL_CALLS = 25;

/** Runs a provider's tool calls, counting them against the most there may be, and remembers which worked. */
class ToolRunner {
  calls = 0;
  readonly used: string[] = [];
  constructor(
    private readonly tools: ProviderTool[],
    private readonly max: number,
  ) {}

  async call(name: string, args: unknown): Promise<{ text: string; isError: boolean }> {
    if (++this.calls > this.max) {
      return { text: `That's more than ${this.max} tool calls for one question: stop, and say what you did and what's left.`, isError: true };
    }
    const tool = this.tools.find((t) => t.name === name);
    if (!tool) return { text: `There's no tool called ${name}.`, isError: true };
    try {
      const result = await tool.run(args);
      if (!result.isError) this.used.push(name);
      return result;
    } catch (err) {
      console.error("An assistant's tool call failed:", name, err instanceof Error ? err.name : "unknown");
      return { text: "That didn't work because of a problem on the server.", isError: true };
    }
  }

  /** Whether to ask the provider again: at most a round past the cap, so it can say what it did. */
  get canContinue(): boolean {
    return this.calls <= this.max;
  }
}

/** Arguments a provider sent as a JSON string (OpenAI), or null if they aren't JSON. */
function parseArguments(value: unknown): unknown {
  if (typeof value !== "string") return value ?? {};
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

/** A problem answering, in words for the people on the canvas; never holds the key. `status`: the provider's HTTP status, if it answered. */
export class AiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

/** What a status from a provider means for the person whose key it is. */
function problemFor(provider: AiProvider, status: number | undefined, model = modelFor(provider)): string {
  const name = AI_PROVIDER_INFO[provider].company;
  if (status === 401 || status === 403) return `${name} refused the API key. Replace it under API keys on the dashboard.`;
  if (status === 402 || status === 429)
    return `${name} is turning the key's requests away: it may have hit its rate limit or run out of credit. Try again later.`;
  if (status === 400) return `${name} couldn't take the question (it said 400). It may be too long for the model.`;
  if (status === 404) return `${name} doesn't know the model ${model} for this key. Choose another under API keys on the dashboard.`;
  if (status === undefined) return `Couldn't reach ${name}. Try again in a moment.`;
  return `${name} couldn't answer just now (it said ${status}). Try again in a moment.`;
}

function anthropicClient(key: string, fetchFn: Fetch | undefined, timeout: number): Anthropic {
  return new Anthropic({ apiKey: key, maxRetries: 1, timeout, ...(fetchFn && { fetch: fetchFn }) });
}

/** The status of a failed Anthropic SDK call, or undefined if it never got an answer. */
function anthropicStatus(err: unknown): number | undefined {
  if (err instanceof APIConnectionError) return undefined;
  if (err instanceof APIError) return err.status;
  throw err;
}

/**
 * Whether a key works: null if the provider accepted it, or what's wrong, in words. Lists the
 * provider's models, which costs nothing.
 */
export async function checkKey(provider: AiProvider, key: string, fetchFn: Fetch = fetch): Promise<string | null> {
  const name = AI_PROVIDER_INFO[provider].company;
  const refused = `${name} didn't accept that key. Check you copied all of it, and that it's an API key.`;
  if (provider === "anthropic") {
    try {
      await anthropicClient(key, fetchFn, CHECK_TIMEOUT_MS).models.list({ limit: 1 });
      return null;
    } catch (err) {
      const status = anthropicStatus(err);
      return status === 401 || status === 403 ? refused : problemFor(provider, status);
    }
  }
  const request =
    provider === "openai"
      ? { url: "https://api.openai.com/v1/models", headers: { authorization: `Bearer ${key}` } }
      : provider === "openrouter"
        ? // Its model list needs no key, so this reads the key's own limits instead.
          { url: "https://openrouter.ai/api/v1/key", headers: { authorization: `Bearer ${key}` } }
        : { url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", headers: { "x-goog-api-key": key } };
  let res: Response;
  try {
    res = await fetchFn(request.url, { headers: request.headers, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
  } catch {
    return problemFor(provider, undefined);
  }
  void res.body?.cancel();
  if (res.ok) return null;
  // Gemini answers a bad key with 400 (API_KEY_INVALID).
  return res.status === 401 || res.status === 403 || (provider === "gemini" && res.status === 400) ? refused : problemFor(provider, res.status);
}

/**
 * Asks a provider to answer the conversation's last question, with the person's key and model
 * (modelFor()). With `tools`, the provider may call them (at most MAX_TOOL_CALLS), and `used` says
 * which calls worked. Throws AiError.
 */
export async function answer(
  provider: AiProvider,
  key: string,
  conversation: Conversation,
  fetchFn: Fetch = fetch,
  tools: ProviderTool[] = [],
  model: string = modelFor(provider),
  maxCalls: number = MAX_TOOL_CALLS,
): Promise<Answer> {
  const ask = (withTools: ProviderTool[], runner: ToolRunner | null) =>
    provider === "anthropic"
      ? answerWithClaude(key, model, conversation, fetchFn, withTools, runner)
      : provider === "openai"
        ? answerWithOpenAI(key, model, conversation, fetchFn, withTools, runner)
        : provider === "openrouter"
          ? answerWithOpenRouter(key, model, conversation, fetchFn, withTools, runner)
          : answerWithGemini(key, model, conversation, fetchFn, withTools, runner);
  if (tools.length === 0) return ask([], null);
  const runner = new ToolRunner(tools, maxCalls);
  try {
    return { ...(await ask(tools, runner)), used: runner.used };
  } catch (err) {
    // A provider that won't take the tools (400 before any call) still answers the question without them.
    if (err instanceof AiError && err.status === 400 && runner.calls === 0) return { ...(await ask([], null)), used: [] };
    throw err;
  }
}

async function answerWithClaude(
  key: string,
  model: string,
  { system, turns }: Conversation,
  fetchFn: Fetch,
  tools: ProviderTool[],
  runner: ToolRunner | null,
): Promise<Answer> {
  const client = anthropicClient(key, fetchFn, TIMEOUT_MS);
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t) => ({ role: t.role, content: t.text }));
  let message: Anthropic.Beta.BetaMessage;
  for (;;) {
    try {
      // Streamed, so a long answer doesn't hit a request timeout; only the whole answer is used.
      // A refusal is retried on another model by the API itself (server-side fallbacks).
      message = await client.beta.messages
        .stream({
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          thinking: { type: "adaptive" },
          output_config: { effort: "medium" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system,
          messages,
          ...(tools.length > 0 && {
            tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Beta.BetaTool.InputSchema })),
          }),
        })
        .finalMessage();
    } catch (err) {
      const status = anthropicStatus(err);
      throw new AiError(problemFor("anthropic", status, model), status);
    }
    const uses = message.content.flatMap((b) => (b.type === "tool_use" ? [b] : []));
    if (!runner || message.stop_reason !== "tool_use" || uses.length === 0 || !runner.canContinue) break;
    // Its whole turn goes back (thinking included), then each call's result.
    messages.push({ role: "assistant", content: message.content as Anthropic.Beta.BetaContentBlockParam[] });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const use of uses) {
      const result = await runner.call(use.name, use.input);
      results.push({ type: "tool_result", tool_use_id: use.id, content: result.text, is_error: result.isError });
    }
    messages.push({ role: "user", content: results });
  }
  if (message.stop_reason === "refusal") throw new AiError("Claude declined to answer that.");
  const text = message.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  if (!text && !runner?.used.length) throw new AiError("Claude gave no answer. Try asking another way.");
  return { text, model: message.model };
}

async function postJson(provider: AiProvider, model: string, url: string, headers: Record<string, string>, body: unknown, fetchFn: Fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AiError(problemFor(provider, undefined, model));
  }
  if (!res.ok) {
    void res.body?.cancel();
    throw new AiError(problemFor(provider, res.status, model), res.status);
  }
  try {
    return await res.json();
  } catch {
    throw new AiError(problemFor(provider, 502, model));
  }
}

interface OpenAIResponse {
  model?: string;
  output?: { type?: string; call_id?: string; name?: string; arguments?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
}

async function answerWithOpenAI(
  key: string,
  model: string,
  { system, turns }: Conversation,
  fetchFn: Fetch,
  tools: ProviderTool[],
  runner: ToolRunner | null,
): Promise<Answer> {
  let input: unknown[] = turns.map((t) => ({ role: t.role, content: t.text }));
  let body: OpenAIResponse;
  for (;;) {
    body = (await postJson(
      "openai",
      model,
      "https://api.openai.com/v1/responses",
      { authorization: `Bearer ${key}` },
      {
        model,
        instructions: system,
        input,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        store: false,
        ...(tools.length > 0 && {
          tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.schema, strict: false })),
          // Nothing is stored, so its reasoning comes back encrypted, to be sent again with the tools' results.
          include: ["reasoning.encrypted_content"],
        }),
      },
      fetchFn,
    )) as OpenAIResponse;
    const calls = (body.output ?? []).filter((o) => o.type === "function_call" && typeof o.call_id === "string" && typeof o.name === "string");
    if (!runner || calls.length === 0 || !runner.canContinue) break;
    const results = [];
    for (const call of calls) {
      const args = parseArguments(call.arguments);
      const result = args === null ? { text: "The arguments weren't JSON.", isError: true } : await runner.call(call.name!, args);
      results.push({ type: "function_call_output", call_id: call.call_id, output: result.isError ? `Error: ${result.text}` : result.text });
    }
    input = [...input, ...(body.output ?? []), ...results];
  }
  const parts = (body.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  const text = parts
    .flatMap((c) => (c.type === "output_text" && typeof c.text === "string" ? [c.text] : []))
    .join("")
    .trim();
  if (!text && parts.some((c) => c.type === "refusal")) throw new AiError("ChatGPT declined to answer that.");
  if (!text && !runner?.used.length) throw new AiError("ChatGPT gave no answer. Try asking another way.");
  return { text, model: typeof body.model === "string" ? body.model : model };
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name?: string; args?: unknown };
}

interface GeminiResponse {
  modelVersion?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { role?: string; parts?: GeminiPart[] } }[];
}

async function answerWithGemini(
  key: string,
  model: string,
  { system, turns }: Conversation,
  fetchFn: Fetch,
  tools: ProviderTool[],
  runner: ToolRunner | null,
): Promise<Answer> {
  const contents: unknown[] = turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] }));
  let body: GeminiResponse;
  for (;;) {
    body = (await postJson(
      "gemini",
      model,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": key },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
        ...(tools.length > 0 && {
          tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.schema })) }],
        }),
      },
      fetchFn,
    )) as GeminiResponse;
    const parts = body.candidates?.[0]?.content?.parts ?? [];
    const calls = parts.flatMap((p) => (p.functionCall && typeof p.functionCall.name === "string" ? [p.functionCall] : []));
    if (!runner || calls.length === 0 || !runner.canContinue) break;
    // Its whole turn goes back (thought signatures included), then each call's result.
    contents.push({ role: "model", parts });
    const responses = [];
    for (const call of calls) {
      const result = await runner.call(call.name!, call.args ?? {});
      responses.push({
        functionResponse: { ...(call.id && { id: call.id }), name: call.name, response: result.isError ? { error: result.text } : { result: result.text } },
      });
    }
    contents.push({ role: "user", parts: responses });
  }
  const candidate = body.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .flatMap((p) => (typeof p.text === "string" && !p.thought ? [p.text] : []))
    .join("")
    .trim();
  if (!text && (body.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY")) throw new AiError("Gemini declined to answer that.");
  if (!text && !runner?.used.length) throw new AiError("Gemini gave no answer. Try asking another way.");
  return { text, model: typeof body.modelVersion === "string" ? body.modelVersion : model };
}

interface OpenRouterToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface OpenRouterResponse {
  model?: string;
  error?: { code?: number; message?: string };
  choices?: {
    finish_reason?: string;
    error?: { code?: number };
    message?: { role?: string; content?: string | null; refusal?: string | null; tool_calls?: OpenRouterToolCall[] };
  }[];
}

/**
 * OpenRouter: one key for many companies' models, through its OpenAI-style chat completions. The
 * model id is `vendor/model`. It can answer 200 with an `error` when the model's own provider fails.
 */
async function answerWithOpenRouter(
  key: string,
  model: string,
  { system, turns }: Conversation,
  fetchFn: Fetch,
  tools: ProviderTool[],
  runner: ToolRunner | null,
): Promise<Answer> {
  const messages: unknown[] = [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role, content: t.text }))];
  let body: OpenRouterResponse;
  for (;;) {
    body = (await postJson(
      "openrouter",
      model,
      "https://openrouter.ai/api/v1/chat/completions",
      { authorization: `Bearer ${key}`, "x-openrouter-title": "Canvas Comments" },
      {
        model,
        messages,
        max_tokens: MAX_OUTPUT_TOKENS,
        ...(tools.length > 0 && {
          tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })),
        }),
      },
      fetchFn,
    )) as OpenRouterResponse;
    const failed = body.error?.code ?? body.choices?.[0]?.error?.code;
    if (failed !== undefined)
      throw new AiError(problemFor("openrouter", typeof failed === "number" ? failed : 502, model), typeof failed === "number" ? failed : undefined);
    const message = body.choices?.[0]?.message;
    const calls = (message?.tool_calls ?? []).filter((c) => typeof c.id === "string" && typeof c.function?.name === "string");
    if (!runner || !message || calls.length === 0 || !runner.canContinue) break;
    // Its whole turn goes back (reasoning details included), then each call's result.
    messages.push(message);
    for (const call of calls) {
      const args = parseArguments(call.function!.arguments);
      const result = args === null ? { text: "The arguments weren't JSON.", isError: true } : await runner.call(call.function!.name!, args);
      messages.push({ role: "tool", tool_call_id: call.id, content: result.isError ? `Error: ${result.text}` : result.text });
    }
  }
  const message = body.choices?.[0]?.message;
  const text = (typeof message?.content === "string" ? message.content : "").trim();
  if (!text && message?.refusal) throw new AiError("The model declined to answer that.");
  if (!text && !runner?.used.length) throw new AiError("OpenRouter gave no answer. Try asking another way, or choose another model.");
  return { text, model: typeof body.model === "string" ? body.model : model };
}
