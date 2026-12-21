import type { FeedEvent, FeedKind } from "../../shared/protocol.js";
import type { TrailPoint } from "../../shared/feeds.js";

/**
 * The link between the canvas server and the feeds service (service.ts): one WebSocket at the
 * service's `/ws`, opened by the canvas server (RemoteFeeds in remote.ts). Browsers never use it:
 * they keep getting feeds from the canvas server, in the same messages as before.
 */

/** The feed the canvas server runs itself: it counts the canvas's own people. Never asked of the service. */
export const LOCAL_FEEDS: readonly string[] = ["app.online"];

export const isLocalFeed = (feedId: string): boolean => LOCAL_FEEDS.includes(feedId);

/** Most feeds one link may ask for at once. */
export const LINK_FEEDS_MAX = 2000;

/** The canvas server to the service. */
export type LinkRequest =
  /** Every feed wanted now, the whole set each time: the service starts, keeps or lets go of feeds to match. */
  { type: "feeds.want"; feedIds: string[] };

/** The service to the canvas server. */
export type LinkMessage =
  /** Sent first: the keyed feeds the service has keys for (ClientConfig's `keyedFeeds`). */
  | { type: "feeds.hello"; keyedFeeds: string[] }
  /** A feed's whole state, when it's first asked for on this link: what the canvas server mirrors. */
  | {
      type: "feed.snapshot";
      feedId: string;
      kind: FeedKind;
      events: FeedEvent[];
      updatedMsAgo: number | null;
      trails?: Record<string, TrailPoint[]>;
    }
  /** A feed's new events. */
  | { type: "feed.batch"; feedId: string; events: FeedEvent[] };

/** The header the canvas server sends, and the service checks, when FEEDS_TOKEN is set. */
export const bearer = (token: string): string => `Bearer ${token}`;
