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
   * CARTO's basemaps key (`CARTO_API_KEY`), for the map tiles: public by nature, since it's in every
   * tile's address, and limited to the app's own hosts in CARTO's dashboard. None: no tiles, since
   * CARTO no longer serves them without a key; maps draw their own grid.
   */
  mapKey: string | null;
}

export const NO_CONFIG: ClientConfig = { keyedFeeds: [], mapKey: null };
