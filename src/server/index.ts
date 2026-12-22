import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { type AddressSource, type Kind, RATE_LIMITS, RateLimiter, visitorAddress } from "./rateLimit.js";
import { IpLocator } from "./locate.js";
import {
  type Canvas,
  type ClientMessage,
  type FeedEvent,
  type HistoryEntry,
  type HistoryType,
  type ItemPlacementChange,
  LIMITS,
  GLB_FILE,
  IMAGE_FILE,
  type ImageFileType,
  type ServerMessage,
  type Comment,
  type Thread,
  type Typing,
  NOTE_SIZE,
  MODEL_DEFAULT_SIZE,
  type Point,
  type WorldBox,
  feedInfo,
  isWallpaperFile,
  agentNameFor,
} from "../shared/protocol.js";
import { handlesMentioned, mentionReplyName, mentionedProviders } from "../shared/mentions.js";
import { HANDOVERS_MAX, MentionTurns, THREADS_PER_PERSON, type Turn } from "./mentionTurns.js";
import { MentionInbox, type QueuedMention } from "./mentionInbox.js";
import { CLAIMS_MAX, CLAIM_TTL_MS, Claims } from "./claims.js";
import { clientVersion } from "./version.js";
import { parseRange } from "./range.js";
import { CACHE_DIR, MIN_TOKEN_LENGTH, exportAuthorized, exportData, exportDatabase } from "./backup.js";
import { connectDatabase } from "./db.js";
import { sourceFromEnv, watchRelease } from "./release.js";
import { HistoryStore, excerpt, historyOf, newEntry, personHistory, subjectOf } from "./history.js";
import { AvatarStore } from "./avatars.js";
import { type Account, AccountStore, handleAuth, sessionAccountId } from "./auth.js";
import { Cursors, cleanCursorPoint } from "./cursors.js";
import { ROBOT_NAMES, Robots } from "./robots.js";
import { AgentPresence, AnswerChanges, LastBatches, agentStatus } from "./agents.js";
import { robotLines } from "./robotLines.js";
import { TEMPLATE_PLACEMENTS } from "../shared/canvasItems.js";
import { glbProblem } from "../shared/gltf.js";
import { DEFAULT_ORIENTATION, DEFAULT_SHAPE, PENDING_ASSET, keptFile, isGenerated, modelAsset } from "../shared/modelLibrary.js";
import { FRAME_DEFAULT_SIZE, retypedFields } from "../shared/shapeLook.js";
import { type Join, layOut, type LaidItem } from "../shared/autoLayout.js";
import { carried, frameContents, framesOf, type Shift } from "../shared/frames.js";
import {
  canvasSummaries,
  cleanCanvasName,
  cleanTemplate,
  cleanThumbnail,
  cleanThumbnailKey,
  copyCanvas,
  createCanvas,
  cleanRobots,
  renameCanvas,
  requireOwner,
  requireUnlocked,
  setLocked,
  setOptions,
  cleanOptions,
  wallpaperFiles,
} from "./canvases.js";
import {
  AssistantStore,
  CanvasStore,
  ChecklistStore,
  DiagramStore,
  ModelStore,
  NoteStore,
  StrokeStore,
  ThreadStore,
  TrashStore,
  VideoStore,
  ImageStore,
  ShapeStore,
  WidgetStore,
} from "./store.js";
import { cleanImageFields, createImage, type ImageChange, imageFileType, publicImage, type StoredImage, updateImage } from "./images.js";
import { cleanFlagChanges, type FlagsChanged, itemsChangedBy, refuseLocked, setFlags } from "./flags.js";
import { cleanItemIds, cleanPlacementChanges, forEachItem, ITEM_KINDS, itemMessage, type ItemKind, updateMessage } from "./items.js";
import {
  cleanShapeFields,
  cleanShapeType,
  createShape,
  publicShape,
  type ShapeChange,
  shapeBox,
  shapeSubject,
  type StoredShape,
  updateShape,
} from "./shapes.js";
import { IMAGE_CONTENT_TYPES, UploadStore, type UploadType } from "./uploads.js";
import { UploadQuota, waitWords } from "./uploadQuota.js";
import {
  cleanStrokeColor,
  cleanStrokeFields,
  cleanStrokeIds,
  cleanStrokePoints,
  cleanStrokeWidth,
  createStroke,
  eraseStrokes,
  publicStroke,
  type StoredStroke,
  type StrokeChange,
  updateStroke,
} from "./strokes.js";
import {
  type ChecklistChange,
  cleanChecklistFields,
  cleanChecklistTitle,
  cleanChecklistWidth,
  cleanNewTasks,
  createChecklist,
  DEFAULT_CHECKLIST_TITLE,
  publicChecklist,
  seedChecklists,
  type StoredChecklist,
  tickTask,
  updateChecklist,
} from "./checklists.js";
import { STARTING_CHECKLISTS, checklistHeight } from "../shared/checklist.js";
import {
  type ModelChange,
  type StoredModel,
  cleanExtractParts,
  cleanModelFields,
  cleanModelIds,
  cleanModelName,
  createModel,
  extractModel,
  modelSubject,
  publicModel,
  updateModel,
} from "./models.js";
import { type StoredWidget, type WidgetChange, cleanWidgetFields, createWidget, publicWidget, updateWidget, widgetSubject } from "./widgets.js";
import { FeedHub } from "./feeds/hub.js";
import { feedSources, keyedFeeds } from "./feeds/sources.js";
import { type FeedApiAnswer, FeedApis, isFeedApiPath } from "./feeds/apis.js";
import { bearer, isLocalFeed } from "./feeds/link.js";
import { type FeedRunner, RemoteFeeds, SplitFeeds } from "./feeds/remote.js";
import type { Presence } from "./feeds/presence.js";
import {
  type NoteChange,
  type StoredNote,
  cleanNoteColor,
  cleanNoteCoordinate,
  cleanNoteFields,
  cleanNoteText,
  createNote,
  moveNoteThreads,
  publicNote,
  restorable,
  updateNote,
} from "./notes.js";
import { cleanDiagramFields, createDiagram, type DiagramChange, diagramTitle, publicDiagram, type StoredDiagram, updateDiagram } from "./diagrams.js";
import { cleanVideoFields, createVideo, publicVideo, type StoredVideo, updateVideo, type VideoChange, videoSubject } from "./videos.js";
import {
  type AssistantChange,
  addMessage,
  assistantSubject,
  cleanAssistantFields,
  cleanQuestion,
  conversationFor,
  createAssistant,
  mentionConversation,
  publicAssistant,
  type StoredAssistant,
  updateAssistant,
} from "./assistants.js";
import { ModelJobs } from "./modelJobs.js";
import { MakerError, checkMakerKey, startModel } from "./modelMaker.js";
import { ApiKeyStore, MIN_SECRET_LENGTH, handleApiKeys } from "./apiKeys.js";
import { netSteps, unchangedSince, undoFields } from "./agentUndo.js";
import { AiError, answer, checkKey } from "./aiProviders.js";
import { AI_PROVIDERS, AI_PROVIDER_INFO, type AiProvider, isAiProvider } from "../shared/ai.js";
import { SECRETS_DIR } from "./backup.js";
import { TemplatePreviews, ThumbnailStore } from "./thumbnails.js";
import { canvasMeta, originOf, withPageMeta } from "./pageMeta.js";
import {
  canvasBoxes,
  type ChangedItem,
  handleMcp,
  type ItemChanges,
  type Into,
  type ItemMove,
  itemView,
  type McpData,
  type McpWrites,
  pairedSize,
  refuseLook,
  wholeLook,
  type PinAt,
  readTools,
  threadView,
  writeTools,
} from "./mcp.js";
import { assistantTools, changeSummary } from "./assistantTools.js";
import { TokenStore, handleTokens } from "./tokens.js";
import type { ClientConfig } from "../shared/config.js";
import { studioUrl } from "./studio.js";
import {
  UserError,
  addComment,
  cleanAnchor,
  cleanAuthor,
  cleanShownName,
  cleanBody,
  cleanColor,
  cleanRequestId,
  cleanThreadIds,
  createThread,
  deleteCommentKeeping,
  editComment,
  moveThread,
  resolveThreads,
  restoreComment,
  setResolved,
  toggleLike,
} from "./threads.js";

const PORT = Number(process.env.PORT ?? 3001);
// On Railway, attach a volume and its mount path is used automatically.
const DATA_ROOT = process.env.DATA_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? "data";
/**
 * The feeds service (feeds/service.ts), when the live data feeds run there: its address, such as
 * http://feeds.railway.internal:3002 on Railway's private network. Without it, this server runs them itself.
 */
const FEEDS_URL = process.env.FEEDS_URL?.trim().replace(/\/+$/, "") || null;
/** The shared secret the feeds service asks for (its FEEDS_TOKEN). */
const FEEDS_TOKEN = process.env.FEEDS_TOKEN?.trim() || null;
const THREADS_DIR = path.resolve(DATA_ROOT, "threads");
const CANVASES_DIR = path.resolve(DATA_ROOT, "canvases");
const THUMBNAILS_DIR = path.resolve(DATA_ROOT, "thumbnails");
const HISTORY_DIR = path.resolve(DATA_ROOT, "history");
const TRASH_DIR = path.resolve(DATA_ROOT, "trash");
const NOTES_DIR = path.resolve(DATA_ROOT, "notes");
const DIAGRAMS_DIR = path.resolve(DATA_ROOT, "diagrams");
const WIDGETS_DIR = path.resolve(DATA_ROOT, "widgets");
const MODELS_DIR = path.resolve(DATA_ROOT, "models");
const CHECKLISTS_DIR = path.resolve(DATA_ROOT, "checklists");
const STROKES_DIR = path.resolve(DATA_ROOT, "strokes");
const VIDEOS_DIR = path.resolve(DATA_ROOT, "videos");
const IMAGES_DIR = path.resolve(DATA_ROOT, "images");
const UPLOADS_DIR = path.resolve(DATA_ROOT, "uploads");
const ASSISTANTS_DIR = path.resolve(DATA_ROOT, "assistants");
const SHAPES_DIR = path.resolve(DATA_ROOT, "shapes");
const CLIENT_DIR = path.resolve(process.env.CLIENT_DIR ?? "dist/client");
/** The client this server serves; open pages that started on another offer to reload. */
const VERSION = await clientVersion(CLIENT_DIR);
/** Which release this is; once GitHub has it, every page is told (the dashboard shows it). */
const RELEASE = watchRelease(sourceFromEnv(process.env), (release) => broadcast({ type: "version", version: VERSION, release }, "everyone"));
// Docusaurus build of docs-site/, served at /docs/.
const DOCS_DIR = path.resolve(process.env.DOCS_DIR ?? "docs-site/build");
// Astro build of site/, the website: served at / and its pages, around the app's own addresses.
const SITE_DIR = path.resolve(process.env.SITE_DIR ?? "site/dist");

// Postgres when STORAGE=postgres (every store below then uses it), else JSON files under DATA_ROOT.
const db = await connectDatabase();
const store = new ThreadStore(THREADS_DIR);
await store.load();
const canvases = new CanvasStore(CANVASES_DIR);
await canvases.load(store.list().at(-1)?.createdAt); // the default canvas began with the oldest thread
const thumbnails = new ThumbnailStore(THUMBNAILS_DIR);
await thumbnails.init();
const previews = new TemplatePreviews(path.join(CLIENT_DIR, "templates"));
const history = new HistoryStore(HISTORY_DIR);
await history.init();
/** Deleted comments, kept for a day so whoever deleted them can restore them (undo). */
const trash = new TrashStore(TRASH_DIR);
await trash.load();
/** Sticky notes, per canvas; deleted ones kept for a day, for undo. */
const notes = new NoteStore(NOTES_DIR);
await notes.load();
/** Mermaid diagrams, per canvas; deleted ones kept for a day, for undo. */
const diagrams = new DiagramStore(DIAGRAMS_DIR);
await diagrams.load();
/** Live data widgets, per canvas; deleted ones kept for a day, for undo. Their feeds' data is in memory only (feedHub). */
const widgets = new WidgetStore(WIDGETS_DIR);
await widgets.load();
/** 3D models from the model library, per canvas; deleted ones kept for a day, for undo. */
const models = new ModelStore(MODELS_DIR);
await models.load();
/** Checklists, per canvas; deleted ones kept for a day, for undo. */
const checklists = new ChecklistStore(CHECKLISTS_DIR);
await checklists.load();
/** Highlighter strokes, per canvas; deleted ones kept for a day, for undo. */
const strokes = new StrokeStore(STROKES_DIR);
await strokes.load();
/** Videos (their links), per canvas; deleted ones kept for a day, for undo. */
const videos = new VideoStore(VIDEOS_DIR);
await videos.load();
/** Pictures (which uploaded file each shows), per canvas; deleted ones kept for a day, for undo. */
const images = new ImageStore(IMAGES_DIR);
await images.load();
/** The image files pictures show, each kept once by its content. */
const uploads = new UploadStore(UPLOADS_DIR);
/** Megabytes of new files (pictures and 3D models) a person may upload in a day (UploadQuota): UPLOAD_QUOTA_MB, 100 by default. */
const UPLOAD_QUOTA_MB = Number(process.env.UPLOAD_QUOTA_MB) > 0 ? Number(process.env.UPLOAD_QUOTA_MB) : 100;
const uploadQuota = new UploadQuota(UPLOAD_QUOTA_MB * 1024 * 1024);
await uploads.init();
/** AI assistants and their conversations, per canvas; deleted ones kept for a day, for undo. */
const assistants = new AssistantStore(ASSISTANTS_DIR);
await assistants.load();
/** Shapes and text boxes, per canvas; deleted ones kept for a day, for undo. */
const shapes = new ShapeStore(SHAPES_DIR);
await shapes.load();

/**
 * Adds a canvas's starting checklists (STARTING_CHECKLISTS), once: a new canvas when it's made,
 * and at start-up every canvas made before checklists could be edited, whose checklists were fixed.
 */
async function seedCanvasChecklists(canvas: Canvas): Promise<void> {
  const starting = STARTING_CHECKLISTS[canvas.template];
  if (starting.length === 0 || checklists.seeded(canvas.id)) return;
  await checklists.seed(canvas.id, seedChecklists(canvas.id, starting, canvas.createdBy ?? "Canvas Comments", new Date(canvas.createdAt)));
}
for (const canvas of canvases.list()) await seedCanvasChecklists(canvas);

/**
 * Gives a canvas without a thumbnail its type's picture (see TemplatePreviews), saved like a
 * captured one. True if it did; the caller saves the canvas and tells clients.
 */
async function addTemplateThumbnail(canvas: Canvas): Promise<boolean> {
  if (canvas.thumbnail) return false;
  const preview = await previews.get(canvas.template);
  if (!preview) return false;
  await thumbnails.save(canvas.id, preview.thumbnail.type, preview.data);
  canvas.thumbnail = { ...preview.thumbnail, at: new Date().toISOString() };
  return true;
}

// Canvases from before thumbnails, or created before the previews were built, get one now:
// once each, since after that they have one.
for (const canvas of canvases.list()) {
  if (await addTemplateThumbnail(canvas)) await canvases.save(canvas);
}
const avatars = new AvatarStore(path.resolve(DATA_ROOT, "avatars.json"));
/** Waits for every pending write to reach the disk. */
const accounts = new AccountStore(path.resolve(DATA_ROOT, "accounts.json"));
const SESSION_SECRET = process.env.SESSION_SECRET;
/** What the browser may know of the environment (`GET /api/config`): public by nature. */
const KEYS_SECRET = process.env.KEYS_SECRET?.trim() ?? "";
if (KEYS_SECRET && KEYS_SECRET.length < MIN_SECRET_LENGTH) console.warn(`KEYS_SECRET is shorter than ${MIN_SECRET_LENGTH} characters: API keys are off.`);
// People's own AI API keys, encrypted, outside backups (apiKeys.ts); none without KEYS_SECRET.
const apiKeys = KEYS_SECRET.length >= MIN_SECRET_LENGTH ? new ApiKeyStore(path.resolve(DATA_ROOT, SECRETS_DIR, "api-keys.json"), KEYS_SECRET) : null;
await apiKeys?.load();
/** Times each account added an API key in the last hour (handleApiKeys). */
const recentKeyAdds = new Map<string, number[]>();
const CLIENT_CONFIG: ClientConfig = {
  // With a feeds service, the keys are its: it says which it has when the link opens (RemoteFeeds' keyedFeeds).
  keyedFeeds: FEEDS_URL ? [] : keyedFeeds(process.env),
  mapKey: process.env.CARTO_API_KEY?.trim() || null,
  apiKeys: apiKeys !== null,
};
// Personal access tokens for the MCP endpoint's write tools: hashes only (tokens.ts).
const tokens = new TokenStore(path.resolve(DATA_ROOT, "tokens.json"));
const flushAll = () =>
  Promise.all([store.flush(), canvases.flush(), avatars.flush(), accounts.flush(), tokens.flush(), apiKeys?.flush(), history.flush(), trash.flush()]);
await avatars.load();
await accounts.load();
await tokens.load();

// ---------- HTTP: health check, read-only API, docs, built client ----------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".yaml": "application/yaml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": MIME[".json"] });
  res.end(JSON.stringify(body));
}

/**
 * Sends a file, or the part of it a Range header asks for (range.ts: the website's video needs
 * it). False if there's no such file.
 */
async function serveFile(res: http.ServerResponse, file: string, immutable: boolean, status = 200): Promise<boolean> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return false;
    const headers = {
      "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      "accept-ranges": "bytes",
      // The AsyncAPI document is public: let tools such as AsyncAPI Studio fetch it from other sites.
      ...(path.basename(file) === "asyncapi.yaml" ? { "access-control-allow-origin": "*" } : {}),
    };
    const range = status === 200 ? parseRange(res.req.headers.range, info.size) : null;
    if (range === "unsatisfiable") {
      res.writeHead(416, { ...headers, "content-range": `bytes */${info.size}` });
      return (res.end(), true);
    }
    if (range) {
      res.writeHead(206, { ...headers, "content-length": range.end - range.start + 1, "content-range": `bytes ${range.start}-${range.end}/${info.size}` });
      createReadStream(file, range).pipe(res);
      return true;
    }
    res.writeHead(status, { ...headers, "content-length": info.size });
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
 * Serves a page or file of a static site built with one folder per page (Docusaurus and Astro,
 * both with trailing slashes): `x/` maps to x/index.html, `x` to the file x, or redirects to `x/`
 * when there's an x/index.html. `rel` is the path inside the site; files under `assets` (a folder
 * name, such as "assets/") have hashed names and are cached for good. False if there's no such
 * page or file, or the path leaves the site's folder.
 */
async function serveStatic(res: http.ServerResponse, root: string, rel: string, pathname: string, assets: string): Promise<boolean> {
  const target = path.join(root, path.normalize(rel || "."));
  if (target !== root && !target.startsWith(root + path.sep)) return false;
  if (pathname.endsWith("/")) return serveFile(res, path.join(target, "index.html"), false);
  if (await serveFile(res, target, rel.startsWith(assets))) return true;
  if (await isFile(path.join(target, "index.html"))) {
    res.writeHead(301, { location: `${pathname}/` });
    res.end();
    return true;
  }
  return false;
}

/** Serves the documentation site at /docs/, with its own page for addresses it doesn't have. */
async function serveDocs(res: http.ServerResponse, pathname: string): Promise<void> {
  if (pathname === "/docs") {
    res.writeHead(301, { location: "/docs/" });
    return void res.end();
  }
  if (await serveStatic(res, DOCS_DIR, pathname.slice("/docs/".length), pathname, "assets/")) return;
  if (await serveFile(res, path.join(DOCS_DIR, "404.html"), false, 404)) return;
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Docs not built. Run `npm run docs:build`, or `npm run docs:dev` for a live preview.");
}

/** What an upload address takes: its name for messages, its largest size, and what a file is, or what's wrong with it. */
interface UploadKind {
  one: string;
  many: string;
  bytesMax: number;
  check: (data: Buffer) => { type: UploadType } | { problem: string };
}
/** POST /api/images: a PNG, JPEG, GIF or WebP by its first bytes, for image.create. */
const IMAGE_UPLOAD: UploadKind = {
  one: "picture",
  many: "Pictures",
  bytesMax: LIMITS.imageBytesMax,
  check: (data) => {
    const type = imageFileType(data);
    return type ? { type } : { problem: "That isn't a picture this app can show: use a PNG, JPEG, GIF or WebP." };
  },
};
/** POST /api/models: a binary glTF file the canvas can draw (glbProblem()), for model.create; the browser makes one of other formats first (modelUpload.ts). */
const MODEL_UPLOAD: UploadKind = {
  one: "3D model",
  many: "3D models",
  bytesMax: LIMITS.modelBytesMax,
  check: (data) => {
    const problem = glbProblem(data);
    return problem ? { problem: `That 3D model can't be shown: ${problem}.` } : { type: "glb" };
  },
};

/**
 * Keeps an uploaded file (UploadStore) and answers { file: <its name> }. From this site's pages
 * only, at most the kind's size, and only what its check takes. Anyone can upload, as anyone can
 * comment; adding the picture or model (image.create, model.create) is what checks the canvas.
 * Files nothing uses are deleted after a while (UploadStore.prune()).
 * Each person (a signed-in account, or else the visitor's address) may add UPLOAD_QUOTA_MB of new
 * files a day (uploadQuota); a file the server already has costs nothing.
 */
