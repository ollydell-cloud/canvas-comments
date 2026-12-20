import { AI_PROVIDERS, AI_PROVIDER_INFO, type AiProvider } from "./ai.js";

/**
 * Mentions of the built-in assistants in a comment: `@Claude`, `@ChatGPT` or `@Gemini`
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

/** The assistant a comment mentions first, or null. A comment summons at most one. */
export function mentionedProvider(body: string): AiProvider | null {
  const found = mentions().exec(body);
  return found ? NAMES.get(found[1]!.toLowerCase())! : null;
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
