import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { othersTyping } from "./typingState.js";
import { appVersion } from "./appVersion.js";
import { CursorStore, cursorSender } from "./cursors.js";
import { FeedStore } from "./feeds.js";
import { Liveness, OPEN_TIMEOUT_MS, SYNC_FAILURES_BEFORE_RELOAD, retryDelay } from "./connection.js";
import { useOnline } from "./online.js";
import { LISTS } from "./undo.js";
import { linkedParts } from "../shared/components.js";
import type { Reads } from "../shared/newForYou.js";
import {
  type Anchor,
  type Accounts,
  type Avatars,
  type Canvas,
  type CanvasSummary,
  type CanvasTemplate,
  type ClientMessage,
  type CanvasRef,
  type HistoryEntry,
  type Note,
  type Diagram,
  type PersonEntry,
  LIMITS,
  type Point,
  type ServerMessage,
  type Thread,
  type Typing,
  type ItemClaim,
  type Widget,
  type CanvasModel,
  type Checklist,
  type Stroke,
  type Video,
  type CanvasImage,
  type Shape,
  type Assistant,
  type AddedItem,
} from "../shared/protocol.js";

/**
 * "open": connected and in sync. "connecting": opening, or waiting for the page's state.
 * "closed": lost, retrying. "offline": the browser has no network; retrying when it's back.
 */
export type ConnectionStatus = "connecting" | "open" | "closed" | "offline";

export interface Realtime {
  status: ConnectionStatus;
  /** When the connection was lost, while it still is; null when connected (or never connected yet). */
  disconnectedAt: number | null;
  /** The page last caught up after a lost connection (`at`), which had lasted `lostFor` ms: everything shown is current again. */
  resynced: { at: number; lostFor: number } | null;
  /** The page can't get back in sync with the server by itself: it needs reloading. */
  needsReload: boolean;
  /** Tries to connect now, instead of waiting for the next retry. */
  reconnect: () => void;
  /** The canvas shown, once the server has sent it; stays set while reconnecting. */
  canvas: Canvas | null;
  /** True when the server says the canvas asked for doesn't exist. */
  notFound: boolean;
  /** Who deleted the canvas, if it was deleted while open. */
  deletedBy: string | null;
  /** The list of canvases, on the index (no canvas asked for). */
  canvases: CanvasSummary[] | null;
  threads: Thread[];
  /** The canvas's sticky notes, oldest first (later ones on top). */
  notes: Note[];
  /** The canvas's Mermaid diagrams, oldest first (later ones on top). */
  diagrams: Diagram[];
  /** The canvas's live data widgets, oldest first. */
  widgets: Widget[];
  /** How many linked copies got or lost items by this person's last change that did that to any; a new object each time. */
  followed: { copies: number; added: boolean; removed: boolean } | null;
  /** The canvas's 3D models from the model library, oldest first. */
  models: CanvasModel[];
  /** The canvas's checklists, oldest first. */
  checklists: Checklist[];
  /** The canvas's highlighter strokes, oldest first. */
  strokes: Stroke[];
  /** The canvas's videos, oldest first. */
  videos: Video[];
  /** The canvas's pictures, oldest first. */
  images: CanvasImage[];
  /** The canvas's AI assistants, oldest first. */
  assistants: Assistant[];
  /** The canvas's shapes and text boxes, oldest first. */
  shapes: Shape[];
  /** The live data of the feeds the canvas's widgets show; outside React state (see FeedStore). */
  feeds: FeedStore;
  online: string[];
  /** Username → avatar colour, for everyone who has chosen one. */
  avatars: Avatars;
  /** Signed-in accounts by name: their pictures, and that their names are theirs. */
  accounts: Accounts;
  /** What I've read, for someone who signed in: null until the server has said, and for a typed name. */
  reads: Reads | null;
  /** On the dashboard: how many comments on each canvas are new for me, by canvas id (useNewsByCanvas()). */
  news: Readonly<Record<string, number>>;
  /** Who is writing in which thread, everyone included. */
  typing: Typing;
  /** Assistants waiting for their turn in each thread, next first. */
  turnsWaiting: Typing;
  /** Items AI assistants are working on, for their outlines. */
  claims: readonly ItemClaim[];
  /** The assistants' replies whose changes can still be undone, by comment id. */
  undoable: ReadonlySet<string>;
  /** Undoes everything my assistant changed for its reply (`agent.undo`); null if not connected. */
  undoAnswer: (commentId: string) => Promise<AgentUndone> | null;
  /** Thread id → who deleted it, for threads removed while connected (`thread.remove`). */
  removedBy: Readonly<Record<string, string>>;
  /** Everyone else's cursors on this canvas. Changes don't re-render the board: subscribe to the store. */
  cursors: CursorStore;
  /** Shares the user's pointer position in world coordinates, throttled; null when it leaves the canvas. */
  moveCursor: (at: Point | null) => void;
  error: string | null;
  clearError: () => void;
  /** Shows a problem found in the page itself (an upload that failed) where the server's are shown. */
  showError: (message: string) => void;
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
  /** A copy of the canvas, owned by me: resolves with the new canvas. */
  copyCanvas: (canvasId: string) => Promise<Canvas> | null;
  /** Makes the canvas of a file that was sent (sendCanvasFile()), owned by me: resolves with it. */
  openCanvas: (openId: string) => Promise<Canvas> | null;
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
  /** Undoes the last change on this canvas by the assistant of yours with this name (`agent.undo`); null if not connected. */
  undoAgent: (name: string) => Promise<AgentUndone> | null;
  /**
   * Sends any change with a request id; resolves with the server's answer (the changed thread,
   * threads or canvas, or null when the answer carries none, e.g. a deleted thread or nothing
   * changed). Null if not connected; rejects like createThread.
   */
  request: (msg: WithoutId<Request>) => Promise<Answer> | null;
  /** The threads, notes and canvas as the latest message left them, even before React re-renders (for undo). */
  now: () => Now;
}