async function takeUpload(req: http.IncomingMessage, res: http.ServerResponse, kind: UploadKind): Promise<void> {
  const origin = originOf(req.headers);
  if (origin && req.headers.origin !== origin) return sendJson(res, 403, { error: "Not from this site." });
  const allowed = limiter.take(visitorAddress(req, ADDRESS_SOURCE), "uploads");
  if (!allowed.ok) {
    res.setHeader("retry-after", String(allowed.retryAfterS));
    return sendJson(res, 429, { error: `Too many ${kind.one}s at once. Try again in ${allowed.retryAfterS} s.` });
  }
  const tooBig = `${kind.many} can be at most ${kind.bytesMax / 1024 / 1024} MB.`;
  if (Number(req.headers["content-length"]) > kind.bytesMax) {
    res.setHeader("connection", "close");
    return sendJson(res, 413, { error: tooBig });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > kind.bytesMax) {
        res.setHeader("connection", "close");
        sendJson(res, 413, { error: tooBig });
        return void req.destroy();
      }
      chunks.push(chunk);
    }
  } catch {
    return; // the browser went away
  }
  const data = Buffer.concat(chunks);
  const checked = kind.check(data);
  if ("problem" in checked) return sendJson(res, 415, { error: checked.problem });
  const { type } = checked;
  const account = sessionAccountId(req.headers.cookie, SESSION_SECRET);
  const person = account ? `account:${account}` : `address:${visitorAddress(req, ADDRESS_SOURCE)}`;
  let counted = 0;
  try {
    if (!(await uploads.has(UploadStore.nameOf(data, type)))) {
      const quota = uploadQuota.take(person, data.length);
      if (!quota.ok) {
        res.setHeader("retry-after", String(quota.retryAfterS));
        return sendJson(res, 429, {
          error: `You've added ${UPLOAD_QUOTA_MB} MB of files in the last day, the most one person can. Try again in ${waitWords(quota.retryAfterS)}.`,
        });
      }
      counted = data.length;
    }
    sendJson(res, 200, { file: await uploads.save(data, type) });
  } catch (err) {
    uploadQuota.refund(person, counted);
    console.error(`Couldn't save an uploaded ${kind.one}:`, err);
    sendJson(res, 500, { error: `The ${kind.one} couldn't be saved. Try again.` });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/healthz")
    return sendJson(res, 200, { ok: true, threads: store.size, canvases: canvases.size, release: RELEASE.version, commit: RELEASE.commit });
  if (url.pathname === "/api/threads") return sendJson(res, 200, store.list(url.searchParams.get("canvas") ?? undefined));
  if (url.pathname === "/api/canvases") return sendJson(res, 200, summaries());
  if (url.pathname === "/api/config") return sendJson(res, 200, CLIENT_CONFIG);
  // Live data lookups (feeds/apis.ts): flights, flight statuses, transit routes and weather. Run here,
  // or passed on to the feeds service; limited here either way, by visitor.
  if (isFeedApiPath(url.pathname)) {
    const allowed = limiter.take(visitorAddress(req, ADDRESS_SOURCE), "lookups");
    if (!allowed.ok) {
      res.setHeader("retry-after", String(allowed.retryAfterS));
      const searching = url.pathname.startsWith("/api/flight");
      return sendJson(res, 429, { error: searching ? "Too many searches. Try again in a moment." : "Too many lookups. Try again in a moment." });
    }
    const answer = await feedApiAnswer(url.pathname, url.searchParams);
    for (const [name, value] of Object.entries(answer.headers ?? {})) res.setHeader(name, value);
    return sendJson(res, answer.status, answer.body);
  }
  // Where the visitor roughly is, from their address (DB-IP's database, on this server), for "Use my location" when the device can't say.
  if (url.pathname === "/api/locate") {
    res.setHeader("cache-control", "private, no-store");
    const address = visitorAddress(req, ADDRESS_SOURCE);
    const allowed = limiter.take(address, "lookups");
    if (!allowed.ok) {
      res.setHeader("retry-after", String(allowed.retryAfterS));
      return sendJson(res, 429, { error: "Too many lookups. Try again in a moment." });
    }
    const place = ipLocator.locate(address);
    return place ? sendJson(res, 200, place) : sendJson(res, 404, { error: "Couldn't tell where your network is." });
  }
  // The MCP endpoint for AI assistants: read-only tools over the same data as the two routes above (mcp.ts).
  if (url.pathname === "/mcp") {
    const allowed = limiter.take(visitorAddress(req, ADDRESS_SOURCE), "mcp");
    if (!allowed.ok) {
      res.setHeader("retry-after", String(allowed.retryAfterS));
      return sendJson(res, 429, { error: "Too many requests. Try again in a moment." });
    }
    // Who's asking, for claims: filled in once the token is checked.
    const agent: Acting = {};
    return actingAs.run(agent, () =>
      handleMcp(req, res, {
        data: MCP_DATA,
        writes: MCP_WRITES,
        author: (token) => {
          const checked = tokens.check(token);
          const name = checked ? accounts.get(checked.accountId)?.name : undefined;
          if (!checked || !name) return null;
          Object.assign(agent, { key: tokenKey(checked.id), canEdit: checked.scope === "edit" } satisfies Acting);
          return { name, scope: checked.scope, tokenId: checked.id };
        },
        origin: originOf(req.headers) ?? "",
        version: RELEASE.version ?? "dev",
      }),
    );
  }
  // The signed-in person's access tokens for the MCP endpoint (tokens.ts).
  if (await handleTokens(req, res, url, { tokens, accountId: signedInAccountId(req), origin: originOf(req.headers) })) return;
  // The signed-in person's own AI API keys (apiKeys.ts).
  if (
    await handleApiKeys(req, res, url, {
      keys: apiKeys,
      accountId: signedInAccountId(req),
      origin: originOf(req.headers),
      check: (provider, key) => (isAiProvider(provider) ? checkKey(provider, key) : checkMakerKey(key)),
      recentAdds: recentKeyAdds,
    })
  )
    return;
  // Optional sign-in with Google or GitHub (auth.ts).
  const handled = await handleAuth(req, res, url, {
    accounts,
    secret: SESSION_SECRET,
    origin: originOf(req.headers),
    nameInUse: nameUsedByTyping,
    onAccountsChanged: () => broadcast({ type: "accounts", accounts: accounts.public() }, "everyone"),
  });
  if (handled) return;
  // Backups: every data file as one gzipped JSON bundle, for whoever holds EXPORT_TOKEN. Without the
  // token set on the server, the address doesn't exist.
  if (url.pathname === "/api/export") {
    const token = process.env.EXPORT_TOKEN;
    if (!token || token.length < MIN_TOKEN_LENGTH) return sendJson(res, 404, { error: "Not found" });
    if (!exportAuthorized(req.headers.authorization, token)) return sendJson(res, 401, { error: "Unauthorized" });
    await flushAll(); // so the files hold every change so far
    const body = gzipSync(JSON.stringify(db ? await exportDatabase(db) : await exportData(DATA_ROOT)));
    res.writeHead(200, {
      "content-type": "application/gzip",
      "content-disposition": `attachment; filename="canvas-comments-${new Date().toISOString().slice(0, 10)}.json.gz"`,
      "cache-control": "no-store",
    });
    return res.end(body);
  }
  // An image file for a picture on a canvas: its bytes, as the body. Kept by its content and answered
  // with its name, { file }, for image.create, which checks who may add it where.
  if (url.pathname === "/api/images" && req.method === "POST") return takeUpload(req, res, IMAGE_UPLOAD);
  if (url.pathname === "/api/models" && req.method === "POST") return takeUpload(req, res, MODEL_UPLOAD);
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "Method not allowed" });

  // An uploaded image file. Its name is its content's hash, so it can be cached for good.
  const imageFile = /^\/api\/images\/([^/]+)$/.exec(url.pathname);
  if (imageFile) {
    const name = imageFile[1]!;
    const type = IMAGE_FILE.exec(name)?.[1] as ImageFileType | undefined;
    if (!type) return sendJson(res, 404, { error: "No such picture" });
    try {
      const data = await uploads.read(name);
      res.writeHead(200, {
        "content-type": IMAGE_CONTENT_TYPES[type],
        "content-length": data.length,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        // Opened on its own, it's only ever a picture: no scripts, whatever it holds.
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      });
      return void res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      return sendJson(res, 404, { error: "No such picture" });
    }
  }

  // The file of a 3D model made to order (modelJobs.ts) or uploaded, named like an uploaded picture, by its content.
  const modelFile = /^\/api\/models\/([^/]+)$/.exec(url.pathname);
  if (modelFile) {
    const name = modelFile[1]!;
    if (!GLB_FILE.test(name)) return sendJson(res, 404, { error: "No such model" });
    try {
      const data = await uploads.read(name);
      res.writeHead(200, {
        "content-type": "model/gltf-binary",
        "content-length": data.length,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      });
      return void res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      return sendJson(res, 404, { error: "No such model" });
    }
  }

  // A canvas's thumbnail. Its address carries ?v=<when it was saved>, so it can be cached for good.
  const thumbnail = /^\/thumbnails\/([\w-]+)$/.exec(url.pathname);
  if (thumbnail) {
    const canvas = canvases.get(thumbnail[1]!);
    if (!canvas?.thumbnail) return sendJson(res, 404, { error: "No thumbnail" });
    try {
      const data = await thumbnails.read(canvas.id, canvas.thumbnail.type);
      res.writeHead(200, {
        "content-type": `image/${canvas.thumbnail.type}`,
        "content-length": data.length,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      });
      return void res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      return sendJson(res, 404, { error: "No thumbnail" });
    }
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendJson(res, 400, { error: "Bad path" });
  }
  if (pathname === "/docs" || pathname.startsWith("/docs/")) return serveDocs(res, pathname);
  // The website: / and its pages. Addresses it doesn't have go on to the app. Without a build of
  // the website, / gets the app, which goes to the dashboard (as it does under Vite).
  if (await serveStatic(res, SITE_DIR, pathname.slice(1), pathname, "_astro/")) return;
  // The AsyncAPI document in AsyncAPI Studio: read-only, or ?edit for its editor.
  if (pathname === "/asyncapi") {
    const origin = originOf(req.headers);
    res.writeHead(302, { location: origin ? studioUrl(origin, url.searchParams.has("edit")) : "/asyncapi.yaml" });
    return void res.end();
  }

  const file = path.join(CLIENT_DIR, path.normalize(pathname));
  if (file.startsWith(CLIENT_DIR + path.sep) && (await serveFile(res, file, pathname.startsWith("/assets/")))) {
    return;
  }
  // A canvas's page: index.html with its link preview (title, description, thumbnail).
  const canvasPage = /^\/c\/([\w-]+)\/?$/.exec(pathname);
  const summary = canvasPage && summaries().find((c) => c.id === canvasPage[1]);
  const origin = originOf(req.headers);
  if (summary && origin) {
    try {
      const html = withPageMeta(await readFile(path.join(CLIENT_DIR, "index.html"), "utf8"), canvasMeta(summary, origin));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      return void res.end(req.method === "HEAD" ? undefined : html);
    } catch {
      // Not built: fall through to the message below.
    }
  }
  // Single-page app: unknown paths get index.html.
  if (await serveFile(res, path.join(CLIENT_DIR, "index.html"), false)) return;
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Client not built. Run `npm run build`, or use `npm run dev` and open the Vite URL.");
});

// ---------- WebSocket: realtime comments ----------

/**
 * Messages over 1 KB (snapshots, threads, history, lists, robots' pointers) are compressed with
 * permessage-deflate, which browsers agree to by themselves: JSON shrinks about five times.
 * Smaller ones (a pointer, typing) gain nothing and go as they are. Each connection keeps its
 * compression context, so repeated messages such as pointer updates shrink further.
 * `maxPayload` limits messages after decompression too.
 */
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 64 * 1024, perMessageDeflate: { threshold: 1024 } });

// Rate limits, per visitor (IP address). On Railway (RAILWAY_PROJECT_ID is always set there) the
// address comes from X-Real-IP. Elsewhere set TRUST_PROXY=1 only behind a proxy that adds X-Forwarded-For.
const ADDRESS_SOURCE: AddressSource = process.env.TRUST_PROXY === "1" ? "forwarded" : process.env.RAILWAY_PROJECT_ID ? "railway" : "socket";
const limiter = new RateLimiter();
// The IP location database is kept in DATA_DIR/cache (left out of backups) and downloaded monthly;
// IP_LOCATION=off skips it. Locally visitors' addresses are private, which it can't place.
const ipLocator = new IpLocator({
  dir: path.join(DATA_ROOT, CACHE_DIR),
  log: (message, error) => console.log(message, error ?? ""),
});
if (process.env.IP_LOCATION !== "off") void ipLocator.start();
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
  "comment.restore": "actions",
  "thread.resolve": "actions",
  "threads.resolve": "actions", // one action for the whole batch
  "thread.move": "actions",
  "history.get": "actions",
  "person.get": "actions",
  "agent.undo": "actions",
  "canvas.create": "canvases",
  "canvas.copy": "canvases",
  "canvas.rename": "actions",
  "canvas.lock": "actions",
  "canvas.options": "actions",
  "canvas.delete": "actions",
  "canvas.thumbnail": "actions", // sent once the items have stayed the same for a while, and only when they've changed
  cursor: "cursors", // over the limit, positions are dropped without an error
  ping: "pings", // over the limit, the error still answers it, which is all a ping needs
  "note.create": "notes",
  "note.update": "notes", // typing saves a note's text about once a second
  "note.delete": "notes",
  "note.restore": "notes",
  "diagram.create": "notes",
  "diagram.update": "notes", // typing in the editor saves the source about once a second
  "diagram.delete": "notes",
  "diagram.restore": "notes",
  "widget.create": "notes",
  "widget.update": "notes",
  "widget.delete": "notes",
  "widget.restore": "notes",
  "model.create": "notes",
  "model.update": "notes", // the editor sends a change when a slider or colour is let go, not while dragging
  "model.delete": "notes",
  "model.restore": "notes",
  "model.extract": "notes",
  "models.swap": "notes",
  "checklist.create": "notes",
  "checklist.update": "notes", // typing in a checklist saves it about once a second
  "checklist.tick": "notes",
  "checklist.delete": "notes",
  "checklist.restore": "notes",
  "stroke.create": "notes",
  "stroke.update": "notes",
  "stroke.delete": "notes",
  "stroke.restore": "notes",
  "stroke.erase": "notes",
  "strokes.swap": "notes",
  "video.create": "notes",
  "video.update": "notes",
  "video.delete": "notes",
  "video.restore": "notes",
  "image.create": "notes",
  "image.update": "notes",
  "image.delete": "notes",
  "image.restore": "notes",
  "shape.create": "notes",
  "shape.update": "notes",
  "shape.delete": "notes",
  "shape.restore": "notes",
  "items.update": "notes", // one for the whole selection, as threads.resolve is one action
  "items.delete": "notes",
  "items.restore": "notes",
  "items.flags": "notes",
  "frame.layout": "notes",
  "assistant.create": "notes",
  "assistant.update": "notes",
  "assistant.delete": "notes",
  "assistant.restore": "notes",
  "assistant.clear": "notes",
  "mention.stop": "actions",
  "assistant.ask": "actions",
  "feed.watch": "actions",
};
const authors = new Map<WebSocket, string>();
/** Connections whose cookie carries a valid session: their name is the account's. */
const signedIn = new Map<WebSocket, Account>();

/** Whether someone already uses a name by typing it: it has an avatar colour, or owns a canvas. */
function nameUsedByTyping(lower: string): boolean {
  return Object.keys(avatars.all()).some((n) => n.toLowerCase() === lower) || canvases.list().some((c) => c.createdBy?.toLowerCase() === lower);
}
/** Where each connection is, after hello: a canvas id, or null for the index (the list of canvases). */
const rooms = new Map<WebSocket, string | null>();
const alive = new WeakSet<WebSocket>();

/** Request ids each connection's current messages have been answered with (see the "ok" message). */
const answered = new WeakMap<WebSocket, Set<string>>();

function send(ws: WebSocket, msg: ServerMessage): void {
  const requestId = (msg as { requestId?: string }).requestId;
  if (requestId) answered.get(ws)?.add(requestId);
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/**
 * To every client in `room` (a canvas id, null for the index, or "everyone"), except `except`
 * (which gets its own copy, with its request id).
 */
function broadcast(msg: ServerMessage, room: string | null | "everyone", except?: WebSocket): void {
  const data = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client === except || client.readyState !== WebSocket.OPEN) continue;
    if (room === "everyone" || (rooms.has(client) && rooms.get(client) === room)) client.send(data);
  }
}

/** The list of canvases, to everyone on the index. Sent after anything that changes it. */
function broadcastCanvases(): void {
  if ([...rooms.values()].includes(null)) {
    broadcast({ type: "canvases", canvases: summaries() }, null);
  }
}

/**
 * Broadcasts a change to the canvas it happened on, and the new counts to the index. With a
 * request id, the sender gets its own copy carrying it, so it can tell the change answers its
 * request; everyone else gets the plain message.
 */
function publish(
  ws: WebSocket,
  canvasId: string,
  msg: Extract<ServerMessage, { type: "thread.upsert" | "threads.upsert" | "thread.remove" | "canvas.upsert" }>,
  requestId?: string,
): void {
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId } as ServerMessage); // only the request-answering types are given one
  broadcastCanvases();
}

/** Who has each canvas open, robot users included: canvas id → names, each once, sorted. */
// AI assistants on each canvas while they change it through the MCP endpoint: pointers, labels and presence (agents.ts).
const agents = new AgentPresence();
/** Mentions of people's own agents by their tokens' handles ("@Cursor"), waiting for get_mentions. */
const inbox = new MentionInbox();

/**
 * Shows (or stops showing) the agent a mention is for as typing in its thread: "✨ Ada's assistant",
 * as it shows on the canvas. Keyed by name and thread, so one agent can type in several threads.
 */
function agentTyping(m: QueuedMention, on: boolean): void {
  const here = robotTyping.get(m.canvasId) ?? new Map<string, string>();
  const key = `${agentNameFor(m.owner)}\n${m.threadId}`;
  if (on) here.set(key, m.threadId);
  else if (!here.delete(key)) return;
  if (here.size) robotTyping.set(m.canvasId, here);
  else robotTyping.delete(m.canvasId);
  broadcastTyping(m.canvasId);
}

/** An agent is done with a mention: it stops showing as typing there, and lets go of the item the thread is pinned to. */
function mentionDone(m: QueuedMention): void {
  agentTyping(m, false);
  const itemId = store.get(m.threadId)?.anchor.objectId;
  if (itemId) claims.release(m.canvasId, tokenKey(m.tokenId), [itemId]);
}

function onlineByCanvas(): Map<string, string[]> {
  const names = new Map<string, Set<string>>();
  for (const [ws, author] of authors) {
    const canvasId = rooms.get(ws);
    if (!canvasId) continue;
    if (!names.has(canvasId)) names.set(canvasId, new Set());
    names.get(canvasId)!.add(author);
  }
  // Robot users are always listed, so the dashboard shows them; their pointers move only while someone watches.
  for (const canvas of canvases.list()) {
    if (!canvas.robots) continue;
    if (!names.has(canvas.id)) names.set(canvas.id, new Set());
    for (const robot of ROBOT_NAMES.slice(0, canvas.robots)) names.get(canvas.id)!.add(robot);
  }
  // AI assistants, while they work on a canvas (agentActed()).
  for (const canvasId of agents.canvasIds()) {
    if (!names.has(canvasId)) names.set(canvasId, new Set());
    for (const agent of agents.names(canvasId)) names.get(canvasId)!.add(agent);
  }
  return new Map([...names].map(([id, set]) => [id, [...set].sort((a, b) => a.localeCompare(b))]));
}

function summaries() {
  return canvasSummaries(canvases.list(), store.list(), onlineByCanvas());
}

/** The account signed in on a request's session cookie, if it still exists. */
function signedInAccountId(req: http.IncomingMessage): string | null {
  const id = sessionAccountId(req.headers.cookie, SESSION_SECRET);
  return id && accounts.get(id) ? id : null;
}

/** Takes one of a token owner's rate-limit tokens for a change, keyed by their name (one bucket across their tokens). */
function limitWrite(author: string, kind: Kind): void {
  const allowed = limiter.take(`mcp:${author}`, kind);
  if (!allowed.ok) throw new UserError(`Too many changes. Try again in ${allowed.retryAfterS} s.`);
}

/** Every live item's position on a canvas, by id: for pinning a new thread to one. */
function itemAt(canvasId: string, itemId: string): { x: number; y: number } | undefined {
  for (const items of [
    notes.live(canvasId),
    checklists.live(canvasId),
    diagrams.live(canvasId),
    videos.live(canvasId),
    images.live(canvasId),
    widgets.live(canvasId),
    models.live(canvasId),
    assistants.live(canvasId),
    shapes.live(canvasId).map((s) => ({ ...s, ...shapeBox(s) })),
  ]) {
    const item = items.find((i) => i.id === itemId);
    if (item) return item;
  }
  return undefined;
}

/** A thread for an MCP change: it must exist, and its canvas be unlocked unless `author` owns it. */
function mcpThread(threadId: string, author: string): Thread {
  const thread = store.get(threadId);
  if (!thread) throw new UserError("That thread doesn't exist.");
  requireUnlocked(requireCanvas(thread.canvasId), author);
  return thread;
}

/**
 * Shows an MCP change on its canvas: `owner`'s assistant's pointer goes to `at` with `status`
 * ("adding a note"), the changed items' boxes are outlined for a moment, and if the assistant
 * wasn't there, everyone's list of who's on the canvas gains it (agents.ts).
 */
/** Which assistant a tool call is by. Not set for a person's own change. */
interface Acting {
  /**
   * What it's shown as while the built-in assistant runs tools for someone: "Claude (for Ada)". Unset for
   * an agent through MCP, which doesn't say what model it is: "✨ Ada's assistant".
   */
  name?: string;
  /** Tells assistants apart for claims: one answer by a built-in assistant, or an access token (tokenKey()). */
  key?: string;
  /** Whether it can change items at all: not with a token that can only comment. */
  canEdit?: boolean;
  /** Claims what it changes by itself, and lets go when it has answered: the built-in assistants (actAs()). */
  answering?: boolean;
  /** What it has changed in this answer, oldest first, for undoing the whole answer (AnswerChanges). */
  changes?: BatchStep[][];
}

/** The assistant behind the change being made: set by actAs() for a built-in one's answer, and for each request to /mcp. */
const actingAs = new AsyncLocalStorage<Acting>();

const tokenKey = (tokenId: string) => `token:${tokenId}`;

/** Items assistants are working on (claims.ts), so others' tools leave them alone. */
const claims = new Claims((canvasId) => broadcast({ type: "claims", claims: claims.on(canvasId) }, canvasId));

/**
 * Runs a built-in assistant's answer as "Claude (for Ada)": it claims `itemId` (what its thread is pinned to), if
 * it can, and whatever it changes, and lets go of them all when it's done, however it ends, or as soon as it's
 * `stopped`.
 */
async function actAs<T>(
  canvasId: string,
  name: string,
  itemId: string | null,
  run: () => Promise<T>,
  stopped?: AbortSignal,
  changes?: BatchStep[][],
): Promise<T> {
  const key = `answer:${randomUUID()}`;
  if (itemId) claimPinned(canvasId, itemId, { key, name });
  stopped?.addEventListener("abort", () => claims.release(canvasId, key), { once: true });
  try {
    return await actingAs.run({ name, key, canEdit: true, answering: true, changes }, run);
  } finally {
    claims.release(canvasId, key);
  }
}

/** Claims the item a thread is pinned to for an assistant asked about it there, unless another has it or it isn't an item the tools change. */
function claimPinned(canvasId: string, itemId: string, holder: { key: string; name: string }): void {
  const found = mcpItem(canvasId, itemId);
  if (found && found.item.deletedAt === null) claims.take(canvasId, [itemId], holder);
}

/**
 * Before an assistant changes these items: refused if another assistant has claimed one. A built-in
 * assistant claims them; one with a token keeps what it has claimed for longer. Nothing for a person.
 */
function claimToChange(canvasId: string, owner: string, itemIds: readonly string[]): void {
  const acting = actingAs.getStore();
  if (!acting?.key) return;
  const held = claims.heldByOther(canvasId, itemIds, acting.key);
  if (held) throw claimedError(held);
  claims.take(canvasId, acting.answering ? itemIds : [], { key: acting.key, name: acting.name ?? agentNameFor(owner) });
}

const claimedError = ({ itemId, by }: { itemId: string; by: string }) =>
  new UserError(
    `Nothing was changed: another assistant (${by}) is working on the item ${itemId}, so you can't change it until it's done (${CLAIM_TTL_MS / 60_000} minutes after its last change at most). ` +
      "Leave that item, do what you can without it, and say so in your answer.",
  );

function agentActed(canvasId: string, owner: string, at: Point, status: string, flash: WorldBox[] = []): void {
  const { move, arrived } = agents.act(canvasId, owner, { x: Math.round(at.x), y: Math.round(at.y) }, status, actingAs.getStore()?.name);
  broadcast({ type: "cursors.move", cursors: [move] }, canvasId);
  if (flash.length > 0) broadcast({ type: "items.flash", by: move.author, boxes: flash }, canvasId);
  if (arrived) broadcastPresence(canvasId);
}

/** Shows an assistant's change to one item (agentActed()): its pointer to the item's middle, and the item outlined. */
function agentShowed(canvasId: string, owner: string, verb: "adding" | "editing", f: McpItem): void {
  const run = layoutRun.getStore();
  // Once the layouts have put it in its place (withLayouts()).
  if (run && !run.laying) return void run.shown.push(() => agentShowed(canvasId, owner, verb, f));
  const box = boxOf(f);
  agentActed(canvasId, owner, middleOf(box), agentStatus(verb, [f.kind]), [box]);
}

/** The middle of a box, where an assistant's pointer goes for a change to it. */
const middleOf = (b: WorldBox): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The box an item takes on the canvas, as clients draw it. */
function boxOf(f: McpItem): WorldBox {
  switch (f.kind) {
    case "note":
      return { x: f.item.x, y: f.item.y, w: NOTE_SIZE, h: NOTE_SIZE };
    case "checklist":
      return { x: f.item.x, y: f.item.y, w: f.item.w, h: checklistHeight(f.item) };
    case "shape":
      return shapeBox(f.item);
    default:
      return { x: f.item.x, y: f.item.y, w: f.item.w, h: f.item.h };
  }
}

/** Labels run out and quiet assistants leave (AGENT_STATUS_MS, AGENT_IDLE_MS): checked every second. */
const agentSweep = setInterval(() => {
  for (const change of agents.sweep()) {
    broadcast({ type: "cursors.move", cursors: change.moves }, change.canvasId);
    if (change.left) broadcastPresence(change.canvasId);
  }
  for (const m of inbox.sweep()) mentionDone(m); // picked up 5 minutes ago and never marked
  claims.sweep();
  answerChanges.sweep();
}, 1000);
agentSweep.unref();

/**
 * The MCP endpoint's changes (mcp.ts), as a token's owner: the same rules, saving, broadcast and
 * history as thread.create, comment.add, thread.resolve and note.create, without a connection
 * (as robotReply()), so everyone on the canvas sees them at once. Not undoable with the app's undo,
 * which is each tab's own.
 */
