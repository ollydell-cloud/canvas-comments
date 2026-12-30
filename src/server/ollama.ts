import type { Answer, Conversation, Fetch, ProviderTool } from "./aiProviders.js";
import { AiError, ToolRunner } from "./aiProviders.js";
import { isModelId } from "../shared/ai.js";

/**
 * Ollama, an AI service whoever runs this server hosts themselves: on their own computer while
 * developing, beside the app on Railway, or on another machine. It's set up with environment
 * variables, not per person: there are no keys to add, and nobody types its address in the app, which
 * would let them send the server to addresses on its private network. DECISIONS.md, 175.
 *
 * It's asked through its own API (`/api/chat`), not its OpenAI-style one, which can't set how much
 * the model can hold (its context). Ollama leaves out what doesn't fit without saying so, so everything is
 * cut to fit here first, and `truncate: false` makes it refuse the rest.
 */

export interface OllamaSettings {
  /** Where it is, without a slash at the end: "http://localhost:11434". */
  url: string;
  /** The model that answers; null: the one last pulled. */
  model: string | null;
  /** For one behind a proxy that asks for it, as a bearer token. Ollama itself has none. */
  apiKey: string | null;
  /** How much the model holds at once, in tokens: what it's told, its tools and its answer. */
  context: number;
  /** Processor threads; null: as Ollama chooses, which on Railway counts the whole machine's. */
  threads: number | null;
}

/** Room for the tools and a busy canvas. */
export const DEFAULT_CONTEXT = 32_768;
const CONTEXT_MIN = 2_048;
const CONTEXT_MAX = 1_048_576;
/** The most an answer may be, in tokens, or a quarter of the context if that's less. */
const ANSWER_MAX = 8_192;
/**
 * Characters to a token, to work out what fits: about 4 in English and in the tools' JSON, and a bit
 * less in, say, Swedish. Where it's far less, Ollama refuses, and it's asked again with half as much,
 * at most SHORTER_TRIES times.
 */
const CHARS_PER_TOKEN = 3.5;
const SHORTER_TRIES = 3;
/** The most of the room the tools may take; when they need more, the model only answers questions. */
const TOOLS_SHARE = 2 / 3;
/** The most characters the tools' descriptions can have for a model with this much room to get them. */
export const toolsMax = (context: number): number => Math.floor(roomFor(context) * TOOLS_SHARE);
/** The most tokens of an answer, and the characters that leaves for the question and all that goes with it. */
const answerMaxFor = (context: number) => Math.min(ANSWER_MAX, Math.floor(context / 4));
const roomFor = (context: number) => Math.floor((context - answerMaxFor(context)) * CHARS_PER_TOKEN);
/** How long one question may take in all, tool calls included: a model on a processor is slow. */
const QUESTION_TIMEOUT_MS = 15 * 60_000;
/** How long to wait for its list of models, or to hear what one can do. */
const LOOKUP_TIMEOUT_MS = 15_000;
/** How long a question waits for a sleeping Ollama to wake, and how often it tries. */
const WAKE_MS = 60_000;
const WAKE_RETRY_MS = 1_500;
/** An Ollama on this computer. */
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i;

/** The settings, or null without `OLLAMA_URL`. `warn` is told of ones that can't be used. */
export function ollamaSettings(env: Record<string, string | undefined> = process.env, warn: (problem: string) => void = console.warn): OllamaSettings | null {
  const given = env.OLLAMA_URL?.trim();
  if (!given) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(given) ? given : `http://${given}`);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error();
  } catch {
    warn("OLLAMA_URL isn't an http or https address without a name and password: Ollama is off.");
    return null;
  }
  const whole = (name: string, min: number, max: number): number | null => {
    const text = env[name]?.trim();
    if (!text) return null;
    const n = Number(text);
    if (Number.isInteger(n) && n >= min && n <= max) return n;
    warn(`${name} isn't a whole number from ${min} to ${max}: it's ignored.`);
    return null;
  };
  const model = env.OLLAMA_MODEL?.trim() || null;
  if (model && !isModelId(model)) warn("OLLAMA_MODEL isn't a model's name: it's ignored.");
  return {
    url: `${url.origin}${url.pathname}`.replace(/\/+$/, "").replace(/\/(v1|api)$/, ""),
    model: isModelId(model) ? model : null,
    apiKey: env.OLLAMA_API_KEY?.trim() || null,
    context: whole("OLLAMA_CONTEXT", CONTEXT_MIN, CONTEXT_MAX) ?? DEFAULT_CONTEXT,
    threads: whole("OLLAMA_THREADS", 1, 1024),
  };
}

