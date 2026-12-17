import { useEffect, useMemo, useState } from "react";
import { type ClientConfig, NO_CONFIG } from "../shared/config.js";
import { FEEDS, type FeedInfo } from "../shared/protocol.js";

let loaded: ClientConfig | null = null;
let loading: Promise<ClientConfig> | null = null;
const listeners = new Set<(config: ClientConfig) => void>();
/** After a failure, how long before asking again: the server may be restarting for a deploy. */
const RETRY_MS = 15_000;

/**
 * The server's settings for the browser (`GET /api/config`), fetched once it has answered. Until
 * then, none: a failure isn't kept, but asked again after 15 s, and everyone using them told when
 * they arrive, so a page opened while the server restarted doesn't go on without them.
 */
export function loadConfig(): Promise<ClientConfig> {
  if (loaded) return Promise.resolve(loaded);
  loading ??= fetch("/api/config")
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<ClientConfig>;
    })
    .then(
      (config) => {
        loaded = { ...NO_CONFIG, ...config };
        listeners.forEach((l) => l(loaded!));
        return loaded;
      },
      () => {
        setTimeout(() => {
          loading = null;
          if (listeners.size) void loadConfig();
        }, RETRY_MS);
        return NO_CONFIG;
      },
    );
  return loading;
}

/** The server's settings for the browser: none until they've arrived. */
export function useConfig(): ClientConfig {
  const [config, setConfig] = useState(loaded ?? NO_CONFIG);
  useEffect(() => {
    listeners.add(setConfig);
    void loadConfig().then((c) => c !== NO_CONFIG && setConfig(c));
    return () => {
      listeners.delete(setConfig);
    };
  }, []);
  return config;
}

/**
 * The feeds to list (FEEDS): all but those that need a key the server doesn't have (`needsKey`,
 * and ClientConfig's `keyedFeeds`), which would never show anything.
 */
export function useFeeds(): readonly FeedInfo[] {
  const { keyedFeeds } = useConfig();
  return useMemo(() => FEEDS.filter((f) => !f.needsKey || keyedFeeds.includes(f.id)), [keyedFeeds]);
}