const WRITES: McpWrites = {
  async startThread(author, canvasId, text, at: PinAt) {
    limitWrite(author, "threads");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    if (store.size >= LIMITS.threadsMax) throw new UserError("There are too many comments to add another. Resolve or delete some threads first.");
    const item = at.pinTo === undefined ? undefined : itemAt(canvas.id, at.pinTo);
    if (at.pinTo !== undefined && !item) throw new UserError("There's no item with that id on this canvas. Use get_canvas to see them.");
    const x = at.x ?? item?.x;
    const y = at.y ?? item?.y;
    if (x === undefined || y === undefined) throw new UserError("Give x and y, or pinTo with an item's id.");
    const thread = createThread(author, cleanBody(text), cleanAnchor({ x, y, objectId: at.pinTo ?? null, zoom: null }), canvas);
    await store.save(thread);
    broadcast({ type: "thread.upsert", thread }, canvas.id);
    broadcastCanvases();
    await record(canvas.id, "thread.created", author, about(thread), thread.createdAt);
    agentActed(canvas.id, author, thread.anchor, "commenting");
    return thread;
  },
  async reply(author, threadId, text, replyTo) {
    limitWrite(author, "actions");
    const thread = mcpThread(threadId, author);
    addComment(thread, author, cleanBody(text), replyTo);
    await store.save(thread);
    broadcast({ type: "thread.upsert", thread }, thread.canvasId);
    broadcastCanvases();
    const comment = thread.comments.at(-1)!;
    await record(thread.canvasId, "comment.added", author, { ...about(thread), to: excerpt(comment.body) }, comment.createdAt);
    agentActed(thread.canvasId, author, thread.anchor, "replying");
    for (const m of inbox.answered(author, thread.id)) mentionDone(m); // it answered a mention there
    return thread;
  },
  async mentions(author, tokenId, canvasId, waitMs) {
    const taken = await inbox.wait(tokenId, canvasId, waitMs);
    return taken.flatMap((m) => {
      const thread = store.get(m.threadId);
      const comment = thread?.comments.find((c) => c.id === m.commentId && !c.deleted);
      if (!thread || !comment) {
        inbox.mark(tokenId, m.id); // its thread or comment is gone
        return [];
      }
      agentTyping(m, true);
      const canvas = canvases.get(m.canvasId);
      const mayChange = actingAs.getStore()?.canEdit && canvas && (!canvas.locked || canvas.createdBy === author);
      if (mayChange && thread.anchor.objectId) claimPinned(m.canvasId, thread.anchor.objectId, { key: tokenKey(tokenId), name: agentNameFor(author) });
      return [
        {
          mentionId: m.id,
          canvasId: m.canvasId,
          thread: threadView(thread),
          pinnedTo: pinnedView(m.canvasId, thread.anchor.objectId),
          request: { commentId: comment.id, author: comment.author, text: comment.body },
        },
      ];
    });
  },
  async markMention(_author, tokenId, mentionId) {
    const m = inbox.mark(tokenId, mentionId);
    if (m) mentionDone(m);
    return m !== null;
  },
  async claimItems(author, canvasId, itemIds) {
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const ids = [...new Set(itemIds)];
    for (const id of ids) liveItem(canvas.id, id);
    const key = actingAs.getStore()?.key;
    if (!key) throw new UserError("Only an assistant can claim items.");
    limitWrite(author, "actions");
    const held = claims.heldByOther(canvas.id, ids, key);
    if (held) throw claimedError(held);
    if (!claims.take(canvas.id, ids, { key, name: agentNameFor(author) }))
      throw new UserError(`You can hold at most ${CLAIMS_MAX} items on a canvas. Let some go with release_items first.`);
    return { claimed: ids, seconds: CLAIM_TTL_MS / 1000 };
  },
  async releaseItems(_author, canvasId, itemIds) {
    const key = actingAs.getStore()?.key;
    return key ? claims.release(requireCanvas(canvasId).id, key, itemIds) : [];
  },
  async resolve(author, threadId, resolved) {
    limitWrite(author, "actions");
    const thread = mcpThread(threadId, author);
    const was = thread.resolved;
    setResolved(thread, author, resolved);
    if (thread.resolved === was) return thread; // already that way
    await store.save(thread);
    broadcast({ type: "thread.upsert", thread }, thread.canvasId);
    broadcastCanvases();
    await record(thread.canvasId, thread.resolved ? "thread.resolved" : "thread.reopened", author, about(thread), thread.events.at(-1)!.at);
    agentActed(thread.canvasId, author, thread.anchor, thread.resolved ? "resolving a thread" : "reopening a thread");
    return thread;
  },
  async addNote(author, canvasId, text, x, y, color) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    if (notes.count(canvas.id) >= LIMITS.notesMax) throw new UserError(`A canvas can hold at most ${LIMITS.notesMax} notes.`);
    const note = createNote(canvas.id, author, cleanNoteCoordinate(x), cleanNoteCoordinate(y), cleanNoteColor(color), cleanNoteText(text));
    note.z = topZ(canvas.id);
    await notes.put(note);
    broadcast({ type: "note.upsert", note: publicNote(note) }, canvas.id);
    await record(canvas.id, "note.added", author, { noteId: note.id }, note.createdAt);
    agentAdded(canvas.id, author, { kind: "note", item: note });
    return publicNote(note);
  },
  async addItem(author, canvasId, item, into) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    if (into) {
      // Near where the layout will put it, for the assistant's pointer; the layout does the rest.
      const { x, y, w, h, layout } = layoutFrame(canvas.id, into);
      item = { ...item, ...(layout!.direction === "row" ? { x: x + w, y: y + layout!.padding } : { x: x + layout!.padding, y: y + h }) };
    }
    switch (item.kind) {
      case "note": {
        if (notes.count(canvas.id) >= LIMITS.notesMax) throw new UserError(`A canvas can hold at most ${LIMITS.notesMax} notes.`);
        const text = item.text === undefined ? "" : cleanNoteText(item.text);
        const note = createNote(canvas.id, author, cleanNoteCoordinate(item.x), cleanNoteCoordinate(item.y), cleanNoteColor(item.color ?? "yellow"), text);
        note.z = topZ(canvas.id);
        await notes.put(note);
        broadcast({ type: "note.upsert", note: publicNote(note) }, canvas.id);
        await record(canvas.id, "note.added", author, { noteId: note.id }, note.createdAt);
        agentAdded(canvas.id, author, { kind: "note", item: note });
        return { kind: "note", item: publicNote(note) };
      }
      case "checklist": {
        if (checklists.count(canvas.id) >= LIMITS.checklistsMax) throw new UserError(`A canvas can hold at most ${LIMITS.checklistsMax} checklists.`);
        const place = { x: cleanNoteCoordinate(item.x), y: cleanNoteCoordinate(item.y), w: item.w === undefined ? undefined : cleanChecklistWidth(item.w) };
        const title = item.title === undefined ? DEFAULT_CHECKLIST_TITLE : cleanChecklistTitle(item.title);
        const checklist = createChecklist(canvas.id, author, place, title, item.tasks === undefined ? [] : cleanNewTasks(item.tasks));
        checklist.z = topZ(canvas.id);
        await checklists.put(checklist);
        broadcast({ type: "checklist.upsert", checklist: publicChecklist(checklist) }, canvas.id);
        await record(canvas.id, "checklist.added", author, { checklistId: checklist.id, subject: checklistSubject(checklist) }, checklist.createdAt);
        agentAdded(canvas.id, author, { kind: "checklist", item: checklist });
        return { kind: "checklist", item: publicChecklist(checklist) };
      }
      case "diagram": {
        if (diagrams.count(canvas.id) >= LIMITS.diagramsMax) throw new UserError(`A canvas can hold at most ${LIMITS.diagramsMax} diagrams.`);
        const diagram = createDiagram(canvas.id, author, cleanDiagramFields({ source: item.mermaid, x: item.x, y: item.y, w: item.w, h: item.h }));
        diagram.z = topZ(canvas.id);
        await diagrams.put(diagram);
        broadcast({ type: "diagram.upsert", diagram: publicDiagram(diagram) }, canvas.id);
        await record(canvas.id, "diagram.added", author, { diagramId: diagram.id, subject: diagramSubject(diagram) }, diagram.createdAt);
        agentAdded(canvas.id, author, { kind: "diagram", item: diagram });
        return { kind: "diagram", item: publicDiagram(diagram) };
      }
      case "shape": {
        if (shapes.count(canvas.id) >= LIMITS.shapesMax) throw new UserError(`A canvas can hold at most ${LIMITS.shapesMax} shapes.`);
        const type = cleanShapeType(item.style?.shapeType ?? "rect");
        const fallback = type === "text" ? { w: 240, h: 48 } : type === "line" ? { w: 200, h: 0 } : type === "frame" ? FRAME_DEFAULT_SIZE : { w: 200, h: 120 };
        const fields = cleanShapeFields(
          { ...item.style, shapeType: type, x: item.x, y: item.y, w: item.w ?? fallback.w, h: item.h ?? fallback.h, text: item.text, layout: item.layout },
          type,
        );
        const shape = createShape(canvas.id, author, type, fields);
        shape.z = topZ(canvas.id);
        await shapes.put(shape);
        broadcast({ type: "shape.upsert", shape: publicShape(shape) }, canvas.id);
        await record(canvas.id, "shape.added", author, { shapeId: shape.id, subject: excerpt(shapeSubject(shape)) }, shape.createdAt);
        agentAdded(canvas.id, author, { kind: "shape", item: shape });
        return { kind: "shape", item: publicShape(shape) };
      }
      case "model": {
        if (models.count(canvas.id) >= LIMITS.modelsMax) throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
        refuseLook(await cleanMcpModel(item.model), item.look);
        const model = createModel(
          canvas.id,
          author,
          cleanModelFields({
            assetId: item.model,
            x: item.x,
            y: item.y,
            ...pairedSize({ w: MODEL_DEFAULT_SIZE, h: MODEL_DEFAULT_SIZE }, item.w, item.h, true),
            ...wholeLook(item.look, { shape: DEFAULT_SHAPE, orientation: DEFAULT_ORIENTATION }),
          }),
        );
        model.z = topZ(canvas.id);
        await models.put(model);
        broadcast({ type: "model.upsert", model: publicModel(model) }, canvas.id);
        await record(canvas.id, "model.added", author, { modelId: model.id, subject: modelSubject(model) }, model.createdAt);
        agentAdded(canvas.id, author, { kind: "model", item: model });
        return { kind: "model", item: publicModel(model) };
      }
    }
  },
  async createModel(author, canvasId, wanted) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const room = () => {
      if (models.count(canvas.id) >= LIMITS.modelsMax) throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
    };
    room();
    const prompt = wanted.prompt.replace(/\s+/g, " ").trim();
    if (!prompt) throw new UserError("Say what the 3D model should be.");
    // Everything that could refuse it comes before asking the service: from then on it costs the person credits.
    const fields = cleanModelFields({ x: wanted.x, y: wanted.y, w: wanted.size ?? MODEL_DEFAULT_SIZE, h: wanted.size ?? MODEL_DEFAULT_SIZE });
    const account = accounts.byName(author);
    const key = account && apiKeys?.get(account.id, "tripo");
    if (!key) {
      throw new UserError(
        "Making new 3D models needs a Tripo API key, and this person hasn't added one. Tell them to add it under API keys on the dashboard; " +
          "until then, only models from the library (list_models) can be added.",
      );
    }
    const refusal = modelJobs.refusal(account.id);
    if (refusal) throw new UserError(refusal);
    const place = modelJobs.reserve(account.id);
    try {
      const taskId = await startModel(key, prompt);
      apiKeys?.checked(account.id, "tripo");
      if (!canvases.get(canvas.id)) throw new UserError("That canvas doesn't exist.");
      room();
      const model = createModel(canvas.id, author, { ...fields, assetId: PENDING_ASSET, name: cleanModelName(wanted.name) });
      model.generation = { prompt, status: "working", progress: 0, error: null };
      model.job = { taskId, accountId: account.id, startedAt: model.createdAt };
      model.z = topZ(canvas.id);
      await models.put(model);
      broadcast({ type: "model.upsert", model: publicModel(model) }, canvas.id);
      await record(canvas.id, "model.added", author, { modelId: model.id, subject: modelSubject(model) }, model.createdAt);
      agentAdded(canvas.id, author, { kind: "model", item: model });
      const shown = publicModel(model);
      void modelJobs.follow(canvas.id, model.id);
      return { kind: "model", item: shown };
    } catch (err) {
      throw err instanceof MakerError ? new UserError(err.message) : err;
    } finally {
      place.release();
    }
  },
  async updateItem(author, canvasId, itemId, changes, into) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const newModel = changes.model === undefined ? undefined : await cleanMcpModel(changes.model); // first: it waits, and the item may change meanwhile
    const found = liveItem(canvas.id, itemId);
    refuseLocked(canvas, [itemId]);
    if (into) layoutFrame(canvas.id, into, itemId);
    if (found.kind === "model") refuseLook(newModel ?? found.item.assetId, changes.look);
    // A frame that's moved, not resized, takes what's in it along.
    const { x, y, w, h } = changes;
    const inside = x === undefined || y === undefined || w !== undefined || h !== undefined ? [] : withContents(canvas.id, [{ itemId, x, y }]).slice(1);
    claimToChange(canvas.id, author, [itemId, ...inside.map((m) => m.itemId)]);
    const steps: BatchStep[] = [];
    const change = async (f: McpItem, to: ItemChanges) => {
      const before = snapshot(f);
      if (await applyItemChanges(author, canvas.id, f, to)) steps.push({ before, after: snapshot(f) });
    };
    try {
      await change(found, changes);
      for (const { itemId: id, x, y } of inside) await change(liveItem(canvas.id, id), { x, y });
    } finally {
      if (steps.length > 0) keepChange(canvas.id, author, steps);
    }
    if (steps.length > 0) agentShowed(canvas.id, author, "editing", found);
    return mcpPublic(found);
  },
  async moveItems(author, canvasId, moves) {
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    if (new Set(moves.map((m) => m.itemId)).size !== moves.length) throw new UserError("Each item can be moved once per call.");
    const asked = moves.map((m) => liveItem(canvas.id, m.itemId));
    refuseLocked(
      canvas,
      moves.map((m) => m.itemId),
    );
    moves = withContents(canvas.id, moves);
    const found = moves.map((m) => liveItem(canvas.id, m.itemId));
    // Every move checked first, so a mistake doesn't leave half of them done.
    moves.forEach((m, i) => refuseFields(found[i]!, { w: m.w, h: m.h }));
    claimToChange(
      canvas.id,
      author,
      moves.map((m) => m.itemId),
    );
    asked.forEach(() => limitWrite(author, "notes"));
    const steps: BatchStep[] = [];
    try {
      for (const [i, m] of moves.entries()) {
        const f = found[i]!;
        const before = snapshot(f);
        if (await applyItemChanges(author, canvas.id, f, { x: m.x, y: m.y, w: m.w, h: m.h })) steps.push({ before, after: snapshot(f) });
      }
    } finally {
      if (steps.length > 0) keepChange(canvas.id, author, steps);
    }
    const boxes = found.map(boxOf);
    if (steps.length > 0)
      agentActed(
        canvas.id,
        author,
        middleOf(boxes[0]!),
        agentStatus(
          "moving",
          found.map((f) => f.kind),
        ),
        boxes,
      );
    return asked.map(mcpPublic);
  },
  async arrangeItems(author, canvasId, itemIds, to) {
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const ids = [...new Set(itemIds)];
    const found = ids.map((id) => liveItem(canvas.id, id));
    claimToChange(canvas.id, author, ids);
    ids.forEach(() => limitWrite(author, "notes"));
    // In the order given: the first ends up lowest of them, the last on top.
    const base = to === "front" ? topZ(canvas.id) : bottomZ(canvas.id) - ids.length;
    const steps: BatchStep[] = [];
    try {
      for (const [i, f] of found.entries()) {
        const before = snapshot(f);
        if (await applyItemChanges(author, canvas.id, f, { z: base + i })) steps.push({ before, after: snapshot(f) });
      }
    } finally {
      if (steps.length > 0) keepChange(canvas.id, author, steps);
    }
    const boxes = found.map(boxOf);
    if (steps.length > 0)
      agentActed(
        canvas.id,
        author,
        middleOf(boxes[0]!),
        agentStatus(
          "arranging",
          found.map((f) => f.kind),
        ),
        boxes,
      );
    return found.map(mcpPublic);
  },
  async undoLast(author, canvasId) {
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const acting = actingAs.getStore();
    const result = await undoBatch(author, canvas.id, { id: acting?.name ?? acting?.key });
    if (result.boxes.length > 0)
      agentActed(canvas.id, author, middleOf(result.boxes[0]!), `undoing ${result.undone === 1 ? "a change" : `${result.undone} changes`}`, result.boxes);
    return { undone: result.undone, skipped: result.skipped };
  },
  async deleteItems(author, canvasId, itemIds) {
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const ids = [...new Set(itemIds)];
    const found = ids.map((id) => mcpItem(canvas.id, id));
    const missing = ids.filter((_, i) => {
      const f = found[i];
      return !f || f.item.deletedAt !== null;
    });
    if (missing.length > 0) throw new UserError(`Nothing was deleted: these aren't items on this canvas: ${missing.join(", ")}.`);
    refuseLocked(canvas, ids);
    claimToChange(canvas.id, author, ids);
    ids.forEach(() => limitWrite(author, "notes"));
    const boxes = (found as McpItem[]).map(boxOf); // where they were, for the outline
    const befores = (found as McpItem[]).map(snapshot);
    const deleted: { id: string; kind: McpItem["kind"] }[] = [];
    for (const f of found as McpItem[]) {
      await softDelete(author, canvas.id, f);
      deleted.push({ id: f.item.id, kind: f.kind });
    }
    keepChange(
      canvas.id,
      author,
      (found as McpItem[]).map((f, i) => ({ before: befores[i]!, after: snapshot(f) })),
    );
    agentActed(
      canvas.id,
      author,
      middleOf(boxes[0]!),
      agentStatus(
        "deleting",
        deleted.map((d) => d.kind),
      ),
      boxes,
    );
    return deleted;
  },
  async restoreItems(author, canvasId, itemIds) {
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const ids = [...new Set(itemIds)];
    const found = ids.map((id) => mcpItem(canvas.id, id));
    const lost = ids.filter((_, i) => {
      const f = found[i];
      return !f || (f.item.deletedAt !== null && !restorable(f.item));
    });
    if (lost.length > 0) throw new UserError(`Nothing was restored: these weren't deleted recently from this canvas: ${lost.join(", ")}.`);
    const back = (found as McpItem[]).filter((f) => f.item.deletedAt !== null);
    for (const [kind, room] of Object.entries(ROOM) as [McpItem["kind"], (typeof ROOM)[McpItem["kind"]]][]) {
      const adding = back.filter((f) => f.kind === kind).length;
      if (adding > 0 && room.count(canvas.id) + adding > room.max) throw new UserError(`A canvas can hold at most ${room.max} ${room.name}.`);
    }
    claimToChange(
      canvas.id,
      author,
      back.map((f) => f.item.id),
    );
    back.forEach(() => limitWrite(author, "notes"));
    const befores = back.map(snapshot);
    for (const f of back) await bringBack(author, canvas.id, f);
    if (back.length > 0)
      keepChange(
        canvas.id,
        author,
        back.map((f, i) => ({ before: befores[i]!, after: snapshot(f) })),
      );
    if (back.length > 0) {
      const boxes = back.map(boxOf);
      agentActed(
        canvas.id,
        author,
        middleOf(boxes[0]!),
        agentStatus(
          "restoring",
          back.map((f) => f.kind),
        ),
        boxes,
      );
    }
    return (found as McpItem[]).map(mcpPublic);
  },
};

/** An item as it is once the layouts have made room. */
const asLaid = (changed: ChangedItem): ChangedItem => {
  const found = mcpItem(changed.item.canvasId, changed.item.id);
  return found ? mcpPublic(found) : changed;
};
const joining = (into: Into | undefined, itemId: string, canvasId: string): ReadonlyMap<string, Join> | undefined =>
  into && new Map([[itemId, { frame: layoutFrame(canvasId, into, into.frame ? undefined : itemId).id, index: into.index }]]);
const NO_JOINS: ReadonlyMap<string, Join> = new Map();

/** The writes that change items, each followed by the canvas's layouts (withLayouts()): a new one that does belongs here too. */
const MCP_WRITES: McpWrites = {
  ...WRITES,
  addNote: (author, canvasId, ...rest) => withLayouts(author, canvasId, () => WRITES.addNote(author, canvasId, ...rest)),
  addItem: async (author, canvasId, item, into) =>
    asLaid(
      await withLayouts(
        author,
        canvasId,
        () => WRITES.addItem(author, canvasId, item, into),
        (added) => joining(into, added.item.id, canvasId) ?? NO_JOINS,
      ),
    ),
  createModel: async (author, canvasId, wanted) => asLaid(await withLayouts(author, canvasId, () => WRITES.createModel(author, canvasId, wanted))),
  updateItem: async (author, canvasId, itemId, changes, into) =>
    asLaid(
      await withLayouts(
        author,
        canvasId,
        () => WRITES.updateItem(author, canvasId, itemId, changes, into),
        () => joining(into, itemId, canvasId) ?? NO_JOINS,
      ),
    ),
  deleteItems: (author, canvasId, ids) => withLayouts(author, canvasId, () => WRITES.deleteItems(author, canvasId, ids)),
  restoreItems: async (author, canvasId, ids) => (await withLayouts(author, canvasId, () => WRITES.restoreItems(author, canvasId, ids))).map(asLaid),
  moveItems: async (author, canvasId, moves) => (await withLayouts(author, canvasId, () => WRITES.moveItems(author, canvasId, moves))).map(asLaid),
};

/** An item of any kind as stored (deleted ones too), with its kind: what the MCP item tools change. */
type McpItem =
  | { kind: "note"; item: StoredNote }
  | { kind: "checklist"; item: StoredChecklist }
  | { kind: "diagram"; item: StoredDiagram }
  | { kind: "shape"; item: StoredShape }
  | { kind: "image"; item: StoredImage }
  | { kind: "video"; item: StoredVideo }
  | { kind: "widget"; item: StoredWidget }
  | { kind: "model"; item: StoredModel }
  | { kind: "stroke"; item: StoredStroke };

/** The item of any kind with this id on the canvas, deleted or not; undefined if there's none. */
function mcpItem(canvasId: string, itemId: string): McpItem | undefined {
  const note = notes.find(canvasId, itemId);
  if (note) return { kind: "note", item: note };
  const checklist = checklists.find(canvasId, itemId);
  if (checklist) return { kind: "checklist", item: checklist };
  const diagram = diagrams.find(canvasId, itemId);
  if (diagram) return { kind: "diagram", item: diagram };
  const shape = shapes.find(canvasId, itemId);
  if (shape) return { kind: "shape", item: shape };
  const image = images.find(canvasId, itemId);
  if (image) return { kind: "image", item: image };
  const video = videos.find(canvasId, itemId);
  if (video) return { kind: "video", item: video };
  const widget = widgets.find(canvasId, itemId);
  if (widget) return { kind: "widget", item: widget };
  const model = models.find(canvasId, itemId);
  if (model) return { kind: "model", item: model };
  const stroke = strokes.find(canvasId, itemId);
  if (stroke) return { kind: "stroke", item: stroke };
  return undefined;
}

/** A canvas's live items as boxes, to tell what's in its frames (shared/frames.ts). */
function framedItems(canvasId: string): LaidItem[] {
  return canvasBoxes(MCP_DATA, canvasId, "blank").map((b) => ({ ...b, frame: b.frame === true }));
}

/**
 * An assistant's moves with what the moved frames hold, unless it moves those itself: placed as they
 * lay in the frame. A frame that's also resized is given a new box, so what's in it stays.
 */
function withContents(canvasId: string, moves: readonly ItemMove[]): ItemMove[] {
  const items = framedItems(canvasId);
  const own = new Set(moves.map((m) => m.itemId));
  const shifts = new Map(
    moves.flatMap((m) => {
      const { x, y } = liveItem(canvasId, m.itemId).item;
      const stays = m.w !== undefined || m.h !== undefined;
      return [[m.itemId, stays ? { dx: 0, dy: 0 } : { dx: m.x - x, dy: m.y - y }] as const];
    }),
  );
  const contents = [...carried(items, shifts)].filter(([id, by]) => !own.has(id) && (by.dx !== 0 || by.dy !== 0));
  return [
    ...moves,
    ...contents.map(([itemId, { dx, dy }]) => {
      const { x, y } = liveItem(canvasId, itemId).item;
      return { itemId, x: x + dx, y: y + dy };
    }),
  ];
}

/** How many items of each kind a canvas has, and may have: for bringing items back. */
const ROOM: Record<McpItem["kind"], { count(canvasId: string): number; max: number; name: string }> = {
  note: { count: (c) => notes.count(c), max: LIMITS.notesMax, name: "notes" },
  checklist: { count: (c) => checklists.count(c), max: LIMITS.checklistsMax, name: "checklists" },
  diagram: { count: (c) => diagrams.count(c), max: LIMITS.diagramsMax, name: "diagrams" },
  shape: { count: (c) => shapes.count(c), max: LIMITS.shapesMax, name: "shapes" },
  image: { count: (c) => images.count(c), max: LIMITS.imagesMax, name: "pictures" },
  video: { count: (c) => videos.count(c), max: LIMITS.videosMax, name: "videos" },
  widget: { count: (c) => widgets.count(c), max: LIMITS.widgetsMax, name: "widgets" },
  model: { count: (c) => models.count(c), max: LIMITS.modelsMax, name: "3D models" },
  stroke: { count: (c) => strokes.count(c), max: LIMITS.strokesMax, name: "highlighter strokes" },
};

/** An item as the MCP tools answer with it: as clients see it. */
function mcpPublic(f: McpItem): ChangedItem {
  switch (f.kind) {
    case "note":
      return { kind: "note", item: publicNote(f.item) };
    case "checklist":
      return { kind: "checklist", item: publicChecklist(f.item) };
    case "diagram":
      return { kind: "diagram", item: publicDiagram(f.item) };
    case "shape":
      return { kind: "shape", item: publicShape(f.item) };
    case "image":
      return { kind: "image", item: publicImage(f.item) };
    case "video":
      return { kind: "video", item: publicVideo(f.item) };
    case "widget":
      return { kind: "widget", item: publicWidget(f.item) };
    case "model":
      return { kind: "model", item: publicModel(f.item) };
    case "stroke":
      return { kind: "stroke", item: publicStroke(f.item) };
  }
}

/** A new checklist task's id, for one an assistant adds without one (as checklists.ts gives a pasted copy's). */
const newTaskId = () => randomUUID().slice(0, 8) + randomUUID().slice(0, 4);

/** A copy of an item as it is now, for undoing an assistant's change (lastBatches). */
const snapshot = (f: McpItem): McpItem => structuredClone(f);

/** The live item with this id on the canvas, or a UserError the assistant can read. */
function liveItem(canvasId: string, itemId: string): McpItem {
  const found = mcpItem(canvasId, itemId);
  if (!found || found.item.deletedAt !== null) throw new UserError(`There's no item with the id ${itemId} on this canvas. Use get_canvas to see them.`);
  return found;
}

/** Refuses fields an item's kind doesn't have, so a mistake isn't silently ignored. */
function refuseFields(
  found: McpItem,
  fields: Partial<Record<"w" | "h" | "text" | "color" | "title" | "tasks" | "mermaid" | "style" | "layout" | "model" | "look", unknown>>,
): void {
  const sized = ["w", "h"];
  const allowed = (<Record<McpItem["kind"], string[]>>{
    note: ["text", "color"],
    checklist: ["w", "title", "tasks"],
    diagram: ["w", "h", "mermaid"],
    shape: ["w", "h", "text", "style", "layout"],
    image: sized,
    video: sized,
    widget: sized,
    model: ["w", "h", "model", "look"],
    stroke: [],
  })[found.kind];
  const given = Object.entries(fields)
    .filter(([name, value]) => value !== undefined && !allowed.includes(name))
    .map(([name]) => name);
  if (given.length === 0) return;
  const only =
    found.kind === "stroke"
      ? ": the tools only move it and change its layer"
      : allowed.length === 2 && allowed[0] === "w" && allowed[1] === "h"
        ? ": the tools only move, resize and layer it"
        : "";
  throw new UserError(`${KIND_NAMES[found.kind]} has no ${given.join(" or ")}${only}.`);
}

/** Fields applyItemChanges() takes besides the tools' own: the layer order, and a model's part and piece, which only undo brings back. */
interface RestoredFields {
  z?: number;
  part?: string | null;
  piece?: number | null;
}

/** A library model's id from an assistant, or an error that says where to find them. */
async function cleanMcpModel(id: string): Promise<string> {
  if (id === PENDING_ASSET || !modelAsset(id)) throw new UserError(`There's no "${id}" in the 3D model library. Use list_models to see the ids.`);
  await requireModelFile(id);
  return id;
}

/** A model made to order or uploaded can be used (added, pasted, or put in another's place) only while the server has its file. */
async function requireModelFile(assetId: string | undefined): Promise<void> {
  const file = assetId === undefined ? null : keptFile(assetId);
  if (file && !(await uploads.has(file))) throw new UserError("That 3D model's file is gone. Upload it, or ask for it to be made, again.");
}

/**
 * Follows the 3D models being made to order for people's assistants (createModel in MCP_WRITES) until
 * they're ready, those from before a restart included.
 */
const modelJobs = new ModelJobs({
  key: (accountId) => apiKeys?.get(accountId, "tripo") ?? null,
  find: (canvasId, modelId) => models.find(canvasId, modelId),
  show: (model) => {
    if (model.deletedAt === null) broadcast({ type: "model.upsert", model: publicModel(model) }, model.canvasId);
  },
  save: (model) => models.put(model),
  keep: (data) => uploads.save(data, "glb"),
  made: (model) => record(model.canvasId, "model.generated", model.createdBy, { modelId: model.id, subject: modelSubject(model) }),
});
modelJobs.resume(models.unfinished());

/** An item as an assistant's change left it, for undoing that: a 3D model that was still being made then and has come along since isn't changed by anyone. */
function asMade(after: McpItem, current: McpItem): McpItem["item"] {
  if (after.kind !== "model" || current.kind !== "model" || after.item.assetId !== PENDING_ASSET) return after.item;
  const { assetId, generation, job } = current.item;
  return assetId === PENDING_ASSET || isGenerated(assetId) ? { ...after.item, assetId, generation, job } : after.item;
}

/** What the tools call each kind in a refusal. */
const KIND_NAMES: Record<McpItem["kind"], string> = {
  note: "A note",
  checklist: "A checklist",
  diagram: "A diagram",
  shape: "A shape",
  image: "A picture",
  video: "A video",
  widget: "A widget",
  model: "A 3D model",
  stroke: "A highlighter stroke",
};

/**
 * Changes some of a live note's, checklist's or diagram's fields, as `author`, with the same rules,
 * saving, broadcast, pinned-comment moves and history as its WebSocket update (and checklist.tick
 * for a task's `done`). True if anything changed. For update_item, move_items, arrange_items and undo.
 */