interface ToolCall {
  id?: string;
  function?: { name?: string; arguments?: unknown };
}

/** A message as Ollama's API has it. */
export interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  thinking?: string;
  tool_calls?: ToolCall[];
  tool_name?: string;
  tool_call_id?: string;
}

const LEFT_OUT = "[Left out to make room.]";
const CANVAS = /<canvas_content>\n([\s\S]*)\n<\/canvas_content>/;
const CANVAS_CUT = "\n\n[The rest of the canvas was left out: it's too long for this model.]";

const sizeOf = (m: OllamaMessage) => m.content.length + (m.thinking?.length ?? 0) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0);

const lastWith = (messages: readonly OllamaMessage[], is: (m: OllamaMessage) => boolean) => messages.map(is).lastIndexOf(true);

/**
 * The messages cut to at most `max` characters, giving up first what matters least: what earlier tool
 * calls answered, then the canvas's content down to half the room, then the conversation's oldest
 * turns, then what the latest tool calls answered, then the rest of the canvas's content. The
 * instructions and the question always stay, so it can still be too long.
 */
export function fitMessages(messages: readonly OllamaMessage[], max: number): OllamaMessage[] {
  let fitted = messages.map((m) => ({ ...m }));
  const over = () => fitted.reduce((sum, m) => sum + sizeOf(m), 0) - max;
  const lastCalls = lastWith(fitted, (m) => !!m.tool_calls);

  for (const [i, m] of fitted.entries()) {
    if (over() <= 0) return fitted;
    if (m.role === "tool" && i < lastCalls && m.content.length > LEFT_OUT.length) m.content = LEFT_OUT;
  }
  /** Cuts the canvas's content by what's over, but to no less than `least` characters. */
  const cutCanvas = (least: number) => {
    const system = fitted[0]!;
    const canvas = CANVAS.exec(system.content)?.[1];
    if (over() <= 0 || canvas === undefined) return;
    const keep = Math.max(least, canvas.length - over() - CANVAS_CUT.length);
    if (keep >= canvas.length) return;
    system.content = system.content.replace(CANVAS, () => `<canvas_content>\n${canvas.slice(0, keep)}${CANVAS_CUT}\n</canvas_content>`);
  };
  cutCanvas(Math.floor(max / 2));
  // The question is the last thing a person said; the tool calls for it come after.
  // An answer never comes first: it goes with its question.
  while (lastWith(fitted, (m) => m.role === "user") > 1 && (over() > 0 || fitted[1]!.role === "assistant")) fitted = [fitted[0]!, ...fitted.slice(2)];
  const latest = fitted.slice(lastWith(fitted, (m) => !!m.tool_calls) + 1).filter((m) => m.role === "tool");
  for (const m of latest.sort((a, b) => b.content.length - a.content.length)) {
    if (over() <= 0) break;
    const note = "\n[The rest was left out: it's too long for this model.]";
    m.content = m.content.slice(0, Math.max(500, m.content.length - over() - note.length)) + note;
  }
  cutCanvas(0);
  return fitted;
}

/** What went wrong, in words for the people on the canvas. */
const problem = {
  unreachable: "Couldn't reach Ollama. Whoever runs this server can check that it's running.",
  slow: "Ollama took too long to answer. A smaller model would be quicker.",
  tooLong: "That's more than Ollama's model can hold at once. Whoever runs this server can give it more room (OLLAMA_CONTEXT).",
  noModels: "Ollama has no models yet. Whoever runs this server can add one, with ollama pull.",
  noModel: (model: string) => `Ollama doesn't have the model ${model}. Whoever runs this server can add it, with ollama pull ${model}.`,
  refused: "Ollama refused this server's key. Whoever runs this server can check it (OLLAMA_API_KEY).",
  busy: "Ollama has too many questions waiting. Try again in a moment.",
  failed: "Ollama couldn't answer just now. Try again in a moment.",
};

class TooLong extends Error {}

