import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { type AddressSource, type Kind, RATE_LIMITS, RateLimiter, visitorAddress } from "./rateLimit.js";
import { type ClientMessage, LIMITS, type ServerMessage, type Thread, type Typing } from "../shared/protocol.js";
import { AvatarStore } from "./avatars.js";
import { ThreadStore } from "./store.js";
import {
  UserError,
  addComment,
  cleanAnchor,
  cleanAuthor,
  cleanBody,
  cleanColor,
  cleanRequestId,
  cleanThreadIds,
  createThread,
  deleteComment,
  editComment,
  resolveThreads,
  setResolved,
  toggleLike,
} from "./threads.js";

const PORT = Number(process.env.PORT ?? 3001);
// On Railway, attach a volume and its mount path is used automatically.
const DATA_ROOT = process.env.DATA_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? "data";
const THREADS_DIR = path.resolve(DATA_ROOT, "threads");
const CLIENT_DIR = path.resolve(process.env.CLIENT_DIR ?? "dist/client");
// Docusaurus build of docs-site/, served at /docs/.
const DOCS_DIR = path.resolve(process.env.DOCS_DIR ?? "docs-site/build");

const store = new ThreadStore(THREADS_DIR);
await store.load();
const avatars = new AvatarStore(path.resolve(DATA_ROOT, "avatars.json"));
await avatars.load();

// ---------- HTTP: health check, read-only API, docs, built client ----------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": MIME[".json"] });
  res.end(JSON.stringify(body));
}

async function serveFile(res: http.ServerResponse, file: string, immutable: boolean, status = 200): Promise<boolean> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return false;
    res.writeHead(status, {
      "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
      "content-length": info.size,
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    createReadStream(file).pipe(res);
    return true;
  } catch {
    return false;
  }
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/**
 * Serves the documentation site. Docusaurus builds one index.html per page
 * folder (trailingSlash: true), so /docs/x/ maps to x/index.html, and /docs/x
 * redirects to /docs/x/.
 */
async function serveDocs(res: http.ServerResponse, pathname: string): Promise<void> {
  if (pathname === "/docs") {
    res.writeHead(301, { location: "/docs/" });
    return void res.end();
  }
  const rel = path.normalize(pathname.slice("/docs/".length) || ".");
  const target = path.join(DOCS_DIR, rel);
  if (target !== DOCS_DIR && !target.startsWith(DOCS_DIR + path.sep)) return sendJson(res, 400, { error: "Bad path" });

  if (pathname.endsWith("/")) {
    if (await serveFile(res, path.join(target, "index.html"), false)) return;
  } else if (await serveFile(res, target, pathname.startsWith("/docs/assets/"))) {
    return;
  } else if (await isFile(path.join(target, "index.html"))) {
    res.writeHead(301, { location: `${pathname}/` });
    return void res.end();
  }

  if (await serveFile(res, path.join(DOCS_DIR, "404.html"), false, 404)) return;
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Docs not built. Run `npm run docs:build`, or `npm run docs:dev` for a live preview.");
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/healthz") return sendJson(res, 200, { ok: true, threads: store.size });
  if (url.pathname === "/api/threads") return sendJson(res, 200, store.list());
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "Method not allowed" });

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendJson(res, 400, { error: "Bad path" });
  }
  if (pathname === "/docs" || pathname.startsWith("/docs/")) return serveDocs(res, pathname);

  const file = path.join(CLIENT_DIR, path.normalize(pathname));
  if (file.startsWith(CLIENT_DIR + path.sep) && (await serveFile(res, file, pathname.startsWith("/assets/")))) {
    return;
  }
  // Single-page app: unknown paths get index.html.
  if (await serveFile(res, path.join(CLIENT_DIR, "index.html"), false)) return;
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Client not built. Run `npm run build`, or use `npm run dev` and open the Vite URL.");
});

// ---------- WebSocket: realtime comments ----------

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 64 * 1024 });

// Rate limits, per visitor (IP address). On Railway (RAILWAY_PROJECT_ID is always set there) the
// address comes from X-Real-IP. Elsewhere set TRUST_PROXY=1 only behind a proxy that adds X-Forwarded-For.
const ADDRESS_SOURCE: AddressSource =
  process.env.TRUST_PROXY === "1" ? "forwarded" : process.env.RAILWAY_PROJECT_ID ? "railway" : "socket";
