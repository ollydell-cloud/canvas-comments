/**
 * Settings the browser needs from the server's environment, from `GET /api/config`. Only values
 * that are safe to be public: whoever opens the app can read them.
 */
export interface ClientConfig {
  /**
   * A Google Maps Platform key for the Maps Static API (`GOOGLE_MAPS_API_KEY`), or null: maps show
   * a grid instead. Restrict it to the site's address and that one API in Google Cloud.
   */
  googleMapsKey: string | null;
  /**
   * The feeds that need a key (FeedInfo's `needsKey`) whose key the server has, so it can run them;
   * the app lists other such feeds nowhere. Not the keys themselves.
   */
  keyedFeeds: string[];
}

export const NO_CONFIG: ClientConfig = { googleMapsKey: null, keyedFeeds: [] };
