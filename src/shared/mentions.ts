import { AI_PROVIDERS, AI_PROVIDER_INFO, type AiProvider } from "./ai.js";
import { isAgentName } from "./protocol.js";

/**
 * Mentions of the built-in assistants in a comment: `@Claude`, `@ChatGPT`, `@Gemini`, `@OpenRouter` or `@Ollama`
 * (AI_PROVIDER_INFO's names, and `@Llama` for Ollama, whose models are mostly called that), in any case, as a whole word. A comment that mentions one asks that
 * assistant to act on its thread (`summonFromComment()` in src/server/index.ts). Shared, so the app
 * highlights exactly what the server answers to.
 */
const OWN_NAMES = new Map(AI_PROVIDERS.map((p) => [AI_PROVIDER_INFO[p].assistant.toLowerCase(), p]));
const NAMES = new Map<string, AiProvider>([...OWN_NAMES, ["llama", "ollama"]]);
/** Every name that asks an assistant, as it's typed after `@`. */
export const namesOf = (provider: AiProvider): string[] => [...NAMES].flatMap(([name, p]) => (p === provider ? [name] : []));

/**
 * `@` with nothing word-like just before it (so not an email address), then a name with nothing
 * word-like after it. A new one for each use: a global pattern keeps where it got to.
 */
const SOURCE = `(?<![\\p{L}\\p{N}_@.])@(${[...NAMES.keys()].join("|")})(?![\\p{L}\\p{N}_])`;
const mentions = () => new RegExp(SOURCE, "giu");

/**
 * The name an assistant's reply to a mention is posted under: "Claude (for Ada)", naming the model and
 * the person it acts for. Nobody can choose a name like it (cleanAuthor() in src/server/threads.ts).
 */
export const mentionReplyName = (provider: AiProvider, owner: string) => `${AI_PROVIDER_INFO[provider].assistant} (for ${owner})`;

// "Claude 2 (for Ada)" too: helpers had such names while an assistant could split a job (DECISIONS.md, 169), and canvases have them saved.
const REPLY_NAME = new RegExp(`^(?:${[...OWN_NAMES.keys()].join("|")})(?: [2-9])? \\(for (.+)\\)$`, "iu");

/** Whose assistant a name like "Claude (for Ada)" is: "Ada", or null for any other name. */
export function mentionReplyOwner(author: string): string | null {
  return REPLY_NAME.exec(author)?.[1] ?? null;
}

/** The model in a name like "Claude (for Ada)": "Claude". */
export const mentionReplyModel = (author: string) => author.replace(/ \(for .+\)$/u, "");

/**
 * Whether a name is an AI assistant's: "✨ Ada's assistant" (an agent through MCP) or "Claude (for Ada)"
 * (the built-in assistant answering for Ada, in a thread or on the canvas).
 */
export const isAssistantName = (author: string) => isAgentName(author) || mentionReplyOwner(author) !== null;

/** The assistants a comment mentions, each once, in the order they're first named: the order they take turns in. */
export function mentionedProviders(body: string): AiProvider[] {
  return [...new Set([...body.matchAll(mentions())].map((found) => NAMES.get(found[1]!.toLowerCase())!))];
}

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A pattern for each list of names, made once: comments are looked at often. Null for a list without any. */
const patterns = new WeakMap<readonly string[], RegExp | null>();
/** People's names after `@`, as whole words in any case: where one name begins another ("Ada", "Ada Lovelace"), the longest that fits. */
function namesPattern(names: readonly string[]): RegExp | null {
  let pattern = patterns.get(names);
  if (pattern === undefined) {
    const longestFirst = names.filter((n) => n !== "").sort((a, b) => b.length - a.length);
    pattern = longestFirst.length > 0 ? new RegExp(`(?<![\\p{L}\\p{N}_@.])@(${longestFirst.map(escaped).join("|")})(?![\\p{L}\\p{N}_])`, "giu") : null;
    patterns.set(names, pattern);
  }
  return pattern;
}

/** Which of these people a comment mentions ("@Ada Lovelace"), each once, as given. Not one with an assistant's name: `@Claude` asks Claude. */
export function peopleMentioned(body: string, names: readonly string[]): string[] {
  const pattern = body.includes("@") ? namesPattern(names) : null;
  if (!pattern) return [];
  const found = new Set([...body.matchAll(pattern)].map((m) => m[1]!.toLowerCase()));
  return names.filter((n) => found.has(n.toLowerCase()) && !NAMES.has(n.toLowerCase()));
}

/** A comment's text in pieces: plain text, and the mentions in it, of assistants and of the people in `names`, for highlighting. */
export function mentionParts(body: string, names: readonly string[] = []): { text: string; mention: AiProvider | "person" | null }[] {
  const parts: { text: string; mention: AiProvider | "person" | null }[] = [];
  const people = body.includes("@") ? namesPattern(names) : null;
  // A person whose name goes on after an assistant's ("Claude Monet") is meant by the longer one.
  const all = [...(people ? body.matchAll(people) : []), ...body.matchAll(mentions())].sort((a, b) => a.index - b.index || b[0].length - a[0].length);
  let at = 0;
  for (const found of all) {
    if (found.index < at) continue;
    if (found.index > at) parts.push({ text: body.slice(at, found.index), mention: null });
    parts.push({ text: found[0], mention: NAMES.get(found[1]!.toLowerCase()) ?? "person" });
    at = found.index + found[0].length;
  }
  if (at < body.length) parts.push({ text: body.slice(at), mention: null });
  return parts;
}

/**
 * Which of `handles` (a person's agents, by their tokens' handles: "Cursor") a comment mentions,
 * as "@Cursor", in any case, as a whole word: each one once, as given.
 */
export function handlesMentioned(body: string, handles: readonly string[]): string[] {
  return handles.filter((h) => new RegExp(`(?<![\\p{L}\\p{N}_@.])@${escaped(h)}(?![\\p{L}\\p{N}_])`, "iu").test(body));
}