async function applyItemChanges(author: string, canvasId: string, found: McpItem, changes: ItemChanges & RestoredFields): Promise<boolean> {
  const { x, y, w, h, text, color, title, tasks, mermaid, style, layout, model: assetId, look, part, piece, z } = changes;
  refuseFields(found, { w, h, text, color, title, tasks, mermaid, style, layout, model: assetId, look });
  /** Comments pinned to the item go with it, as when it's dragged. */
  const moveThreads = async (id: string, from: Point, to: Point) => {
    const moved = moveNoteThreads(store.list(canvasId), id, to.x - from.x, to.y - from.y);
    await Promise.all(moved.map((t) => store.save(t)));
    if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, canvasId);
  };
  switch (found.kind) {
    case "note": {
      const note = found.item;
      const from = { x: note.x, y: note.y };
      const done = updateNote(note, cleanNoteFields({ text, color, x, y, z }), author);
      if (done.length === 0) return false;
      await notes.put(note);
      broadcast({ type: "note.upsert", note: publicNote(note) }, canvasId);
      if (done.includes("position")) await moveThreads(note.id, from, note);
      for (const c of done) await recordNoteChange(note, c, author);
      return true;
    }
    case "checklist": {
      const checklist = found.item;
      const from = { x: checklist.x, y: checklist.y };
      // A task without an id is new; ticking an existing one is checklist.tick's job, done below.
      const listed = tasks?.map((t) => ({ id: t.id ?? newTaskId(), text: t.text, done: t.done }));
      const done = updateChecklist(checklist, cleanChecklistFields({ title, tasks: listed, x, y, w, z }), author);
      const ticked: NonNullable<ReturnType<typeof tickTask>>[] = [];
      for (const t of listed ?? []) {
        if (t.done === undefined) continue;
        const task = tickTask(checklist, t.id, t.done, author);
        if (task) ticked.push(task);
      }
      if (done.length === 0 && ticked.length === 0) return false;
      await checklists.put(checklist);
      broadcast({ type: "checklist.upsert", checklist: publicChecklist(checklist) }, canvasId);
      if (done.includes("position")) await moveThreads(checklist.id, from, checklist);
      for (const c of done) await recordChecklistChange(checklist, c, author);
      for (const task of ticked) {
        await record(
          canvasId,
          task.done ? "checklist.ticked" : "checklist.unticked",
          author,
          { checklistId: checklist.id, subject: checklistSubject(checklist), to: excerpt(task.text) },
          checklist.updatedAt,
        );
      }
      return true;
    }
    case "diagram": {
      const diagram = found.item;
      const from = { x: diagram.x, y: diagram.y };
      const done = updateDiagram(diagram, cleanDiagramFields({ source: mermaid, x, y, w, h, z }), author);
      if (done.length === 0) return false;
      await diagrams.put(diagram);
      broadcast({ type: "diagram.upsert", diagram: publicDiagram(diagram) }, canvasId);
      if (done.includes("position")) await moveThreads(diagram.id, from, diagram);
      for (const c of done) await recordDiagramChange(diagram, c, author);
      return true;
    }
    case "shape": {
      const shape = found.item;
      const from = { x: shape.x, y: shape.y };
      // Replaced by another type, it takes what it needs to be seen (a line's box, a fill), under what's given.
      const type = style?.shapeType ?? shape.type;
      const given = Object.fromEntries(
        Object.entries({ ...style, x, y, w, h, text, z, layout: layout && { ...shape.layout, ...layout } }).filter(([, value]) => value !== undefined),
      );
      const done = updateShape(shape, cleanShapeFields({ ...retypedFields(shape, cleanShapeType(type)), ...given }, type), author);
      if (done.length === 0) return false;
      await shapes.put(shape);
      broadcast({ type: "shape.upsert", shape: publicShape(shape) }, canvasId);
      if (shape.x !== from.x || shape.y !== from.y) await moveThreads(shape.id, from, shape);
      for (const c of done) await recordShapeChange(shape, c, author);
      return true;
    }
    // Pictures, videos, widgets and strokes only move, resize and change layer, with the same rules as their WebSocket updates.
    case "image": {
      const image = found.item;
      const from = { x: image.x, y: image.y };
      const done = updateImage(image, cleanImageFields({ x, y, z, ...pairedSize(image, w, h, true) }), author);
      if (done.length === 0) return false;
      await images.put(image);
      broadcast({ type: "image.upsert", image: publicImage(image) }, canvasId);
      if (done.includes("position")) await moveThreads(image.id, from, image);
      for (const c of done) await recordImageChange(image, c, author);
      return true;
    }
    case "video": {
      const video = found.item;
      const from = { x: video.x, y: video.y };
      const done = updateVideo(video, cleanVideoFields({ x, y, z, ...pairedSize(video, w, h, false) }), author);
      if (done.length === 0) return false;
      await videos.put(video);
      broadcast({ type: "video.upsert", video: publicVideo(video) }, canvasId);
      if (done.includes("position")) await moveThreads(video.id, from, video);
      for (const c of done) await recordVideoChange(video, c, author);
      return true;
    }
    case "widget": {
      const widget = found.item;
      const from = { x: widget.x, y: widget.y };
      const done = updateWidget(widget, cleanWidgetFields({ x, y, z, ...pairedSize(widget, w, h, false) }), author);
      if (done.length === 0) return false;
      await widgets.put(widget);
      broadcast({ type: "widget.upsert", widget: publicWidget(widget) }, canvasId);
      if (done.includes("position")) await moveThreads(widget.id, from, widget);
      for (const c of done) await recordWidgetChange(widget, c, author);
      return true;
    }
    case "model": {
      const model = found.item;
      const from = { x: model.x, y: model.y };
      const done = updateModel(
        model,
        cleanModelFields({ assetId, part, piece, x, y, z, ...pairedSize(model, w, h, false), ...wholeLook(look, model) }),
        author,
      );
      if (done.length === 0) return false;
      await models.put(model);
      broadcast({ type: "model.upsert", model: publicModel(model) }, canvasId);
      if (done.includes("position")) await moveThreads(model.id, from, model);
      for (const c of done) await recordModelChange(model, c, author);
      return true;
    }
    case "stroke": {
      // As stroke.update: a stroke carries no pinned comments.
      const stroke = found.item;
      const done = updateStroke(stroke, cleanStrokeFields({ x, y, z }), author);
      if (done.length === 0) return false;
      await strokes.put(stroke);
      broadcast({ type: "stroke.upsert", stroke: publicStroke(stroke) }, canvasId);
      for (const c of done) await recordStrokeChange(stroke, c, author);
      return true;
    }
  }
}

/** Deletes a live item as its WebSocket delete does: kept for a while, so it can be brought back. */
async function softDelete(author: string, canvasId: string, f: McpItem): Promise<void> {
  const feedsBefore = f.kind === "widget" ? feedsOn(canvasId) : null;
  const at = new Date().toISOString();
  f.item.deletedAt = at;
  f.item.deletedBy = author;
  switch (f.kind) {
    case "note":
      await notes.put(f.item);
      broadcast({ type: "note.remove", noteId: f.item.id, by: author }, canvasId);
      await record(canvasId, "note.deleted", author, { noteId: f.item.id, subject: noteSubject(f.item) }, at);
      break;
    case "checklist":
      await checklists.put(f.item);
      broadcast({ type: "checklist.remove", checklistId: f.item.id, by: author }, canvasId);
      await record(canvasId, "checklist.deleted", author, { checklistId: f.item.id, subject: checklistSubject(f.item) }, at);
      break;
    case "diagram":
      await diagrams.put(f.item);
      broadcast({ type: "diagram.remove", diagramId: f.item.id, by: author }, canvasId);
      await record(canvasId, "diagram.deleted", author, { diagramId: f.item.id, subject: diagramSubject(f.item) }, at);
      break;
    case "shape":
      await shapes.put(f.item);
      broadcast({ type: "shape.remove", shapeId: f.item.id, by: author }, canvasId);
      await record(canvasId, "shape.deleted", author, { shapeId: f.item.id, subject: excerpt(shapeSubject(f.item)) }, at);
      break;
    case "image":
      await images.put(f.item);
      broadcast({ type: "image.remove", imageId: f.item.id, by: author }, canvasId);
      await record(canvasId, "image.deleted", author, { imageId: f.item.id, subject: f.item.name }, at);
      break;
    case "video":
      await videos.put(f.item);
      broadcast({ type: "video.remove", videoId: f.item.id, by: author }, canvasId);
      await record(canvasId, "video.deleted", author, { videoId: f.item.id, subject: videoSubject(f.item) }, at);
      break;
    case "widget": {
      await widgets.put(f.item);
      broadcast({ type: "widget.remove", widgetId: f.item.id, by: author }, canvasId);
      widgetsChanged(canvasId, feedsBefore!); // its feed stops if nothing else on the canvas shows it, as widget.delete
      await record(canvasId, "widget.deleted", author, { widgetId: f.item.id, subject: excerpt(widgetSubject(f.item)) }, at);
      break;
    }
    case "model":
      await models.put(f.item);
      broadcast({ type: "model.remove", modelId: f.item.id, by: author }, canvasId);
      await record(canvasId, "model.deleted", author, { modelId: f.item.id, subject: modelSubject(f.item) }, at);
      break;
    case "stroke":
      await strokes.put(f.item);
      broadcast({ type: "stroke.remove", strokeId: f.item.id, by: author }, canvasId);
      await record(canvasId, "stroke.deleted", author, { strokeId: f.item.id }, at);
      break;
  }
}

/** Brings a deleted item back as its WebSocket restore does (the caller checks it may and that the canvas has room). */
async function bringBack(author: string, canvasId: string, f: McpItem): Promise<void> {
  const feedsBefore = f.kind === "widget" ? feedsOn(canvasId) : null;
  f.item.deletedAt = null;
  f.item.deletedBy = null;
  switch (f.kind) {
    case "note":
      await notes.put(f.item);
      broadcast({ type: "note.upsert", note: publicNote(f.item) }, canvasId);
      await record(canvasId, "note.restored", author, { noteId: f.item.id, subject: noteSubject(f.item) });
      break;
    case "checklist":
      await checklists.put(f.item);
      broadcast({ type: "checklist.upsert", checklist: publicChecklist(f.item) }, canvasId);
      await record(canvasId, "checklist.restored", author, { checklistId: f.item.id, subject: checklistSubject(f.item) });
      break;
    case "diagram":
      await diagrams.put(f.item);
      broadcast({ type: "diagram.upsert", diagram: publicDiagram(f.item) }, canvasId);
      await record(canvasId, "diagram.restored", author, { diagramId: f.item.id, subject: diagramSubject(f.item) });
      break;
    case "shape":
      await shapes.put(f.item);
      broadcast({ type: "shape.upsert", shape: publicShape(f.item) }, canvasId);
      await record(canvasId, "shape.restored", author, { shapeId: f.item.id, subject: excerpt(shapeSubject(f.item)) });
      break;
    case "image":
      await images.put(f.item);
      broadcast({ type: "image.upsert", image: publicImage(f.item) }, canvasId);
      await record(canvasId, "image.restored", author, { imageId: f.item.id, subject: f.item.name });
      break;
    case "video":
      await videos.put(f.item);
      broadcast({ type: "video.upsert", video: publicVideo(f.item) }, canvasId);
      await record(canvasId, "video.restored", author, { videoId: f.item.id, subject: videoSubject(f.item) });
      break;
    case "widget": {
      await widgets.put(f.item);
      broadcast({ type: "widget.upsert", widget: publicWidget(f.item) }, canvasId);
      widgetsChanged(canvasId, feedsBefore!); // its feed starts again, as widget.restore
      await record(canvasId, "widget.restored", author, { widgetId: f.item.id, subject: excerpt(widgetSubject(f.item)) });
      break;
    }
    case "model":
      await models.put(f.item);
      broadcast({ type: "model.upsert", model: publicModel(f.item) }, canvasId);
      await record(canvasId, "model.restored", author, { modelId: f.item.id, subject: modelSubject(f.item) });
      break;
    case "stroke":
      await strokes.put(f.item);
      broadcast({ type: "stroke.upsert", stroke: publicStroke(f.item) }, canvasId);
      await record(canvasId, "stroke.restored", author, { strokeId: f.item.id });
      break;
  }
}

/** One item in an assistant's last change: as it was before, and as the change left it. */
type BatchStep = { before: McpItem | null; after: McpItem };

/** Each assistant's last change on each canvas, to undo it (agents.ts, LastBatches). */
const lastBatches = new LastBatches<BatchStep>();

/** Keeps a change as the last one by whichever of `owner`'s assistants is making it. */
function keepChange(canvasId: string, owner: string, steps: BatchStep[]): void {
  const acting = actingAs.getStore();
  const name = acting?.name ?? agentNameFor(owner);
  lastBatches.set(canvasId, owner, { id: acting?.name ?? acting?.key ?? name, name }, steps);
  acting?.changes?.push(steps);
  const run = layoutRun.getStore();
  if (run) run.steps = steps;
}

// ---------- Auto-layout (shared/autoLayout.ts) ----------

/** A change being made in withLayouts(), and what it kept for undo, if an assistant made it. */
const layoutRun = new AsyncLocalStorage<{ steps: BatchStep[] | null; laying: boolean; shown: (() => void)[] }>();

/** A canvas's items for its layouts, or null when no frame on it has one: then there's nothing to do. */
const laidItems = (canvasId: string): LaidItem[] | null => (shapes.live(canvasId).some((s) => s.layout) ? framedItems(canvasId) : null);

/**
 * Makes a change (`run`), then has the canvas's layouts arrange their frames again, as `author`: every change to
 * items goes through here once, from the app (the message handler) and from assistants (LAYING_WRITES). `joins`: items
 * the change puts in a frame by name. What moves with it is part of the same change for an assistant's undo.
 */
async function withLayouts<T>(
  author: string,
  canvasId: string,
  run: () => Promise<T>,
  joins?: (result: T) => ReadonlyMap<string, Join>,
  undoing = false,
): Promise<T> {
  if (layoutRun.getStore()) return run(); // part of a change that ends with it already
  const before = laidItems(canvasId);
  const change: { steps: BatchStep[] | null; laying: boolean; shown: (() => void)[] } = { steps: null, laying: false, shown: [] };
  return layoutRun.run(change, async () => {
    let into: ReadonlyMap<string, Join> | undefined;
    try {
      const result = await run();
      into = joins?.(result);
      return result;
    } finally {
      change.laying = true;
      const moved = await relayout(author, canvasId, before, into);
      if (moved.length > 0 && actingAs.getStore() && !undoing) keepLaid(canvasId, author, change.steps, moved);
      for (const show of change.shown) show();
    }
  });
}

/** Moves and resizes what the layouts say, without a line in the history for each. */
async function relayout(author: string, canvasId: string, before: LaidItem[] | null, joins: ReadonlyMap<string, Join> | undefined): Promise<BatchStep[]> {
  const after = laidItems(canvasId);
  if (!after) return [];
  const moved: BatchStep[] = [];
  for (const [id, { dx, dy, size }] of layOut(before, after, joins)) {
    const found = mcpItem(canvasId, id);
    if (!found || found.item.deletedAt !== null) continue;
    const was = snapshot(found);
    const to = dx || dy ? { x: Math.round((found.item.x + dx) * 10) / 10, y: Math.round((found.item.y + dy) * 10) / 10 } : {};
    if (await applyItemChanges(author, canvasId, found, { ...to, ...size })) moved.push({ before: was, after: snapshot(found) });
  }
  return moved;
}

/** Makes what the layouts moved part of the assistant's change that made them, so undoing it puts all of it back. */
function keepLaid(canvasId: string, author: string, kept: BatchStep[] | null, moved: BatchStep[]): void {
  if (!kept) return keepChange(canvasId, author, moved);
  for (const step of moved) {
    const same = kept.find((k) => k.after.item.id === step.after.item.id);
    if (same) same.after = step.after;
    else kept.push(step);
  }
}

/** The laid out frame an assistant names to put an item in (`into`), or the one the item is in now. */
function layoutFrame(canvasId: string, into: Into, itemId?: string): StoredShape {
  const items = framedItems(canvasId);
  const id = into.frame ?? (itemId === undefined ? undefined : framesOf(items).get(itemId));
  const frame = id === undefined ? undefined : shapes.find(canvasId, id);
  if (!frame || frame.deletedAt !== null || frame.type !== "frame")
    throw new UserError(
      into.frame ? "There's no frame with that id on this canvas. Use get_canvas to see them." : "That item isn't in a frame: give frame too.",
    );
  if (!frame.layout)
    throw new UserError(
      "That frame has no layout, so its items have no order. Give it one with update_item's layout, or place the item with x and y (find_space finds room in a frame).",
    );
  if (itemId !== undefined && (itemId === frame.id || frameContents(items).get(itemId)?.includes(frame.id))) throw new UserError("A frame can't go in itself.");
  return frame;
}

/** What each assistant's reply in a thread changed, to undo the whole answer from the reply (agents.ts, AnswerChanges). */
const answerChanges = new AnswerChanges<BatchStep>((canvasId) => broadcast(undoableMessage(canvasId), canvasId));

const undoableMessage = (canvasId: string): ServerMessage => ({ type: "agent.undoable", commentIds: answerChanges.on(canvasId) });

/** A change was undone: it's not an assistant's last one, or part of an answer, any more. */
function forgetChange(steps: BatchStep[]): void {
  lastBatches.drop(steps);
  answerChanges.drop(steps);
  const acting = actingAs.getStore();
  if (acting?.changes) acting.changes.splice(0, Infinity, ...acting.changes.filter((c) => c !== steps));
}

/** An item an assistant just added: shown on the canvas, and its adding kept as its last change. */
function agentAdded(canvasId: string, owner: string, f: McpItem): void {
  keepChange(canvasId, owner, [{ before: null, after: snapshot(f) }]);
  claimToChange(canvasId, owner, [f.item.id]); // new, so nobody else has it
  agentShowed(canvasId, owner, "adding", f);
}

/** The fields to put an item back as it was, for applyItemChanges(). */
function fieldsOf(f: McpItem): ItemChanges & RestoredFields {
  switch (f.kind) {
    case "note":
      return { x: f.item.x, y: f.item.y, z: f.item.z, text: f.item.text, color: f.item.color };
    case "checklist":
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, title: f.item.title, tasks: f.item.tasks };
    case "diagram":
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, h: f.item.h, mermaid: f.item.source };
    case "shape": {
      const { x, y, z, w, h, text, type, rotation, fill, stroke, strokeWidth, radius, fontSize, fontWeight, align, textColor } = f.item;
      return {
        x,
        y,
        z,
        w,
        h,
        text,
        style: { shapeType: type, rotation, fill, stroke, strokeWidth, radius, fontSize, fontWeight, align, textColor },
        layout: f.item.layout,
      };
    }
    case "model": {
      const { x, y, z, w, h, assetId, part, piece, color, finish, materials, wireframe, explode, shape, orientation } = f.item;
      return { x, y, z, w, h, model: assetId, part, piece, look: { color, finish, materials, wireframe, explode, shape, orientation } };
    }
    case "stroke":
      return { x: f.item.x, y: f.item.y, z: f.item.z };
    default:
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, h: f.item.h };
  }
}

/**
 * Undoes `owner`'s assistant's last change on a canvas, as `by`, latest item first: an item it added
 * is deleted, one it deleted is brought back, and one it changed gets its old fields back. An item
 * someone has changed since is left alone (`skipped`). Answers the changed items' boxes, for the outline.
 */
async function undoBatch(owner: string, canvasId: string, which: { id?: string; name?: string }): Promise<Undone> {
  const steps = lastBatches.take(canvasId, owner, which);
  if (!steps) throw new UserError("There's nothing of this assistant's to undo here: its last change was undone already, or was over 30 minutes ago.");
  const result = await undoSteps(owner, canvasId, steps);
  if (result.undone > 0) forgetChange(steps); // otherwise its whole answer can still be undone later
  return result;
}

/**
 * Undoes everything one of `owner`'s assistants changed for its reply `commentId`, each item from how the answer left
 * it to how it was before. If it has all been changed again since, nothing is, and it can be tried again
 * later, once that has been undone.
 */
async function undoAnswer(owner: string, canvasId: string, commentId: string): Promise<Undone> {
  const changes = answerChanges.get(canvasId, owner, commentId);
  if (!changes) throw new UserError("There's nothing to undo for this reply: it was undone already, or was over 30 minutes ago.");
  if (undoing.has(commentId)) throw new UserError("It's being undone already.");
  undoing.add(commentId);
  try {
    const result = await undoSteps(owner, canvasId, netSteps<McpItem["item"], BatchStep>(changes.flat()));
    if (result.undone > 0 || result.skipped === 0) [...changes].forEach(forgetChange);
    return result;
  } finally {
    undoing.delete(commentId);
  }
}

/** Replies whose changes are being undone now, so two clicks don't undo them twice. */
const undoing = new Set<string>();

/** How many items were put back, how many were left wholly or partly as they are, and the first ones' boxes. */
interface Undone {
  undone: number;
  skipped: number;
  boxes: WorldBox[];
}

/** Undoes these steps, latest first. */
const undoSteps = (owner: string, canvasId: string, steps: readonly BatchStep[]): Promise<Undone> =>
  withLayouts(owner, canvasId, () => putBack(owner, canvasId, steps), undefined, true);

async function putBack(owner: string, canvasId: string, steps: readonly BatchStep[]): Promise<Undone> {
  const key = actingAs.getStore()?.key; // an assistant undoing its own; not set when a person does
  const undone = new Set<string>();
  const skipped = new Set<string>();
  const boxes: WorldBox[] = [];
  // Locked items stay as they are, except where a frame being put back takes them along.
  const canvas = requireCanvas(canvasId);
  const locked = new Set(canvas.lockedItems);
  // In a laid out frame, an item moving to make room isn't someone working on it.
  const laidOut = new Set((laidItems(canvasId) ?? []).flatMap((f) => (f.layout ? (frameContents(framedItems(canvasId)).get(f.id) ?? []) : [])));
  const along = carriedWhileLocked(
    canvas,
    steps.flatMap((s) => (s.before ? [{ id: s.after.item.id, x: s.before.item.x, y: s.before.item.y }] : [])),
  );
  for (const step of [...steps].reverse()) {
    const itemId = step.after.item.id;
    if (locked.has(itemId) && !along.has(itemId)) {
      skipped.add(itemId);
      continue;
    }
    const current = mcpItem(canvasId, itemId);
    const held = key && claims.heldByOther(canvasId, [itemId], key);
    const wasLive = step.before !== null && step.before.item.deletedAt === null;
    const leftLive = step.after.item.deletedAt === null;
    // Deleted or brought back since: whoever did that decides.
    if (!current || held || (current.item.deletedAt === null) !== leftLive) {
      skipped.add(itemId);
      continue;
    }
    if (key) limitWrite(owner, "notes"); // a person's undo is one action, however many items
    if (wasLive && leftLive) {
      // It was changed: what it changed goes back, except what's been changed again since.
      const { fields, kept } = undoFields(fieldsOf(step.before!), fieldsOf(step.after), fieldsOf(current));
      if (kept || !fields) skipped.add(itemId);
      if (!fields) continue;
      try {
        if (!(await applyItemChanges(owner, canvasId, current, fields))) continue;
      } catch (err) {
        if (!(err instanceof UserError)) throw err;
        if (!kept) skipped.add(itemId); // its old fields don't fit what others made of it since
        continue;
      }
    } else if (
      !unchangedSince(asMade(step.after, current), laidOut.has(itemId) ? { ...current.item, x: step.after.item.x, y: step.after.item.y } : current.item)
    ) {
      skipped.add(itemId); // it was added, brought back or deleted, and someone has worked on it since
      continue;
    } else if (leftLive) {
      await softDelete(owner, canvasId, current); // it was added or brought back
    } else {
      const full = ROOM[current.kind].count(canvasId) >= ROOM[current.kind].max;
      if (!wasLive || !restorable(current.item) || full) {
        skipped.add(itemId);
        continue;
      }
      await bringBack(owner, canvasId, current); // it was deleted, maybe after other changes in the same answer
      const { fields } = undoFields(fieldsOf(step.before!), fieldsOf(step.after), fieldsOf(current));
      if (fields) await applyItemChanges(owner, canvasId, current, fields);
    }
    undone.add(itemId);
    boxes.push(boxOf(current));
  }
  return { undone: undone.size, skipped: skipped.size, boxes };
}

/** A `z` below every item on the canvas, for sending items to the back. */
function bottomZ(canvasId: string): number {
  const all = [
    ...notes.live(canvasId),
    ...diagrams.live(canvasId),
    ...widgets.live(canvasId),
    ...models.live(canvasId),
    ...checklists.live(canvasId),
    ...strokes.live(canvasId),
    ...videos.live(canvasId),
    ...images.live(canvasId),
    ...assistants.live(canvasId),
    ...shapes.live(canvasId),
  ];
  return all.length === 0 ? 0 : Math.min(...all.map((i) => i.z)) - 1;
}

/** What the MCP endpoint's tools read (mcp.ts). */
const MCP_DATA: McpData = {
  canvases: summaries,
  threads: (canvasId) => store.list(canvasId),
  notes: (id) => notes.live(id),
  checklists: (id) => checklists.live(id),
  diagrams: (id) => diagrams.live(id),
  videos: (id) => videos.live(id),
  images: (id) => images.live(id),
  widgets: (id) => widgets.live(id),
  models: (id) => models.live(id),
  shapes: (id) => shapes.live(id),
  strokes: (id) => strokes.live(id),
  claims: (id) => claims.on(id),
  flags: (id) => {
    const canvas = canvases.get(id);
    return { hidden: canvas?.hiddenItems ?? [], locked: canvas?.lockedItems ?? [] };
  },
};

/** Who's on a canvas, to everyone on it, and to the index, which shows who's on each canvas. */
/**
 * Records a change in the canvas's history and tells everyone on the canvas. `at` is the change's
 * own time where it has one (a comment's or event's), so the rebuilt history stops just before it.
 */
async function record(canvasId: string, type: HistoryType, by: string | null, fields: Partial<HistoryEntry> = {}, at?: string): Promise<void> {
  if (layoutRun.getStore()?.laying) return; // a layout making room for a change that has its own entry
  const entry = newEntry(type, by, fields, at);
  await history.add(canvasId, entry);
  broadcast({ type: "history.add", entry }, canvasId);
}