/** An error an answer or a line of one holds, for people. Throws TooLong when the input didn't fit. */
function problemFrom(status: number, said: string, model: string): AiError {
  if (/context (size|length)|prompt is too long/i.test(said)) throw new TooLong();
  // For whoever runs the server: Ollama's own words can hold a path, or how much memory it lacks.
  console.warn(`Ollama said ${status}: ${said.slice(0, 300)}`);
  if (status === 401 || status === 403) return new AiError(problem.refused, status);
  if (status === 404) return new AiError(problem.noModel(model), status);
  if (status === 503) return new AiError(problem.busy, status);
  return new AiError(problem.failed, status);
}

const errorIn = (text: string): string => {
  try {
    const { error } = JSON.parse(text) as { error?: unknown };
    return typeof error === "string" ? error : text;
  } catch {
    return text;
  }
};

/** Whether a failed request ran out of time, rather than never getting there. */
const tookTooLong = (err: unknown): boolean =>
  err instanceof Error &&
  (err.name === "TimeoutError" || ["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"].includes((err.cause as { code?: string } | undefined)?.code ?? ""));

/** Whether a request was stopped by the person who asked (mention.stop). */
const wasStopped = (err: unknown): boolean => err instanceof Error && err.name === "AbortError";

class Ollama {
  /** Until when a failed request may only mean that it's still waking: from the question's first one that failed. */
  private wakeUntil: number | null = null;

  constructor(
    private readonly settings: OllamaSettings,
    private readonly fetchFn: Fetch,
  ) {}

  /**
   * One request. A service that sleeps while nobody asks, as Ollama can on Railway, is woken by the
   * first one, which itself fails: so it's sent again until there's an answer, for WAKE_MS in all for
   * a question. Not for an Ollama on this computer: that one isn't running.
   */
  private async request(path: string, body: unknown, signal: () => AbortSignal): Promise<Response> {
    const { url, apiKey } = this.settings;
    for (;;) {
      let failed: unknown;
      try {
        const res = await this.fetchFn(`${url}${path}`, {
          method: body === undefined ? "GET" : "POST",
          headers: { ...(body !== undefined && { "content-type": "application/json" }), ...(apiKey && { authorization: `Bearer ${apiKey}` }) },
          ...(body !== undefined && { body: JSON.stringify(body) }),
          signal: signal(),
        });
        if (res.status !== 502 || !this.mayBeWaking()) return res;
        void res.body?.cancel();
      } catch (err) {
        failed = err;
      }
      if (failed !== undefined && (tookTooLong(failed) || wasStopped(failed) || !this.mayBeWaking())) {
        throw new AiError(tookTooLong(failed) ? problem.slow : problem.unreachable);
      }
      await new Promise((resolve) => setTimeout(resolve, WAKE_RETRY_MS));
    }
  }

  private mayBeWaking(): boolean {
    this.wakeUntil ??= Date.now() + WAKE_MS;
    return !LOCAL.test(this.settings.url) && Date.now() < this.wakeUntil;
  }

  private async lookup(path: string, body: unknown, model: string): Promise<unknown> {
    const res = await this.request(path, body, () => AbortSignal.timeout(LOOKUP_TIMEOUT_MS));
    try {
      const text = await res.text();
      if (!res.ok) throw problemFrom(res.status, errorIn(text), model);
      return JSON.parse(text) as unknown;
    } catch (err) {
      throw err instanceof AiError ? err : new AiError(problem.failed);
    }
  }

  /** The model that answers: the one set, or the one last pulled. Never one that only passes questions on to Ollama's cloud, unless it's set. */
  async model(): Promise<string> {
    if (this.settings.model) return this.settings.model;
    const { models } = (await this.lookup("/api/tags", undefined, "")) as { models?: { name?: unknown; remote_host?: unknown }[] };
    const local = (models ?? []).find((m) => isModelId(m.name) && !m.remote_host);
    if (!local) throw new AiError(problem.noModels);
    return local.name as string;
  }

  /** Whether a model says it can call tools. */
  async callsTools(model: string): Promise<boolean> {
    const { capabilities } = (await this.lookup("/api/show", { model }, model)) as { capabilities?: unknown };
    return Array.isArray(capabilities) && capabilities.includes("tools");
  }

