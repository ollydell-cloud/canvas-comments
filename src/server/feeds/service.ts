import { timingSafeEqual } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { type FeedEvent, feedInfo } from "../../shared/protocol.js";
import { FeedApis, isFeedApiPath } from "./apis.js";
import { FeedHub } from "./hub.js";
import { LINK_FEEDS_MAX, type LinkMessage, type LinkRequest, bearer, isLocalFeed } from "./link.js";
import { feedSources, keyedFeeds } from "./sources.js";

/**
 * The feeds service: runs the live data feeds and their lookups (flights, routes, weather) for the
 * canvas server, as its own process and Railway service. The canvas server connects to `/ws`
 * (RemoteFeeds, remote.ts) and asks for the feeds it wants, and passes the browser's lookups on to
 * FEED_API_PATHS. It keeps nothing but caches: no volume needed, though DATA_DIR keeps the flight
 * routes' files between restarts.
 *
 * Environment: PORT (default 3002), FEEDS_TOKEN (the shared secret the canvas server sends; set it
 * in production), DATA_DIR, and the feeds' keys (ADSBLOL_API_KEY, OXYFI_API_KEY,
 * TRAFIKVERKET_API_KEY, MBTA_API_KEY).
 */

const env = process.env;
const PORT = Number(env.PORT ?? 3002);
const TOKEN = env.FEEDS_TOKEN?.trim() || null;
const DATA_ROOT = env.DATA_DIR ?? env.RAILWAY_VOLUME_MOUNT_PATH ?? "data";

if (!TOKEN) console.warn("FEEDS_TOKEN isn't set: anyone who can reach this service can use it. Set it outside local development.");

const log = (message: string, err: unknown) => (err == null ? console.log(message) : console.error(message, err));

// The same cache folder as the canvas server's (CACHE_DIR in backup.ts), left out of its backups.
const apis = new FeedApis({ env, cacheDir: path.join(DATA_ROOT, "cache"), log });

/** Each link's wanted feeds. */
const wants = new Map<WebSocket, Set<string>>();

const sources = feedSources(log, undefined, env, apis.routeBook);
const hub = new FeedHub({
  // The app's own people online are the canvas server's to count.
  sources: (feedId) => (isLocalFeed(feedId) ? undefined : sources(feedId)),
  deliver,
  log,
});

function send(ws: WebSocket, msg: LinkMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function deliver(feedId: string, events: FeedEvent[]): void {
  const data = JSON.stringify({ type: "feed.batch", feedId, events } satisfies LinkMessage);
  for (const [ws, wanted] of wants) if (wanted.has(feedId) && ws.readyState === WebSocket.OPEN) ws.send(data);
}

function sendSnapshot(ws: WebSocket, feedId: string): void {
  const info = feedInfo(feedId);
  if (!info) return;
  const events = hub.snapshot(feedId); // prunes first, so the trails match the events
  const trails = hub.trails(feedId);
  send(ws, {
    type: "feed.snapshot",
    feedId,
    kind: info.kind,
    events,
    updatedMsAgo: hub.updatedMsAgo(feedId),
    ...(Object.keys(trails).length ? { trails } : {}),
  });
}

/** Runs the feeds any link wants; FeedHub lets the others go after LIMITS.feedIdleMs. */
function sync(): void {
  const all = new Set<string>();
  for (const wanted of wants.values()) for (const feedId of wanted) all.add(feedId);
  hub.want(all);
}

function receive(ws: WebSocket, text: string): void {
  let msg: LinkRequest;
  try {
    msg = JSON.parse(text) as LinkRequest;
  } catch {
    return;
  }
  if (msg.type !== "feeds.want" || !Array.isArray(msg.feedIds)) return;
  const next = new Set(
    msg.feedIds.slice(0, LINK_FEEDS_MAX).filter((id): id is string => typeof id === "string" && !isLocalFeed(id) && feedInfo(id) !== undefined),
  );
  const before = wants.get(ws) ?? new Set();
  wants.set(ws, next);
  sync();
  // Feeds new to this link: their whole state (empty if a feed has only just started: its batches follow).
  for (const feedId of next) if (!before.has(feedId)) sendSnapshot(ws, feedId);
}

/** Whether a request carries FEEDS_TOKEN (always, when there's none). */
function authorized(header: string | undefined): boolean {
  if (!TOKEN) return true;
  const expected = Buffer.from(bearer(TOKEN));
  const given = Buffer.from(header ?? "");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") return sendJson(res, 200, { ok: true, links: wants.size, commit: env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null });
  if (!isFeedApiPath(url.pathname)) return sendJson(res, 404, { error: "Not found." });
  if (!authorized(req.headers.authorization)) return sendJson(res, 401, { error: "Not allowed." });
  try {
    const answer = await apis.answer(url.pathname, url.searchParams);
    if (!answer) return sendJson(res, 404, { error: "Not found." });
    sendJson(res, answer.status, answer.body, answer.headers);
  } catch (err) {
    log(`${url.pathname} failed`, err);
    sendJson(res, 500, { error: "Something went wrong. Try again." });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/ws" || !authorized(req.headers.authorization)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

const alive = new WeakSet<WebSocket>();

wss.on("connection", (ws) => {
  // As in index.ts: without a listener, one bad message would stop the service.
  ws.on("error", (err) => console.warn("Closed a link after a bad message:", err.message));
  alive.add(ws);
  wants.set(ws, new Set());
  ws.on("pong", () => alive.add(ws));
  ws.on("message", (data) => receive(ws, String(data)));
  ws.on("close", () => {
    wants.delete(ws);
    sync();
  });
  send(ws, { type: "feeds.hello", keyedFeeds: keyedFeeds(env) });
});

// Drops links that stopped answering, so their feeds can go idle.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, 30_000);

// "::" takes IPv4 and IPv6: Railway's private network (feeds.railway.internal) may be IPv6 only.
// Where there's no IPv6, IPv4 alone.
server.once("listening", () => console.log(`canvas-comments feeds service listening on :${PORT}`));
server.once("error", (err: NodeJS.ErrnoException) => {
  if (err.code !== "EAFNOSUPPORT") throw err;
  server.listen(PORT, "0.0.0.0");
});
server.listen(PORT, "::");

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  clearInterval(heartbeat);
  hub.stopAll();
  for (const ws of wss.clients) ws.close(1012, "Restarting");
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
