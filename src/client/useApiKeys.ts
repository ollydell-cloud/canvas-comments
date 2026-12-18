import { useEffect, useSyncExternalStore } from "react";
import type { AiProvider, ApiKeyInfo } from "../shared/ai.js";

/**
 * The signed-in person's own AI API keys, as the server describes them (`GET /api/keys`,
 * src/server/apiKeys.ts): which providers they have a key for, never the keys. Shared by the
 * **API keys** dialog and the AI assistants on a canvas, which say whether you can ask. Fetched
 * once, again after a change, and when the page comes back into view (a key added in another tab).
 */

let keys: readonly ApiKeyInfo[] | null = null;
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function set(next: readonly ApiKeyInfo[] | null) {
  keys = next;
  listeners.forEach((l) => l());
}

/** Asks the server again. Not signed in, or no KEYS_SECRET: no keys. */
export function refreshApiKeys(): Promise<void> {
  loading ??= fetch("/api/keys")
    .then(async (res) => set(res.ok ? ((await res.json()) as { keys: ApiKeyInfo[] }).keys : []))
    .catch(() => {}) // offline: keep what we knew
    .finally(() => {
      loading = null;
    });
  return loading;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The person's keys (null until known), kept up to date while `enabled` (signed in, and the server keeps keys). */
export function useApiKeys(enabled: boolean): readonly ApiKeyInfo[] | null {
  const current = useSyncExternalStore(subscribe, () => keys);
  useEffect(() => {
    if (!enabled) return;
    void refreshApiKeys();
    const onVisible = () => document.visibilityState === "visible" && void refreshApiKeys();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [enabled]);
  return enabled ? current : null;
}

export const hasKey = (keys: readonly ApiKeyInfo[] | null, provider: AiProvider) => keys?.some((k) => k.provider === provider) ?? false;
