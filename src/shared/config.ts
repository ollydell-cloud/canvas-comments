/**
 * Settings the browser needs from the server's environment, from `GET /api/config`. Only values
 * that are safe to be public: whoever opens the app can read them.
 */
export interface ClientConfig {
  /**
   * The feeds that need a key (FeedInfo's `needsKey`) whose key the server has, so it can run them;
   * the app lists other such feeds nowhere. Not the keys themselves.
   */
  keyedFeeds: string[];
  /**
   * CARTO's basemaps key (`CARTO_API_KEY`), for the vector basemaps: public by nature, since it's in
   * every request's address, and limited to the app's own hosts in CARTO's dashboard. None: no
   * basemap; maps draw their own grid.
   */
  mapKey: string | null;
  /**
   * Whether signed-in people can add their own AI API keys (`KEYS_SECRET` is set, so the server can
   * encrypt them; src/server/apiKeys.ts), and so ask the AI assistant on a canvas.
   */
  apiKeys: boolean;
  /**
   * Who can ask Ollama, when the server has one (`OLLAMA_URL`; src/server/ollama.ts): people who are
   * signed in, or anyone where the server has no way to sign in; null without one. Never its address.
   */
  ollama: "signed-in" | "anyone" | null;
}

export const NO_CONFIG: ClientConfig = { keyedFeeds: [], mapKey: null, apiKeys: false, ollama: null };
