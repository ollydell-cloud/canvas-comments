import Anthropic, { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { AI_PROVIDER_INFO, type AiProvider } from "../shared/ai.js";

/**
 * The AI services the canvas's AI assistant answers with, each called with the asking person's own
 * key (apiKeys.ts): Anthropic through its SDK, OpenAI (the Responses API) and Google Gemini
 * (generateContent) over HTTPS. `checkKey()` asks a service whether a key works, without spending
 * anything (it lists the service's models); `answer()` sends the conversation.
 *
 * The model each one uses can be changed with `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI` and
 * `AI_MODEL_GEMINI`, so a new model needs no new release. Nothing here logs or returns a key: errors
 * carry only the service's HTTP status, turned into words for people.
 */

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-6.3-astra",
  gemini: "gemini-helium",
};

/** The model a provider answers with: its environment variable, or the default. */
export function modelFor(provider: AiProvider, env: Record<string, string | undefined> = process.env): string {
  const set = env[`AI_MODEL_${provider.toUpperCase()}`]?.trim();
  return set && /^[\w.:-]{1,100}$/.test(set) ? set : DEFAULT_MODELS[provider];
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
}

/** A problem answering, in words for the people on the canvas; never holds the key. */
export class AiError extends Error {}

type Fetch = typeof fetch;

/** What a status from a provider means for the person whose key it is. */
function problemFor(provider: AiProvider, status: number | undefined): string {
  const name = AI_PROVIDER_INFO[provider].company;
  if (status === 401 || status === 403) return `${name} refused the API key. Replace it under API keys on the dashboard.`;
  if (status === 402 || status === 429)
    return `${name} is turning the key's requests away: it may have hit its rate limit or run out of credit. Try again later.`;
  if (status === 400) return `${name} couldn't take the question (it said 400). It may be too long for the model.`;
  if (status === 404) return `${name} doesn't know the model ${modelFor(provider)} for this key.`;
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

/** Asks a provider to answer the conversation's last question, with the person's key. Throws AiError. */
export async function answer(provider: AiProvider, key: string, conversation: Conversation, fetchFn: Fetch = fetch): Promise<Answer> {
  const model = modelFor(provider);
  if (provider === "anthropic") return answerWithClaude(key, model, conversation, fetchFn);
  if (provider === "openai") return answerWithOpenAI(key, model, conversation, fetchFn);
  return answerWithGemini(key, model, conversation, fetchFn);
}

async function answerWithClaude(key: string, model: string, { system, turns }: Conversation, fetchFn: Fetch): Promise<Answer> {
  let message: Anthropic.Beta.BetaMessage;
  try {
    // Streamed, so a long answer doesn't hit a request timeout; only the whole answer is used.
    // A refusal is retried on another model by the API itself (server-side fallbacks).
    message = await anthropicClient(key, fetchFn, TIMEOUT_MS)
      .beta.messages.stream({
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system,
        messages: turns.map((t) => ({ role: t.role, content: t.text })),
      })
      .finalMessage();
  } catch (err) {
    throw new AiError(problemFor("anthropic", anthropicStatus(err)));
  }
  if (message.stop_reason === "refusal") throw new AiError("Claude declined to answer that.");
  const text = message.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  if (!text) throw new AiError("Claude gave no answer. Try asking another way.");
  return { text, model: message.model };
}

async function postJson(provider: AiProvider, url: string, headers: Record<string, string>, body: unknown, fetchFn: Fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AiError(problemFor(provider, undefined));
  }
  if (!res.ok) {
    void res.body?.cancel();
    throw new AiError(problemFor(provider, res.status));
  }
  try {
    return await res.json();
  } catch {
    throw new AiError(problemFor(provider, 502));
  }
}

interface OpenAIResponse {
  model?: string;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
}

async function answerWithOpenAI(key: string, model: string, { system, turns }: Conversation, fetchFn: Fetch): Promise<Answer> {
  const body = (await postJson(
    "openai",
    "https://api.openai.com/v1/responses",
    { authorization: `Bearer ${key}` },
    { model, instructions: system, input: turns.map((t) => ({ role: t.role, content: t.text })), max_output_tokens: MAX_OUTPUT_TOKENS, store: false },
    fetchFn,
  )) as OpenAIResponse;
  const parts = (body.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  const text = parts
    .flatMap((c) => (c.type === "output_text" && typeof c.text === "string" ? [c.text] : []))
    .join("")
    .trim();
  if (!text && parts.some((c) => c.type === "refusal")) throw new AiError("ChatGPT declined to answer that.");
  if (!text) throw new AiError("ChatGPT gave no answer. Try asking another way.");
  return { text, model: typeof body.model === "string" ? body.model : model };
}

interface GeminiResponse {
  modelVersion?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}

async function answerWithGemini(key: string, model: string, { system, turns }: Conversation, fetchFn: Fetch): Promise<Answer> {
  const body = (await postJson(
    "gemini",
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { "x-goog-api-key": key },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
    },
    fetchFn,
  )) as GeminiResponse;
  const candidate = body.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .flatMap((p) => (typeof p.text === "string" && !p.thought ? [p.text] : []))
    .join("")
    .trim();
  if (!text && (body.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY")) throw new AiError("Gemini declined to answer that.");
  if (!text) throw new AiError("Gemini gave no answer. Try asking another way.");
  return { text, model: typeof body.modelVersion === "string" ? body.modelVersion : model };
}
