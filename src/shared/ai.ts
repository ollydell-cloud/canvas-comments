/**
 * The AI services a signed-in person can bring their own API key for (src/server/apiKeys.ts), and
 * that the AI assistant on a canvas can answer with (src/server/aiProviders.ts). Shared by the
 * dashboard's **API keys** dialog and the server.
 */
export const AI_PROVIDERS = ["anthropic", "openai", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const isAiProvider = (value: unknown): value is AiProvider => typeof value === "string" && (AI_PROVIDERS as readonly string[]).includes(value);

export interface AiProviderInfo {
  /** The company, for "Your Anthropic key". */
  company: string;
  /** Its models' family name, for "Ask Claude". */
  assistant: string;
  /** Where a person makes a key. */
  keysUrl: string;
  /** What a key looks like, as a placeholder: its start only. */
  placeholder: string;
}

export const AI_PROVIDER_INFO: Record<AiProvider, AiProviderInfo> = {
  anthropic: { company: "Anthropic", assistant: "Claude", keysUrl: "https://platform.claude.com/settings/keys", placeholder: "sk-ant-…" },
  openai: { company: "OpenAI", assistant: "ChatGPT", keysUrl: "https://platform.openai.com/api-keys", placeholder: "sk-…" },
  gemini: { company: "Google", assistant: "Gemini", keysUrl: "https://aistudio.google.com/apikey", placeholder: "AIza…" },
};

/** The longest key accepted: real ones are well under it. */
export const API_KEY_MAX = 300;

/** What the browser is told about one of its keys: never the key, only its last four characters. */
export interface ApiKeyInfo {
  provider: AiProvider;
  /** The key's last four characters, to tell keys apart. */
  hint: string;
  addedAt: string;
  /** When the provider last accepted it (on adding, and on each answer). */
  checkedAt: string;
}
