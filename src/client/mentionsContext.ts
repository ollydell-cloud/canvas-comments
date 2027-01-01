import { createContext, createElement, type ReactNode, use, useEffect, useState } from "react";
import type { AccessToken, Typing } from "../shared/protocol.js";
import { AI_PROVIDER_INFO, type AiProvider, type ApiKeyInfo, isKeyedAi } from "../shared/ai.js";
import type { ClientConfig } from "../shared/config.js";
import { mentionedProviders, namesOf } from "../shared/mentions.js";

/**
 * What a comment box can offer after `@` on a canvas page, and how to stop an assistant that's
 * answering one of my mentions. Provided by `Board` in App.tsx; null elsewhere (no list, no Stop).
 */
export interface Mentionables {
  /** The assistants I can ask: the providers I have an API key for, then Ollama where the server has one. The first is the one a comment box offers. */
  assistants: readonly AiProvider[];
  /** My own agents, by their tokens' handles (`@Cursor`), for get_mentions. */
  agents: readonly { handle: string; name: string }[];
  /** People on the canvas, me and assistants left out. */
  people: readonly string[];
  /** People who have commented here, and aren't on it now. */
  away: readonly string[];
  me: string;
  /** Assistants waiting for their turn, by thread, next first: "ChatGPT (for Ada)". */
  waiting: Typing;
  /** Stops my assistants in a thread, working or waiting (`mention.stop`). */
  stop: (threadId: string) => void;
  /** My and others' assistants' replies whose changes can still be undone, by comment id. */
  undoable: ReadonlySet<string>;
  /** Undoes everything my assistant changed for its reply; null when not connected. */
  undoAnswer: (commentId: string) => Promise<{ undone: number; skipped: number }> | null;
}

export const MentionsContext = createContext<Mentionables | null>(null);

export const useMentionables = () => use(MentionsContext);

/** The people a mention on this canvas can mean, for highlighting: the same list while nobody new comes. */
export const NamesContext = createContext<readonly string[]>([]);

/** Both, for a canvas page. */
export const MentionsProvider = ({ value, names, children }: { value: Mentionables; names: readonly string[]; children: ReactNode }) =>
  createElement(MentionsContext, { value }, createElement(NamesContext, { value: names }, children));

/**
 * Who I can ask, the one to start with first: the services I have a key for (not one for making 3D
 * models, which the assistant uses by itself), then the server's Ollama. Its model is often a small one,
 * slower and unable to change a canvas, so it's for those without a key (DECISIONS.md, 175).
 */
export const whoIAsk = (keys: readonly Pick<ApiKeyInfo, "provider">[], ollama: ClientConfig["ollama"], signedIn: boolean): AiProvider[] => [
  ...keys.flatMap((k) => (isKeyedAi(k.provider) ? [k.provider] : [])),
  ...(ollama === "anyone" || (ollama === "signed-in" && signedIn) ? (["ollama"] as const) : []),
];

/** A comment that asks an assistant: with its name in front ("@Ollama "), unless it mentions it already. */
export const askIn = (body: string, assistant: AiProvider): string =>
  mentionedProviders(body).includes(assistant) ? body : `@${AI_PROVIDER_INFO[assistant].assistant} ${body}`;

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
    .filter(({ p }) => namesOf(p).some(matches))
    .map(({ p, info }) => ({
      id: `assistant-${p}`,
      label: info.assistant,
      detail: p === "ollama" ? "Asks this server's own AI model" : `Asks ${info.assistant}, with your ${info.company} key`,
      insert: `@${info.assistant} `,
      assistant: p,
    }));
  const agents = m.agents
    .filter((a) => matches(a.handle))
    .map((a) => ({ id: `agent-${a.handle}`, label: a.handle, detail: `Your agent: ${a.name}`, insert: `@${a.handle} `, assistant: null }));
  const people = m.people
    .filter(matches)
    .map((name) => ({ id: `person-${name}`, label: name, detail: "On this canvas", insert: `@${name} `, assistant: null }));
  const away = m.away.filter(matches).map((name) => ({ id: `person-${name}`, label: name, detail: "Not here now", insert: `@${name} `, assistant: null }));
  return [...assistants, ...agents, ...people, ...away].slice(0, 8);
}

/** My tokens that have a handle (GET /api/tokens), for the list after "@"; none when not signed in. */
export function useMyAgents(signedIn: boolean): readonly { handle: string; name: string }[] {
  const [agents, setAgents] = useState<readonly { handle: string; name: string }[]>([]);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    fetch("/api/tokens")
      .then((res) => (res.ok ? (res.json() as Promise<{ tokens: AccessToken[] }>) : { tokens: [] }))
      .then(({ tokens }) => live && setAgents(tokens.flatMap((t) => (t.handle ? [{ handle: t.handle, name: t.name }] : []))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [signedIn]);
  return signedIn ? agents : [];
}

/** The `@` being typed just before the caret, if any: where it starts, and the letters after it. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const found = /(?:^|\s)@([\p{L}\p{N}_-]{0,30})$/u.exec(before);
  if (!found) return null;
  return { start: caret - found[1]!.length - 1, query: found[1]! };
}
