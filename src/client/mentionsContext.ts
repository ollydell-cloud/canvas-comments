import { createContext, use } from "react";
import { AI_PROVIDER_INFO, type AiProvider } from "../shared/ai.js";

/**
 * What a comment box can offer after `@` on a canvas page, and how to stop an assistant that's
 * answering one of my mentions. Provided by `Board` in App.tsx; null elsewhere (no list, no Stop).
 */
export interface Mentionables {
  /** The assistants I can ask: the providers I have an API key for. */
  assistants: readonly AiProvider[];
  /** People on the canvas, me and assistants left out. */
  people: readonly string[];
  me: string;
  /** Stops my assistant answering in a thread (`mention.stop`). */
  stop: (threadId: string) => void;
}

export const MentionsContext = createContext<Mentionables | null>(null);

export const useMentionables = () => use(MentionsContext);

/** One choice in the list: what's shown, and what replaces `@` and the letters typed after it. */
export interface MentionOption {
  id: string;
  label: string;
  detail: string;
  insert: string;
  assistant: AiProvider | null;
}

/**
 * The choices for what's typed after `@`: assistants first, then people, those whose name (or a word
 * of it) starts with it, case ignored. At most 8.
 */
export function mentionOptions(m: Mentionables, query: string): MentionOption[] {
  const q = query.toLowerCase();
  const matches = (name: string) =>
    !q ||
    name.toLowerCase().startsWith(q) ||
    name
      .toLowerCase()
      .split(/\s+/)
      .some((w) => w.startsWith(q));
  const assistants = m.assistants
    .map((p) => ({ p, info: AI_PROVIDER_INFO[p] }))
    .filter(({ info }) => matches(info.assistant))
    .map(({ p, info }) => ({
      id: `assistant-${p}`,
      label: info.assistant,
      detail: `Asks ${info.assistant}, with your ${info.company} key`,
      insert: `@${info.assistant} `,
      assistant: p,
    }));
  const people = m.people
    .filter(matches)
    .map((name) => ({ id: `person-${name}`, label: name, detail: "On this canvas", insert: `@${name} `, assistant: null }));
  return [...assistants, ...people].slice(0, 8);
}

/** The `@` being typed just before the caret, if any: where it starts, and the letters after it. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const found = /(?:^|\s)@([\p{L}\p{N}_-]{0,30})$/u.exec(before);
  if (!found) return null;
  return { start: caret - found[1]!.length - 1, query: found[1]! };
}
