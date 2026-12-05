import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import type { ClientMessage, ServerMessage, Thread } from "../shared/protocol.js";
import { ThreadStore } from "./store.js";
import {
  UserError,
  addComment,
  cleanAnchor,
  cleanAuthor,
  cleanBody,
  createThread,
  deleteComment,
  editComment,
  setResolved,
  toggleLike,
} from "./threads.js";

const PORT = Number(process.env.PORT ?? 3001);
// On Railway, attach a volume and its mount path is used automatically.
const DATA_ROOT = process.env.DATA_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? "data";
const THREADS_DIR = path.resolve(DATA_ROOT, "threads");
const CLIENT_DIR = path.resolve(process.env.CLIENT_DIR ?? "dist/client");

const store = new ThreadStore(THREADS_DIR);
await store.load();

// ---------- HTTP: health check, read-only API, built client ----------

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

async function serveFile(res: http.ServerResponse, file: string, immutable: boolean): Promise<boolean> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return false;
    res.writeHead(200, {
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
const authors = new Map<WebSocket, string>();
const alive = new WeakSet<WebSocket>();

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(msg: ServerMessage): void {
  const data = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(data);
  }
}

function broadcastPresence(): void {
  const names = [...new Set(authors.values())].sort((a, b) => a.localeCompare(b));
  broadcast({ type: "presence", authors: names });
}

function requireThread(threadId: unknown): Thread {
  const thread = typeof threadId === "string" ? store.get(threadId) : undefined;
  if (!thread) throw new UserError("That thread no longer exists.");
  return thread;
}

async function handle(ws: WebSocket, msg: ClientMessage): Promise<void> {
  if (msg.type === "hello") {
    authors.set(ws, cleanAuthor(msg.author));
    send(ws, { type: "snapshot", threads: store.list() });
    broadcastPresence();
    return;
  }

  const author = authors.get(ws);
  if (!author) throw new UserError("Say hello with a username first.");

  switch (msg.type) {
    case "thread.create": {
      const thread = createThread(author, cleanBody(msg.body), cleanAnchor(msg.anchor));
      await store.save(thread);
      broadcast({ type: "thread.upsert", thread });
      return;
    }
    case "comment.add": {
      const thread = requireThread(msg.threadId);
      addComment(thread, author, cleanBody(msg.body), msg.parentId);
      await store.save(thread);
      broadcast({ type: "thread.upsert", thread });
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
        broadcast({ type: "thread.remove", threadId: thread.id });
      }
      return;
    }
    default:
      throw new UserError(`Unknown message type: ${(msg as { type?: unknown }).type}`);
  }
}

wss.on("connection", (ws) => {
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
    try {
      await handle(ws, msg);
    } catch (err) {
      if (err instanceof UserError) return send(ws, { type: "error", message: err.message });
      console.error("Error handling message:", err);
      send(ws, { type: "error", message: "Something went wrong on the server." });
    }
  });

  ws.on("close", () => {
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
  await store.flush();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
