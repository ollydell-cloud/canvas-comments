/**
 * The AI services a signed-in person can bring their own API key for (src/server/apiKeys.ts), and
 * that the AI assistant on a canvas can answer with (src/server/aiProviders.ts). Shared by the
 * dashboard's **API keys** dialog and the server.
 */
export const KEYED_AI = ["anthropic", "openai", "gemini", "openrouter"] as const;
export type KeyedAi = (typeof KEYED_AI)[number];

export const isKeyedAi = (value: unknown): value is KeyedAi => typeof value === "string" && (KEYED_AI as readonly string[]).includes(value);

/**
 * Every service the AI assistant can answer with: those, and Ollama, which whoever runs the server
 * hosts and sets up for everyone (src/server/ollama.ts), so there's no key to add and no model to choose.
 */
export const AI_PROVIDERS = [...KEYED_AI, "ollama"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const isAiProvider = (value: unknown): value is AiProvider => typeof value === "string" && (AI_PROVIDERS as readonly string[]).includes(value);

export interface AiProviderInfo {
  /** The company, for "Your Anthropic key". */
  company: string;
  /** Its models' family name, for "Ask Claude". */
  assistant: string;
}

export interface KeyProviderInfo extends AiProviderInfo {
  /** Where a person makes a key. */
  keysUrl: string;
  /** What a key looks like, as a placeholder: its start only. */
  placeholder: string;
}

const KEYED_AI_INFO: Record<KeyedAi, KeyProviderInfo> = {
  anthropic: { company: "Anthropic", assistant: "Claude", keysUrl: "https://platform.claude.com/settings/keys", placeholder: "sk-ant-…" },
  openai: { company: "OpenAI", assistant: "ChatGPT", keysUrl: "https://platform.openai.com/api-keys", placeholder: "sk-…" },
  gemini: { company: "Google", assistant: "Gemini", keysUrl: "https://aistudio.google.com/apikey", placeholder: "AIza…" },
  openrouter: { company: "OpenRouter", assistant: "OpenRouter", keysUrl: "https://openrouter.ai/settings/keys", placeholder: "sk-or-…" },
};

export const AI_PROVIDER_INFO: Record<AiProvider, AiProviderInfo> = { ...KEYED_AI_INFO, ollama: { company: "Ollama", assistant: "Ollama" } };

/**
 * Services that make new 3D models from words, with a person's own key: the AI assistant's
 * `create_3d_model` tool asks one (src/server/modelMaker.ts). They answer no questions, so they're
 * keys only: never an assistant, a mention or a choice of model.
 */
export const MODEL_MAKERS = ["tripo"] as const;
export type ModelMaker = (typeof MODEL_MAKERS)[number];

/** Everything a person can keep a key for, in the order of the **API keys** dialog. */
export const KEY_PROVIDERS = [...KEYED_AI, ...MODEL_MAKERS] as const;
export type KeyProvider = (typeof KEY_PROVIDERS)[number];

export const isKeyProvider = (value: unknown): value is KeyProvider => typeof value === "string" && (KEY_PROVIDERS as readonly string[]).includes(value);

/** What the dialog and errors say about each: `assistant` is what it's for. */
export const KEY_PROVIDER_INFO: Record<KeyProvider, KeyProviderInfo> = {
  ...KEYED_AI_INFO,
  tripo: { company: "Tripo", assistant: "New 3D models", keysUrl: "https://platform.tripo3d.ai/", placeholder: "tsk_…" },
};

/** One model a person can choose for a provider. `price`: US dollars per million tokens in and out, as the provider listed them (December 2026). */
export interface AiModel {
  id: string;
  name: string;
  price: readonly [input: number, output: number];
}

/**
 * The models offered for each provider, cheapest first; the first is the default, a low-cost model
 * that still handles the canvas tools well. A person picks one per key under **API keys**. OpenRouter
 * also takes any other model id it serves (`customModels`), since it has hundreds.
 */
export const AI_MODELS: Record<KeyedAi, readonly AiModel[]> = {
  anthropic: [
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", price: [0.1, 0.5] },
    { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", price: [2, 10] },
    { id: "claude-opus-5-5", name: "Claude Opus 5.5", price: [4, 20] },
    { id: "claude-fable-5-2", name: "Claude Fable 5.2", price: [8, 40] },
  ],
  openai: [
    { id: "gpt-6-luna", name: "GPT-6 Luna", price: [0.1, 0.5] },
    { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", price: [1, 5] },
    { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", price: [2, 10] },
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", price: [8, 40] },
  ],
  gemini: [
    { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", price: [0.3, 2.5] },
    { id: "gemini-helium", name: "Gemini Helium", price: [1.5, 7.5] },
    { id: "gemini-4-neon", name: "Gemini 4 Neon", price: [3, 15] },
    { id: "gemini-4-carbon", name: "Gemini 4 Carbon", price: [4, 20] },
  ],
  openrouter: [
    { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", price: [0.1, 0.5] },
    { id: "openai/gpt-6-luna", name: "GPT-6 Luna", price: [0.1, 0.5] },
    { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", price: [0.13, 0.59] },
    { id: "qwen/qwen3.8-flash", name: "Qwen 3.8 Flash", price: [0.15, 0.47] },
    { id: "z-ai/glm-5.3-flashx", name: "GLM 5.3 FlashX", price: [0.37, 1.25] },
    { id: "mistralai/mistral-large-4-0", name: "Mistral Large 4", price: [0.7, 2.1] },
    { id: "openai/gpt-6.1-terra", name: "GPT-6.1 Terra", price: [1, 5] },
    { id: "google/gemini-helium", name: "Gemini Helium", price: [1.5, 7.5] },
    { id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5", price: [2, 10] },
    { id: "x-ai/grok-4.7", name: "Grok 4.7", price: [2, 6] },
  ],
};

/** Providers that take any model id, not only those in AI_MODELS. */
export const customModels = (provider: KeyedAi) => provider === "openrouter";

/** The model a provider answers with when the person hasn't chosen one. */
export const defaultModel = (provider: KeyedAi) => AI_MODELS[provider][0]!.id;

/** What a model id may look like: letters, digits, and `. _ : / ~ -` (OpenRouter's are `vendor/model`), at most 100. */
export const isModelId = (value: unknown): value is string => typeof value === "string" && /^[\w.:/~-]{1,100}$/.test(value);

/** "$0.10 / $0.50" or "$2 / $10", a model's price per million tokens in and out: cents only when there are some, so it fits on a phone. */
export const modelPrice = ({ price: [input, output] }: AiModel) => {
  const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
  return `${usd(input)} / ${usd(output)}`;
};

/** The longest key accepted: real ones are well under it. */
export const API_KEY_MAX = 300;

/** What the browser is told about one of its keys: never the key, only its last four characters. */
export interface ApiKeyInfo {
  provider: KeyProvider;
  /** The key's last four characters, to tell keys apart. */
  hint: string;
  addedAt: string;
  /** When the provider last accepted it (on adding, and on each answer). */
  checkedAt: string;
  /** The model it answers with: the person's choice, or the provider's default; null for a service that makes 3D models. */
  model: string | null;
}