/** Sends a note change to the canvas's clients; the sender's copy carries the request id. */
function publishNote(ws: WebSocket, msg: Extract<ServerMessage, { type: "note.upsert" | "note.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/**
 * A `z` above every note, diagram, widget and model on the canvas, for a new one. At least the time now, so it's
 * above items from before layers, whose `z` defaults to when they were added.
 */
function topZ(canvasId: string): number {
  return Math.max(
    Date.now(),
    ...notes.live(canvasId).map((n) => n.z + 1),
    ...diagrams.live(canvasId).map((d) => d.z + 1),
    ...widgets.live(canvasId).map((w) => w.z + 1),
    ...models.live(canvasId).map((m) => m.z + 1),
    ...checklists.live(canvasId).map((c) => c.z + 1),
    ...strokes.live(canvasId).map((s) => s.z + 1),
    ...videos.live(canvasId).map((v) => v.z + 1),
    ...images.live(canvasId).map((i) => i.z + 1),
    ...assistants.live(canvasId).map((a) => a.z + 1),
    ...shapes.live(canvasId).map((s) => s.z + 1),
  );
}

/** A note on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireNote(ws: WebSocket, noteId: unknown) {
  const canvas = currentCanvas(ws);
  const note = typeof noteId === "string" ? notes.find(canvas.id, noteId) : undefined;
  if (!note || note.deletedAt !== null) throw new UserError("That note no longer exists.");
  return note;
}

/** A note's first words, for History; empty for an empty note. */
const noteSubject = (note: { text: string }) => excerpt(note.text);

/**
 * Records a change to a note. Typing saves the text every second or so, so text changes by the
 * same person to the same note within NOTE_EDIT_WINDOW_MS of the last entry are one entry.
 */
const NOTE_EDIT_WINDOW_MS = 2 * 60_000;
async function recordNoteChange(note: StoredNote, change: NoteChange, author: string): Promise<void> {
  if (change === "order") return; // bringing forward or sending back isn't recorded, like a diagram's size
  // Typing is saved as it goes, so an edit's text would be half written: edits name no text.
  const fields = change === "text" ? { noteId: note.id } : { noteId: note.id, subject: noteSubject(note) };
  if (change === "text") {
    const last = (await history.read(note.canvasId)).at(-1);
    if (
      last?.type === "note.edited" &&
      last.noteId === note.id &&
      last.by === author &&
      Date.parse(note.updatedAt) - Date.parse(last.at) < NOTE_EDIT_WINDOW_MS
    ) {
      return;
    }
  }
  const type = change === "text" ? "note.edited" : change === "color" ? "note.recoloured" : "note.moved";
  await record(note.canvasId, type, author, fields, note.updatedAt);
}

/** Sends a diagram change to the canvas's clients; the sender's copy carries the request id. */
function publishDiagram(ws: WebSocket, msg: Extract<ServerMessage, { type: "diagram.upsert" | "diagram.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A diagram on the connection's canvas, not deleted. */
function requireDiagram(ws: WebSocket, diagramId: unknown) {
  const canvas = currentCanvas(ws);
  const diagram = typeof diagramId === "string" ? diagrams.find(canvas.id, diagramId) : undefined;
  if (!diagram || diagram.deletedAt !== null) throw new UserError("That diagram no longer exists.");
  return diagram;
}

/** A diagram's title or first line, for History. */
const diagramSubject = (diagram: { source: string }) => excerpt(diagramTitle(diagram.source));

/**
 * Records a change to a diagram, like recordNoteChange: source edits by the same person within
 * NOTE_EDIT_WINDOW_MS of the last entry are one entry. A new size isn't recorded: it follows the drawing.
 */
async function recordDiagramChange(diagram: StoredDiagram, change: DiagramChange, author: string): Promise<void> {
  if (change === "size" || change === "order") return;
  const fields = { diagramId: diagram.id, subject: diagramSubject(diagram) };
  if (change === "source") {
    const last = (await history.read(diagram.canvasId)).at(-1);
    if (
      last?.type === "diagram.edited" &&
      last.diagramId === diagram.id &&
      last.by === author &&
      Date.parse(diagram.updatedAt) - Date.parse(last.at) < NOTE_EDIT_WINDOW_MS
    ) {
      return;
    }
  }
  await record(diagram.canvasId, change === "source" ? "diagram.edited" : "diagram.moved", author, fields, diagram.updatedAt);
}

/** Sends a video change to the canvas's clients; the sender's copy carries the request id. */
function publishVideo(ws: WebSocket, msg: Extract<ServerMessage, { type: "video.upsert" | "video.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A video on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireVideo(ws: WebSocket, videoId: unknown) {
  const canvas = currentCanvas(ws);
  const video = typeof videoId === "string" ? videos.find(canvas.id, videoId) : undefined;
  if (!video || video.deletedAt !== null) throw new UserError("That video no longer exists.");
  return video;
}

/** Sends a picture change to the canvas's clients; the sender's copy carries the request id. */
function publishImage(ws: WebSocket, msg: Extract<ServerMessage, { type: "image.upsert" | "image.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A picture on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireImage(ws: WebSocket, imageId: unknown) {
  const canvas = currentCanvas(ws);
  const image = typeof imageId === "string" ? images.find(canvas.id, imageId) : undefined;
  if (!image || image.deletedAt !== null) throw new UserError("That picture no longer exists.");
  return image;
}

/** Sends a shape change to the canvas's clients; the sender's copy carries the request id. */
function publishShape(ws: WebSocket, msg: Extract<ServerMessage, { type: "shape.upsert" | "shape.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A shape on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
/**
 * The locked items among `changes` that only go where the frame they're in goes: a lock keeps an item where it is in its
 * frame, not on the canvas. A locked frame isn't moved, so it carries nothing.
 */
function carriedWhileLocked(canvas: Canvas, changes: readonly ItemPlacementChange[]): Set<string> {
  const locked = new Set(canvas.lockedItems);
  const along = new Set<string>();
  if (!changes.some((c) => c.x !== undefined && locked.has(c.id))) return along;
  const shiftOf = (c: ItemPlacementChange) => {
    const found = mcpItem(canvas.id, c.id);
    return found && c.x !== undefined && c.y !== undefined ? { dx: c.x - found.item.x, dy: c.y - found.item.y } : null;
  };
  const shifts = new Map<string, Shift>();
  for (const c of changes) {
    const shift = locked.has(c.id) ? null : shiftOf(c);
    if (shift) shifts.set(c.id, shift);
  }
  const moved = carried(framedItems(canvas.id), shifts);
  for (const c of changes) {
    const [own, frames] = [locked.has(c.id) ? shiftOf(c) : null, moved.get(c.id)];
    // Places are rounded to a tenth, each on its own.
    if (own && frames && Math.abs(own.dx - frames.dx) <= 0.2 && Math.abs(own.dy - frames.dy) <= 0.2) along.add(c.id);
  }
  return along;
}

/** An item's words or name, for the history. */
function itemSubject(f: McpItem): string | undefined {
  switch (f.kind) {
    case "note":
      return noteSubject(f.item);
    case "checklist":
      return checklistSubject(f.item);
    case "diagram":
      return diagramSubject(f.item);
    case "shape":
      return excerpt(shapeSubject(f.item));
    case "image":
      return f.item.name;
    case "video":
      return videoSubject(f.item);
    case "widget":
      return excerpt(widgetSubject(f.item));
    case "model":
      return modelSubject(f.item);
    case "stroke":
      return "Highlight";
  }
}

/** Each item kind's store, to find an item of any kind by its id (items.update, items.delete, items.restore). */
const ITEM_STORES: Record<ItemKind, { find(canvasId: string, id: string): { deletedAt: string | null } | undefined }> = {
  note: notes,
  diagram: diagrams,
  widget: widgets,
  model: models,
  checklist: checklists,
  stroke: strokes,
  video: videos,
  image: images,
  assistant: assistants,
  shape: shapes,
};

/** Which kind of item an id is on a canvas, deleted ones included; null if it's none of them. */
function itemKindOf(canvasId: string, id: string): { kind: ItemKind; deleted: boolean } | null {
  for (const kind of ITEM_KINDS) {
    const item = ITEM_STORES[kind].find(canvasId, id);
    if (item) return { kind, deleted: item.deletedAt !== null };
  }
  return null;
}

function requireShape(ws: WebSocket, shapeId: unknown) {
  const canvas = currentCanvas(ws);
  const shape = typeof shapeId === "string" ? shapes.find(canvas.id, shapeId) : undefined;
  if (!shape || shape.deletedAt !== null) throw new UserError("That shape no longer exists.");
  return shape;
}

/**
 * Records a change to a shape, like recordNoteChange: edits (text typed as it's saved, colours) by
 * the same person to the same shape within NOTE_EDIT_WINDOW_MS of the last entry are one entry.
 * A new layer order isn't recorded.
 */
async function recordShapeChange(shape: StoredShape, change: ShapeChange, author: string): Promise<void> {
  if (change === "order") return;
  const type = change === "edited" ? "shape.edited" : change === "position" ? "shape.moved" : "shape.resized";
  if (change === "edited") {
    const last = (await history.read(shape.canvasId)).at(-1);
    if (
      last &&
      last.type === "shape.edited" &&
      last.shapeId === shape.id &&
      last.by === author &&
      Date.parse(shape.updatedAt) - Date.parse(last.at) < NOTE_EDIT_WINDOW_MS
    )
      return;
  }
  await record(shape.canvasId, type, author, { shapeId: shape.id, subject: excerpt(shapeSubject(shape)) }, shape.updatedAt);
}

/** Records a change to a picture. A new layer order isn't recorded, as for notes and videos. */
async function recordImageChange(image: StoredImage, change: ImageChange, author: string): Promise<void> {
  if (change === "order") return;
  await record(image.canvasId, change === "position" ? "image.moved" : "image.resized", author, { imageId: image.id, subject: image.name }, image.updatedAt);
}

/** Records a change to a video. A new layer order isn't recorded, as for notes and diagrams. */
async function recordVideoChange(video: StoredVideo, change: VideoChange, author: string): Promise<void> {
  if (change === "order") return;
  const type = change === "url" ? "video.changed" : change === "position" ? "video.moved" : "video.resized";
  await record(video.canvasId, type, author, { videoId: video.id, subject: videoSubject(video) }, video.updatedAt);
}

/** Sends an AI assistant change to the canvas's clients; the sender's copy carries the request id. */
function publishAssistant(ws: WebSocket, msg: Extract<ServerMessage, { type: "assistant.upsert" | "assistant.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** An AI assistant on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireAssistant(ws: WebSocket, assistantId: unknown): StoredAssistant {
  const canvas = currentCanvas(ws);
  const assistant = typeof assistantId === "string" ? assistants.find(canvas.id, assistantId) : undefined;
  if (!assistant || assistant.deletedAt !== null) throw new UserError("That assistant no longer exists.");
  return assistant;
}

/** Records a change to an AI assistant. A new layer order isn't recorded, as for notes and diagrams. */
async function recordAssistantChange(assistant: StoredAssistant, change: AssistantChange, author: string, from: StoredAssistant["provider"]): Promise<void> {
  if (change === "order") return;
  const fields = { assistantId: assistant.id, subject: assistantSubject(assistant) };
  if (change === "provider") {
    const to = AI_PROVIDER_INFO[assistant.provider].assistant;
    await record(assistant.canvasId, "assistant.changed", author, { ...fields, from: AI_PROVIDER_INFO[from].assistant, to }, assistant.updatedAt);
    return;
  }
  await record(assistant.canvasId, change === "position" ? "assistant.moved" : "assistant.resized", author, fields, assistant.updatedAt);
}

/**
 * Answers an assistant's pending question with the asker's key, then adds the answer (or the
 * problem) to the conversation and sends it to the canvas. If the conversation was cleared while
 * waiting, the answer is dropped; if the assistant was deleted, it's kept for a restore.
 */
async function answerQuestion(assistant: StoredAssistant, accountId: string, key: string, author: string): Promise<void> {
  const { canvasId, provider } = assistant;
  const askedAt = assistant.pending?.at;
  const canvas = canvases.get(canvasId);
  let reply: Parameters<typeof addMessage>[1];
  try {
    if (!canvas) throw new AiError("The canvas no longer exists.");
    const content = {
      canvas,
      threads: store.list(canvasId),
      notes: notes.live(canvasId),
      checklists: checklists.live(canvasId),
      diagrams: diagrams.live(canvasId),
      videos: videos.live(canvasId),
      images: images.live(canvasId),
      widgets: widgets.live(canvasId),
      shapes: shapes.live(canvasId),
    };
    // It may change the canvas, as the person who asked, through the MCP endpoint's own tools (assistantTools.ts).
    const toolContext = { data: MCP_DATA, writes: MCP_WRITES, origin: "", version: RELEASE.version ?? "dev" };
    const tools = assistantTools(
      [...readTools(toolContext), ...writeTools(toolContext, author, "edit")],
      canvasId,
      (threadId) => store.get(threadId)?.canvasId === canvasId,
    );
    const got = await actAs(canvasId, mentionReplyName(provider, author), null, () =>
      answer(provider, key, conversationFor(assistant, content, true), fetch, tools, apiKeys?.model(accountId, provider)),
    );
    apiKeys?.checked(accountId, provider);
    const changed = changeSummary(got.used ?? []);
    const text = [got.text, changed].filter(Boolean).join("\n\n");
    reply = { role: "answer", text, author, provider, model: got.model };
  } catch (err) {
    if (!(err instanceof AiError)) console.error("Answering an assistant's question failed:", err instanceof Error ? err.name : "unknown");
    reply = {
      role: "answer",
      text: err instanceof AiError ? err.message : "Something went wrong getting an answer. Try again.",
      author,
      provider,
      error: true,
    };
  }
  const current = assistants.find(canvasId, assistant.id);
  if (!current || !current.pending || current.pending.at !== askedAt) return; // cleared meanwhile
  addMessage(current, reply);
  current.pending = null;
  await assistants.put(current);
  if (current.deletedAt === null) broadcast({ type: "assistant.upsert", assistant: publicAssistant(current) }, canvasId);
}

/** Whose turn it is in threads where assistants were mentioned (mentionTurns.ts): one works, the others wait. */
const mentionTurns = new MentionTurns(answerMention, broadcastTyping);

/**
 * A comment that mentions @Claude, @ChatGPT, @Gemini or @OpenRouter (shared/mentions.ts) asks those assistants to
 * act on its thread, one after another in the order they're named, with the writer's own keys, as the
 * writer (answerMention()), reopening the thread if it was resolved. For those that can't, only the
 * writer is told why, with an error that answers no request; if none can, the thread is left as it
 * was. The comment stays posted either way.
 */
async function summonFromComment(ws: WebSocket, thread: Thread, comment: Comment, author: string): Promise<void> {
  const mentioned = mentionedProviders(comment.body);
  if (!mentioned.length) return;
  const tell = (why: string) => send(ws, { type: "error", message: `${why} Your comment was posted.` });
  const { company, assistant: name } = AI_PROVIDER_INFO[mentioned[0]!];
  if (!apiKeys) return tell(`This server can't use API keys, so ${name} can't answer here.`);
  const account = signedIn.get(ws);
  if (!account) return tell(`Sign in with Google or GitHub to ask ${name}, with your own ${company} API key.`);
  const keyless = mentioned.filter((p) => !apiKeys.get(account.id, p));
  const asked = mentioned.filter((p) => !keyless.includes(p));
  if (keyless.length) {
    tell(
      keyless.map((p) => `Add your ${AI_PROVIDER_INFO[p].company} API key under API keys on the dashboard to ask ${AI_PROVIDER_INFO[p].assistant}.`).join(" "),
    );
  }
  if (!asked.length) return;
  const refusal = mentionTurns.refusal(thread.id, author, asked.length);
  const names = asked.map((p) => AI_PROVIDER_INFO[p].assistant).join(" and ");
  if (refusal === "threads")
    return tell(`Your assistants are already working in ${THREADS_PER_PERSON} threads. Mention ${names} again once they're done in one.`);
  if (refusal === "waiting") return tell(`Too many assistants are waiting for their turn in this thread. Mention ${names} again once some have replied.`);
  await reopenForMention(ws, thread, author);
  mentionTurns.add(
    asked.map((provider) => ({
      canvasId: thread.canvasId,
      threadId: thread.id,
      author,
      accountId: account.id,
      provider,
      commentId: comment.id,
      askedId: comment.id,
      handovers: 0,
    })),
  );
}

/** The item a thread is pinned to, for get_mentions: as the item tools show it, its kind and id for others, or null. */
function pinnedView(canvasId: string, objectId: string | null): unknown {
  if (!objectId) return null;
  const found = mcpItem(canvasId, objectId);
  if (found) return itemView(mcpPublic(found));
  const kind =
    (videos.find(canvasId, objectId) && "video") ||
    (images.find(canvasId, objectId) && "picture") ||
    (widgets.find(canvasId, objectId) && "widget") ||
    (models.find(canvasId, objectId) && "model") ||
    (assistants.find(canvasId, objectId) && "assistant") ||
    "template item";
  return { kind, id: objectId };
}

/**
 * A comment by a signed-in person that mentions one of their own agents by its token's handle
 * ("@Cursor", tokens.ts) is queued for that token (get_mentions), reopening the thread if it was
 * resolved. Only the owner's own mentions count: nobody else can make their agent act.
 */
async function queueAgentMentions(ws: WebSocket, thread: Thread, comment: Comment, author: string): Promise<void> {
  const account = signedIn.get(ws);
  if (!account || !comment.body.includes("@")) return;
  const handles = tokens.handles(account.id);
  const found = handlesMentioned(
    comment.body,
    handles.map((h) => h.handle),
  );
  if (!found.length) return;
  await reopenForMention(ws, thread, author);
  for (const handle of found) {
    const tokenId = handles.find((h) => h.handle === handle)!.id;
    inbox.add({ tokenId, owner: author, canvasId: thread.canvasId, threadId: thread.id, commentId: comment.id });
  }
}

/** A mention in a resolved thread asks for more work on it: it's open again, reopened by whoever asked. */
async function reopenForMention(ws: WebSocket, thread: Thread, author: string): Promise<void> {
  if (!thread.resolved) return;
  setResolved(thread, author, false);
  await store.save(thread);
  publish(ws, thread.canvasId, { type: "thread.upsert", thread });
  await record(thread.canvasId, "thread.reopened", author, about(thread), thread.events.at(-1)!.at);
}

/** The item a thread is pinned to, in words for an assistant: as the MCP tools show it, or its kind and id. */
function pinnedText(canvasId: string, objectId: string | null): string | null {
  if (!objectId) return null;
  const found = mcpItem(canvasId, objectId);
  if (found) return JSON.stringify(itemView(mcpPublic(found)));
  if (assistants.find(canvasId, objectId)) return null; // from when assistants were items: nothing is there now
  return `one of the canvas type's fixed items (id ${objectId}), which your tools can't change`;
}

/**
 * Takes an assistant's turn in a thread: shows it typing there, runs the provider with the MCP tools as
 * the person it acts for (like answerQuestion()), then replies to the person's comment as
 * "Claude (for Ada)". If its reply mentions another assistant the person has a key for, that one gets
 * a turn after it (MentionTurns.handOver()). Nothing happens if the thread, the comment or the key has
 * gone while it waited.
 */
async function answerMention(turn: Turn, stopped: AbortSignal): Promise<void> {
  const { threadId, commentId, provider, accountId, author } = turn;
  const name = mentionReplyName(provider, author);
  const start = store.get(threadId);
  const said = (id: string) => start?.comments.find((c) => c.id === id && !c.deleted);
  const comment = said(turn.askedId);
  const mentionedIn = said(commentId);
  const key = apiKeys?.get(accountId, provider);
  if (!start || !comment || !mentionedIn || !key) return;
  const canvasId = start.canvasId;
  const typingNow = (on: boolean) => {
    const here = robotTyping.get(canvasId) ?? new Map<string, string>();
    if (on) here.set(name, threadId);
    else here.delete(name);
    if (here.size) robotTyping.set(canvasId, here);
    else robotTyping.delete(canvasId);
    broadcastTyping(canvasId);
  };
  typingNow(true);
  let text: string;
  let next: AiProvider | undefined;
  const changes: BatchStep[][] = [];
  try {
    const canvas = canvases.get(canvasId);
    if (!canvas) throw new AiError("The canvas no longer exists.");
    const content = {
      canvas,
      threads: store.list(canvasId),
      notes: notes.live(canvasId),
      checklists: checklists.live(canvasId),
      diagrams: diagrams.live(canvasId),
      videos: videos.live(canvasId),
      images: images.live(canvasId),
      widgets: widgets.live(canvasId),
      shapes: shapes.live(canvasId),
    };
    const toolContext = { data: MCP_DATA, writes: MCP_WRITES, origin: "", version: RELEASE.version ?? "dev" };
    // Stop (mention.stop) cuts off the provider's request, and any tool call after it.
    const tools = assistantTools(
      [...readTools(toolContext), ...writeTools(toolContext, author, "edit")],
      canvasId,
      (id) => store.get(id)?.canvasId === canvasId,
    ).map((tool) => ({ ...tool, run: (args: unknown) => (stopped.aborted ? Promise.resolve({ text: "Stopped.", isError: true }) : tool.run(args)) }));
    const stoppable: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, stopped]) : stopped });
    const others = turn.handovers < HANDOVERS_MAX ? AI_PROVIDERS.filter((p) => p !== provider && apiKeys?.get(accountId, p)) : [];
    const conversation = mentionConversation(start, comment, pinnedText(canvasId, start.anchor.objectId), content, {
      me: AI_PROVIDER_INFO[provider].assistant,
      asked: mentionedProviders(comment.body).map((p) => AI_PROVIDER_INFO[p].assistant),
      canHandTo: others.map((p) => AI_PROVIDER_INFO[p].assistant),
      ...(turn.handovers > 0 ? { handover: mentionedIn } : {}),
    });
    const got = await actAs(
      canvasId,
      name,
      canvas.locked && canvas.createdBy !== author ? null : start.anchor.objectId,
      () => answer(provider, key, conversation, stoppable, tools, apiKeys?.model(accountId, provider)),
      stopped,
      changes,
    );
    apiKeys?.checked(accountId, provider);
    text = [got.text, changeSummary(got.used ?? [])].filter(Boolean).join("\n\n");
    next = mentionedProviders(got.text).find((p) => others.includes(p)); // at most one, so turns can't multiply
  } catch (err) {
    if (!(err instanceof AiError) && !stopped.aborted) console.error("Answering a mention failed:", err instanceof Error ? err.name : "unknown");
    text = err instanceof AiError ? err.message : "Something went wrong getting an answer. Try again.";
  } finally {
    typingNow(false);
  }
  if (stopped.aborted) return; // its writer stopped it: no reply
  try {
    const thread = store.get(threadId);
    if (!thread) return; // deleted meanwhile
    // Under the person's comment, also after a handover, so a chain of them doesn't step ever further in.
    const parent = thread.comments.find((c) => c.id === turn.askedId && !c.deleted);
    const body = text.length > LIMITS.bodyMax ? `${text.slice(0, LIMITS.bodyMax - 1)}…` : text;
    addComment(thread, name, cleanBody(body), parent?.id ?? null);
    await store.save(thread);
    broadcast({ type: "thread.upsert", thread }, canvasId);
    broadcastCanvases();
    const reply = thread.comments.at(-1)!;
    answerChanges.keep(reply.id, canvasId, author, changes); // also after an error: what it had changed stays
    await record(canvasId, "comment.added", name, { ...about(thread), to: excerpt(reply.body) }, reply.createdAt);
    if (next && !stopped.aborted) mentionTurns.handOver(turn, next, reply.id);
  } catch (err) {
    if (!(err instanceof UserError)) console.error("Posting a mention's reply failed:", err instanceof Error ? err.name : "unknown");
  }
}

/** Sends a widget change to the canvas's clients; the sender's copy carries the request id. */
function publishWidget(ws: WebSocket, msg: Extract<ServerMessage, { type: "widget.upsert" | "widget.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A widget on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireWidget(ws: WebSocket, widgetId: unknown) {
  const canvas = currentCanvas(ws);
  const widget = typeof widgetId === "string" ? widgets.find(canvas.id, widgetId) : undefined;
  if (!widget || widget.deletedAt !== null) throw new UserError("That widget no longer exists.");
  return widget;
}

/** Records a change to a widget. A new layer order isn't recorded, as for notes and diagrams. */
async function recordWidgetChange(widget: StoredWidget, change: WidgetChange, author: string): Promise<void> {
  if (change === "order") return;
  const type = change === "setup" ? "widget.edited" : change === "position" ? "widget.moved" : "widget.resized";
  await record(widget.canvasId, type, author, { widgetId: widget.id, subject: excerpt(widgetSubject(widget)) }, widget.updatedAt);
}

/** Sends a model change to the canvas's clients; the sender's copy carries the request id. */
function publishModel(ws: WebSocket, msg: Extract<ServerMessage, { type: "model.upsert" | "model.remove" | "models.change" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A 3D model on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireModel(ws: WebSocket, modelId: unknown) {
  const canvas = currentCanvas(ws);
  const model = typeof modelId === "string" ? models.find(canvas.id, modelId) : undefined;
  if (!model || model.deletedAt !== null) throw new UserError("That model no longer exists.");
  return model;
}

/**
 * Records a change to a model. A new layer order isn't recorded, as for notes. New looks or
 * reshapings by the same person to the same model within NOTE_EDIT_WINDOW_MS of the last such
 * entry are one entry: trying colours, shapes or orientations is one change.
 */
async function recordModelChange(model: StoredModel, change: ModelChange, author: string): Promise<void> {
  if (change === "order") return;
  const type =
    change === "look"
      ? "model.edited"
      : change === "shape"
        ? "model.reshaped"
        : change === "orientation"
          ? "model.turned"
          : change === "position"
            ? "model.moved"
            : "model.resized";
  if (type === "model.edited" || type === "model.reshaped" || type === "model.turned") {
    const last = (await history.read(model.canvasId)).at(-1);
    if (last?.type === type && last.modelId === model.id && last.by === author && Date.parse(model.updatedAt) - Date.parse(last.at) < NOTE_EDIT_WINDOW_MS)
      return;
  }
  await record(model.canvasId, type, author, { modelId: model.id, subject: modelSubject(model) }, model.updatedAt);
}

/** Sends a checklist change to the canvas's clients; the sender's copy carries the request id. */
function publishChecklist(ws: WebSocket, msg: Extract<ServerMessage, { type: "checklist.upsert" | "checklist.remove" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A checklist on the connection's canvas, not deleted; the canvas must be unlocked unless the sender owns it. */
function requireChecklist(ws: WebSocket, checklistId: unknown) {
  const canvas = currentCanvas(ws);
  const checklist = typeof checklistId === "string" ? checklists.find(canvas.id, checklistId) : undefined;
  if (!checklist || checklist.deletedAt !== null) throw new UserError("That checklist no longer exists.");
  return checklist;
}

/** A checklist's title, for History. */
const checklistSubject = (checklist: { title: string }) => excerpt(checklist.title);

/**
 * Records a change to a checklist, like recordNoteChange: edits by the same person to the same
 * checklist within NOTE_EDIT_WINDOW_MS of the last entry are one entry. A new width or layer order isn't recorded.
 */
async function recordChecklistChange(checklist: StoredChecklist, change: ChecklistChange, author: string): Promise<void> {
  if (change === "width" || change === "order") return;
  const fields = { checklistId: checklist.id, subject: checklistSubject(checklist) };
  if (change === "content") {
    const last = (await history.read(checklist.canvasId)).at(-1);
    if (
      last?.type === "checklist.edited" &&
      last.checklistId === checklist.id &&
      last.by === author &&
      Date.parse(checklist.updatedAt) - Date.parse(last.at) < NOTE_EDIT_WINDOW_MS
    ) {
      return;
    }
  }
  await record(checklist.canvasId, change === "content" ? "checklist.edited" : "checklist.moved", author, fields, checklist.updatedAt);
}

/** Sends a stroke change to the canvas's clients; the sender's copy carries the request id. */
function publishStroke(ws: WebSocket, msg: Extract<ServerMessage, { type: "stroke.upsert" | "stroke.remove" | "strokes.change" }>, requestId?: string): void {
  const canvasId = rooms.get(ws)!;
  broadcast(msg, canvasId, requestId ? ws : undefined);
  if (requestId) send(ws, { ...msg, requestId });
}

/** A highlighter stroke on the connection's canvas, not deleted. */
function requireStroke(ws: WebSocket, strokeId: unknown) {
  const canvas = currentCanvas(ws);
  const stroke = typeof strokeId === "string" ? strokes.find(canvas.id, strokeId) : undefined;
  if (!stroke || stroke.deletedAt !== null) throw new UserError("That highlighter stroke no longer exists.");
  return stroke;
}

/**
 * Records a stroke being drawn or changed. Strokes the same person draws within NOTE_EDIT_WINDOW_MS
 * of the last entry are one entry, as are recolourings and moves of the same stroke; a new layer order isn't recorded.
 */
async function recordStrokeChange(stroke: StoredStroke, change: StrokeChange | "added" | "erased", author: string, when?: string): Promise<void> {
  if (change === "order") return;
  const type = change === "added" ? "stroke.added" : change === "erased" ? "stroke.erased" : change === "color" ? "stroke.recoloured" : "stroke.moved";
  const at = when ?? (change === "added" ? stroke.createdAt : stroke.updatedAt);
  const last = (await history.read(stroke.canvasId)).at(-1);
  if (
    last?.type === type &&
    last.by === author &&
    (type === "stroke.added" || type === "stroke.erased" || last.strokeId === stroke.id) &&
    Date.parse(at) - Date.parse(last.at) < NOTE_EDIT_WINDOW_MS
  ) {
    return;
  }
  await record(stroke.canvasId, type, author, { strokeId: stroke.id }, at);
}

// ---------- Live data feeds ----------
// Widgets show feeds; feedHub runs the feeds that open canvases' widgets use, and sends each
// one's new events every LIMITS.feedBatchMs to everyone on a canvas with a widget on it.

/** The feeds a canvas's widgets use. */
function feedsOn(canvasId: string): Set<string> {
  return new Set(widgets.live(canvasId).map((w) => w.feedId));
}

/** The one feed each connection watches on its own, without a canvas (a widget's page: feed.watch). */
const watching = new Map<WebSocket, string>();

/** Runs the feeds of every canvas someone has open and every watched feed, and lets the others go idle. */
function syncFeeds(): void {
  const wanted = new Set<string>(watching.values());
  for (const canvasId of new Set(rooms.values())) if (canvasId) for (const feedId of feedsOn(canvasId)) wanted.add(feedId);
  feedHub.want(wanted);
}

/** Starts or stops watching a feed for one connection. */
function watchFeed(ws: WebSocket, feedId: string | null): void {
  if (feedId === null) watching.delete(ws);
  else watching.set(ws, feedId);
  syncFeeds();
}

/** A feed's whole current state, to one connection. */
function sendFeedSnapshot(ws: WebSocket, feedId: string): void {
  const info = feedInfo(feedId);
  if (!info) return;
  const events = feedHub.snapshot(feedId); // prunes first, so the trails match the events
  const trails = feedHub.trails(feedId);
  send(ws, {
    type: "feed.snapshot",
    feedId,
    kind: info.kind,
    events,
    updatedMsAgo: feedHub.updatedMsAgo(feedId),
    ...(Object.keys(trails).length ? { trails } : {}),
  });
}

/**
 * Connections that skipped a feed's batches because they were behind (more than
 * LIMITS.feedBackpressureBytes waiting to go): they get a fresh snapshot of it once they catch up.
 */
const behind = new WeakMap<WebSocket, Set<string>>();

/** A feed's new events, to everyone on a canvas with a widget on that feed, and everyone watching it on its own. */
function deliverFeed(feedId: string, events: FeedEvent[]): void {
  const data = JSON.stringify({ type: "feed.batch", feedId, events } satisfies ServerMessage);
  const uses = new Map<string, boolean>();
  for (const [client, canvasId] of rooms) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (watching.get(client) !== feedId) {
      if (!canvasId) continue;
      if (!uses.has(canvasId)) uses.set(canvasId, feedsOn(canvasId).has(feedId));
      if (!uses.get(canvasId)) continue;
    }
    const skipped = behind.get(client) ?? behind.set(client, new Set()).get(client)!;
    if (client.bufferedAmount > LIMITS.feedBackpressureBytes) {
      skipped.add(feedId); // a slow connection: don't pile more on
      continue;
    }
    if (skipped.delete(feedId))
      sendFeedSnapshot(client, feedId); // caught up: the whole picture, this batch included
    else client.send(data);
  }
}

/** A feed's whole state again, to everyone it goes to: after the feeds service sent a fresh snapshot of it. */
function resendFeed(feedId: string): void {
  const uses = new Map<string, boolean>();
  for (const [client, canvasId] of rooms) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (watching.get(client) !== feedId) {
      if (!canvasId) continue;
      if (!uses.has(canvasId)) uses.set(canvasId, feedsOn(canvasId).has(feedId));
      if (!uses.get(canvasId)) continue;
    }
    behind.get(client)?.delete(feedId);
    sendFeedSnapshot(client, feedId);
  }
}

/** A feed's problems, and its recovery (no error). */
const logFeed = (message: string, err: unknown) => (err == null ? console.log(message) : console.error(message, err));

/** Who's online, for the app.online feed: each canvas's people (as its presence shows them, robots included) and everyone on no canvas. */
function presence(): Presence {
  const online = onlineByCanvas();
  const elsewhere = new Set<string>();
  for (const [ws, author] of authors) if (rooms.has(ws) && rooms.get(ws) === null) elsewhere.add(author);
  return {
    canvases: canvases.list().map((c) => ({ id: c.id, name: c.name, people: online.get(c.id) ?? [] })),
    elsewhere: [...elsewhere].sort((a, b) => a.localeCompare(b)),
  };
}

/** The live data lookups, when this server runs the feeds itself (no FEEDS_URL). */
const feedApis = FEEDS_URL ? null : new FeedApis({ env: process.env, cacheDir: path.join(DATA_ROOT, CACHE_DIR), log: logFeed });

/** A live data lookup (FEED_API_PATHS): answered by feedApis, or asked of the feeds service. */
async function feedApiAnswer(pathname: string, params: URLSearchParams): Promise<FeedApiAnswer> {
  if (feedApis) return (await feedApis.answer(pathname, params)) ?? { status: 404, body: { error: "Not found." } };
  try {
    const response = await fetch(`${FEEDS_URL}${pathname}?${params}`, {
      headers: FEEDS_TOKEN ? { authorization: bearer(FEEDS_TOKEN) } : {},
      signal: AbortSignal.timeout(30_000),
    });
    const headers: Record<string, string> = {};
    for (const name of ["cache-control", "retry-after"]) {
      const value = response.headers.get(name);
      if (value) headers[name] = value;
    }
    return { status: response.status, body: await response.json(), headers };
  } catch (err) {
    logFeed(`The feeds service didn't answer ${pathname}`, err);
    return { status: 503, body: { error: "Live data isn't available just now. Try again in a minute." }, headers: { "retry-after": "60" } };
  }
}

/**
 * Runs the feeds: all of them here, or, with FEEDS_URL, only the app's own people online here and
 * every other on the feeds service, mirrored by RemoteFeeds. Either way, deliverFeed() sends them on.
 */
const localSources = feedSources(logFeed, presence, process.env, feedApis?.routeBook);
const localFeeds = new FeedHub({
  sources: FEEDS_URL ? (feedId) => (isLocalFeed(feedId) ? localSources(feedId) : undefined) : localSources,
  deliver: deliverFeed,
  log: logFeed,
});
const feedHub: FeedRunner = FEEDS_URL
  ? new SplitFeeds(
      localFeeds,
      new RemoteFeeds({
        url: FEEDS_URL,
        token: FEEDS_TOKEN,
        deliver: deliverFeed,
        reset: resendFeed,
        keyedFeeds: (ids) => void (CLIENT_CONFIG.keyedFeeds = ids),
        log: logFeed,
      }),
      isLocalFeed,
    )
  : localFeeds;
if (FEEDS_URL) console.log(`Live data feeds from the feeds service at ${FEEDS_URL}`);

/**
 * After a canvas's widgets changed: runs the feeds they now use, and sends any feed new to the
 * canvas to everyone on it, so the new widget fills at once instead of waiting for updates.
 */
function widgetsChanged(canvasId: string, before: Set<string>): void {
  syncFeeds();
  const added = [...feedsOn(canvasId)].filter((feedId) => !before.has(feedId));
  if (added.length === 0) return;
  for (const [client, room] of rooms) if (room === canvasId) for (const feedId of added) sendFeedSnapshot(client, feedId);
}

/** History fields for a thread: its id and first words. */
const about = (thread: Thread) => ({ threadId: thread.id, subject: subjectOf(thread) });

function broadcastPresence(canvasId: string): void {
  // Presence changes when someone opens or leaves the canvas: start or stop its robots and feeds to match.
  syncRobots(canvasId);
  syncFeeds();
  broadcast({ type: "presence", authors: onlineByCanvas().get(canvasId) ?? [] }, canvasId);
  broadcastCanvases();
}

// Robot users: pretend people moving their pointers, on canvases created with them, while someone watches.
const robots = new Robots({
  emit: (canvasId, moved) => broadcast({ type: "cursors.move", cursors: moved }, canvasId),
  area: (canvasId) => {
    const canvas = canvases.get(canvasId);
    return {
      items: canvas ? Object.values(TEMPLATE_PLACEMENTS[canvas.template]) : [],
      pins: store.list(canvasId).flatMap((t) => (t.resolved ? [] : [t.anchor])),
    };
  },
  conversation: {
    threads: (canvasId) => {
      const canvas = canvases.get(canvasId);
      if (!canvas || canvas.locked) return []; // robots never own a canvas, so a lock stops them
      return store
        .list(canvasId)
        .filter((t) => !t.resolved && t.comments.length < LIMITS.commentsPerThreadMax)
        .map((t) => ({ id: t.id, anchor: t.anchor, said: t.comments.map((c) => c.body) }));
    },
    lines: (canvasId) => robotLines(canvases.get(canvasId)?.template ?? "blank"),
    typing: (canvasId, author, threadId) => {
      const here = robotTyping.get(canvasId) ?? new Map<string, string>();
      if (threadId) here.set(author, threadId);
      else if (!here.delete(author)) return;
      if (here.size) robotTyping.set(canvasId, here);
      else robotTyping.delete(canvasId);
      broadcastTyping(canvasId);
    },
    reply: (canvasId, author, threadId, body) => void robotReply(canvasId, author, threadId, body),
  },
});

/** Robot users typing on each canvas: canvas id → robot name → thread id. */
const robotTyping = new Map<string, Map<string, string>>();

/** A robot's reply: the same rules, saving, broadcast and history as a person's comment.add. */
async function robotReply(canvasId: string, author: string, threadId: string, body: string): Promise<void> {
  try {
    const thread = store.get(threadId);
    const canvas = canvases.get(canvasId);
    if (!thread || !canvas || thread.canvasId !== canvasId || thread.resolved) return;
    requireUnlocked(canvas, author);
    addComment(thread, author, cleanBody(body), null);
    await store.save(thread);
    broadcast({ type: "thread.upsert", thread }, canvasId);
    broadcastCanvases();
    const comment = thread.comments.at(-1)!;
    await record(canvasId, "comment.added", author, { ...about(thread), to: excerpt(comment.body) }, comment.createdAt);
  } catch (err) {
    if (!(err instanceof UserError)) console.error("Robot reply failed:", err);
  }
}

/** Runs a canvas's robots while anyone has it open, and stops them when nobody does. */
function syncRobots(canvasId: string): void {
  const watched = [...rooms.values()].includes(canvasId);
  robots.set(canvasId, canvases.get(canvasId)?.robots ?? 0, watched);
}

// Where everyone's mouse pointer is, per connection. Memory only, like typing.
const cursors = new Cursors<WebSocket>();

/** Moves (or hides, with null) a connection's cursor, and tells everyone else on its canvas. */
function moveCursor(ws: WebSocket, at: ReturnType<typeof cleanCursorPoint>): void {
  const canvasId = rooms.get(ws);
  const author = authors.get(ws);
  if (!canvasId || !author || !cursors.set(ws, at)) return;
  broadcast({ type: "cursor", id: cursors.idOf(ws), author, at }, canvasId, ws);
}

// Who is writing a comment, and in which thread. Memory only: it's lost on restart, which is fine.
const typing = new Map<WebSocket, { threadId: string; timer: ReturnType<typeof setTimeout> }>();

/** Who is typing in which thread, on one canvas. */
function typingState(canvasId: string): Typing {
  const state: Typing = {};
  for (const [ws, { threadId }] of typing) {
    if (rooms.get(ws) !== canvasId) continue;
    const author = authors.get(ws);
    if (author && !state[threadId]?.includes(author)) (state[threadId] ??= []).push(author);
  }
  for (const [key, threadId] of robotTyping.get(canvasId) ?? []) {
    const author = key.split("\n")[0]!; // an agent's key also names the thread (agentTyping())
    if (!state[threadId]?.includes(author)) (state[threadId] ??= []).push(author);
  }
  for (const names of Object.values(state)) names.sort((a, b) => a.localeCompare(b));
  return state;
}

/** Who's writing on a canvas, and which assistants wait for their turn (mentionTurns), as clients are sent it. */
function typingMessage(canvasId: string): ServerMessage {
  const waiting = mentionTurns.waiting(canvasId);
  return { type: "typing", typing: typingState(canvasId), ...(Object.keys(waiting).length ? { waiting } : {}) };
}

function broadcastTyping(canvasId: string): void {
  broadcast(typingMessage(canvasId), canvasId);
}

/**
 * Records that `ws` is typing in `threadId`, or has stopped (null). Broadcasts only when
 * something changed; a repeat just extends the expiry, so a lost connection can't leave
 * "is typing" showing for ever.
 */
/** Stops showing everyone on a canvas as typing, except `keep` (its owner, when it's locked). */
function clearTyping(canvasId: string, keep: string | null): void {
  for (const ws of typing.keys()) {
    if (rooms.get(ws) === canvasId && authors.get(ws) !== keep) setTyping(ws, null);
  }
}

function setTyping(ws: WebSocket, threadId: string | null): void {
  const current = typing.get(ws);
  if (current) clearTimeout(current.timer);
  const canvasId = rooms.get(ws);
  const announce = () => canvasId && broadcastTyping(canvasId);
  if (threadId === null) {
    if (typing.delete(ws)) announce();
    return;
  }
  const timer = setTimeout(() => setTyping(ws, null), LIMITS.typingTtlMs);
  typing.set(ws, { threadId, timer });
  if (current?.threadId !== threadId) announce();
}

function requireCanvas(canvasId: unknown): Canvas {
  const canvas = typeof canvasId === "string" ? canvases.get(canvasId) : undefined;
  if (!canvas) throw new UserError("That canvas doesn't exist.");
  return canvas;
}

/** The canvas the connection is on, to change its threads: it must exist, and be unlocked unless the sender owns it. */
function currentCanvas(ws: WebSocket): Canvas {
  const canvasId = rooms.get(ws);
  if (!canvasId) throw new UserError("Open a canvas first.");
  const canvas = requireCanvas(canvasId);
  requireUnlocked(canvas, authors.get(ws)!);
  return canvas;
}

/**
 * A thread on the connection's canvas, to change it. Threads on other canvases count as
 * missing; a locked canvas refuses changes from anyone but its owner.
 */
function requireThread(ws: WebSocket, threadId: unknown): Thread {
  const thread = typeof threadId === "string" ? store.get(threadId) : undefined;
  if (!thread || thread.canvasId !== rooms.get(ws)) throw new UserError("That thread no longer exists.");
  requireUnlocked(requireCanvas(thread.canvasId), authors.get(ws)!);
  return thread;
}

/** Messages that can change what's in a laid out frame. */
const CHANGES_ITEMS = /^(note|diagram|widget|model|checklist|stroke|video|image|shape|frame|items|strokes|models)\./;

/** `carried`: items moved by the frame they're in, which a lock on them doesn't stop (items.update). */
async function handle(ws: WebSocket, msg: ClientMessage, carried?: ReadonlySet<string>): Promise<void> {
  if (msg.type === "hello") {
    // Signed in: the account's name, whatever the message says. Otherwise the typed name, unless it's an account's.
    const account = signedIn.get(ws);
    const author = account ? account.name : cleanAuthor(msg.author);
    if (!account && accounts.byName(author)) {
      throw new UserError(`“${author}” is the name of a signed-in account. Sign in to use it, or choose another name.`);
    }
    const color = cleanColor(msg.color);
    const canvas = msg.canvasId == null ? null : (canvases.get(String(msg.canvasId)) ?? "missing");
    const previous = rooms.get(ws);
    moveCursor(ws, null); // a second hello leaves the canvas it was on
    if (watching.delete(ws)) syncFeeds(); // and stops watching a feed
    authors.set(ws, author);
    if (canvas === "missing") {
      // Nowhere: no threads, no list of canvases, until a hello names a canvas that exists.
      rooms.delete(ws);
      if (previous) broadcastPresence(previous);
      send(ws, { type: "error", message: "That canvas doesn't exist.", code: "canvas-not-found" });
      return;
    }
    rooms.set(ws, canvas?.id ?? null);
    if (color && avatars.set(author, color)) broadcast({ type: "avatars", avatars: avatars.all() }, "everyone");
    else send(ws, { type: "avatars", avatars: avatars.all() });
    send(ws, { type: "accounts", accounts: accounts.public() });
    if (previous && previous !== canvas?.id) broadcastPresence(previous); // a second hello moved it
    if (canvas) {
      send(ws, {
        type: "snapshot",
        canvas,
        threads: store.list(canvas.id),
        notes: notes.live(canvas.id),
        diagrams: diagrams.live(canvas.id),
        widgets: widgets.live(canvas.id),
        models: models.live(canvas.id),
        checklists: checklists.live(canvas.id),
        strokes: strokes.live(canvas.id),
        videos: videos.live(canvas.id),
        images: images.live(canvas.id),
        assistants: assistants.live(canvas.id),
        shapes: shapes.live(canvas.id),
      });
      send(ws, typingMessage(canvas.id));
      const claimed = claims.on(canvas.id);
      if (claimed.length) send(ws, { type: "claims", claims: claimed });
      if (answerChanges.on(canvas.id).length) send(ws, undoableMessage(canvas.id));
      const here = [...rooms].filter(([, room]) => room === canvas.id).map(([client]) => client);
      send(ws, {
        type: "cursors",
        cursors: [...cursors.list(here, (client) => authors.get(client), ws), ...robots.cursorsOn(canvas.id), ...agents.cursorsOn(canvas.id)],
      });
      broadcastPresence(canvas.id); // starts the canvas's feeds, if they weren't running
      behind.delete(ws);
      for (const feedId of feedsOn(canvas.id)) sendFeedSnapshot(ws, feedId);
    } else {
      send(ws, { type: "canvases", canvases: summaries() });
    }
    return;
  }

  if (msg.type === "ping") return; // answered with "ok" by the caller
  const author = authors.get(ws);
  if (!author) throw new UserError("Say hello with a username first.");
  const changing = itemsChangedBy(msg).filter((id) => !carried?.has(id));
  if (changing.length > 0) refuseLocked(currentCanvas(ws), changing);

  switch (msg.type) {
    case "canvas.create": {
      if (canvases.size >= LIMITS.canvasesMax) throw new UserError("There are too many canvases to add another.");
      const canvas = createCanvas(author, cleanCanvasName(msg.name), cleanTemplate(msg.template), cleanRobots(msg.robots));
      await addTemplateThumbnail(canvas);
      await canvases.save(canvas);
      await seedCanvasChecklists(canvas);
      publish(ws, canvas.id, { type: "canvas.upsert", canvas }, cleanRequestId(msg.requestId));
      await record(canvas.id, "canvas.created", author, {}, canvas.createdAt);
      return;
    }
    case "canvas.copy": {
      if (canvases.size >= LIMITS.canvasesMax) throw new UserError("There are too many canvases to add another.");
      const from = requireCanvas(msg.canvasId);
      const canvas = copyCanvas(from, author);
      // The same items, so the same picture: the original's thumbnail, or else its type's.
      const picture = from.thumbnail ? await thumbnails.read(from.id, from.thumbnail.type).catch(() => null) : null;
      if (from.thumbnail && picture) {
        await thumbnails.save(canvas.id, from.thumbnail.type, picture);
        canvas.thumbnail = { ...from.thumbnail };
      } else await addTemplateThumbnail(canvas);
      await canvases.save(canvas);
      // Sticky notes, diagrams, widgets, models, videos, pictures (the same files) and strokes, with new ids; deleted ones aren't copied. Comments aren't either.
      // Checklists keep their ids, so a starting one stays where the kind's comments expect it; they're the copy's starting ones.
      const ids = new Map(checklists.live(from.id).map((c) => [c.id, c.id]));
      /** The copy's new id, remembered to hide and lock the same items in it. */
      const copyId = (id: string) => {
        const copy = randomUUID();
        ids.set(id, copy);
        return copy;
      };
      await checklists.seed(
        canvas.id,
        checklists.live(from.id).map((c) => ({ ...c, tasks: c.tasks.map((t) => ({ ...t })), canvasId: canvas.id, deletedAt: null, deletedBy: null })),
      );
      for (const stroke of strokes.live(from.id))
        await strokes.put({ ...stroke, id: copyId(stroke.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const note of notes.live(from.id)) await notes.put({ ...note, id: copyId(note.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const diagram of diagrams.live(from.id))
        await diagrams.put({ ...diagram, id: copyId(diagram.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const video of videos.live(from.id)) await videos.put({ ...video, id: copyId(video.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const image of images.live(from.id)) await images.put({ ...image, id: copyId(image.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const shape of shapes.live(from.id)) await shapes.put({ ...shape, id: copyId(shape.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const assistant of assistants.live(from.id))
        await assistants.put({
          ...assistant,
          messages: [...assistant.messages],
          pending: null,
          id: randomUUID(),
          canvasId: canvas.id,
          deletedAt: null,
          deletedBy: null,
        });
      for (const widget of widgets.live(from.id))
        await widgets.put({ ...widget, id: copyId(widget.id), canvasId: canvas.id, deletedAt: null, deletedBy: null });
      for (const model of models.live(from.id)) {
        if (model.assetId === PENDING_ASSET) continue; // still being made, for the original
        await models.put({
          ...model,
          job: null,
          shape: { ...model.shape },
          orientation: { ...model.orientation },
          materials: { ...model.materials },
          id: copyId(model.id),
          canvasId: canvas.id,
          deletedAt: null,
          deletedBy: null,
        });
      }
      const copied = (list: readonly string[]) => list.flatMap((id) => ids.get(id) ?? []);
      canvas.hiddenItems = copied(from.hiddenItems);
      canvas.lockedItems = copied(from.lockedItems);
      if (canvas.hiddenItems.length || canvas.lockedItems.length) await canvases.save(canvas);
      publish(ws, canvas.id, { type: "canvas.upsert", canvas }, cleanRequestId(msg.requestId));
      await record(canvas.id, "canvas.copied", author, { from: from.name }, canvas.createdAt);
      return;
    }
    case "canvas.rename": {
      const canvas = requireCanvas(msg.canvasId);
      const from = canvas.name;
      if (renameCanvas(canvas, author, cleanCanvasName(msg.name))) {
        await canvases.save(canvas);
        publish(ws, canvas.id, { type: "canvas.upsert", canvas }, cleanRequestId(msg.requestId));
        await record(canvas.id, "canvas.renamed", author, { from, to: canvas.name });
      }
      return;
    }
    case "canvas.options": {
      const canvas = requireCanvas(msg.canvasId);
      const options = cleanOptions(msg);
      // A picture of its own must have been uploaded first (POST /api/images), as for image.create.
      if (options.wallpaper && isWallpaperFile(options.wallpaper) && !(await uploads.has(options.wallpaper)))
        throw new UserError("That picture hasn't been uploaded. Choose it again.");
      const changes = setOptions(canvas, author, options);
      if (changes.length > 0) {
        await canvases.save(canvas);
        publish(ws, canvas.id, { type: "canvas.upsert", canvas }, cleanRequestId(msg.requestId));
        for (const { type, from, to } of changes) await record(canvas.id, type, author, type === "canvas.snap" ? { to } : { from, to });
      }
      return;
    }
    case "canvas.lock": {
      const canvas = requireCanvas(msg.canvasId);
      if (setLocked(canvas, author, msg.locked)) {
        await canvases.save(canvas);
        publish(ws, canvas.id, { type: "canvas.upsert", canvas }, cleanRequestId(msg.requestId));
        if (canvas.locked) clearTyping(canvas.id, canvas.createdBy); // others can't comment now
        await record(canvas.id, canvas.locked ? "canvas.locked" : "canvas.unlocked", author);
      }
      return;
    }
    case "canvas.delete": {
      const canvas = requireCanvas(msg.canvasId);
      requireOwner(canvas, author);
      const threads = store.list(canvas.id);
      await Promise.all(threads.map((t) => store.remove(t.id)));
      if (canvas.thumbnail) await thumbnails.remove(canvas.id, canvas.thumbnail.type);
      await history.remove(canvas.id);
      await trash.removeCanvas(canvas.id);
      await notes.remove(canvas.id);
      await diagrams.remove(canvas.id);
      await widgets.remove(canvas.id);
      await models.remove(canvas.id);
      await checklists.remove(canvas.id);
      await strokes.remove(canvas.id);
      await videos.remove(canvas.id);
      await images.remove(canvas.id); // their files go with the next prune, unless another canvas shows them
      await assistants.remove(canvas.id);
      await shapes.remove(canvas.id);
      await canvases.remove(canvas.id);
      broadcast({ type: "canvas.remove", canvasId: canvas.id, by: author }, canvas.id);
      // Everyone who had it open is now on no canvas: their next hello takes them elsewhere.
      for (const [client, room] of rooms) {
        if (room !== canvas.id) continue;
        setTyping(client, null);
        cursors.set(client, null); // nobody is left on the canvas to tell
        rooms.delete(client);
      }
      robots.stop(canvas.id);
      agents.forget(canvas.id);
      claims.forget(canvas.id);
      inbox.forget(canvas.id);
      lastBatches.forget(canvas.id);
      answerChanges.forget(canvas.id);
      syncFeeds();
      broadcastCanvases();
      return;
    }
    case "canvas.thumbnail": {
      // From someone on the canvas, who can change it: a picture of its items, not its comments.
      const canvas = requireCanvas(msg.canvasId);
      if (rooms.get(ws) !== canvas.id) throw new UserError("Open the canvas first.");
      requireUnlocked(canvas, author);
      const key = cleanThumbnailKey(msg.key);
      if (canvas.thumbnail?.key === key) return; // someone else sent this one first
      const { type, data } = cleanThumbnail(msg.image);
      await thumbnails.save(canvas.id, type, data, canvas.thumbnail?.type);
      canvas.thumbnail = { key, at: new Date().toISOString(), type };
      await canvases.save(canvas);
      publish(ws, canvas.id, { type: "canvas.upsert", canvas });
      return;
    }
    case "thread.create": {
      const canvas = currentCanvas(ws);
      if (store.size >= LIMITS.threadsMax) throw new UserError("There are too many comments to add another. Resolve or delete some threads first.");
      const thread = createThread(author, cleanBody(msg.body), cleanAnchor(msg.anchor), canvas);
      await store.save(thread);
      publish(ws, canvas.id, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      await record(canvas.id, "thread.created", author, about(thread), thread.createdAt);
      await summonFromComment(ws, thread, thread.comments[0]!, author);
      await queueAgentMentions(ws, thread, thread.comments[0]!, author);
      return;
    }
    case "comment.add": {
      const thread = requireThread(ws, msg.threadId);
      addComment(thread, author, cleanBody(msg.body), msg.parentId);
      await store.save(thread);
      publish(ws, thread.canvasId, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      setTyping(ws, null); // the comment has arrived, so stop showing "typing"
      const comment = thread.comments.at(-1)!;
      await record(thread.canvasId, "comment.added", author, { ...about(thread), to: excerpt(comment.body) }, comment.createdAt);
      await summonFromComment(ws, thread, comment, author);
      await queueAgentMentions(ws, thread, comment, author);
      return;
    }
    case "comment.edit": {
      const thread = requireThread(ws, msg.threadId);
      const body = cleanBody(msg.body);
      const comment = thread.comments.find((c) => c.id === msg.commentId);
      const before = comment?.editedAt;
      editComment(thread, author, msg.commentId, body);
      if (!comment || comment.editedAt === before) return; // unchanged
      await store.save(thread);
      publish(ws, thread.canvasId, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      await record(thread.canvasId, "comment.edited", author, { ...about(thread), to: excerpt(body) }, comment.editedAt ?? undefined);
      return;
    }
    case "thread.resolve": {
      const thread = requireThread(ws, msg.threadId);
      const was = thread.resolved;
      setResolved(thread, author, msg.resolved);
      if (thread.resolved === was) return; // already that way
      await store.save(thread);
      publish(ws, thread.canvasId, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      await record(thread.canvasId, thread.resolved ? "thread.resolved" : "thread.reopened", author, about(thread), thread.events.at(-1)!.at);
      return;
    }
    case "thread.move": {
      const thread = requireThread(ws, msg.threadId);
      const canvas = requireCanvas(thread.canvasId);
      const moved = moveThread(thread, canvas, author, cleanAnchor(msg.anchor));
      const requestId = cleanRequestId(msg.requestId);
      if (moved) {
        await store.save(thread);
        publish(ws, thread.canvasId, { type: "thread.upsert", thread }, requestId);
        await record(thread.canvasId, "thread.moved", author, about(thread), thread.events.at(-1)!.at);
      } else if (requestId) {
        send(ws, { type: "thread.upsert", thread, requestId }); // nothing changed for the others
      }
      return;
    }
    case "note.create": {
      const canvas = currentCanvas(ws);
      if (notes.count(canvas.id) >= LIMITS.notesMax) throw new UserError(`A canvas can hold at most ${LIMITS.notesMax} notes.`);
      const text = msg.text === undefined ? "" : cleanNoteText(msg.text);
      const note = createNote(canvas.id, author, cleanNoteCoordinate(msg.x), cleanNoteCoordinate(msg.y), cleanNoteColor(msg.color), text);
      note.z = topZ(canvas.id);
      await notes.put(note);
      publishNote(ws, { type: "note.upsert", note: publicNote(note) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "note.added", author, { noteId: note.id }, note.createdAt);
      return;
    }
    case "note.update": {
      const note = requireNote(ws, msg.noteId);
      const fields = cleanNoteFields(msg);
      const from = { x: note.x, y: note.y };
      const changes = updateNote(note, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "note.upsert", note: publicNote(note), requestId });
        return;
      }
      await notes.put(note);
      publishNote(ws, { type: "note.upsert", note: publicNote(note) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the note go with it.
        const moved = moveNoteThreads(store.list(note.canvasId), note.id, note.x - from.x, note.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, note.canvasId);
      }
      for (const change of changes) await recordNoteChange(note, change, author);
      return;
    }
    case "note.delete": {
      const note = requireNote(ws, msg.noteId);
      note.deletedAt = new Date().toISOString();
      note.deletedBy = author;
      await notes.put(note);
      publishNote(ws, { type: "note.remove", noteId: note.id, by: author }, cleanRequestId(msg.requestId));
      await record(note.canvasId, "note.deleted", author, { noteId: note.id, subject: noteSubject(note) }, note.deletedAt);
      return;
    }
    case "note.restore": {
      const canvas = currentCanvas(ws);
      const note = typeof msg.noteId === "string" ? notes.find(canvas.id, msg.noteId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (note && note.deletedAt === null) {
        if (requestId) send(ws, { type: "note.upsert", note: publicNote(note), requestId }); // already back
        return;
      }
      if (!note || !restorable(note)) throw new UserError("That note was deleted too long ago to bring back.");
      if (notes.count(canvas.id) >= LIMITS.notesMax) throw new UserError(`A canvas can hold at most ${LIMITS.notesMax} notes.`);
      note.deletedAt = null;
      note.deletedBy = null;
      await notes.put(note);
      publishNote(ws, { type: "note.upsert", note: publicNote(note) }, requestId);
      await record(canvas.id, "note.restored", author, { noteId: note.id, subject: noteSubject(note) });
      return;
    }
    case "checklist.create": {
      const canvas = currentCanvas(ws);
      if (checklists.count(canvas.id) >= LIMITS.checklistsMax) throw new UserError(`A canvas can hold at most ${LIMITS.checklistsMax} checklists.`);
      const place = { x: cleanNoteCoordinate(msg.x), y: cleanNoteCoordinate(msg.y), w: msg.w === undefined ? undefined : cleanChecklistWidth(msg.w) };
      const title = msg.title === undefined ? DEFAULT_CHECKLIST_TITLE : cleanChecklistTitle(msg.title);
      const checklist = createChecklist(canvas.id, author, place, title, msg.tasks === undefined ? [] : cleanNewTasks(msg.tasks));
      checklist.z = topZ(canvas.id);
      await checklists.put(checklist);
      publishChecklist(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "checklist.added", author, { checklistId: checklist.id, subject: checklistSubject(checklist) }, checklist.createdAt);
      return;
    }
    case "checklist.update": {
      const checklist = requireChecklist(ws, msg.checklistId);
      const fields = cleanChecklistFields(msg);
      const from = { x: checklist.x, y: checklist.y };
      const changes = updateChecklist(checklist, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist), requestId });
        return;
      }
      await checklists.put(checklist);
      publishChecklist(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the checklist go with it.
        const moved = moveNoteThreads(store.list(checklist.canvasId), checklist.id, checklist.x - from.x, checklist.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, checklist.canvasId);
      }
      for (const change of changes) await recordChecklistChange(checklist, change, author);
      return;
    }
    case "checklist.tick": {
      const checklist = requireChecklist(ws, msg.checklistId);
      const task = tickTask(checklist, msg.taskId, msg.done, author);
      const requestId = cleanRequestId(msg.requestId);
      if (!task) {
        if (requestId) send(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist), requestId });
        return;
      }
      await checklists.put(checklist);
      publishChecklist(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist) }, requestId);
      await record(
        checklist.canvasId,
        task.done ? "checklist.ticked" : "checklist.unticked",
        author,
        { checklistId: checklist.id, subject: checklistSubject(checklist), to: excerpt(task.text) },
        checklist.updatedAt,
      );
      return;
    }
    case "checklist.delete": {
      const checklist = requireChecklist(ws, msg.checklistId);
      checklist.deletedAt = new Date().toISOString();
      checklist.deletedBy = author;
      await checklists.put(checklist);
      publishChecklist(ws, { type: "checklist.remove", checklistId: checklist.id, by: author }, cleanRequestId(msg.requestId));
      await record(checklist.canvasId, "checklist.deleted", author, { checklistId: checklist.id, subject: checklistSubject(checklist) }, checklist.deletedAt);
      return;
    }
    case "checklist.restore": {
      const canvas = currentCanvas(ws);
      const checklist = typeof msg.checklistId === "string" ? checklists.find(canvas.id, msg.checklistId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (checklist && checklist.deletedAt === null) {
        if (requestId) send(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist), requestId }); // already back
        return;
      }
      if (!checklist || !restorable(checklist)) throw new UserError("That checklist was deleted too long ago to bring back.");
      if (checklists.count(canvas.id) >= LIMITS.checklistsMax) throw new UserError(`A canvas can hold at most ${LIMITS.checklistsMax} checklists.`);
      checklist.deletedAt = null;
      checklist.deletedBy = null;
      await checklists.put(checklist);
      publishChecklist(ws, { type: "checklist.upsert", checklist: publicChecklist(checklist) }, requestId);
      await record(canvas.id, "checklist.restored", author, { checklistId: checklist.id, subject: checklistSubject(checklist) });
      return;
    }
    case "stroke.create": {
      const canvas = currentCanvas(ws);
      if (strokes.count(canvas.id) >= LIMITS.strokesMax) throw new UserError(`A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes.`);
      const stroke = createStroke(canvas.id, author, cleanStrokePoints(msg.points), cleanStrokeColor(msg.color), cleanStrokeWidth(msg.width));
      stroke.z = topZ(canvas.id);
      await strokes.put(stroke);
      publishStroke(ws, { type: "stroke.upsert", stroke: publicStroke(stroke) }, cleanRequestId(msg.requestId));
      await recordStrokeChange(stroke, "added", author);
      return;
    }
    case "stroke.update": {
      const stroke = requireStroke(ws, msg.strokeId);
      const fields = cleanStrokeFields(msg);
      const changes = updateStroke(stroke, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "stroke.upsert", stroke: publicStroke(stroke), requestId });
        return;
      }
      await strokes.put(stroke);
      publishStroke(ws, { type: "stroke.upsert", stroke: publicStroke(stroke) }, requestId);
      for (const change of changes) await recordStrokeChange(stroke, change, author);
      return;
    }
    case "stroke.delete": {
      const stroke = requireStroke(ws, msg.strokeId);
      stroke.deletedAt = new Date().toISOString();
      stroke.deletedBy = author;
      await strokes.put(stroke);
      publishStroke(ws, { type: "stroke.remove", strokeId: stroke.id, by: author }, cleanRequestId(msg.requestId));
      await record(stroke.canvasId, "stroke.deleted", author, { strokeId: stroke.id }, stroke.deletedAt);
      return;
    }
    case "stroke.restore": {
      const canvas = currentCanvas(ws);
      const stroke = typeof msg.strokeId === "string" ? strokes.find(canvas.id, msg.strokeId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (stroke && stroke.deletedAt === null) {
        if (requestId) send(ws, { type: "stroke.upsert", stroke: publicStroke(stroke), requestId }); // already back
        return;
      }
      if (!stroke || !restorable(stroke)) throw new UserError("That highlighter stroke was deleted too long ago to bring back.");
      if (strokes.count(canvas.id) >= LIMITS.strokesMax) throw new UserError(`A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes.`);
      stroke.deletedAt = null;
      stroke.deletedBy = null;
      await strokes.put(stroke);
      publishStroke(ws, { type: "stroke.upsert", stroke: publicStroke(stroke) }, requestId);
      await record(canvas.id, "stroke.restored", author, { strokeId: stroke.id });
      return;
    }
    case "video.create": {
      const canvas = currentCanvas(ws);
      if (videos.count(canvas.id) >= LIMITS.videosMax) throw new UserError(`A canvas can hold at most ${LIMITS.videosMax} videos.`);
      const video = createVideo(canvas.id, author, cleanVideoFields(msg));
      video.z = topZ(canvas.id);
      await videos.put(video);
      publishVideo(ws, { type: "video.upsert", video: publicVideo(video) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "video.added", author, { videoId: video.id, subject: videoSubject(video) }, video.createdAt);
      return;
    }
    case "video.update": {
      const video = requireVideo(ws, msg.videoId);
      const fields = cleanVideoFields(msg);
      const from = { x: video.x, y: video.y };
      const changes = updateVideo(video, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "video.upsert", video: publicVideo(video), requestId });
        return;
      }
      await videos.put(video);
      publishVideo(ws, { type: "video.upsert", video: publicVideo(video) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the video go with it.
        const moved = moveNoteThreads(store.list(video.canvasId), video.id, video.x - from.x, video.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, video.canvasId);
      }
      for (const change of changes) await recordVideoChange(video, change, author);
      return;
    }
    case "video.delete": {
      const video = requireVideo(ws, msg.videoId);
      video.deletedAt = new Date().toISOString();
      video.deletedBy = author;
      await videos.put(video);
      publishVideo(ws, { type: "video.remove", videoId: video.id, by: author }, cleanRequestId(msg.requestId));
      await record(video.canvasId, "video.deleted", author, { videoId: video.id, subject: videoSubject(video) }, video.deletedAt);
      return;
    }
    case "video.restore": {
      const canvas = currentCanvas(ws);
      const video = typeof msg.videoId === "string" ? videos.find(canvas.id, msg.videoId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (video && video.deletedAt === null) {
        if (requestId) send(ws, { type: "video.upsert", video: publicVideo(video), requestId }); // already back
        return;
      }
      if (!video || !restorable(video)) throw new UserError("That video was deleted too long ago to bring back.");
      if (videos.count(canvas.id) >= LIMITS.videosMax) throw new UserError(`A canvas can hold at most ${LIMITS.videosMax} videos.`);
      video.deletedAt = null;
      video.deletedBy = null;
      await videos.put(video);
      publishVideo(ws, { type: "video.upsert", video: publicVideo(video) }, requestId);
      await record(canvas.id, "video.restored", author, { videoId: video.id, subject: videoSubject(video) });
      return;
    }
    case "image.create": {
      const canvas = currentCanvas(ws);
      if (images.count(canvas.id) >= LIMITS.imagesMax) throw new UserError(`A canvas can hold at most ${LIMITS.imagesMax} pictures.`);
      const image = createImage(canvas.id, author, cleanImageFields(msg));
      if (!(await uploads.has(image.file))) throw new UserError("That picture's upload is missing. Add it again.");
      image.z = topZ(canvas.id);
      await images.put(image);
      publishImage(ws, { type: "image.upsert", image: publicImage(image) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "image.added", author, { imageId: image.id, subject: image.name }, image.createdAt);
      return;
    }
    case "image.update": {
      const image = requireImage(ws, msg.imageId);
      const fields = cleanImageFields({ x: msg.x, y: msg.y, w: msg.w, h: msg.h, z: msg.z });
      const from = { x: image.x, y: image.y };
      const changes = updateImage(image, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "image.upsert", image: publicImage(image), requestId });
        return;
      }
      await images.put(image);
      publishImage(ws, { type: "image.upsert", image: publicImage(image) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the picture go with it.
        const moved = moveNoteThreads(store.list(image.canvasId), image.id, image.x - from.x, image.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, image.canvasId);
      }
      for (const change of changes) await recordImageChange(image, change, author);
      return;
    }
    case "image.delete": {
      const image = requireImage(ws, msg.imageId);
      image.deletedAt = new Date().toISOString();
      image.deletedBy = author;
      await images.put(image);
      publishImage(ws, { type: "image.remove", imageId: image.id, by: author }, cleanRequestId(msg.requestId));
      await record(image.canvasId, "image.deleted", author, { imageId: image.id, subject: image.name }, image.deletedAt);
      return;
    }
    case "image.restore": {
      const canvas = currentCanvas(ws);
      const image = typeof msg.imageId === "string" ? images.find(canvas.id, msg.imageId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (image && image.deletedAt === null) {
        if (requestId) send(ws, { type: "image.upsert", image: publicImage(image), requestId }); // already back
        return;
      }
      if (!image || !restorable(image)) throw new UserError("That picture was deleted too long ago to bring back.");
      if (images.count(canvas.id) >= LIMITS.imagesMax) throw new UserError(`A canvas can hold at most ${LIMITS.imagesMax} pictures.`);
      image.deletedAt = null;
      image.deletedBy = null;
      await images.put(image);
      publishImage(ws, { type: "image.upsert", image: publicImage(image) }, requestId);
      await record(canvas.id, "image.restored", author, { imageId: image.id, subject: image.name });
      return;
    }
    case "shape.create": {
      const canvas = currentCanvas(ws);
      if (shapes.count(canvas.id) >= LIMITS.shapesMax) throw new UserError(`A canvas can hold at most ${LIMITS.shapesMax} shapes.`);
      const type = cleanShapeType(msg.shapeType);
      const shape = createShape(canvas.id, author, type, cleanShapeFields(msg as unknown as Record<string, unknown>, type));
      shape.z = topZ(canvas.id);
      await shapes.put(shape);
      publishShape(ws, { type: "shape.upsert", shape: publicShape(shape) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "shape.added", author, { shapeId: shape.id, subject: excerpt(shapeSubject(shape)) }, shape.createdAt);
      return;
    }
    case "shape.update": {
      const shape = requireShape(ws, msg.shapeId);
      const fields = cleanShapeFields(msg as unknown as Record<string, unknown>, shape.type);
      const from = { x: shape.x, y: shape.y };
      const changes = updateShape(shape, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "shape.upsert", shape: publicShape(shape), requestId });
        return;
      }
      await shapes.put(shape);
      publishShape(ws, { type: "shape.upsert", shape: publicShape(shape) }, requestId);
      if (shape.x !== from.x || shape.y !== from.y) {
        // Comments pinned to the shape go with it.
        const moved = moveNoteThreads(store.list(shape.canvasId), shape.id, shape.x - from.x, shape.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, shape.canvasId);
      }
      for (const change of changes) await recordShapeChange(shape, change, author);
      return;
    }
    case "frame.layout": {
      const frame = requireShape(ws, msg.shapeId);
      if (frame.type !== "frame") throw new UserError("Only a frame has a layout.");
      const fields = cleanShapeFields({ layout: msg.layout, w: msg.w, h: msg.h }, "frame");
      if (fields.layout === undefined) throw new UserError("Say which layout, or none.");
      // Undo: what's in the frame goes back first, only that.
      const inside = new Set(frameContents(framedItems(frame.canvasId)).get(frame.id));
      for (const { id, x, y } of msg.items === undefined || (Array.isArray(msg.items) && msg.items.length === 0) ? [] : cleanPlacementChanges(msg.items)) {
        const found = inside.has(id) ? mcpItem(frame.canvasId, id) : undefined;
        if (found && x !== undefined)
          await layoutRun.run({ steps: null, laying: true, shown: [] }, () => applyItemChanges(author, frame.canvasId, found, { x, y }));
      }
      const changes = updateShape(frame, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length > 0) await shapes.put(frame);
      if (changes.length > 0) publishShape(ws, { type: "shape.upsert", shape: publicShape(frame) }, requestId);
      else if (requestId) send(ws, { type: "shape.upsert", shape: publicShape(frame), requestId });
      if (changes.includes("edited")) await recordShapeChange(frame, "edited", author);
      return;
    }
    case "shape.delete": {
      const shape = requireShape(ws, msg.shapeId);
      shape.deletedAt = new Date().toISOString();
      shape.deletedBy = author;
      await shapes.put(shape);
      publishShape(ws, { type: "shape.remove", shapeId: shape.id, by: author }, cleanRequestId(msg.requestId));
      await record(shape.canvasId, "shape.deleted", author, { shapeId: shape.id, subject: excerpt(shapeSubject(shape)) }, shape.deletedAt);
      return;
    }
    case "shape.restore": {
      const canvas = currentCanvas(ws);
      const shape = typeof msg.shapeId === "string" ? shapes.find(canvas.id, msg.shapeId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (shape && shape.deletedAt === null) {
        if (requestId) send(ws, { type: "shape.upsert", shape: publicShape(shape), requestId }); // already back
        return;
      }
      if (!shape || !restorable(shape)) throw new UserError("That shape was deleted too long ago to bring back.");
      if (shapes.count(canvas.id) >= LIMITS.shapesMax) throw new UserError(`A canvas can hold at most ${LIMITS.shapesMax} shapes.`);
      shape.deletedAt = null;
      shape.deletedBy = null;
      await shapes.put(shape);
      publishShape(ws, { type: "shape.upsert", shape: publicShape(shape) }, requestId);
      await record(canvas.id, "shape.restored", author, { shapeId: shape.id, subject: excerpt(shapeSubject(shape)) });
      return;
    }
    case "items.update": {
      const canvas = currentCanvas(ws);
      const changes = cleanPlacementChanges(msg.items);
      const withFrame = carriedWhileLocked(canvas, changes);
      const done = await forEachItem(changes, async (change) => {
        const found = itemKindOf(canvas.id, change.id);
        if (!found || found.deleted) return false;
        await handle(ws, updateMessage(found.kind, change), withFrame);
        return true;
      });
      if (done === 0) throw new UserError("Those items no longer exist.");
      return;
    }
    case "items.flags": {
      const canvas = currentCanvas(ws);
      const changed = setFlags(canvas, author, cleanFlagChanges(msg.items), (id) => mcpItem(canvas.id, id) !== undefined);
      const types = (Object.keys(changed) as (keyof FlagsChanged)[]).filter((type) => changed[type].length > 0);
      if (types.length === 0) return; // already so: answered with ok
      await canvases.save(canvas);
      publish(ws, canvas.id, { type: "canvas.upsert", canvas }, cleanRequestId(msg.requestId));
      for (const type of types) {
        const ids = changed[type];
        const subject = ids.length === 1 ? itemSubject(mcpItem(canvas.id, ids[0]!)!) : undefined;
        await record(canvas.id, type, author, { count: ids.length, ...(subject && { subject }) });
      }
      return;
    }
    case "items.delete":
    case "items.restore": {
      const canvas = currentCanvas(ws);
      const ids = cleanItemIds(msg.itemIds);
      const action = msg.type === "items.delete" ? "delete" : "restore";
      const done = await forEachItem(ids, async (id) => {
        const found = itemKindOf(canvas.id, id);
        if (!found || found.deleted === (action === "delete")) return false;
        await handle(ws, itemMessage(found.kind, action, id));
        return true;
      });
      if (done === 0 && action === "delete") throw new UserError("Those items no longer exist.");
      return;
    }
    case "assistant.create": {
      const canvas = currentCanvas(ws);
      if (assistants.count(canvas.id) >= LIMITS.assistantsMax) throw new UserError(`A canvas can hold at most ${LIMITS.assistantsMax} AI assistants.`);
      const assistant = createAssistant(canvas.id, author, cleanAssistantFields(msg));
      assistant.z = topZ(canvas.id);
      await assistants.put(assistant);
      publishAssistant(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "assistant.added", author, { assistantId: assistant.id, subject: assistantSubject(assistant) }, assistant.createdAt);
      return;
    }
    case "assistant.update": {
      const assistant = requireAssistant(ws, msg.assistantId);
      const fields = cleanAssistantFields(msg);
      const from = { x: assistant.x, y: assistant.y, provider: assistant.provider };
      const changes = updateAssistant(assistant, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant), requestId });
        return;
      }
      await assistants.put(assistant);
      publishAssistant(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the assistant go with it.
        const moved = moveNoteThreads(store.list(assistant.canvasId), assistant.id, assistant.x - from.x, assistant.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, assistant.canvasId);
      }
      for (const change of changes) await recordAssistantChange(assistant, change, author, from.provider);
      return;
    }
    case "assistant.delete": {
      const assistant = requireAssistant(ws, msg.assistantId);
      assistant.deletedAt = new Date().toISOString();
      assistant.deletedBy = author;
      await assistants.put(assistant);
      publishAssistant(ws, { type: "assistant.remove", assistantId: assistant.id, by: author }, cleanRequestId(msg.requestId));
      await record(assistant.canvasId, "assistant.deleted", author, { assistantId: assistant.id, subject: assistantSubject(assistant) }, assistant.deletedAt);
      return;
    }
    case "assistant.restore": {
      const canvas = currentCanvas(ws);
      const assistant = typeof msg.assistantId === "string" ? assistants.find(canvas.id, msg.assistantId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (assistant && assistant.deletedAt === null) {
        if (requestId) send(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant), requestId }); // already back
        return;
      }
      if (!assistant || !restorable(assistant)) throw new UserError("That assistant was deleted too long ago to bring back.");
      if (assistants.count(canvas.id) >= LIMITS.assistantsMax) throw new UserError(`A canvas can hold at most ${LIMITS.assistantsMax} AI assistants.`);
      assistant.deletedAt = null;
      assistant.deletedBy = null;
      await assistants.put(assistant);
      publishAssistant(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant) }, requestId);
      await record(canvas.id, "assistant.restored", author, { assistantId: assistant.id, subject: assistantSubject(assistant) });
      return;
    }
    case "assistant.ask": {
      const assistant = requireAssistant(ws, msg.assistantId);
      const question = cleanQuestion(msg.question);
      const { company, assistant: name } = AI_PROVIDER_INFO[assistant.provider];
      if (!apiKeys) throw new UserError("This server can't use API keys, so the assistant can't answer.");
      const account = signedIn.get(ws);
      if (!account) throw new UserError(`Sign in with Google or GitHub to ask ${name}, with your own ${company} API key.`);
      const key = apiKeys.get(account.id, assistant.provider);
      if (!key) throw new UserError(`Add your ${company} API key under API keys on the dashboard to ask ${name}.`);
      if (assistant.pending) throw new UserError(`${name} is still answering ${assistant.pending.by}. Ask when it's done.`);
      const at = new Date();
      addMessage(assistant, { role: "question", text: question, author }, at);
      assistant.pending = { by: author, at: at.toISOString() };
      await assistants.put(assistant);
      publishAssistant(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant) }, cleanRequestId(msg.requestId));
      await record(assistant.canvasId, "assistant.asked", author, {
        assistantId: assistant.id,
        subject: assistantSubject(assistant),
        to: question.length > 80 ? `${question.slice(0, 79)}…` : question,
      });
      void answerQuestion(assistant, account.id, key, author);
      return;
    }
    case "mention.stop": {
      const thread = requireThread(ws, msg.threadId);
      const whose = mentionTurns.stop(thread.id, author);
      if (whose !== null) throw new UserError(`Only ${whose} can stop their assistant here.`);
      const requestId = cleanRequestId(msg.requestId);
      if (requestId) send(ws, { type: "ok", requestId });
      return;
    }
    case "assistant.clear": {
      const assistant = requireAssistant(ws, msg.assistantId);
      const requestId = cleanRequestId(msg.requestId);
      if (assistant.messages.length === 0 && !assistant.pending) {
        if (requestId) send(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant), requestId });
        return;
      }
      assistant.messages = [];
      assistant.pending = null; // an answer still coming is dropped
      assistant.updatedBy = author;
      assistant.updatedAt = new Date().toISOString();
      await assistants.put(assistant);
      publishAssistant(ws, { type: "assistant.upsert", assistant: publicAssistant(assistant) }, requestId);
      await record(assistant.canvasId, "assistant.cleared", author, { assistantId: assistant.id, subject: assistantSubject(assistant) });
      return;
    }
    case "stroke.erase": {
      const canvas = currentCanvas(ws);
      const path = cleanStrokePoints(msg.path);
      const radius = cleanStrokeWidth(msg.radius);
      const now = new Date();
      const live = strokes.liveItems(canvas.id);
      // Worked out on copies, so a refusal (too many strokes) changes nothing. Locked strokes stay whole, and so do hidden ones, which nobody sees.
      const kept = new Set([...canvas.lockedItems, ...canvas.hiddenItems]);
      const { removed, added } = eraseStrokes(
        live.filter((s) => !kept.has(s.id)).map((s) => ({ ...s })),
        path,
        radius,
        author,
        now,
      );
      if (removed.length === 0) return; // touched nothing: answered with ok
      if (live.length - removed.length + added.length > LIMITS.strokesMax) {
        throw new UserError(`A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes: erasing there would cut too many in two.`);
      }
      const gone = new Set(removed.map((s) => s.id));
      const cut = live.filter((s) => gone.has(s.id));
      for (const stroke of cut) {
        stroke.deletedAt = now.toISOString();
        stroke.deletedBy = author;
      }
      await strokes.putAll(canvas.id, added);
      publishStroke(ws, { type: "strokes.change", strokes: added.map(publicStroke), removed: [...gone], by: author }, cleanRequestId(msg.requestId));
      await recordStrokeChange(cut[0]!, "erased", author, now.toISOString());
      return;
    }
    case "strokes.swap": {
      const canvas = currentCanvas(ws);
      const restore = cleanStrokeIds(msg.restore);
      const remove = cleanStrokeIds(msg.remove);
      const back = restore.map((id) => strokes.find(canvas.id, id)).filter((s): s is StoredStroke => !!s && s.deletedAt !== null && restorable(s));
      const away = remove.map((id) => strokes.find(canvas.id, id)).filter((s): s is StoredStroke => !!s && s.deletedAt === null);
      const tooOld = restore.some((id) => {
        const s = strokes.find(canvas.id, id);
        return !s || (s.deletedAt !== null && !restorable(s));
      });
      if (tooOld && back.length === 0) throw new UserError("Those highlighter strokes were erased too long ago to bring back.");
      if (back.length === 0 && away.length === 0) return; // already so: answered with ok
      if (strokes.count(canvas.id) + back.length - away.length > LIMITS.strokesMax) {
        throw new UserError(`A canvas can hold at most ${LIMITS.strokesMax} highlighter strokes.`);
      }
      const at = new Date().toISOString();
      for (const s of back) {
        s.deletedAt = null;
        s.deletedBy = null;
      }
      for (const s of away) {
        s.deletedAt = at;
        s.deletedBy = author;
      }
      await strokes.putAll(canvas.id, []);
      publishStroke(ws, { type: "strokes.change", strokes: back.map(publicStroke), removed: away.map((s) => s.id), by: author }, cleanRequestId(msg.requestId));
      // Undoing an erase brings strokes back; redoing it erases again.
      if (back.length > 0) await record(canvas.id, "stroke.restored", author, { strokeId: back[0]!.id }, at);
      else await recordStrokeChange(away[0]!, "erased", author, at);
      return;
    }
    case "diagram.create": {
      const canvas = currentCanvas(ws);
      if (diagrams.count(canvas.id) >= LIMITS.diagramsMax) throw new UserError(`A canvas can hold at most ${LIMITS.diagramsMax} diagrams.`);
      const diagram = createDiagram(canvas.id, author, cleanDiagramFields(msg));
      diagram.z = topZ(canvas.id);
      await diagrams.put(diagram);
      publishDiagram(ws, { type: "diagram.upsert", diagram: publicDiagram(diagram) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "diagram.added", author, { diagramId: diagram.id, subject: diagramSubject(diagram) }, diagram.createdAt);
      return;
    }
    case "diagram.update": {
      const diagram = requireDiagram(ws, msg.diagramId);
      const fields = cleanDiagramFields(msg);
      const from = { x: diagram.x, y: diagram.y };
      const changes = updateDiagram(diagram, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "diagram.upsert", diagram: publicDiagram(diagram), requestId });
        return;
      }
      await diagrams.put(diagram);
      publishDiagram(ws, { type: "diagram.upsert", diagram: publicDiagram(diagram) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the diagram go with it.
        const moved = moveNoteThreads(store.list(diagram.canvasId), diagram.id, diagram.x - from.x, diagram.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, diagram.canvasId);
      }
      for (const change of changes) await recordDiagramChange(diagram, change, author);
      return;
    }
    case "diagram.delete": {
      const diagram = requireDiagram(ws, msg.diagramId);
      diagram.deletedAt = new Date().toISOString();
      diagram.deletedBy = author;
      await diagrams.put(diagram);
      publishDiagram(ws, { type: "diagram.remove", diagramId: diagram.id, by: author }, cleanRequestId(msg.requestId));
      await record(diagram.canvasId, "diagram.deleted", author, { diagramId: diagram.id, subject: diagramSubject(diagram) }, diagram.deletedAt);
      return;
    }
    case "diagram.restore": {
      const canvas = currentCanvas(ws);
      const diagram = typeof msg.diagramId === "string" ? diagrams.find(canvas.id, msg.diagramId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (diagram && diagram.deletedAt === null) {
        if (requestId) send(ws, { type: "diagram.upsert", diagram: publicDiagram(diagram), requestId }); // already back
        return;
      }
      if (!diagram || !restorable(diagram)) throw new UserError("That diagram was deleted too long ago to bring back.");
      if (diagrams.count(canvas.id) >= LIMITS.diagramsMax) throw new UserError(`A canvas can hold at most ${LIMITS.diagramsMax} diagrams.`);
      diagram.deletedAt = null;
      diagram.deletedBy = null;
      await diagrams.put(diagram);
      publishDiagram(ws, { type: "diagram.upsert", diagram: publicDiagram(diagram) }, requestId);
      await record(canvas.id, "diagram.restored", author, { diagramId: diagram.id, subject: diagramSubject(diagram) });
      return;
    }
    case "widget.create": {
      const canvas = currentCanvas(ws);
      if (widgets.count(canvas.id) >= LIMITS.widgetsMax) throw new UserError(`A canvas can hold at most ${LIMITS.widgetsMax} widgets.`);
      const widget = createWidget(canvas.id, author, cleanWidgetFields(msg));
      const before = feedsOn(canvas.id);
      widget.z = topZ(canvas.id);
      await widgets.put(widget);
      publishWidget(ws, { type: "widget.upsert", widget: publicWidget(widget) }, cleanRequestId(msg.requestId));
      widgetsChanged(canvas.id, before);
      await record(canvas.id, "widget.added", author, { widgetId: widget.id, subject: excerpt(widgetSubject(widget)) }, widget.createdAt);
      return;
    }
    case "widget.update": {
      const widget = requireWidget(ws, msg.widgetId);
      const fields = cleanWidgetFields(msg);
      const from = { x: widget.x, y: widget.y };
      const before = feedsOn(widget.canvasId);
      const changes = updateWidget(widget, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "widget.upsert", widget: publicWidget(widget), requestId });
        return;
      }
      await widgets.put(widget);
      publishWidget(ws, { type: "widget.upsert", widget: publicWidget(widget) }, requestId);
      if (changes.includes("setup")) widgetsChanged(widget.canvasId, before);
      if (changes.includes("position")) {
        // Comments pinned to the widget go with it.
        const moved = moveNoteThreads(store.list(widget.canvasId), widget.id, widget.x - from.x, widget.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, widget.canvasId);
      }
      for (const change of changes) await recordWidgetChange(widget, change, author);
      return;
    }
    case "widget.delete": {
      const widget = requireWidget(ws, msg.widgetId);
      const before = feedsOn(widget.canvasId);
      widget.deletedAt = new Date().toISOString();
      widget.deletedBy = author;
      await widgets.put(widget);
      publishWidget(ws, { type: "widget.remove", widgetId: widget.id, by: author }, cleanRequestId(msg.requestId));
      widgetsChanged(widget.canvasId, before);
      await record(widget.canvasId, "widget.deleted", author, { widgetId: widget.id, subject: excerpt(widgetSubject(widget)) }, widget.deletedAt);
      return;
    }
    case "widget.restore": {
      const canvas = currentCanvas(ws);
      const widget = typeof msg.widgetId === "string" ? widgets.find(canvas.id, msg.widgetId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (widget && widget.deletedAt === null) {
        if (requestId) send(ws, { type: "widget.upsert", widget: publicWidget(widget), requestId }); // already back
        return;
      }
      if (!widget || !restorable(widget)) throw new UserError("That widget was deleted too long ago to bring back.");
      if (widgets.count(canvas.id) >= LIMITS.widgetsMax) throw new UserError(`A canvas can hold at most ${LIMITS.widgetsMax} widgets.`);
      const before = feedsOn(canvas.id);
      widget.deletedAt = null;
      widget.deletedBy = null;
      await widgets.put(widget);
      publishWidget(ws, { type: "widget.upsert", widget: publicWidget(widget) }, requestId);
      widgetsChanged(canvas.id, before);
      await record(canvas.id, "widget.restored", author, { widgetId: widget.id, subject: excerpt(widgetSubject(widget)) });
      return;
    }
    case "model.create": {
      const canvas = currentCanvas(ws);
      if (models.count(canvas.id) >= LIMITS.modelsMax) throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
      const fields = cleanModelFields(msg);
      await requireModelFile(fields.assetId);
      const model = createModel(canvas.id, author, fields);
      model.z = topZ(canvas.id);
      await models.put(model);
      publishModel(ws, { type: "model.upsert", model: publicModel(model) }, cleanRequestId(msg.requestId));
      await record(canvas.id, "model.added", author, { modelId: model.id, subject: modelSubject(model) }, model.createdAt);
      return;
    }
    case "model.update": {
      const fields = cleanModelFields(msg);
      await requireModelFile(fields.assetId);
      const model = requireModel(ws, msg.modelId);
      const from = { x: model.x, y: model.y };
      const changes = updateModel(model, fields, author);
      const requestId = cleanRequestId(msg.requestId);
      if (changes.length === 0) {
        if (requestId) send(ws, { type: "model.upsert", model: publicModel(model), requestId });
        return;
      }
      await models.put(model);
      publishModel(ws, { type: "model.upsert", model: publicModel(model) }, requestId);
      if (changes.includes("position")) {
        // Comments pinned to the model go with it.
        const moved = moveNoteThreads(store.list(model.canvasId), model.id, model.x - from.x, model.y - from.y);
        await Promise.all(moved.map((t) => store.save(t)));
        if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, model.canvasId);
      }
      for (const change of changes) await recordModelChange(model, change, author);
      return;
    }
    case "model.delete": {
      const model = requireModel(ws, msg.modelId);
      model.deletedAt = new Date().toISOString();
      model.deletedBy = author;
      await models.put(model);
      publishModel(ws, { type: "model.remove", modelId: model.id, by: author }, cleanRequestId(msg.requestId));
      await record(model.canvasId, "model.deleted", author, { modelId: model.id, subject: modelSubject(model) }, model.deletedAt);
      return;
    }
    case "model.restore": {
      const canvas = currentCanvas(ws);
      const model = typeof msg.modelId === "string" ? models.find(canvas.id, msg.modelId) : undefined;
      const requestId = cleanRequestId(msg.requestId);
      if (model && model.deletedAt === null) {
        if (requestId) send(ws, { type: "model.upsert", model: publicModel(model), requestId }); // already back
        return;
      }
      if (!model || !restorable(model)) throw new UserError("That model was deleted too long ago to bring back.");
      if (models.count(canvas.id) >= LIMITS.modelsMax) throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
      model.deletedAt = null;
      model.deletedBy = null;
      await models.put(model);
      publishModel(ws, { type: "model.upsert", model: publicModel(model) }, requestId);
      await record(canvas.id, "model.restored", author, { modelId: model.id, subject: modelSubject(model) });
      return;
    }
    case "model.extract": {
      const model = requireModel(ws, msg.modelId);
      const parts = extractModel(model, cleanExtractParts(msg.parts), author);
      if (models.count(model.canvasId) - 1 + parts.length > LIMITS.modelsMax)
        throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models: there's no room for this one's parts.`);
      const top = topZ(model.canvasId);
      parts.forEach((p, i) => (p.z = top + i));
      model.deletedAt = parts[0]!.createdAt;
      model.deletedBy = author;
      await models.putAll(model.canvasId, [model, ...parts]);
      publishModel(ws, { type: "models.change", models: parts.map(publicModel), removed: [model.id], by: author }, cleanRequestId(msg.requestId));
      await record(model.canvasId, "model.extracted", author, { modelId: model.id, subject: modelSubject(model) }, model.deletedAt);
      return;
    }
    case "models.swap": {
      const canvas = currentCanvas(ws);
      const restore = cleanModelIds(msg.restore);
      const remove = cleanModelIds(msg.remove);
      const back = restore.map((id) => models.find(canvas.id, id)).filter((m): m is StoredModel => !!m && m.deletedAt !== null && restorable(m));
      const away = remove.map((id) => models.find(canvas.id, id)).filter((m): m is StoredModel => !!m && m.deletedAt === null);
      const tooOld = restore.some((id) => {
        const m = models.find(canvas.id, id);
        return !m || (m.deletedAt !== null && !restorable(m));
      });
      if (tooOld && back.length === 0) throw new UserError("Those models were deleted too long ago to bring back.");
      if (back.length === 0 && away.length === 0) return; // already so: answered with ok
      if (models.count(canvas.id) + back.length - away.length > LIMITS.modelsMax) {
        throw new UserError(`A canvas can hold at most ${LIMITS.modelsMax} 3D models.`);
      }
      const at = new Date().toISOString();
      for (const m of back) {
        m.deletedAt = null;
        m.deletedBy = null;
      }
      for (const m of away) {
        m.deletedAt = at;
        m.deletedBy = author;
      }
      await models.putAll(canvas.id, []);
      publishModel(ws, { type: "models.change", models: back.map(publicModel), removed: away.map((m) => m.id), by: author }, cleanRequestId(msg.requestId));
      // Undoing an extraction brings the whole model back; redoing it takes the model apart again.
      // The model taken apart is the one nearest whole: a whole model, else a whole part, among what changed.
      const depth = (m: StoredModel) => (m.part === null ? 0 : m.piece === null ? 1 : 2);
      const changed = [...back, ...away].sort((a, b) => depth(a) - depth(b));
      const whole = changed.length > 1 && depth(changed[0]!) < depth(changed[1]!) ? changed[0] : undefined;
      if (whole && back.includes(whole)) await record(canvas.id, "model.restored", author, { modelId: whole.id, subject: modelSubject(whole) }, at);
      else if (whole) await record(canvas.id, "model.extracted", author, { modelId: whole.id, subject: modelSubject(whole) }, at);
      else if (back.length > 0) await record(canvas.id, "model.restored", author, { modelId: back[0]!.id, subject: modelSubject(back[0]!) }, at);
      else await record(canvas.id, "model.deleted", author, { modelId: away[0]!.id, subject: modelSubject(away[0]!) }, at);
      return;
    }
    case "feed.watch": {
      if (!rooms.has(ws)) throw new UserError("Open a canvas or the dashboard first.");
      const feedId = msg.feedId === null ? null : typeof msg.feedId === "string" ? msg.feedId : undefined;
      if (feedId === undefined || (feedId !== null && !feedInfo(feedId))) throw new UserError("There's no such feed.");
      watchFeed(ws, feedId);
      behind.get(ws)?.clear();
      if (feedId) sendFeedSnapshot(ws, feedId); // empty if the feed has only just started: its batches follow
      return;
    }
    case "history.get": {
      const canvasId = rooms.get(ws);
      if (!canvasId) throw new UserError("Open a canvas first.");
      const canvas = requireCanvas(canvasId);
      const { entries, since } = historyOf(canvas, store.list(canvas.id), await history.read(canvas.id));
      send(ws, { type: "history", entries, since, requestId: cleanRequestId(msg.requestId) });
      return;
    }
    case "agent.undo": {
      // Only your own assistant's: its changes are kept under your name, the token's owner's.
      const canvas = currentCanvas(ws);
      const result =
        typeof msg.commentId === "string"
          ? await undoAnswer(author, canvas.id, msg.commentId)
          : await undoBatch(author, canvas.id, { name: typeof msg.name === "string" ? msg.name : undefined });
      send(ws, { type: "agent.undone", undone: result.undone, skipped: result.skipped, requestId: cleanRequestId(msg.requestId) });
      return;
    }
    case "person.get": {
      // From a canvas, only what they did there; from the dashboard, everywhere.
      if (!rooms.has(ws)) throw new UserError("Open a canvas or the dashboard first.");
      const name = cleanShownName(msg.name); // an assistant too: its panel has its undo
      const canvasId = rooms.get(ws);
      const scope = canvasId ? [requireCanvas(canvasId)] : canvases.list();
      const sources = await Promise.all(scope.map(async (canvas) => ({ canvas, threads: store.list(canvas.id), recorded: await history.read(canvas.id) })));
      const here = onlineByCanvas();
      const online = canvases
        .list()
        .filter((c) => here.get(c.id)?.includes(name))
        .map((c) => ({ id: c.id, name: c.name }));
      send(ws, { type: "person", name, online, entries: personHistory(name, sources), requestId: cleanRequestId(msg.requestId) });
      return;
    }
    case "threads.resolve": {
      // Only threads on this canvas; others are skipped like missing ones. All in memory
      // first, in one go, so no other message lands between them; then saved.
      const canvas = currentCanvas(ws);
      const onCanvas = (id: string) => {
        const thread = store.get(id);
        return thread?.canvasId === canvas.id ? thread : undefined;
      };
      const resolved = msg.resolved !== false;
      const changed = resolveThreads(cleanThreadIds(msg.threadIds).map(onCanvas), author, resolved);
      await Promise.all(changed.map((thread) => store.save(thread)));
      const requestId = cleanRequestId(msg.requestId);
      if (changed.length > 0) {
        publish(ws, canvas.id, { type: "threads.upsert", threads: changed }, requestId);
        const at = changed[0]!.events.at(-1)!.at;
        if (changed.length === 1) await record(canvas.id, resolved ? "thread.resolved" : "thread.reopened", author, about(changed[0]!), at);
        else await record(canvas.id, resolved ? "threads.resolved" : "threads.reopened", author, { count: changed.length }, at);
      } else if (requestId) send(ws, { type: "threads.upsert", threads: [], requestId }); // nothing to tell the others
      return;
    }
    case "comment.like": {
      const thread = requireThread(ws, msg.threadId);
      toggleLike(thread, author, msg.commentId);
      await store.save(thread);
      publish(ws, thread.canvasId, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      return;
    }
    case "comment.delete": {
      const thread = requireThread(ws, msg.threadId);
      const fields = about(thread); // before the comment goes
      const { remains, trash: kept } = deleteCommentKeeping(thread, author, msg.commentId);
      if (!kept) return; // already deleted: nothing changed
      await trash.save(kept); // so undo can bring it back
      const requestId = cleanRequestId(msg.requestId);
      if (remains) {
        await store.save(thread);
        publish(ws, thread.canvasId, { type: "thread.upsert", thread }, requestId);
        await record(thread.canvasId, "comment.deleted", author, fields);
      } else {
        await store.remove(thread.id);
        publish(ws, thread.canvasId, { type: "thread.remove", threadId: thread.id, by: author }, requestId);
        await record(thread.canvasId, "thread.deleted", author, fields);
      }
      return;
    }
    case "comment.restore": {
      // The thread is on this canvas, or was (the delete removed it): look it up in what was kept.
      const canvas = currentCanvas(ws);
      const kept = typeof msg.commentId === "string" ? trash.get(msg.commentId) : undefined;
      if (kept && (kept.canvasId !== canvas.id || kept.threadId !== msg.threadId)) throw new UserError("That comment can no longer be brought back.");
      const existing = kept ? store.get(kept.threadId) : undefined;
      if (!existing && kept?.thread && store.size >= LIMITS.threadsMax) throw new UserError("There are too many comments to bring this thread back.");
      const thread = restoreComment(existing, kept, author);
      await store.save(thread);
      await trash.remove(kept!.id);
      publish(ws, canvas.id, { type: "thread.upsert", thread }, cleanRequestId(msg.requestId));
      await record(canvas.id, existing ? "comment.restored" : "thread.restored", author, about(thread));
      return;
    }
    case "typing": {
      // Ignore threads that don't exist here (e.g. deleted while someone was typing) rather than show an error.
      // On a locked canvas, only the owner can comment, so only they are shown typing.
      const thread = typeof msg.threadId === "string" ? store.get(msg.threadId) : undefined;
      const canvas = thread && thread.canvasId === rooms.get(ws) ? canvases.get(thread.canvasId) : undefined;
      const canType = canvas && (!canvas.locked || canvas.createdBy === author);
      setTyping(ws, canType ? thread!.id : null);
      return;
    }
    case "cursor":
      // Shown on read-only (locked) canvases too: it's presence, not a change.
      moveCursor(ws, cleanCursorPoint(msg.at));
      return;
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
  const accountId = sessionAccountId(req.headers.cookie, SESSION_SECRET);
  const account = accountId ? accounts.get(accountId) : undefined;
  if (account) signedIn.set(ws, account);
  alive.add(ws);
  ws.on("pong", () => alive.add(ws));
  send(ws, { type: "version", version: VERSION, release: RELEASE });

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
      if (kind === "cursors") return; // a signal: drop it rather than show an error
      const what = kind === "threads" ? "adding comments to new spots" : kind === "canvases" ? "creating canvases" : "doing that";
      return fail(`You're ${what} too quickly. Try again in ${allowed.retryAfterS} s.`);
    }
    // Every request gets one answer: if handling it sent nothing carrying its id, an "ok".
    const answers = answered.get(ws) ?? answered.set(ws, new Set()).get(ws)!;
    try {
      const [canvasId, author] = [rooms.get(ws), authors.get(ws)];
      if (canvasId && author && CHANGES_ITEMS.test(msg.type)) await withLayouts(author, canvasId, () => handle(ws, msg));
      else await handle(ws, msg);
      if (requestId && !answers.has(requestId)) send(ws, { type: "ok", requestId });
    } catch (err) {
      if (err instanceof UserError) return fail(err.message);
      console.error("Error handling message:", err);
      fail("Something went wrong on the server.");
    } finally {
      if (requestId) answers.delete(requestId);
    }
  });

  ws.on("close", () => {
    visitors.delete(ws);
    setTyping(ws, null);
    moveCursor(ws, null);
    cursors.forget(ws);
    const canvasId = rooms.get(ws);
    rooms.delete(ws);
    if (watching.delete(ws)) syncFeeds();
    signedIn.delete(ws);
    if (authors.delete(ws) && canvasId) broadcastPresence(canvasId);
  });
});

// Drop connections that stop answering pings (e.g. a laptop that went to sleep).
/** Uploaded files no picture uses are deleted this long after they were uploaded (a file is uploaded before its picture is added), checked this often. */
const UPLOAD_GRACE_MS = 6 * 60 * 60 * 1000;
const UPLOAD_PRUNE_EVERY_MS = 10 * 60 * 1000;
let uploadsPrunedAt = Date.now();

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
  uploadQuota.sweep();
  void trash.prune();
  void notes.prune();
  void diagrams.prune();
  void widgets.prune();
  void models.prune();
  void checklists.prune();
  void strokes.prune();
  void videos.prune();
  void images.prune();
  void assistants.prune();
  if (Date.now() - uploadsPrunedAt > UPLOAD_PRUNE_EVERY_MS) {
    uploadsPrunedAt = Date.now();
    uploads
      .prune(new Set([...images.files(), ...models.files(), ...wallpaperFiles(canvases.list())]), UPLOAD_GRACE_MS)
      .catch((err) => console.error("Couldn't prune uploaded pictures:", err));
  }
}, 30_000);

server.listen(PORT, () => {
  console.log(`canvas-comments listening on :${PORT} (${store.size} threads on ${canvases.size} canvases in ${DATA_ROOT})`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  clearInterval(heartbeat);
  robots.stopAll();
  clearInterval(agentSweep);
  feedHub.stopAll();
  for (const ws of wss.clients) ws.close(1012, "Server restarting");
  wss.close();
  server.close();
  await flushAll();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
