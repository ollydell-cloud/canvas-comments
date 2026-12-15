import { useEffect, useMemo, useState } from "react";
import { type ClientConfig, NO_CONFIG } from "../shared/config.js";
import { FEEDS, type FeedInfo } from "../shared/protocol.js";

let loaded: ClientConfig | null = null;
let loading: Promise<ClientConfig> | null = null;

/** The server's settings for the browser (`GET /api/config`), fetched once; none if it fails. */
export function loadConfig(): Promise<ClientConfig> {
  loading ??= fetch("/api/config")
    .then((res) => (res.ok ? (res.json() as Promise<ClientConfig>) : NO_CONFIG))
    .catch(() => NO_CONFIG)
    .then((config) => (loaded = { ...NO_CONFIG, ...config }));
  return loading;
}

/** The server's settings for the browser: none until they've arrived. */
export function useConfig(): ClientConfig {
  const [config, setConfig] = useState(loaded ?? NO_CONFIG);
  useEffect(() => {
    let live = true;
    void loadConfig().then((c) => live && setConfig(c));
    return () => {
      live = false;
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
