import { useCallback, useEffect, useRef, useState } from "react";
import { othersTyping } from "./typingState.js";
import { appVersion } from "./appVersion.js";
import { CursorStore, cursorSender } from "./cursors.js";
import {
  type Anchor,
  type Avatars,
  type Canvas,
  type CanvasSummary,
  type CanvasTemplate,
  type ClientMessage,
  type CanvasRef,
  type HistoryEntry,
  type PersonEntry,
  LIMITS,
  type Point,
  type ServerMessage,
  type Thread,
  type Typing,
} from "../shared/protocol.js";

export type ConnectionStatus = "connecting" | "open" | "closed";

export interface Realtime {
  status: ConnectionStatus;
  /** The canvas shown, once the server has sent it; stays set while reconnecting. */
  canvas: Canvas | null;
  /** True when the server says the canvas asked for doesn't exist. */
  notFound: boolean;
  /** Who deleted the canvas, if it was deleted while open. */
  deletedBy: string | null;
  /** The list of canvases, on the index (no canvas asked for). */
  canvases: CanvasSummary[] | null;
  threads: Thread[];
  online: string[];
  /** Username → avatar colour, for everyone who has chosen one. */
  avatars: Avatars;
  /** Who is writing in which thread, everyone included. */
  typing: Typing;
  /** Thread id → who deleted it, for threads removed while connected (`thread.remove`). */
  removedBy: Readonly<Record<string, string>>;
  /** Everyone else's cursors on this canvas. Changes don't re-render the board: subscribe to the store. */
  cursors: CursorStore;
  /** Shares the user's pointer position in world coordinates, throttled; null when it leaves the canvas. */
  moveCursor: (at: Point | null) => void;
  error: string | null;
  clearError: () => void;
  send: (msg: ClientMessage) => boolean;
  /** Like send, for signals such as "typing": dropped silently when not connected. */
  notify: (msg: ClientMessage) => void;
  /**
   * Sends thread.create and resolves with the thread once the server has saved it. Null if not
   * connected (nothing was sent). Rejects if the server refuses it or the connection drops first;
   * the error is shown as usual too.
   */
  createThread: (body: string, anchor: Anchor) => Promise<Thread> | null;
  /**
   * Resolves the given threads with threads.resolve, LIMITS.batchMax at a time, and resolves with
   * the threads the server changed (ones already resolved or deleted are skipped). Null if not
   * connected; rejects like createThread.
   */
  resolveThreads: (threadIds: string[]) => Promise<Thread[]> | null;
  /** Sends canvas.create and resolves with the new canvas; null if not connected; rejects like createThread. */
  createCanvas: (name: string, template: CanvasTemplate, robots?: number) => Promise<Canvas> | null;
  /** Renames a canvas; false if not connected. */
  renameCanvas: (canvasId: string, name: string) => boolean;
  /** Locks or unlocks a canvas (owner only); false if not connected. */
  lockCanvas: (canvasId: string, locked: boolean) => boolean;
  /** Deletes a canvas and its threads (owner only); false if not connected. */
  deleteCanvas: (canvasId: string) => boolean;
  /** Moves a thread's pin (its starter or the canvas's owner); resolves with the thread; null if not connected; rejects like createThread. */
  moveThread: (threadId: string, anchor: Anchor) => Promise<Thread> | null;
  /** The canvas's history, latest first; null if not connected; rejects like createThread. */
  getHistory: () => Promise<History> | null;
  /** History entries recorded since this page connected, oldest first (see HistoryPanel). */
  historyAdded: HistoryEntry[];
  /** One person: where they're online and what they did (here, or on the dashboard everywhere); null if not connected. */
  getPerson: (name: string) => Promise<Person> | null;
  /**
   * Sends any change with a request id; resolves with the server's answer (the changed thread,
   * threads or canvas, or null when the answer carries none, e.g. a deleted thread or nothing
   * changed). Null if not connected; rejects like createThread.
   */
  request: (msg: WithoutId<Request>) => Promise<Answer> | null;
  /** The threads and canvas as the latest message left them, even before React re-renders (for undo). */
  now: () => Now;
}

export interface Now {
  threads: ReadonlyMap<string, Thread>;
  canvas: Canvas | null;
}

export interface History {
  entries: HistoryEntry[];
  /** When recording began; null if nothing has been recorded yet. */
  since: string | null;
}

/** A person's panel (PersonPanel): the canvases they have open, and what they did. */
export interface Person {
  online: CanvasRef[];
  entries: PersonEntry[];
}

/** What a request's answer carries: null for an answer without content ("ok", or a removed thread). */
export type Answer = Thread | Thread[] | Canvas | History | Person | null;