export interface Now {
  threads: ReadonlyMap<string, Thread>;
  notes: ReadonlyMap<string, Note>;
  diagrams: ReadonlyMap<string, Diagram>;
  widgets: ReadonlyMap<string, Widget>;
  models: ReadonlyMap<string, CanvasModel>;
  checklists: ReadonlyMap<string, Checklist>;
  strokes: ReadonlyMap<string, Stroke>;
  videos: ReadonlyMap<string, Video>;
  images: ReadonlyMap<string, CanvasImage>;
  assistants: ReadonlyMap<string, Assistant>;
  shapes: ReadonlyMap<string, Shape>;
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

/** After undoing your AI assistant's last change: items put back, and items left because someone changed them since. */
export interface AgentUndone {
  undone: number;
  skipped: number;
}

/** What erasing, or undoing or redoing it, changed: the strokes added or back, and the ids removed. */
export interface StrokesChange {
  strokes: Stroke[];
  removed: string[];
}

/** What taking a model apart, or undoing or redoing it, changed: the models added or back, and the ids removed. */
export interface ModelsChange {
  models: CanvasModel[];
  removed: string[];
}

/** What a request's answer carries: null for an answer without content ("ok", or a removed thread). */
export type Answer =
  | Thread
  | Thread[]
  | Canvas
  | Note
  | Diagram
  | Widget
  | CanvasModel
  | Checklist
  | Stroke
  | StrokesChange
  | ModelsChange
  | Video
  | CanvasImage
  | Shape
  | Assistant
  | AddedItem[]
  | History
  | Person
  | AgentUndone
  | null;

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

const NONE: ReadonlySet<string> = new Set();

/**
 * One WebSocket per signed-in user and page, reconnecting with backoff. `canvasId` is the canvas
 * to show, or null for the index (the list of canvases). Fixed for the hook's life: key the
 * component by it, so another canvas gets a new connection and fresh state. `watchFeed`, with no
 * canvas, is a feed to watch on its own (a widget's page): its data arrives in `feeds`.
 */
export function useRealtime(author: string, color: string, canvasId: string | null, watchFeed: string | null = null): Realtime {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [canvas, setCanvas] = useState<Canvas | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [deletedBy, setDeletedBy] = useState<string | null>(null);
  const [canvases, setCanvases] = useState<CanvasSummary[] | null>(null);
  const [threads, setThreads] = useState<Map<string, Thread>>(new Map());
  // The same threads and canvas, updated as each message arrives, so undo can read them at once.
  const [notes, setNotes] = useState<Map<string, Note>>(new Map());
  const [diagrams, setDiagrams] = useState<Map<string, Diagram>>(new Map());
  const [widgets, setWidgets] = useState<Map<string, Widget>>(new Map());
  const [models, setModels] = useState<Map<string, CanvasModel>>(new Map());
  const [checklists, setChecklists] = useState<Map<string, Checklist>>(new Map());
  const [strokes, setStrokes] = useState<Map<string, Stroke>>(new Map());
  const [videos, setVideos] = useState<Map<string, Video>>(new Map());
  const [images, setImages] = useState<Map<string, CanvasImage>>(new Map());
  const [assistants, setAssistants] = useState<Map<string, Assistant>>(new Map());
  const [shapes, setShapes] = useState<Map<string, Shape>>(new Map());
  const [followed, setFollowed] = useState<Realtime["followed"]>(null);
  const latest = useRef<{
    threads: Map<string, Thread>;
    notes: Map<string, Note>;
    diagrams: Map<string, Diagram>;
    widgets: Map<string, Widget>;
    models: Map<string, CanvasModel>;
    checklists: Map<string, Checklist>;
    strokes: Map<string, Stroke>;
    videos: Map<string, Video>;
    images: Map<string, CanvasImage>;
    assistants: Map<string, Assistant>;
    shapes: Map<string, Shape>;
    canvas: Canvas | null;
  }>({
    threads: new Map(),
    notes: new Map(),
    diagrams: new Map(),
    widgets: new Map(),
    models: new Map(),
    checklists: new Map(),
    strokes: new Map(),
    videos: new Map(),
    images: new Map(),
    assistants: new Map(),
    shapes: new Map(),
    canvas: null,
  });
  const [feeds] = useState(() => new FeedStore());
  const [online, setOnline] = useState<string[]>([]);
  const [avatars, setAvatars] = useState<Avatars>({});
  const [accounts, setAccounts] = useState<Accounts>({});
  const [reads, setReads] = useState<Reads | null>(null);
  const [news, setNews] = useState<Readonly<Record<string, number>>>({});
  const [typing, setTyping] = useState<Typing>({});
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(NONE);
  const [claims, setClaims] = useState<readonly ItemClaim[]>([]);
  const [turnsWaiting, setTurnsWaiting] = useState<Typing>({});
  const [removedBy, setRemovedBy] = useState<Record<string, string>>({});
  const [historyAdded, setHistoryAdded] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** When the connection was lost, if it still is. */
  const [disconnectedAt, setDisconnectedAt] = useState<number | null>(null);
  /** When the page last caught up after a lost connection, and how long it had been lost. */
  const [resynced, setResynced] = useState<{ at: number; lostFor: number } | null>(null);
  /** Connections keep opening but the page never gets its state: reloading is the way out. */
  const [needsReload, setNeedsReload] = useState(false);
  const retryNow = useRef<() => void>(() => {});
  /** The connection loop's reactions to the network coming and going (set by its effect). */
  const network = useRef({ back: () => {}, gone: () => {} });
  const isOnline = useOnline();
  const socket = useRef<WebSocket | null>(null);
  const waiting = useRef<Waiting>(new Map());
  const nextRequest = useRef(0);
  const [cursors] = useState(() => new CursorStore());
  /** Sends this connection's cursor positions; one per connection, so a new one starts afresh. */
  const cursorOut = useRef<ReturnType<typeof cursorSender> | null>(null);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    /** Connections in a row that opened but never got the page's state. */
    let failedSyncs = 0;
    /** When the connection was lost, while it still is. */
    let lostAt: number | null = null;
    const requests = waiting.current; // the same Map for the hook's lifetime
    let retry: ReturnType<typeof setTimeout> | undefined;
    /** Waits to say hello again on a connection whose hello came too soon. */
    let helloAgain: ReturnType<typeof setTimeout> | undefined;
    let current: { ws: WebSocket; live: Liveness | null; opened: boolean; synced: boolean; openTimer: ReturnType<typeof setTimeout> } | null = null;
    const settle = (requestId: string, answer: Answer) => {
      requests.get(requestId)?.resolve(answer);
      requests.delete(requestId);
    };

    /** A ping on this connection; its answer settles the promise (an error rejects it). */
    const ping = (ws: WebSocket) => {
      if (ws.readyState !== WebSocket.OPEN) return null;
      const requestId = `p${++nextRequest.current}`;
      ws.send(JSON.stringify({ type: "ping", requestId } satisfies ClientMessage));
      return new Promise<Answer>((resolve, reject) => requests.set(requestId, { resolve, reject }));
    };

    /** Waits to reconnect: after a backoff, or until the browser is online again. */
    const later = () => {
      clearTimeout(retry);
      if (!navigator.onLine) {
        setStatus("offline"); // useOnline() reconnects when the network is back
        return;
      }
      setStatus("closed");
      retry = setTimeout(connect, retryDelay(attempt++));
    };

    /** The connection has ended (closed, or given up on): tidy up and plan the next one. */
    const ended = (ws: WebSocket) => {
      if (current?.ws !== ws) return;
      const { live, opened, synced: wasSynced, openTimer } = current;
      current = null;
      live?.stop();
      clearTimeout(openTimer);
      clearTimeout(helloAgain);
      if (socket.current === ws) socket.current = null;
      // Request ids belong to one connection: answers to this one's requests won't come.
      abandon(requests, "The connection was lost before the server answered. Check whether your change was saved.");
      if (stopped) return;
      if (opened && !wasSynced && ++failedSyncs >= SYNC_FAILURES_BEFORE_RELOAD) setNeedsReload(true);
      if (lostAt === null) {
        lostAt = Date.now();
        setDisconnectedAt(lostAt);
      }
      setTyping((prev) => (Object.keys(prev).length ? {} : prev)); // out of date until reconnected
      setTurnsWaiting((prev) => (Object.keys(prev).length ? {} : prev));
      setUndoable(NONE); // as for claims
      setClaims((prev) => (prev.length ? [] : prev)); // sent again after hello, if there are any
      cursors.clear();
      later();
    };

    /** Gives up on a connection that seems dead, without waiting for the browser to agree. */
    const drop = (ws: WebSocket) => {
      ws.onopen = ws.onmessage = ws.onclose = null;
      ws.close();
      ended(ws);
    };

    const synced = (ws: WebSocket) => {
      if (current?.ws !== ws || current.synced) return;
      current.synced = true;
      attempt = 0;
      failedSyncs = 0;
      setNeedsReload(false);
      if (helloAgain !== undefined) setError(null); // what else was refused before it's over too
      helloAgain = undefined;
      setStatus("open");
      if (lostAt !== null) {
        const at = Date.now();
        setResynced({ at, lostFor: at - lostAt });
        lostAt = null;
        setDisconnectedAt(null);
      }
    };

    const connect = () => {
      clearTimeout(retry);
      if (stopped || current) return;
      setStatus("connecting");
      const ws = new WebSocket(socketUrl());
      socket.current = ws;
      current = { ws, live: null, opened: false, synced: false, openTimer: setTimeout(() => drop(ws), OPEN_TIMEOUT_MS) };
      cursorOut.current?.cancel();
      cursorOut.current = cursorSender((at) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "cursor", at } satisfies ClientMessage));
      }, LIMITS.cursorIntervalMs);

      const sayHello = () => {
        ws.send(JSON.stringify({ type: "hello", author, color, ...(canvasId !== null && { canvasId }) } satisfies ClientMessage));
        if (watchFeed !== null) ws.send(JSON.stringify({ type: "feed.watch", feedId: watchFeed } satisfies ClientMessage));
      };

      ws.onopen = () => {
        if (current?.ws !== ws) return;
        clearTimeout(current.openTimer);
        current.opened = true;
        current.live = new Liveness(
          () => ping(ws),
          () => drop(ws),
        );
        current.live.start();
        sayHello();
      };

      /** Adds or changes items of any kinds and takes others away: one update of each list it's about, however many. */
      const changeItems = (items: readonly AddedItem[], removed: readonly string[]) => {
        const now = latest.current;
        const change = <T extends AddedItem["item"]>(kind: AddedItem["kind"], was: Map<string, T>, show: (list: Map<string, T>) => void): Map<string, T> => {
          const mine = items.filter((i) => i.kind === kind);
          if (mine.length === 0 && !removed.some((id) => was.has(id))) return was;
          const next = new Map(was);
          for (const { item } of mine) next.set(item.id, item as T);
          for (const id of removed) next.delete(id);
          show(next);
          return next;
        };
        now.notes = change("note", now.notes, setNotes);
        now.checklists = change("checklist", now.checklists, setChecklists);
        now.diagrams = change("diagram", now.diagrams, setDiagrams);
        now.shapes = change("shape", now.shapes, setShapes);
        now.images = change("image", now.images, setImages);
        now.videos = change("video", now.videos, setVideos);
        now.widgets = change("widget", now.widgets, setWidgets);
        now.models = change("model", now.models, setModels);
        now.strokes = change("stroke", now.strokes, setStrokes);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as ServerMessage;
        // The page's state arrives in one message after hello: from then on, it's in sync again.
        if (msg.type === "snapshot" || msg.type === "canvases" || (msg.type === "error" && msg.code === "canvas-not-found")) synced(ws);
        switch (msg.type) {
          case "version":
            appVersion.note(msg.version, msg.release);
            break;
          case "snapshot":
            latest.current = {
              threads: new Map(msg.threads.map((t) => [t.id, t])),
              notes: new Map((msg.notes ?? []).map((n) => [n.id, n])),
              diagrams: new Map((msg.diagrams ?? []).map((d) => [d.id, d])),
              widgets: new Map((msg.widgets ?? []).map((w) => [w.id, w])),
              models: new Map((msg.models ?? []).map((m) => [m.id, m])),
              checklists: new Map((msg.checklists ?? []).map((c) => [c.id, c])),
              strokes: new Map((msg.strokes ?? []).map((s) => [s.id, s])),
              videos: new Map((msg.videos ?? []).map((v) => [v.id, v])),
              images: new Map((msg.images ?? []).map((i) => [i.id, i])),
              assistants: new Map((msg.assistants ?? []).map((a) => [a.id, a])),
              shapes: new Map((msg.shapes ?? []).map((s) => [s.id, s])),
              canvas: msg.canvas,
            };
            feeds.clear(); // the feeds' snapshots follow
            setCanvas(msg.canvas);
            setThreads(latest.current.threads);
            setNotes(latest.current.notes);
            setDiagrams(latest.current.diagrams);
            setWidgets(latest.current.widgets);
            setModels(latest.current.models);
            setChecklists(latest.current.checklists);
            setStrokes(latest.current.strokes);
            setVideos(latest.current.videos);
            setImages(latest.current.images);
            setAssistants(latest.current.assistants);
            setShapes(latest.current.shapes);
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
          case "items.added":
            changeItems(msg.items, []);
            if (msg.requestId) settle(msg.requestId, msg.items);
            break;
          case "note.upsert":
            latest.current.notes = new Map(latest.current.notes).set(msg.note.id, msg.note);
            setNotes(latest.current.notes);
            if (msg.requestId) settle(msg.requestId, msg.note);
            break;
          case "note.remove": {
            const next = new Map(latest.current.notes);
            next.delete(msg.noteId);
            latest.current.notes = next;
            setNotes(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "diagram.upsert":
            latest.current.diagrams = new Map(latest.current.diagrams).set(msg.diagram.id, msg.diagram);
            setDiagrams(latest.current.diagrams);
            if (msg.requestId) settle(msg.requestId, msg.diagram);
            break;
          case "diagram.remove": {
            const next = new Map(latest.current.diagrams);
            next.delete(msg.diagramId);
            latest.current.diagrams = next;
            setDiagrams(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "widget.upsert":
            latest.current.widgets = new Map(latest.current.widgets).set(msg.widget.id, msg.widget);
            setWidgets(latest.current.widgets);
            if (msg.requestId) settle(msg.requestId, msg.widget);
            break;
          case "widget.remove": {
            const next = new Map(latest.current.widgets);
            next.delete(msg.widgetId);
            latest.current.widgets = next;
            setWidgets(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "model.upsert":
            latest.current.models = new Map(latest.current.models).set(msg.model.id, msg.model);
            setModels(latest.current.models);
            if (msg.requestId) settle(msg.requestId, msg.model);
            break;
          case "checklist.upsert":
            latest.current.checklists = new Map(latest.current.checklists).set(msg.checklist.id, msg.checklist);
            setChecklists(latest.current.checklists);
            if (msg.requestId) settle(msg.requestId, msg.checklist);
            break;
          case "checklist.remove": {
            const next = new Map(latest.current.checklists);
            next.delete(msg.checklistId);
            latest.current.checklists = next;
            setChecklists(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "stroke.upsert":
            latest.current.strokes = new Map(latest.current.strokes).set(msg.stroke.id, msg.stroke);
            setStrokes(latest.current.strokes);
            if (msg.requestId) settle(msg.requestId, msg.stroke);
            break;
          case "strokes.change": {
            const next = new Map(latest.current.strokes);
            for (const id of msg.removed) next.delete(id);
            for (const s of msg.strokes) next.set(s.id, s);
            latest.current.strokes = next;
            setStrokes(next);
            if (msg.requestId) settle(msg.requestId, { strokes: msg.strokes, removed: msg.removed });
            break;
          }
          case "video.upsert":
            latest.current.videos = new Map(latest.current.videos).set(msg.video.id, msg.video);
            setVideos(latest.current.videos);
            if (msg.requestId) settle(msg.requestId, msg.video);
            break;
          case "assistant.upsert":
            latest.current.assistants = new Map(latest.current.assistants).set(msg.assistant.id, msg.assistant);
            setAssistants(latest.current.assistants);
            if (msg.requestId) settle(msg.requestId, msg.assistant);
            break;
          case "assistant.remove": {
            const next = new Map(latest.current.assistants);
            next.delete(msg.assistantId);
            latest.current.assistants = next;
            setAssistants(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "image.upsert":
            latest.current.images = new Map(latest.current.images).set(msg.image.id, msg.image);
            setImages(latest.current.images);
            if (msg.requestId) settle(msg.requestId, msg.image);
            break;
          case "image.remove": {
            const next = new Map(latest.current.images);
            next.delete(msg.imageId);
            latest.current.images = next;
            setImages(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "shape.upsert":
            latest.current.shapes = new Map(latest.current.shapes).set(msg.shape.id, msg.shape);
            setShapes(latest.current.shapes);
            if (msg.requestId) settle(msg.requestId, msg.shape);
            break;
          case "shape.remove": {
            const next = new Map(latest.current.shapes);
            next.delete(msg.shapeId);
            latest.current.shapes = next;
            setShapes(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "video.remove": {
            const next = new Map(latest.current.videos);
            next.delete(msg.videoId);
            latest.current.videos = next;
            setVideos(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "stroke.remove": {
            const next = new Map(latest.current.strokes);
            next.delete(msg.strokeId);
            latest.current.strokes = next;
            setStrokes(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "items.change": {
            // Which copies got something, or lost it: their frames keep what's gone in `parts`.
            const came = msg.items.filter(({ kind, item }) => !latest.current[LISTS[kind]].has(item.id));
            const frames = [...latest.current.shapes.values(), ...msg.items.flatMap((i) => (i.kind === "shape" ? [i.item] : []))];
            const parts = linkedParts(frames);
            const copies = new Set([...came.map((i) => i.item.id), ...msg.removed].map((id) => parts.get(id)?.id).filter((id) => id !== undefined));
            changeItems(msg.items, msg.removed);
            if (copies.size > 0 && msg.by === author) setFollowed({ copies: copies.size, added: came.length > 0, removed: msg.removed.length > 0 });
            break;
          }
          case "models.change": {
            const next = new Map(latest.current.models);
            for (const id of msg.removed) next.delete(id);
            for (const m of msg.models) next.set(m.id, m);
            latest.current.models = next;
            setModels(next);
            if (msg.requestId) settle(msg.requestId, { models: msg.models, removed: msg.removed });
            break;
          }
          case "model.remove": {
            const next = new Map(latest.current.models);
            next.delete(msg.modelId);
            latest.current.models = next;
            setModels(next);
            if (msg.requestId) settle(msg.requestId, null);
            break;
          }
          case "feed.snapshot":
            feeds.snapshot(msg.feedId, msg.kind, msg.events, msg.updatedMsAgo, msg.trails);
            break;
          case "feed.batch":
            feeds.batch(msg.feedId, msg.events);
            break;
          case "ok":
            settle(msg.requestId, null);
            break;
          case "history":
            if (msg.requestId) settle(msg.requestId, { entries: msg.entries, since: msg.since });
            break;
          case "person":
            if (msg.requestId) settle(msg.requestId, { online: msg.online, entries: msg.entries });
            break;
          case "agent.undone":
            if (msg.requestId) settle(msg.requestId, { undone: msg.undone, skipped: msg.skipped });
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
          case "accounts":
            setAccounts(msg.accounts);
            break;
          case "news":
            setNews(msg.news);
            break;
          case "reads":
            setReads(msg.reads);
            break;
          case "typing":
            setTyping((prev) => othersTyping(prev, msg.typing, author));
            setTurnsWaiting((prev) => othersTyping(prev, msg.waiting ?? {}, "")); // keeps the same object when nothing changed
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
          case "agent.undoable":
            setUndoable(new Set(msg.commentIds));
            break;
          case "claims":
            setClaims(msg.claims);
            break;
          case "items.flash":
            cursors.flash(msg.by, msg.boxes);
            break;
          case "error":
            if (msg.requestId?.startsWith("p")) {
              // A refused ping (the rate limit) is still an answer: the connection works. Nothing to show.
              requests.get(msg.requestId)?.reject(new Error(msg.message));
              requests.delete(msg.requestId);
              break;
            }
            if (msg.code === "canvas-not-found") {
              setNotFound(true); // the page says so; no banner
              break;
            }
            if (msg.code === "hello-too-soon") {
              // Many pages opened at once from here. It's still connecting, as the page says: no error.
              clearTimeout(helloAgain);
              helloAgain = setTimeout(() => current?.ws === ws && ws.readyState === WebSocket.OPEN && sayHello(), retryDelay(attempt++));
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

      ws.onclose = () => ended(ws);
    };

    /** The tab, the device or the network is back: check the connection now rather than at the next ping or retry. */
    const wake = () => {
      if (stopped || document.visibilityState === "hidden") return;
      if (current?.live) current.live.check();
      else if (!current) {
        attempt = 0;
        connect();
      }
    };
    network.current = {
      back: () => {
        if (stopped) return;
        if (current?.live) current.live.check();
        else if (!current) {
          attempt = 0;
          connect();
        }
      },
      gone: () => {
        if (current?.live)
          current.live.check(); // it may still work (the browser can be wrong); the ping tells
        else if (!current) later();
      },
    };
    retryNow.current = () => {
      attempt = 0;
      if (!current) connect();
    };

    const onVisible = () => document.visibilityState === "visible" && wake();
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("resume", wake); // Chrome froze the tab, and has thawed it
    window.addEventListener("focus", wake);
    window.addEventListener("pageshow", wake); // back from the back/forward cache

    if (navigator.onLine) connect();
    else later();
    return () => {
      stopped = true;
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("resume", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pageshow", wake);
      retryNow.current = () => {};
      network.current = { back: () => {}, gone: () => {} };
      const ws = current?.ws;
      if (ws) drop(ws);
      abandon(requests, "Disconnected.");
      cursors.clear();
      cursorOut.current?.cancel();
      cursorOut.current = null;
      socket.current = null;
    };
  }, [author, color, canvasId, watchFeed, cursors, feeds]);

  // The network came back or went (navigator.onLine): reconnect at once, or check the connection.
  useEffect(() => {
    if (isOnline) network.current.back();
    else network.current.gone();
  }, [isOnline]);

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

  const createThread = useCallback((body: string, anchor: Anchor) => request<Thread>({ type: "thread.create", body, anchor }), [request]);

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

  const copyCanvas = useCallback((canvasId: string) => request<Canvas>({ type: "canvas.copy", canvasId }), [request]);
  const openCanvas = useCallback((openId: string) => request<Canvas>({ type: "canvas.open", openId }), [request]);

  const moveThread = useCallback((threadId: string, anchor: Anchor) => request<Thread>({ type: "thread.move", threadId, anchor }), [request]);
  const getHistory = useCallback(() => request<History>({ type: "history.get" }), [request]);
  const getPerson = useCallback((name: string) => request<Person>({ type: "person.get", name }), [request]);
  const undoAnswer = useCallback((commentId: string) => request<AgentUndone>({ type: "agent.undo", commentId }), [request]);
  const undoAgent = useCallback((name: string) => request<AgentUndone>({ type: "agent.undo", name }), [request]);
  const anyRequest = useCallback((msg: WithoutId<Request>) => request<Answer>(msg), [request]);
  const now = useCallback((): Now => latest.current, []);

  const renameCanvas = useCallback((id: string, name: string) => send({ type: "canvas.rename", canvasId: id, name }), [send]);
  const lockCanvas = useCallback((id: string, locked: boolean) => send({ type: "canvas.lock", canvasId: id, locked }), [send]);
  const deleteCanvas = useCallback((id: string) => send({ type: "canvas.delete", canvasId: id }), [send]);

  const reconnect = useCallback(() => retryNow.current(), []);

  const sorted = [...threads.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const noteList = useMemo(() => [...notes.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [notes]);
  const diagramList = useMemo(() => [...diagrams.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [diagrams]);
  const widgetList = useMemo(() => [...widgets.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [widgets]);
  const modelList = useMemo(() => [...models.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [models]);
  const videoList = useMemo(() => [...videos.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [videos]);
  const imageList = useMemo(() => [...images.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [images]);
  const assistantList = useMemo(() => [...assistants.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [assistants]);
  const shapeList = useMemo(() => [...shapes.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [shapes]);
  const strokeList = useMemo(() => [...strokes.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [strokes]);
  const checklistList = useMemo(() => [...checklists.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [checklists]);
  return {
    // Not connected while the browser has no network: say offline, whatever the last attempt did.
    status: status !== "open" && !isOnline ? "offline" : status,
    disconnectedAt,
    resynced,
    needsReload,
    followed,
    reconnect,
    canvas,
    notFound,
    deletedBy,
    canvases,
    threads: sorted,
    notes: noteList,
    diagrams: diagramList,
    widgets: widgetList,
    models: modelList,
    checklists: checklistList,
    strokes: strokeList,
    videos: videoList,
    images: imageList,
    assistants: assistantList,
    shapes: shapeList,
    feeds,
    online,
    avatars,
    accounts,
    reads,
    news,
    typing,
    turnsWaiting,
    claims,
    undoable,
    undoAnswer,
    removedBy,
    cursors,
    moveCursor,
    error,
    clearError: () => setError(null),
    showError: setError,
    send,
    notify,
    createThread,
    resolveThreads,
    createCanvas,
    copyCanvas,
    openCanvas,
    renameCanvas,
    lockCanvas,
    deleteCanvas,
    moveThread,
    getHistory,
    historyAdded,
    getPerson,
    undoAgent,
    request: anyRequest,
    now,
  };
}