  /** One round: the model's next message, whole. It's streamed only so a slow one isn't cut off. */
  async chat(body: Record<string, unknown>, model: string, signal: AbortSignal): Promise<{ message: OllamaMessage; ranOut: boolean }> {
    const res = await this.request("/api/chat", body, () => signal);
    if (!res.ok) throw problemFrom(res.status, errorIn(await res.text().catch(() => "")), model);
    const message: OllamaMessage = { role: "assistant", content: "" };
    const calls: ToolCall[] = [];
    let ranOut = false;
    let done = false;
    const read = (line: string) => {
      if (!line.trim()) return;
      const part = JSON.parse(line) as { message?: Partial<OllamaMessage>; done?: boolean; done_reason?: string; error?: unknown };
      if (part.error !== undefined) throw problemFrom(res.status, String(part.error), model);
      message.content += part.message?.content ?? "";
      if (part.message?.thinking) message.thinking = (message.thinking ?? "") + part.message.thinking;
      calls.push(...(part.message?.tool_calls ?? []));
      if (part.done) done = true;
      if (part.done_reason === "length") ranOut = true;
    };
    try {
      let rest = "";
      const decoder = new TextDecoder();
      for await (const chunk of res.body ?? []) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
        rest = lines.pop()!;
        lines.forEach(read);
      }
      read(rest);
    } catch (err) {
      if (err instanceof AiError || err instanceof TooLong) throw err;
      throw new AiError(tookTooLong(err) ? problem.slow : problem.failed);
    }
    if (!done) throw new AiError(problem.failed); // it stopped halfway
    if (calls.length) message.tool_calls = calls;
    return { message, ranOut };
  }
}

/** The tools as Ollama is told of them. */
export const describedTools = (tools: readonly ProviderTool[]) =>
  tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } }));

/**
 * Asks Ollama to answer the conversation's last question. `conversation` gives what it's told with
 * tools or without: it gets them only when its model can call tools and they leave room for the
 * rest. Throws AiError.
 */
export async function answerWithOllama(
  settings: OllamaSettings,
  conversation: (withTools: boolean) => Conversation,
  fetchFn: Fetch = fetch,
  tools: ProviderTool[] = [],
): Promise<Answer> {
  const ollama = new Ollama(settings, fetchFn);
  const model = await ollama.model();
  const answerMax = answerMaxFor(settings.context);
  const room = roomFor(settings.context);
  const described = describedTools(tools);
  const toolsSize = JSON.stringify(described).length;
  const withTools = tools.length > 0 && toolsSize <= toolsMax(settings.context) && (await ollama.callsTools(model));

  const { system, turns } = conversation(withTools);
  const messages: OllamaMessage[] = [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role, content: t.text }))];
  const runner = new ToolRunner(withTools ? tools : []);
  const signal = AbortSignal.timeout(QUESTION_TIMEOUT_MS);
  let max = room - (withTools ? toolsSize : 0);
  /** Null when it was too long. */
  const ask = (fitted: OllamaMessage[]) =>
    ollama
      .chat(
        {
          model,
          messages: fitted,
          stream: true,
          truncate: false,
          shift: false,
          options: { num_ctx: settings.context, num_predict: answerMax, ...(settings.threads && { num_thread: settings.threads }) },
          ...(withTools && { tools: described }),
        },
        model,
        signal,
      )
      .catch((err: unknown) => {
        if (err instanceof TooLong) return null;
        throw err;
      });
  for (;;) {
    let got = await ask(fitMessages(messages, max));
    // More tokens than its characters suggested, as in Chinese or Japanese. A refusal takes no time.
    for (let tries = 0; !got && tries < SHORTER_TRIES; tries++) {
      max = Math.floor(max / 2);
      got = await ask(fitMessages(messages, max));
    }
    if (!got) throw new AiError(problem.tooLong);
    const { message, ranOut } = got;
    const calls = (message.tool_calls ?? []).filter((c) => typeof c.function?.name === "string");
    if (withTools && calls.length > 0 && runner.canContinue) {
      // Its whole turn goes back (thinking included), then each call's result.
      messages.push(message);
      for (const call of calls) {
        const name = call.function!.name!;
        const result = await runner.call(name, call.function!.arguments ?? {});
        messages.push({
          role: "tool",
          tool_name: name,
          ...(call.id && { tool_call_id: call.id }),
          content: result.isError ? `Error: ${result.text}` : result.text,
        });
      }
      continue;
    }
    // Some models write their thinking into the answer.
    const text = message.content.replace(/^\s*<think>[\s\S]*?<\/think>/, "").trim();
    if (!text && !runner.used.length) {
      throw new AiError(
        ranOut ? "Ollama's model ran out of room before it answered. Try asking for less at once." : "Ollama gave no answer. Try asking another way.",
      );
    }
    return { text, model, used: runner.used };
  }
}