/** Requests waiting for the server's answer, by request id, with what the answer carries. */
type Waiting = Map<string, { resolve: (answer: Answer) => void; reject: (error: Error) => void }>;

/** Messages that can carry a request id, without it (request() adds it). */
export type Request = Extract<ClientMessage, { requestId?: string }>;
export type WithoutId<T> = T extends unknown ? Omit<T, "requestId"> : never;

/** Rejects every waiting request: their answers can't arrive any more. */
function abandon(waiting: Waiting, message: string) {
  for (const { reject } of waiting.values()) reject(new Error(message));
  waiting.clear();
}

const socketUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

/**
 * One WebSocket per signed-in user and page, reconnecting with backoff. `canvasId` is the canvas
 * to show, or null for the index (the list of canvases). Fixed for the hook's life: key the
 * component by it, so another canvas gets a new connection and fresh state.
 */
export function useRealtime(author: string, color: string, canvasId: string | null): Realtime {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [canvas, setCanvas] = useState<Canvas | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [deletedBy, setDeletedBy] = useState<string | null>(null);
  const [canvases, setCanvases] = useState<CanvasSummary[] | null>(null);
  const [threads, setThreads] = useState<Map<string, Thread>>(new Map());
  // The same threads and canvas, updated as each message arrives, so undo can read them at once.
  const latest = useRef<{ threads: Map<string, Thread>; canvas: Canvas | null }>({ threads: new Map(), canvas: null });
  const [online, setOnline] = useState<string[]>([]);
  const [avatars, setAvatars] = useState<Avatars>({});
  const [typing, setTyping] = useState<Typing>({});
  const [removedBy, setRemovedBy] = useState<Record<string, string>>({});
  const [historyAdded, setHistoryAdded] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const waiting = useRef<Waiting>(new Map());
  const nextRequest = useRef(0);
  const [cursors] = useState(() => new CursorStore());
  /** Sends this connection's cursor positions; one per connection, so a new one starts afresh. */
  const cursorOut = useRef<ReturnType<typeof cursorSender> | null>(null);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    const requests = waiting.current; // the same Map for the hook's lifetime
    let retry: ReturnType<typeof setTimeout> | undefined;
    const settle = (requestId: string, answer: Answer) => {
      requests.get(requestId)?.resolve(answer);
      requests.delete(requestId);
    };

    const connect = () => {
      setStatus("connecting");
      const ws = new WebSocket(socketUrl());
      socket.current = ws;
      cursorOut.current?.cancel();
      cursorOut.current = cursorSender((at) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "cursor", at } satisfies ClientMessage));
      }, LIMITS.cursorIntervalMs);

      ws.onopen = () => {
        attempt = 0;
        setStatus("open");
        ws.send(JSON.stringify({ type: "hello", author, color, ...(canvasId !== null && { canvasId }) } satisfies ClientMessage));
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as ServerMessage;
        switch (msg.type) {
          case "version":
            appVersion.note(msg.version, msg.release);
            break;
          case "snapshot":
            latest.current = { threads: new Map(msg.threads.map((t) => [t.id, t])), canvas: msg.canvas };
            setCanvas(msg.canvas);
            setThreads(latest.current.threads);
            break;
          case "canvases":
            setCanvases(msg.canvases);
            break;
          case "canvas.remove":
            if (msg.canvasId === canvasId) setDeletedBy(msg.by);
            break;
          case "canvas.upsert":
            if (msg.canvas.id === canvasId) {
              latest.current.canvas = msg.canvas;
              setCanvas(msg.canvas);
            }
            if (msg.requestId) settle(msg.requestId, msg.canvas);
            break;
          case "thread.upsert":
            latest.current.threads = new Map(latest.current.threads).set(msg.thread.id, msg.thread);
            setThreads(latest.current.threads);
            if (msg.requestId) settle(msg.requestId, msg.thread);
            break;
          case "threads.upsert":
            if (msg.threads.length > 0) {
              const next = new Map(latest.current.threads);
              for (const thread of msg.threads) next.set(thread.id, thread);
              latest.current.threads = next;
              setThreads(next);
            }
            if (msg.requestId) settle(msg.requestId, msg.threads);
            break;
          case "thread.remove": {
            const next = new Map(latest.current.threads);
            next.delete(msg.threadId);
            latest.current.threads = next;
            setThreads(next);
            setRemovedBy((prev) => ({ ...prev, [msg.threadId]: msg.by }));
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "ok":
            settle(msg.requestId, null);
            break;
          case "history":
            if (msg.requestId) settle(msg.requestId, { entries: msg.entries, since: msg.since });
            break;
          case "person":
            if (msg.requestId) settle(msg.requestId, { online: msg.online, entries: msg.entries });
            break;
          case "history.add":
            // Kept to the latest LIMITS.historyMax: the panel shows no more than that.
            setHistoryAdded((prev) => [...prev, msg.entry].slice(-LIMITS.historyMax));
            break;
          case "presence":
            setOnline(msg.authors);
            break;
          case "avatars":
            setAvatars(msg.avatars);
            break;
          case "typing":
            setTyping((prev) => othersTyping(prev, msg.typing, author));
            break;
          case "cursors":
            cursors.reset(msg.cursors);
            break;
          case "cursor":
            cursors.move(msg.id, msg.author, msg.at);
            break;
          case "cursors.move":
            cursors.moveAll(msg.cursors);
            break;
          case "error":
            if (msg.code === "canvas-not-found") {
              setNotFound(true); // the page says so; no banner
              break;
            }
            setError(msg.message);
            if (msg.requestId) {
              requests.get(msg.requestId)?.reject(new Error(msg.message));
              requests.delete(msg.requestId);
            }
            break;
        }
      };

      ws.onclose = () => {
        if (socket.current === ws) socket.current = null;
        // Request ids belong to one connection: answers to this one's requests won't come.
        abandon(requests, "The connection was lost before the server answered.");
        if (stopped) return;
        setTyping((prev) => (Object.keys(prev).length ? {} : prev)); // out of date until reconnected
        cursors.clear();
        setStatus("closed");
        const delay = Math.min(10_000, 500 * 2 ** attempt++);
        retry = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      abandon(requests, "Disconnected.");
      cursors.clear();
      cursorOut.current?.cancel();
      cursorOut.current = null;
      socket.current?.close();
      socket.current = null;
    };
  }, [author, color, canvasId, cursors]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError("Not connected. Reconnecting…");
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const notify = useCallback((msg: ClientMessage) => {
    const ws = socket.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const moveCursor = useCallback((at: Point | null) => cursorOut.current?.move(at), []);

  /** Sends a message with a new request id, and returns a promise of the server's answer (null if not sent). */
  const request = useCallback(
    <A extends Answer>(msg: WithoutId<Request>) => {
      const requestId = `t${++nextRequest.current}`;
      if (!send({ ...msg, requestId })) return null;
      return new Promise<A>((resolve, reject) => waiting.current.set(requestId, { resolve: resolve as (answer: Answer) => void, reject }));
    },
    [send],
  );

  const createThread = useCallback(
    (body: string, anchor: Anchor) => request<Thread>({ type: "thread.create", body, anchor }),
    [request],
  );

  const resolveThreads = useCallback(
    (threadIds: string[]) => {
      const batches: Promise<Thread[]>[] = [];
      for (let i = 0; i < threadIds.length; i += LIMITS.batchMax) {
        const batch = request<Thread[]>({ type: "threads.resolve", threadIds: threadIds.slice(i, i + LIMITS.batchMax) });
        if (!batch) return null; // not connected: nothing was sent
        batches.push(batch);
      }
      return Promise.all(batches).then((changed) => changed.flat());
    },
    [request],
  );

  const createCanvas = useCallback(
    (name: string, template: CanvasTemplate, robots = 0) => request<Canvas>({ type: "canvas.create", name, template, robots }),
    [request],
  );

  const moveThread = useCallback(
    (threadId: string, anchor: Anchor) => request<Thread>({ type: "thread.move", threadId, anchor }),
    [request],
  );
  const getHistory = useCallback(() => request<History>({ type: "history.get" }), [request]);
  const getPerson = useCallback((name: string) => request<Person>({ type: "person.get", name }), [request]);
  const anyRequest = useCallback((msg: WithoutId<Request>) => request<Answer>(msg), [request]);
  const now = useCallback((): Now => latest.current, []);

  const renameCanvas = useCallback((id: string, name: string) => send({ type: "canvas.rename", canvasId: id, name }), [send]);
  const lockCanvas = useCallback((id: string, locked: boolean) => send({ type: "canvas.lock", canvasId: id, locked }), [send]);
  const deleteCanvas = useCallback((id: string) => send({ type: "canvas.delete", canvasId: id }), [send]);

  const sorted = [...threads.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    status,
    canvas,
    notFound,
    deletedBy,
    canvases,
    threads: sorted,
    online,
    avatars,
    typing,
    removedBy,
    cursors,
    moveCursor,
    error,
    clearError: () => setError(null),
    send,
    notify,
    createThread,
    resolveThreads,
    createCanvas,
    renameCanvas,
    lockCanvas,
    deleteCanvas,
    moveThread,
    getHistory,
    historyAdded,
    getPerson,
    request: anyRequest,
    now,
  };
}
