import { AI_PROVIDERS, AI_PROVIDER_INFO, type AiProvider } from "./ai.js";
import { isAgentName } from "./protocol.js";

/**
 * Mentions of the built-in assistants in a comment: `@Claude`, `@ChatGPT`, `@Gemini` or `@OpenRouter`
 * (AI_PROVIDER_INFO's names), in any case, as a whole word. A comment that mentions one asks that
 * assistant to act on its thread (`summonFromComment()` in src/server/index.ts). Shared, so the app
 * highlights exactly what the server answers to.
 */
const NAMES = new Map(AI_PROVIDERS.map((p) => [AI_PROVIDER_INFO[p].assistant.toLowerCase(), p]));

/**
 * `@` with nothing word-like just before it (so not an email address), then a name with nothing
 * word-like after it. A new one for each use: a global pattern keeps where it got to.
 */
const SOURCE = `(?<![\\p{L}\\p{N}_@.])@(${[...NAMES.keys()].join("|")})(?![\\p{L}\\p{N}_])`;
const mentions = () => new RegExp(SOURCE, "giu");

/**
 * The name an assistant's reply to a mention is posted under: "Claude (for Ada)", naming the model and
 * the person it acts for. `helper`: the number of one it split its work with, "Claude 2 (for Ada)". Nobody can choose a name like it (cleanAuthor() in src/server/threads.ts).
 */
export const mentionReplyName = (provider: AiProvider, owner: string, helper?: number) =>
  `${AI_PROVIDER_INFO[provider].assistant}${helper === undefined ? "" : ` ${helper}`} (for ${owner})`;

const REPLY_NAME = new RegExp(`^(?:${[...NAMES.keys()].join("|")})(?: [2-9])? \\(for (.+)\\)$`, "iu");

/** Whose assistant a name like "Claude (for Ada)" is: "Ada", or null for any other name. */
export function mentionReplyOwner(author: string): string | null {
  return REPLY_NAME.exec(author)?.[1] ?? null;
}

/** The assistant that split its work with this one: "Claude (for Ada)" for "Claude 2 (for Ada)". Null for any other name. */
export const helperOf = (author: string): string | null =>
  mentionReplyOwner(author) !== null && / [2-9] \(for /u.test(author) ? author.replace(/ [2-9] \(for /u, " (for ") : null;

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

/** A comment's text in pieces: plain text, and the mentions in it, for highlighting. */
export function mentionParts(body: string): { text: string; mention: AiProvider | null }[] {
  const parts: { text: string; mention: AiProvider | null }[] = [];
  let at = 0;
  for (const found of body.matchAll(mentions())) {
    if (found.index > at) parts.push({ text: body.slice(at, found.index), mention: null });
    parts.push({ text: found[0], mention: NAMES.get(found[1]!.toLowerCase())! });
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
  return handles.filter((h) => {
    const escaped = h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}_@.])@${escaped}(?![\\p{L}\\p{N}_])`, "iu").test(body);
  });
}