const limiter = new RateLimiter();
const visitors = new Map<WebSocket, string>();
const connectionsFrom = (visitor: string) => [...visitors.values()].filter((v) => v === visitor).length;
/** Which limit a message counts against; typing is already throttled by the client and expires on its own. */
const LIMITED: Partial<Record<ClientMessage["type"], Kind>> = {
  hello: "actions",
  "thread.create": "threads",
  "comment.add": "actions",
  "comment.edit": "actions",
  "comment.like": "actions",
  "comment.delete": "actions",
  "thread.resolve": "actions",
  "threads.resolve": "actions", // one action for the whole batch
};
const authors = new Map<WebSocket, string>();
const alive = new WeakSet<WebSocket>();

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/** To every client, or every client but `except` (which gets its own copy, with its request id). */
function broadcast(msg: ServerMessage, except?: WebSocket): void {
  const data = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client !== except && client.readyState === WebSocket.OPEN) client.send(data);
  }
}

/**
 * Broadcasts a change. With a request id, the sender gets its own copy carrying it, so it can
 * tell the change answers its request; everyone else gets the plain message.
 */
function publish(ws: WebSocket, msg: Extract<ServerMessage, { type: "thread.upsert" | "threads.upsert" }>, requestId: string | undefined): void {
  broadcast(msg, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

function broadcastPresence(): void {
  const names = [...new Set(authors.values())].sort((a, b) => a.localeCompare(b));
  broadcast({ type: "presence", authors: names });
}

// Who is writing a comment, and in which thread. Memory only: it's lost on restart, which is fine.
const typing = new Map<WebSocket, { threadId: string; timer: ReturnType<typeof setTimeout> }>();

function typingState(): Typing {
  const state: Typing = {};
  for (const [ws, { threadId }] of typing) {
    const author = authors.get(ws);
    if (author && !state[threadId]?.includes(author)) (state[threadId] ??= []).push(author);
  }
  for (const names of Object.values(state)) names.sort((a, b) => a.localeCompare(b));
  return state;
}

/**
 * Records that `ws` is typing in `threadId`, or has stopped (null). Broadcasts only when
 * something changed; a repeat just extends the expiry, so a lost connection can't leave
 * "is typing" showing for ever.
 */
function setTyping(ws: WebSocket, threadId: string | null): void {
  const current = typing.get(ws);
  if (current) clearTimeout(current.timer);
  if (threadId === null) {
    if (typing.delete(ws)) broadcast({ type: "typing", typing: typingState() });
    return;
  }
  const timer = setTimeout(() => setTyping(ws, null), LIMITS.typingTtlMs);
  typing.set(ws, { threadId, timer });
  if (current?.threadId !== threadId) broadcast({ type: "typing", typing: typingState() });
}

function requireThread(threadId: unknown): Thread {
  const thread = typeof threadId === "string" ? store.get(threadId) : undefined;
  if (!thread) throw new UserError("That thread no longer exists.");
  return thread;
}

async function handle(ws: WebSocket, msg: ClientMessage): Promise<void> {
  if (msg.type === "hello") {
    const author = cleanAuthor(msg.author);
    const color = cleanColor(msg.color);
    authors.set(ws, author);
    if (color && avatars.set(author, color)) broadcast({ type: "avatars", avatars: avatars.all() });
    else send(ws, { type: "avatars", avatars: avatars.all() });
    send(ws, { type: "snapshot", threads: store.list() });
    send(ws, { type: "typing", typing: typingState() });
    broadcastPresence();
    return;
  }

  const author = authors.get(ws);
  if (!author) throw new UserError("Say hello with a username first.");

  switch (msg.type) {
    case "thread.create": {
      if (store.size >= LIMITS.threadsMax) throw new UserError("The canvas is full. Resolve or delete some threads first.");
      const thread = createThread(author, cleanBody(msg.body), cleanAnchor(msg.anchor));
      await store.save(thread);
      publish(ws, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      return;
    }
    case "comment.add": {
      const thread = requireThread(msg.threadId);
      addComment(thread, author, cleanBody(msg.body), msg.parentId);
      await store.save(thread);
      broadcast({ type: "thread.upsert", thread });
      setTyping(ws, null); // the comment has arrived, so stop showing "typing"
      return;
    }
    case "comment.edit": {
      const thread = requireThread(msg.threadId);
      editComment(thread, author, msg.commentId, cleanBody(msg.body));
      await store.save(thread);
      broadcast({ type: "thread.upsert", thread });
      return;
    }
    case "thread.resolve": {
      const thread = requireThread(msg.threadId);
      setResolved(thread, author, msg.resolved);
      await store.save(thread);
      broadcast({ type: "thread.upsert", thread });
      return;
    }
    case "threads.resolve": {
      // All in memory first, in one go, so no other message lands between them; then saved.
      const changed = resolveThreads(cleanThreadIds(msg.threadIds).map((id) => store.get(id)), author);
      await Promise.all(changed.map((thread) => store.save(thread)));
      const requestId = cleanRequestId(msg.requestId);
      if (changed.length > 0) publish(ws, { type: "threads.upsert", threads: changed }, requestId);
      else if (requestId) send(ws, { type: "threads.upsert", threads: [], requestId }); // nothing to tell the others
      return;
    }
    case "comment.like": {
      const thread = requireThread(msg.threadId);
      toggleLike(thread, author, msg.commentId);
      await store.save(thread);
      broadcast({ type: "thread.upsert", thread });
      return;
    }
    case "comment.delete": {
      const thread = requireThread(msg.threadId);
      if (deleteComment(thread, author, msg.commentId)) {
        await store.save(thread);
        broadcast({ type: "thread.upsert", thread });
      } else {
        await store.remove(thread.id);
        broadcast({ type: "thread.remove", threadId: thread.id, by: author });
      }
      return;
    }
    case "typing": {
      // Ignore threads that don't exist (e.g. deleted while someone was typing) rather than show an error.
      const id = typeof msg.threadId === "string" && store.get(msg.threadId) ? msg.threadId : null;
      setTyping(ws, id);
      return;
    }
    default:
      throw new UserError(`Unknown message type: ${(msg as { type?: unknown }).type}`);
  }
}

wss.on("connection", (ws, req) => {
  const visitor = visitorAddress(req, ADDRESS_SOURCE);
  if (connectionsFrom(visitor) >= RATE_LIMITS.connections) {
    ws.close(1008, "Too many connections");
    return;
  }
  visitors.set(ws, visitor);
  alive.add(ws);
  ws.on("pong", () => alive.add(ws));

  ws.on("message", async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString());
      if (typeof msg !== "object" || msg === null) throw new Error();
    } catch {
      return send(ws, { type: "error", message: "Messages must be JSON objects." });
    }
    // Errors carry the message's request id, if it had one, so the client can tell what failed.
    const requestId = cleanRequestId((msg as { requestId?: unknown }).requestId);
    const fail = (message: string) => send(ws, { type: "error", message, ...(requestId && { requestId }) });
    const kind = LIMITED[msg.type];
    const allowed = kind ? limiter.take(visitor, kind) : { ok: true as const };
    if (!allowed.ok) {
      const what = kind === "threads" ? "adding comments to new spots" : "doing that";
      return fail(`You're ${what} too quickly. Try again in ${allowed.retryAfterS} s.`);
    }
    try {
      await handle(ws, msg);
    } catch (err) {
      if (err instanceof UserError) return fail(err.message);
      console.error("Error handling message:", err);
      fail("Something went wrong on the server.");
    }
  });

  ws.on("close", () => {
    visitors.delete(ws);
    setTyping(ws, null);
    if (authors.delete(ws)) broadcastPresence();
  });
});

// Drop connections that stop answering pings (e.g. a laptop that went to sleep).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
  limiter.sweep();
}, 30_000);

server.listen(PORT, () => {
  console.log(`canvas-comments listening on :${PORT} (${store.size} threads in ${THREADS_DIR})`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1012, "Server restarting");
  wss.close();
  server.close();
  await Promise.all([store.flush(), avatars.flush()]);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
