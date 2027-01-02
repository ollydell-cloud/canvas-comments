import { boundsOf } from "../shared/arrange.js";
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
  type NamedColour,
  type Shape,
  type Thread,
  type Typing,
  NOTE_SIZE,
  MODEL_DEFAULT_SIZE,
  type Point,
  type WorldBox,
  feedInfo,
  viewsFor,
  VIDEO_DEFAULT_SIZE,
  WIDGET_DEFAULT_SIZE,
  agentNameFor,
  type NewItemMessage,
  type Note,
  type OwnField,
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
import { HistoryStore, excerpt, historyOf, newEntry, personHistory } from "./history.js";
import { AvatarStore } from "./avatars.js";
import { type Account, AccountStore, configuredProviders, handleAuth, sessionAccountId } from "./auth.js";
import { Cursors, cleanCursorPoint } from "./cursors.js";
import { ROBOT_NAMES, Robots } from "./robots.js";
import { AgentPresence, AnswerChanges, LastBatches, agentStatus } from "./agents.js";
import { robotLines } from "./robotLines.js";
import { TEMPLATE_PLACEMENTS } from "../shared/canvasItems.js";
import { glbProblem } from "../shared/gltf.js";
import { DEFAULT_ORIENTATION, DEFAULT_SHAPE, PENDING_ASSET, keptFile, isGenerated, modelAsset } from "../shared/modelLibrary.js";
import { boxOfPoints, closedOutline, cornersOf, seenOutline, throughPoints } from "../shared/path.js";
import { FRAME_DEFAULT_SIZE } from "../shared/shapeLook.js";
import { textHeight, textWidths } from "../shared/textSize.js";
import { canStretch, Homes, type Join, layOut, newFrameSide, type LaidItem } from "../shared/autoLayout.js";
import { carried, frameContents, framesOf, type Shift } from "../shared/frames.js";
import { canvasFileName, canvasFileProblem } from "../shared/canvasFile.js";
import { type AddressOwner, FileAddresses, type OpenedCanvas, ReadFiles, readCanvasFile, wholeDocument, writeCanvasFile } from "./canvasFiles.js";
import { canvasSummaries, requireUnlocked, wallpaperFiles } from "./canvases.js";
import {
  AssistantStore,
  CanvasStore,
  ChecklistStore,
  DiagramStore,
  ModelStore,
  NoteStore,
  savingOnce,
  StrokeStore,
  ThreadStore,
  TrashStore,
  VideoStore,
  ImageStore,
  ShapeStore,
  WidgetStore,
} from "./store.js";
import { cleanImageFields, cleanImageName, createImage, IMAGE_RULES, imageFileType, publicImage, type StoredImage } from "./images.js";
import { itemsChangedBy, refuseLocked } from "./flags.js";
import { COPY_GAP, copyOfFrame, refuseTooManyLinks } from "./frameCopies.js";
import { ITEM_KINDS, type ItemKind, makeEach } from "./items.js";
import { findSpace } from "./layout.js";
import { cleanShapeFields, cleanShapePoints, cleanShapeType, createShape, publicShape, SHAPE_RULES, shapeBox, type StoredShape } from "./shapes.js";
import { IMAGE_CONTENT_TYPES, UploadStore, type UploadType } from "./uploads.js";
import { checkedPicture, cleanPictureLink, fetchPage, fetchPicture, fetchPictureOrDrawing, nameFromLink } from "./pictureFetch.js";
import { initialSize } from "../shared/pictures.js";
import { keepWithin, UploadQuota, waitWords } from "./uploadQuota.js";
import { cleanStrokeColor, cleanStrokePoints, cleanStrokeWidth, createStroke, publicStroke, type StoredStroke, STROKE_RULES } from "./strokes.js";
import {
  CHECKLIST_RULES,
  cleanChecklistTitle,
  cleanChecklistWidth,
  cleanNewTasks,
  createChecklist,
  DEFAULT_CHECKLIST_TITLE,
  publicChecklist,
  seedChecklists,
  type StoredChecklist,
} from "./checklists.js";
import { STARTING_CHECKLISTS, checklistHeight } from "../shared/checklist.js";
import { MODEL_RULES, type StoredModel, cleanModelFields, cleanModelName, createModel, modelSubject, publicModel, wholeLook } from "./models.js";
import { type StoredWidget, cleanWidgetFields, createWidget, publicWidget, WIDGET_RULES } from "./widgets.js";
import { FeedHub } from "./feeds/hub.js";
import { feedSources, keyedFeeds } from "./feeds/sources.js";
import { type FeedApiAnswer, FeedApis, isFeedApiPath } from "./feeds/apis.js";
import { bearer, isLocalFeed } from "./feeds/link.js";
import { type FeedRunner, RemoteFeeds, SplitFeeds } from "./feeds/remote.js";
import type { Presence } from "./feeds/presence.js";
import {
  type StoredNote,
  cleanNoteColor,
  cleanNoteCoordinate,
  cleanNoteText,
  createNote,
  moveNoteThreads,
  publicNote,
  restorable,
  NOTE_RULES,
} from "./notes.js";
import { cleanDiagramFields, createDiagram, DIAGRAM_RULES, publicDiagram, type StoredDiagram } from "./diagrams.js";
import { cleanVideoFields, createVideo, publicVideo, type StoredVideo, VIDEO_RULES } from "./videos.js";
import { type AssistantChanges, EDIT_WINDOW_MS, type ItemOutlet, pairedSize, type SharedKind, SharedItems, type StoredItem } from "./sharedItems.js";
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
import { type CanvasServer, handleCanvasMessage, isCanvasMessage, openCanvas } from "./canvasMessages.js";
import { colourNamed, editedColours, type Taking, withNamed } from "./colours.js";
import { type ColourServer, handleColourMessage, isColourMessage } from "./colourMessages.js";
import {
  COLOUR_FIELDS,
  withoutName,
  coloursAt,
  NAME_FIELD,
  nameOf,
  type OwnColoursPatch,
  patched,
  sameName,
  recoloured,
  sameOwn,
  withTheirNames,
} from "../shared/colours.js";
import { changeLink, type ComponentServer, handleComponentMessage, isComponentMessage, makeComponent, makeCopies } from "./componentMessages.js";
import { editsOf, newPart, refuseTrespass, restoredBy } from "./components.js";
import {
  componentsOn,
  type Edit,
  followed,
  inOrderOfUse,
  type Kind as ComponentItemKind,
  linkedParts,
  linkOf,
  needsOf,
  ownAfter,
  ownFieldsOf,
  reaches,
  sameValue,
  withLinks,
} from "../shared/components.js";
import { handleItemMessage, isItemMessage, type ItemServer } from "./itemMessages.js";
import { cleanRead, cleanReads, ReadStore } from "./reads.js";
import { newByCanvas, type Reads } from "../shared/newForYou.js";
import { aboutThread, handleThreadMessage, isThreadMessage, type ThreadServer } from "./threadMessages.js";
import { InTurn } from "./inTurn.js";
import { ModelJobs } from "./modelJobs.js";
import { MakerError, checkMakerKey, startModel } from "./modelMaker.js";
import { ApiKeyStore, MIN_SECRET_LENGTH, handleApiKeys } from "./apiKeys.js";
import { netSteps, unchangedSince, undoFields } from "./agentUndo.js";
import { AiError, type Answer, type Conversation, type ProviderTool, answer, checkKey } from "./aiProviders.js";
import { answerWithOllama, ollamaSettings } from "./ollama.js";
import { AI_PROVIDERS, AI_PROVIDER_INFO, type AiProvider, isKeyedAi } from "../shared/ai.js";
import { SECRETS_DIR } from "./backup.js";
import { TemplatePreviews, ThumbnailStore } from "./thumbnails.js";
import { canvasMeta, originOf, withPageMeta } from "./pageMeta.js";
import {
  canvasBoxes,
  type ChangedItem,
  handleMcp,
  type ItemChanges,
  type Into,
  type NewEntry,
  type NewItem,
  type ShapeStyle,
  PICTURES_MAX,
  type ReadyPicture,
  type ItemMove,
  itemView,
  type McpData,
  type McpWrites,
  refuseLook,
  type PinAt,
  pathCurves,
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
  createThread,
  setResolved,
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
const reads = new ReadStore(path.resolve(DATA_ROOT, "reads.json"));
const SESSION_SECRET = process.env.SESSION_SECRET;
/** What the browser may know of the environment (`GET /api/config`): public by nature. */
const KEYS_SECRET = process.env.KEYS_SECRET?.trim() ?? "";
if (KEYS_SECRET && KEYS_SECRET.length < MIN_SECRET_LENGTH) console.warn(`KEYS_SECRET is shorter than ${MIN_SECRET_LENGTH} characters: API keys are off.`);
// People's own AI API keys, encrypted, outside backups (apiKeys.ts); none without KEYS_SECRET.
const apiKeys = KEYS_SECRET.length >= MIN_SECRET_LENGTH ? new ApiKeyStore(path.resolve(DATA_ROOT, SECRETS_DIR, "api-keys.json"), KEYS_SECRET) : null;
await apiKeys?.load();
/** The Ollama whoever runs this server set up for everyone, if any (ollama.ts). */
const ollama = ollamaSettings();
/** Its processor time is the server's to give: with a way to sign in, only people who have may ask. */
const ollamaNeedsSignIn = SESSION_SECRET !== undefined && Object.keys(configuredProviders()).length > 0;
/** Times each account added an API key in the last hour (handleApiKeys). */
const recentKeyAdds = new Map<string, number[]>();
const CLIENT_CONFIG: ClientConfig = {
  // With a feeds service, the keys are its: it says which it has when the link opens (RemoteFeeds' keyedFeeds).
  keyedFeeds: FEEDS_URL ? [] : keyedFeeds(process.env),
  mapKey: process.env.CARTO_API_KEY?.trim() || null,
  apiKeys: apiKeys !== null,
  ollama: ollama && (ollamaNeedsSignIn ? "signed-in" : "anyone"),
};
// Personal access tokens for the MCP endpoint's write tools: hashes only (tokens.ts).
const tokens = new TokenStore(path.resolve(DATA_ROOT, "tokens.json"));
const flushAll = () =>
  Promise.all([
    store.flush(),
    canvases.flush(),
    avatars.flush(),
    accounts.flush(),
    reads.flush(),
    tokens.flush(),
    apiKeys?.flush(),
    history.flush(),
    trash.flush(),
  ]);
await avatars.load();
await accounts.load();
await reads.load();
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

/** Who an assistant's upload counts for, by the name it acts for. */
function uploaderOf(author: string): string {
  const account = accounts.byName(author);
  return account ? `account:${account.id}` : `name:${author}`;
}

/** What someone hears whose files for the day are used up, after "You've" or their name and "has". */
const quotaUsed = (retryAfterS: number) =>
  `added ${UPLOAD_QUOTA_MB} MB of files in the last day, the most one person can. Try again in ${waitWords(retryAfterS)}.`;

/** A request's whole body, or null once it has been answered: it's over `bytesMax`, or the browser went away. */
async function bodyOf(req: http.IncomingMessage, res: http.ServerResponse, bytesMax: number, tooBig: string): Promise<Buffer | null> {
  if (Number(req.headers["content-length"]) > bytesMax) {
    res.setHeader("connection", "close");
    sendJson(res, 413, { error: tooBig });
    return null;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > bytesMax) {
        res.setHeader("connection", "close");
        sendJson(res, 413, { error: tooBig });
        req.destroy();
        return null;
      }
      chunks.push(chunk);
    }
  } catch {
    return null;
  }
  return Buffer.concat(chunks);
}

/** Whether they may: if not, it's answered. */
function mayUseCanvasFiles(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const allowed = limiter.take(visitorAddress(req, ADDRESS_SOURCE), "canvasFiles");
  if (allowed.ok) return true;
  res.setHeader("retry-after", String(allowed.retryAfterS));
  sendJson(res, 429, { error: `Too many canvas files at once. Try again in ${allowed.retryAfterS} s.` });
  return false;
}

/** Files that have been read, waiting for canvas.open. */
const readFiles = new ReadFiles();

/**
 * Reads a canvas file without its pictures and 3D models, and answers { openId } for canvas.open. Only that makes the
 * canvas: a connection knows who someone is who only typed a name, and a request doesn't.
 */
async function takeCanvasFile(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const origin = originOf(req.headers);
  if (origin && req.headers.origin !== origin) return sendJson(res, 403, { error: "Not from this site." });
  if (!mayUseCanvasFiles(req, res)) return;
  const data = await bodyOf(req, res, LIMITS.canvasDocumentBytesMax, "That file has too much in it.");
  if (!data) return;
  try {
    let value: unknown;
    try {
      value = JSON.parse(data.toString("utf8"));
    } catch {
      throw new UserError("That isn't a canvas file, or it's damaged.");
    }
    sendJson(res, 200, { openId: readFiles.add(await readDocument(value), data.length) });
  } catch (err) {
    if (err instanceof UserError) return sendJson(res, 422, { error: err.message });
    console.error("Couldn't read a canvas file:", err);
    sendJson(res, 500, { error: "The file couldn't be read. Try again." });
  }
}

/** Reads a canvas file without its `files`, which must be here already. */
const readDocument = (value: unknown): Promise<OpenedCanvas> =>
  readCanvasFile(value, {
    make: (msg) => makeItem("", "", msg),
    boxes: (items) => boxesWith(items as McpItem[]),
    most: ROOM,
    hasUpload: (name) => uploads.has(name),
  });

/** Addresses that people's assistants can send a canvas file to (create_canvas_from_file). */
const fileAddresses = new FileAddresses();

/**
 * Makes a canvas from a whole file, as an assistant sends it for `author`: its pictures and 3D models are kept first, as any
 * upload is. Ones that are only links are left out: the server must have those.
 */
async function openWholeFile(value: unknown, author: string): Promise<Canvas> {
  const problem = canvasFileProblem(value);
  if (problem) throw new UserError(problem);
  const { files = {}, ...document } = value as Record<string, unknown>;
  if (typeof files !== "object" || files === null || Array.isArray(files)) throw new UserError("The file's files are its pictures and 3D models, by name.");
  const text = JSON.stringify(document);
  for (const [name, data] of Object.entries(files)) {
    const known = IMAGE_FILE.test(name) || GLB_FILE.test(name);
    if (!known || typeof data !== "string") throw new UserError(`"${name.slice(0, 80)}" in the file isn't a picture or 3D model.`);
    if (/^(https?:)?\//.test(data) || !text.includes(name.slice(0, name.indexOf("."))) || (await uploads.has(name))) continue;
    await keepFilePart(author, name, Buffer.from(data, "base64"));
  }
  const opened = await readDocument(document);
  limitWrite(author, "canvases"); // not for a file that was refused: it can be put right and sent again
  // Not part of what the assistant can undo: that's for changes on a canvas.
  const canvas = await actingAs.exit(() => openCanvas(CANVAS_SERVER, opened, author));
  broadcast({ type: "canvas.upsert", canvas }, canvas.id);
  broadcastCanvases();
  await record(canvas.id, "canvas.opened", author, {}, canvas.createdAt);
  return canvas;
}

/** Keeps one picture or 3D model of a file, which must be what its name says. */
async function keepFilePart(author: string, name: string, data: Buffer): Promise<void> {
  const kind = GLB_FILE.test(name) ? MODEL_UPLOAD : IMAGE_UPLOAD;
  const checked = data.length <= kind.bytesMax ? kind.check(data) : { problem: `${kind.many} can be at most ${kind.bytesMax / 1024 / 1024} MB.` };
  if ("problem" in checked) throw new UserError(`${name} in the file: ${checked.problem}`);
  if (UploadStore.nameOf(data, checked.type) !== name) throw new UserError(`${name} in the file isn't what its name says: it was changed or damaged.`);
  const kept = await keepWithin(uploadQuota, uploads, uploaderOf(author), data, checked.type);
  if (!kept.ok) throw new UserError(`${author} has ${quotaUsed(kept.retryAfterS)}`);
}

/** Takes a whole canvas file sent to an address made for a person's assistant, and answers the canvas made from it. */
async function takeWholeFile(req: http.IncomingMessage, res: http.ServerResponse, addressId: string): Promise<void> {
  if (!mayUseCanvasFiles(req, res)) return;
  const known = await fileAddresses.use(addressId, async ({ accountId, tokenId }: AddressOwner) => {
    const reply = (status: number, body: unknown) => {
      sendJson(res, status, body);
      return { opened: status === 200, answer: true };
    };
    const tooBig = `A file sent this way can be at most ${LIMITS.canvasFileWholeBytesMax / 1024 / 1024} MB. A person can open a larger one with Open a file… on the dashboard.`;
    const data = await bodyOf(req, res, LIMITS.canvasFileWholeBytesMax, tooBig);
    if (!data) return { opened: false, answer: true };
    // The token may have been revoked since.
    const author = tokens.list(accountId).some((t) => t.id === tokenId && t.scope === "edit") ? accounts.get(accountId)?.name : undefined;
    if (!author) return reply(401, { error: "The access token this address was made with doesn't work any more." });
    try {
      let value: unknown;
      try {
        value = JSON.parse(data.toString("utf8"));
      } catch {
        throw new UserError("That isn't a canvas file, or it's damaged. Send the file itself, unchanged, as the request's body.");
      }
      const { id, name } = await openWholeFile(value, author);
      return reply(200, { canvas: { id, name, url: `${originOf(req.headers) ?? ""}/c/${encodeURIComponent(id)}` } });
    } catch (err) {
      if (err instanceof UserError) return reply(422, { error: err.message });
      console.error("Couldn't open an assistant's canvas file:", err);
      return reply(500, { error: "The file couldn't be opened. Try again." });
    }
  });
  if (!known)
    sendJson(res, 404, { error: "This address doesn't work any more, or a file is being sent to it now. Ask create_canvas_from_file for a new one." });
}

/** A canvas and copies of its items, between two changes: a layout's items move together. Null if it's gone. */
const canvasNow = (canvasId: string) =>
  itemTurns.run(canvasId, async () => {
    const canvas = canvases.get(canvasId);
    return canvas ? structuredClone({ canvas, items: liveItems(canvasId) }) : null;
  });

/** Sends a canvas as a file: as it is now, whatever happens to it meanwhile. */
async function sendCanvasFile(req: http.IncomingMessage, res: http.ServerResponse, canvasId: string): Promise<void> {
  if (!canvases.get(canvasId)) return sendJson(res, 404, { error: "That canvas no longer exists." });
  if (!mayUseCanvasFiles(req, res)) return;
  try {
    const now = await canvasNow(canvasId);
    if (!now) return sendJson(res, 404, { error: "That canvas no longer exists." });
    const file = await writeCanvasFile(now.canvas, now.items, uploads);
    res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": file.length,
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(canvasFileName(now.canvas.name)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    if (req.method === "HEAD") return void res.end();
    await file.writeTo(res);
    res.end();
  } catch (err) {
    if (res.headersSent) return void res.destroy(); // cut off, so the browser knows it isn't whole
    if (err instanceof UserError) return sendJson(res, 422, { error: err.message });
    console.error("Couldn't write a canvas file:", err);
    sendJson(res, 500, { error: "The file couldn't be made. Try again." });
  }
}

/** Who a request's upload counts for: the account it's signed in with, or else its address. */
function uploaderFrom(req: http.IncomingMessage): string {
  const account = sessionAccountId(req.headers.cookie, SESSION_SECRET);
  return account ? `account:${account}` : `address:${visitorAddress(req, ADDRESS_SOURCE)}`;
}

/**
 * Keeps an uploaded file (UploadStore) and answers { file: <its name> }. From this site's pages
 * only, at most the kind's size, and only what its check takes. Anyone can upload, as anyone can
 * comment; adding the picture or model (image.create, model.create) is what checks the canvas.
 * Files nothing uses are deleted after a while (UploadStore.prune()).
 * Each person (a signed-in account, or else the visitor's address) may add UPLOAD_QUOTA_MB of new
 * files a day (uploadQuota); a file the server already has costs nothing.
 */
async function takeUpload(req: http.IncomingMessage, res: http.ServerResponse, kind: UploadKind, limit: "uploads" | "fileUploads"): Promise<void> {
  const origin = originOf(req.headers);
  if (origin && req.headers.origin !== origin) return sendJson(res, 403, { error: "Not from this site." });
  const allowed = limiter.take(visitorAddress(req, ADDRESS_SOURCE), limit);
  if (!allowed.ok) {
    res.setHeader("retry-after", String(allowed.retryAfterS));
    return sendJson(res, 429, { error: `Too many ${kind.one}s at once. Try again in ${allowed.retryAfterS} s.` });
  }
  const tooBig = `${kind.many} can be at most ${kind.bytesMax / 1024 / 1024} MB.`;
  const data = await bodyOf(req, res, kind.bytesMax, tooBig);
  if (!data) return;
  const checked = kind.check(data);
  if ("problem" in checked) return sendJson(res, 415, { error: checked.problem });
  const { type } = checked;
  try {
    const kept = await keepWithin(uploadQuota, uploads, uploaderFrom(req), data, type);
    if (kept.ok) return sendJson(res, 200, { file: kept.file });
    res.setHeader("retry-after", String(kept.retryAfterS));
    sendJson(res, 429, { error: `You've ${quotaUsed(kept.retryAfterS)}` });
  } catch (err) {
    console.error(`Couldn't save an uploaded ${kind.one}:`, err);
    sendJson(res, 500, { error: `The ${kind.one} couldn't be saved. Try again.` });
  }
}

/** The link in a request's `{ url }`, if it's from this site and within a limit; else null, and the request is answered. */
async function linkIn(req: http.IncomingMessage, res: http.ServerResponse, limit: "fileUploads" | "pages", what: "picture" | "page"): Promise<string | null> {
  const refuse = (status: number, error: string) => (sendJson(res, status, { error }), null);
  const origin = originOf(req.headers);
  if (origin && req.headers.origin !== origin) return refuse(403, "Not from this site.");
  const allowed = limiter.take(visitorAddress(req, ADDRESS_SOURCE), limit);
  if (!allowed.ok) {
    res.setHeader("retry-after", String(allowed.retryAfterS));
    return refuse(429, `Too many ${what}s at once. Try again in ${allowed.retryAfterS} s.`);
  }
  const body = await bodyOf(req, res, 10_000, "That link is too long.");
  if (!body) return null;
  let url: unknown;
  try {
    url = (JSON.parse(body.toString("utf8")) as { url?: unknown } | null)?.url;
  } catch {
    // not JSON: no link either
  }
  return typeof url === "string" ? url : refuse(422, `Give the ${what}'s link, as url.`);
}

/**
 * POST /api/pages/fetch, `{ url }`: a web page's code, for Add a web page to read in the browser, which can't fetch it
 * itself. Only what anyone would get: nothing about the person is sent along. Answered as JSON, so it's never shown as a page of this site.
 */
async function takePageLink(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const link = await linkIn(req, res, "pages", "page");
  if (link === null) return;
  try {
    sendJson(res, 200, await fetchPage(link));
  } catch (err) {
    if (err instanceof UserError) return sendJson(res, 422, { error: err.message });
    console.error("Couldn't fetch a web page:", err);
    sendJson(res, 500, { error: "The page couldn't be fetched. Try again." });
  }
}

/**
 * POST /api/images/fetch, `{ url }`: keeps a picture from another website, for a web page someone adds. The same checks as for
 * assistants' pictures (pictureFetch.ts), and counted like an upload. Answers `{ file }`, or `{ svg }`, a drawing's code, which isn't kept.
 */
async function takePictureLink(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const link = await linkIn(req, res, "fileUploads", "picture");
  if (link === null) return;
  try {
    const picture = await fetchPictureOrDrawing(link);
    if ("svg" in picture) return sendJson(res, 200, picture);
    const { data, type } = picture;
    const kept = await keepWithin(uploadQuota, uploads, uploaderFrom(req), data, type);
    if (kept.ok) return sendJson(res, 200, { file: kept.file });
    res.setHeader("retry-after", String(kept.retryAfterS));
    sendJson(res, 429, { error: `You've ${quotaUsed(kept.retryAfterS)}` });
  } catch (err) {
    if (err instanceof UserError) return sendJson(res, 422, { error: err.message });
    console.error("Couldn't keep a picture from a link:", err);
    sendJson(res, 500, { error: "The picture couldn't be saved. Try again." });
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
      check: (provider, key) => (isKeyedAi(provider) ? checkKey(provider, key) : checkMakerKey(key)),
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
  // Those of a canvas opened from a file come one after another, so they have a limit of their own.
  const uploadLimit = url.searchParams.get("for") === "canvas-file" ? "fileUploads" : "uploads";
  if (url.pathname === "/api/pages/fetch" && req.method === "POST") return takePageLink(req, res);
  if (url.pathname === "/api/images/fetch" && req.method === "POST") return takePictureLink(req, res);
  if (url.pathname === "/api/images" && req.method === "POST") return takeUpload(req, res, IMAGE_UPLOAD, uploadLimit);
  if (url.pathname === "/api/models" && req.method === "POST") return takeUpload(req, res, MODEL_UPLOAD, uploadLimit);
  // A canvas's file without its pictures and 3D models, which were sent before it: read, and kept for canvas.open.
  if (url.pathname === "/api/canvas-files" && req.method === "POST") return takeCanvasFile(req, res);
  // A whole one, from someone's assistant.
  const fileAddress = /^\/api\/canvas-files\/([\w-]{1,64})$/.exec(url.pathname);
  if (fileAddress && req.method === "POST") return takeWholeFile(req, res, fileAddress[1]!);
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

  // A canvas as one file, to keep or open elsewhere (canvasFiles.ts). Anyone who can open the canvas can have it.
  const canvasFile = /^\/api\/canvases\/([\w-]+)\/file$/.exec(url.pathname);
  if (canvasFile) return sendCanvasFile(req, res, canvasFile[1]!);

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
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: LIMITS.messageBytesMax, perMessageDeflate: { threshold: 1024 } });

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
  "canvas.open": "canvases",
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
  // items.create isn't counted: its size and each kind's most per canvas hold it back (DECISIONS.md, 151).
  "items.update": "notes", // one for the whole selection, as threads.resolve is one action
  "items.delete": "notes",
  "items.restore": "notes",
  "items.flags": "notes",
  "frame.layout": "notes",
  "frame.scale": "notes", // one, however many items are in it
  "colour.put": "notes", // sent when a colour being tried out rests
  "colour.delete": "notes",
  "component.make": "notes",
  "component.unmake": "notes",
  "component.copy": "notes", // one, as items.create is one change; how many a component can have holds it back
  "component.detach": "notes",
  "component.attach": "notes",
  "component.own": "notes",
  "assistant.create": "notes",
  "assistant.update": "notes",
  "assistant.delete": "notes",
  "assistant.restore": "notes",
  "assistant.clear": "notes",
  "mention.stop": "actions",
  "threads.read": "actions", // one for all of **Mark all as read**, and none for a thread with nothing new
  "assistant.ask": "actions",
  "feed.watch": "actions",
  "news.watch": "actions",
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
  newsChanged();
}

/** Who's on the index and wants to know what's new for them (news.watch): what they've read, null for an account's, and what they were last sent. */
const newsWatchers = new Map<WebSocket, { reads: Reads | null; sent: string }>();
let newsTimer: NodeJS.Timeout | null = null;

/** Tells them, if it changed. Many changes at once, such as people coming and going, are counted once. */
function newsChanged(): void {
  if (newsWatchers.size === 0) return;
  newsTimer ??= setTimeout(() => {
    newsTimer = null;
    const online = onlineByCanvas();
    for (const ws of newsWatchers.keys()) sendNews(ws, online);
  }, NEWS_WAIT_MS);
}
const NEWS_WAIT_MS = 50;

function sendNews(ws: WebSocket, online = onlineByCanvas(), requestId?: string): void {
  const watcher = newsWatchers.get(ws);
  const author = authors.get(ws);
  const reading = watcher && (watcher.reads ?? readsOf(ws));
  if (!author || !reading) return;
  const news = newByCanvas(author, canvases.list(), store.list(), online, reading);
  const sent = JSON.stringify(news);
  if (sent === watcher.sent && !requestId) return;
  watcher.sent = sent;
  send(ws, { type: "news", news, ...(requestId && { requestId }) });
}

/** What someone who signed in has read. */
function readsOf(ws: WebSocket): Reads | null {
  const account = signedIn.get(ws);
  return account ? reads.of(account.id) : null;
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
 * Runs a built-in assistant's answer as "Claude (for Ada)": it claims whatever it changes, and what its thread is
 * pinned to (claimForAnswer()), and lets go of them all when it's done, however it ends, or as soon as it's `stopped`.
 */
async function actAs<T>(canvasId: string, name: string, run: () => Promise<T>, stopped?: AbortSignal, changes?: BatchStep[][]): Promise<T> {
  const key = `answer:${randomUUID()}`;
  stopped?.addEventListener("abort", () => claims.release(canvasId, key), { once: true });
  try {
    return await actingAs.run({ name, key, canEdit: true, answering: true, changes }, run);
  } finally {
    claims.release(canvasId, key);
  }
}

/** Claims the item a thread is pinned to for the built-in assistant answering there. Only for one that can change it: others only read it. */
function claimForAnswer(canvasId: string, itemId: string): void {
  const acting = actingAs.getStore();
  if (acting?.key && acting.name) claimPinned(canvasId, itemId, { key: acting.key, name: acting.name });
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

/** The most items outlined one by one when an assistant changes them; more get one outline round them all. */
const FLASH_MAX = 50;

/** Shows an assistant's change to items (agentActed()): its pointer to the middle of the first, and each outlined. */
function agentShowed(canvasId: string, owner: string, verb: "adding" | "editing", changed: readonly McpItem[]): void {
  const run = layoutRun.getStore();
  // Once the layouts have put them in their places (withLayouts()).
  if (run && !run.laying) return void run.shown.push(() => agentShowed(canvasId, owner, verb, changed));
  const boxes = changed.map(boxOf);
  const status = agentStatus(
    verb,
    changed.map((f) => f.kind),
  );
  agentActed(canvasId, owner, middleOf(boxes[0]!), status, boxes.length > FLASH_MAX ? [boundsOf(boxes)!] : boxes);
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
    await record(canvas.id, "thread.created", author, aboutThread(thread), thread.createdAt);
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
    await record(thread.canvasId, "comment.added", author, { ...aboutThread(thread), to: excerpt(comment.body) }, comment.createdAt);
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
  openCanvasFile: (author, file) => openWholeFile(file, author),
  canvasFileAddress(author, tokenId) {
    const account = accounts.byName(author);
    if (!account) throw new UserError("Only a signed-in person's assistant can do this.");
    return fileAddresses.add({ accountId: account.id, tokenId });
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
    await record(thread.canvasId, thread.resolved ? "thread.resolved" : "thread.reopened", author, aboutThread(thread), thread.events.at(-1)!.at);
    agentActed(thread.canvasId, author, thread.anchor, thread.resolved ? "resolving a thread" : "reopening a thread");
    return thread;
  },
  async addNote(author, canvasId, text, x, y, color) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const made = await makeItem(canvas.id, author, { type: "note.create", x, y, color, text });
    await addMade(canvas.id, author, [made]);
    agentAdded(canvas.id, author, [made]);
    return mcpPublic(made).item as Note;
  },
  async addItem(author, canvasId, item, into) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const place = into && placeIn(layoutFrame(canvas.id, into));
    const made = await makeItem(canvas.id, author, await createMessage({ ...item, ...place }));
    fitNewTexts(canvas.id, [{ made, item }], joining(into, made.item.id, canvas.id) ?? NO_JOINS);
    await addMade(canvas.id, author, [made]);
    agentAdded(canvas.id, author, [made]);
    return mcpPublic(made);
  },
  async addItems(author, canvasId, entries) {
    // Not counted against the limit on changes: its size and each kind's most per canvas hold it back (DECISIONS.md, 151).
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const refs = new Map<string, McpItem>();
    const joins = new Map<string, Join>();
    const asked: { made: McpItem; item: NewItem }[] = [];
    const made = await makeEach(entries, async ({ item, into, ref }) => {
      if (ref !== undefined && refs.has(ref)) throw new UserError(`Another item has the ref ${ref} already.`);
      let frame: StoredShape | undefined;
      if (into) {
        const named = into.frame === undefined ? undefined : refs.get(into.frame);
        if (named && (named.kind !== "shape" || !named.item.layout)) throw new UserError(`${into.frame} isn't a frame with a layout.`);
        frame = named?.kind === "shape" ? named.item : layoutFrame(canvas.id, into);
      }
      const f = await makeItem(canvas.id, author, await createMessage({ ...item, ...(frame && placeIn(frame)) }));
      if (frame) joins.set(f.item.id, { frame: frame.id, index: into!.index });
      if (ref !== undefined) refs.set(ref, f);
      asked.push({ made: f, item });
      return f;
    });
    fitNewTexts(canvas.id, asked, joins);
    await addMade(canvas.id, author, made);
    agentAdded(canvas.id, author, made);
    return { items: made.map(mcpPublic), joins };
  },
  async makeComponent(author, canvasId, itemId) {
    limitWrite(author, "notes");
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const found = liveItem(canvas.id, itemId);
    if (found.kind !== "shape") throw new UserError("Only a frame can be a component. Put a frame round it first.");
    refuseLocked(canvas, [itemId]);
    claimToChange(canvas.id, author, [itemId]);
    const before = snapshot(found);
    if (await makeComponent(COMPONENT_SERVER, found.item, author)) {
      keepChange(canvas.id, author, [{ before, after: snapshot(found) }]);
      agentShowed(canvas.id, author, "editing", [found]);
    }
    const { inside, others } = componentsOn(framedItems(canvas.id), itemsOn(canvas.id)).contents.get(itemId)!;
    return { frame: publicShape(found.item), inside: inside.length, others };
  },
  async addCopies(author, canvasId, entries) {
    limitWrite(author, "notes"); // one, as for a person: how many a component can have holds it back
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const joins = new Map<string, Join>();
    const into = entries.map((entry) => {
      const frame = entry.into && layoutFrame(canvas.id, entry.into);
      if (frame) refuseInItself(frame, entry.component);
      return frame;
    });
    const places = entries.map(({ component, at, own, w }, i) => ({ shapeId: component, ...(at ?? placeIn(into[i]!)), own, w }));
    const { made, frames, first } = makeCopies(COMPONENT_SERVER, canvas.id, places, author);
    frames.forEach((f, i) => into[i] && joins.set(f.id, { frame: into[i].id, index: entries[i]!.into!.index }));
    const items = made as McpItem[];
    await addMade(canvas.id, author, items, { said: { type: "component.copied", fields: { shapeId: first.id, subject: SHAPE_RULES.subject(first) } } });
    agentAdded(canvas.id, author, items);
    return { copies: frames.map((f) => ({ frame: publicShape(f), items: partsList(f) })), joins };
  },
  async copyFrame(author, canvasId, frameId, wanted) {
    limitWrite(author, "notes"); // one, as for a paste: each kind's most per canvas holds it back
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    const found = liveItem(canvas.id, frameId);
    if (found.kind !== "shape" || found.item.type !== "frame") throw new UserError("Only a frame can be copied this way. Put a frame round the items first.");
    const items = itemsOn(canvas.id);
    const boxes = framedItems(canvas.id);
    const copies = await makeEach(
      wanted,
      async (copy) => {
        const made = copyOfFrame(found.item, copy, author, {
          items,
          boxes,
          hidden: new Set(canvas.hiddenItems),
          boxesOf: (some) => boxesWith(some as McpItem[]),
          change: (item, fields) => {
            const { x: _x, y: _y, ...own } = fields;
            refuseFields(item as McpItem, own);
            const { rules } = SHARED[item.kind] as SharedItems<StoredItem, Asker>;
            const stored = item.item as unknown as StoredItem;
            rules.update(stored, rules.fromAssistant(stored, own), author);
          },
          refuse: (edits) => void refuseTrespass(shapes.all(canvas.id), edits, (id) => items.get(id)),
          fit: (texts, before, after, joins) =>
            fitTexts(
              texts.map((shape) => ({ shape, given: { w: shape.w } })),
              before,
              after,
              joins,
            ),
        });
        if (copy.colours) made.frame.ownColours = patched(made.frame.ownColours, ownColoursOf(copy.colours, canvas.colours));
        return made;
      },
      "Copy",
    );
    // Beside the frame in one row, in free space.
    const sizes = copies.map(({ frame }) => boxOf({ kind: "shape", item: frame }));
    const width = sizes.reduce((sum, { w }) => sum + Math.ceil(w) + COPY_GAP, -COPY_GAP);
    const { x, y, w } = boxOf(found);
    const spot = findSpace(boxes, width, Math.max(...sizes.map((s) => s.h)), { x: x + w + COPY_GAP, y }, COPY_GAP);
    let left = spot.x;
    copies.forEach(({ items: made }, i) => {
      const [dx, dy] = [left - sizes[i]!.x, spot.y - sizes[i]!.y];
      for (const { item } of made) Object.assign(item, { x: tenth(item.x + dx), y: tenth(item.y + dy) });
      left = Math.ceil(left + sizes[i]!.w) + COPY_GAP;
    });
    const made = copies.flatMap((c) => c.items as McpItem[]);
    refuseTooManyLinks(made, items.values());
    await addMade(canvas.id, author, made);
    layoutRun.getStore()!.placed = boxesWith(made);
    agentAdded(canvas.id, author, made);
    return copies.map(({ frame, of }) => ({ frame: publicShape(frame), items: [...of].map(([id, from]) => ({ id, of: from })) }));
  },
  async setColours(author, canvasId, edits, wanted) {
    limitWrite(author, "notes"); // one, as for a person's change to one: what follows is worked out from it
    const canvas = requireCanvas(canvasId);
    requireUnlocked(canvas, author);
    // Everything that can be wrong first.
    const was = canvas.colours;
    const { colours, taking } = editedColours(was, edits, randomUUID);
    const frames = wanted.map(({ frame, colours: own }) => ({ found: requireFrame(canvas.id, frame), ownColours: ownColoursOf(own, colours) }));
    if (edits.length === 0 && frames.length === 0) throw new UserError("Say which colours to change: colours, frames, or both.");
    const ids = frames.map((f) => f.found.item.id);
    refuseLocked(canvas, ids);
    requireOwn(
      canvas.id,
      frames.map(({ found, ownColours }) => ({ id: found.item.id, fields: { ownColours } })),
    );
    const { takers, left } = takersOf(canvas, taking, colours);
    claimToChange(canvas.id, author, ids);

    const steps: BatchStep[] = [];
    const colourSteps = [...new Set([...was, ...colours].map((c) => c.id))].flatMap((id): ColourStep[] => {
      const [before, after] = [was, colours].map((list) => list.find((c) => c.id === id) ?? null) as [NamedColour | null, NamedColour | null];
      return sameColour(before, after) ? [] : [{ before, after }];
    });
    if (colourSteps.length > 0) await saveColours(canvas, colours, colourSteps, author);
    if (takers.size > 0) {
      for (const [item, names] of takers) {
        const before = snapshot({ kind: "shape", item });
        Object.assign(item, names);
        steps.push({ before, after: snapshot({ kind: "shape", item }) });
      }
      await sendShapes(canvas.id, [...takers.keys()], author);
    }
    for (const { found, ownColours } of frames) {
      const before = snapshot(found);
      if (await applyItemChanges(author, found, { ownColours })) steps.push({ before, after: snapshot(found) });
    }
    if (steps.length > 0 || colourSteps.length > 0) {
      coloursIn.set(steps, colourSteps);
      keepChange(canvas.id, author, steps);
      const shown = [...frames.map((f) => f.found), ...[...takers.keys()].map((item): McpItem => ({ kind: "shape", item }))];
      if (shown.length > 0) agentShowed(canvas.id, author, "editing", shown);
    }
    return { colours, named: takers.size, left };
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
      await withLayouts(author, canvas.id, async () => {
        requireCanvas(canvas.id); // its turn may have come later
        model.z = topZ(canvas.id);
        await models.put(model);
        broadcast({ type: "model.upsert", model: publicModel(model) }, canvas.id);
        await record(canvas.id, "model.added", author, { modelId: model.id, subject: modelSubject(model) }, model.createdAt);
        agentAdded(canvas.id, author, [{ kind: "model", item: model }]);
      });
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
    if (found.kind === "shape") changes = repathed(found.item, changes, !!into);
    const asked: Edit = { id: itemId, fields: SHARED[found.kind].rules.fromAssistant(found.item, changes), gone: into !== undefined };
    if (found.kind === "widget" && (changes.feed !== undefined || changes.key !== undefined)) refuseFeed(changes.feed ?? found.item.feedId, changes.key);
    if (found.kind === "model") refuseLook(newModel ?? found.item.assetId, changes.look);
    // A frame that's moved, not resized, takes what's in it along.
    const { x, y, w, h } = changes;
    const inside = x === undefined || y === undefined || w !== undefined || h !== undefined ? [] : withContents(canvas.id, [{ itemId, x, y }]).slice(1);
    const along = inside.map((m) => ({ id: m.itemId, fields: { x: m.x, y: m.y } }));
    requireOwn(canvas.id, [asked, ...along]);
    requireRoomToFollow(canvas.id, { moved: [{ id: itemId, x, y, w, h }, ...along.map((a) => ({ id: a.id, ...a.fields }))] });
    claimToChange(canvas.id, author, [itemId, ...inside.map((m) => m.itemId)]);
    const steps: BatchStep[] = [];
    const change = async (f: McpItem, to: ItemChanges) => {
      const before = snapshot(f);
      if (await applyItemChanges(author, f, to)) steps.push({ before, after: snapshot(f) });
    };
    try {
      await change(found, changes);
      for (const { itemId: id, x, y } of inside) await change(liveItem(canvas.id, id), { x, y });
    } finally {
      if (steps.length > 0) keepChange(canvas.id, author, steps);
    }
    if (steps.length > 0) agentShowed(canvas.id, author, "editing", [found]);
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
    const edits = moves.map(({ itemId: id, x, y, w, h }) => ({ id, fields: { x, y, w, h } }));
    requireOwn(canvas.id, edits);
    requireRoomToFollow(canvas.id, { moved: edits.map(({ id, fields }) => ({ id, ...fields })) });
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
        if (await applyItemChanges(author, f, { x: m.x, y: m.y, w: m.w, h: m.h })) steps.push({ before, after: snapshot(f) });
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
    requireOwn(
      canvas.id,
      ids.map((id) => ({ id, fields: { z: null } })), // any other layer
    );
    claimToChange(canvas.id, author, ids);
    ids.forEach(() => limitWrite(author, "notes"));
    // In the order given: the first ends up lowest of them, the last on top.
    const base = to === "front" ? topZ(canvas.id) : bottomZ(canvas.id) - ids.length;
    const steps: BatchStep[] = [];
    try {
      for (const [i, f] of found.entries()) {
        const before = snapshot(f);
        if (await applyItemChanges(author, f, { z: base + i })) steps.push({ before, after: snapshot(f) });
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
    limitWrite(author, "notes"); // one action, however many items, as a person's undo is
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
    requireOwn(
      canvas.id,
      ids.map((id) => ({ id, gone: true })),
    );
    claimToChange(canvas.id, author, ids);
    ids.forEach(() => limitWrite(author, "notes"));
    const boxes = (found as McpItem[]).map(boxOf); // where they were, for the outline
    const befores = (found as McpItem[]).map(snapshot);
    const deleted: { id: string; kind: McpItem["kind"] }[] = [];
    for (const f of found as McpItem[]) {
      await SHARED[f.kind].remove(f.item, author);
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
    requireRoomToFollow(canvas.id, { back: back.map((f) => f.item.id) });
    claimToChange(
      canvas.id,
      author,
      back.map((f) => f.item.id),
    );
    back.forEach(() => limitWrite(author, "notes"));
    const befores = back.map(snapshot);
    for (const f of back) await SHARED[f.kind].bringBack(f.item, author);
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

const tenth = (v: number) => Math.round(v * 10) / 10;

/** An item as it is once the layouts have made room. */
const asLaid = (changed: ChangedItem): ChangedItem => {
  const found = mcpItem(changed.item.canvasId, changed.item.id);
  return found ? mcpPublic(found) : changed;
};
const joining = (into: Into | undefined, itemId: string, canvasId: string): ReadonlyMap<string, Join> | undefined =>
  into && new Map([[itemId, { frame: layoutFrame(canvasId, into, into.frame ? undefined : itemId).id, index: into.index }]]);
const NO_JOINS: ReadonlyMap<string, Join> = new Map();
/** A linked copy's items, and what each stands for, its frame left out. */
const partsList = (copy: StoredShape) => Object.entries(copy.parts ?? {}).flatMap(([of, { id }]) => (id === copy.id ? [] : [{ id, of }]));
/** Refuses to put a linked copy in a frame that's in its own component, by a detour or not. */
function refuseInItself(frame: StoredShape, copied: string): void {
  const canvasId = frame.canvasId;
  const { contents } = componentsOn(framedItems(canvasId), itemsOn(canvasId));
  const uses = new Map([...contents].map(([id, c]) => [id, c.uses]));
  const component = shapes.find(canvasId, copied)?.copyOf ?? copied;
  const owner = framesOf(framedItems(canvasId));
  for (let id: string | undefined = frame.id; id !== undefined; id = owner.get(id))
    if (contents.has(id) && reaches(uses, component, id)) throw new UserError(IN_ITSELF);
}

/** How many pictures are fetched at once for one call. */
const FETCHES_AT_ONCE = 4;

/**
 * Has the server keep a copy of each picture assistants' new items link to: before the change takes its turn on the
 * canvas, so a slow website holds nobody up. All or none. A link to a picture kept here already, as get_canvas gives
 * them, needs no fetching. Files that end up unused are pruned.
 */
async function fetchPictures(author: string, canvasId: string, entries: readonly NewEntry[]): Promise<NewEntry[]> {
  const pictures = entries.flatMap(({ item }, i) => (item.kind === "image" ? [{ i, url: item.url }] : []));
  if (pictures.length === 0) return [...entries];
  const canvas = requireCanvas(canvasId);
  requireUnlocked(canvas, author);
  if (pictures.length > PICTURES_MAX) throw new UserError(`At most ${PICTURES_MAX} pictures at once.`);
  const room = LIMITS.imagesMax - images.count(canvas.id);
  if (pictures.length > room) throw new UserError(`A canvas can hold at most ${LIMITS.imagesMax} pictures: there's room for ${room} more.`);

  const links = [...new Set(pictures.map((p) => p.url))];
  const ready = new Map<string, ReadyPicture>();
  /** Says which item, when there are several. */
  const about = async <T>(link: string, run: () => T | Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof UserError) || entries.length === 1) throw err;
      throw new UserError(`Nothing was added. Item ${pictures.find((p) => p.url === link)!.i + 1} of ${entries.length}: ${err.message}`);
    }
  };
  const toFetch: string[] = [];
  for (const link of links) {
    const here = await about(link, () => pictureHere(canvasId, link));
    if (here) ready.set(link, here);
    else {
      await about(link, () => cleanPictureLink(link)); // all of them, before anything is fetched
      toFetch.push(link);
    }
  }
  for (const _link of toFetch) limitWrite(author, "uploads");
  let failed = false;
  const next = async () => {
    for (let link = toFetch.shift(); link !== undefined && !failed; link = toFetch.shift()) {
      const current = link;
      try {
        ready.set(current, await about(current, () => keepPicture(author, current)));
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: FETCHES_AT_ONCE }, next));
  return entries.map((entry) => (entry.item.kind === "image" ? { ...entry, item: { ...entry.item, ready: ready.get(entry.item.url)! } } : entry));
}

/** The picture a link of this app's own is for (`/api/images/<file>`, at any address: the file's name is its contents), or null for another link. */
async function pictureHere(canvasId: string, link: string): Promise<ReadyPicture | null> {
  const file = /^(?:https?:\/\/[^/?#]+)?\/api\/images\/([^/?#]+)$/.exec(link.trim())?.[1];
  if (!file || !IMAGE_FILE.test(file) || !(await uploads.has(file))) return null;
  const { width, height } = checkedPicture(await uploads.read(file));
  const known = images.live(canvasId).find((i) => i.file === file);
  return { file, width, height, name: known?.name ?? "Picture" };
}

/** Fetches a picture and keeps it, counted against its author's uploads for the day unless it's here already. */
async function keepPicture(author: string, link: string): Promise<ReadyPicture> {
  const { data, type, width, height } = await fetchPicture(link);
  const kept = await keepWithin(uploadQuota, uploads, uploaderOf(author), data, type);
  if (!kept.ok) throw new UserError(`${author} has ${quotaUsed(kept.retryAfterS)}`);
  return { file: kept.file, width, height, name: cleanImageName(nameFromLink(cleanPictureLink(link))) };
}

/** The writes that change items, each followed by the canvas's layouts (withLayouts()): a new one that does belongs here too. */
const MCP_WRITES: McpWrites = {
  ...WRITES,
  addNote: (author, canvasId, ...rest) => withLayouts(author, canvasId, () => WRITES.addNote(author, canvasId, ...rest)),
  addItem: async (author, canvasId, item, into) => {
    const [entry] = await fetchPictures(author, canvasId, [{ item }]);
    return asLaid(
      await withLayouts(
        author,
        canvasId,
        () => WRITES.addItem(author, canvasId, withStyle(canvasId, entry!.item), into),
        (added) => joining(into, added.item.id, canvasId) ?? NO_JOINS,
      ),
    );
  },
  addItems: async (author, canvasId, wanted) => {
    const entries = await fetchPictures(author, canvasId, wanted);
    const { items } = await withLayouts(
      author,
      canvasId,
      () =>
        WRITES.addItems(
          author,
          canvasId,
          entries.map((e) => ({ ...e, item: withStyle(canvasId, e.item) })),
        ),
      (added) => added.joins,
    );
    return { items: items.map(asLaid), joins: NO_JOINS };
  },
  makeComponent: (author, canvasId, itemId) => withLayouts(author, canvasId, () => WRITES.makeComponent(author, canvasId, itemId)),
  addCopies: async (author, canvasId, entries) => {
    const added = await withLayouts(
      author,
      canvasId,
      () => {
        const colours = canvases.get(canvasId)?.colours ?? [];
        return WRITES.addCopies(
          author,
          canvasId,
          entries.map((e) => ({ ...e, own: e.own.map((o) => ({ ...o, fields: withNamed(o.fields, colours) })) })),
        );
      },
      (result) => result.joins,
    );
    const now = added.copies.map(({ frame, items }) => ({
      frame: publicShape(shapes.find(canvasId, frame.id) ?? { ...frame, deletedAt: null, deletedBy: null }),
      items,
    }));
    return { copies: now, joins: NO_JOINS };
  },
  copyFrame: async (author, canvasId, frameId, wanted) =>
    (
      await withLayouts(author, canvasId, () =>
        WRITES.copyFrame(
          author,
          canvasId,
          frameId,
          wanted.map((c) => ({ ...c, changes: c.changes.map((change) => ({ ...change, fields: withStyle(canvasId, change.fields) })) })),
        ),
      )
    ).map(({ frame, items }) => ({
      frame: publicShape(shapes.find(canvasId, frame.id) ?? { ...frame, deletedAt: null, deletedBy: null }),
      items,
    })),
  setColours: (author, canvasId, edits, frames) => withLayouts(author, canvasId, () => WRITES.setColours(author, canvasId, edits, frames)),
  createModel: async (author, canvasId, wanted) => asLaid(await WRITES.createModel(author, canvasId, wanted)), // it runs its own, once the service has answered
  updateItem: async (author, canvasId, itemId, changes, into) =>
    asLaid(
      await withLayouts(
        author,
        canvasId,
        () => WRITES.updateItem(author, canvasId, itemId, withStyle(canvasId, changes), into),
        () => joining(into, itemId, canvasId) ?? NO_JOINS,
      ),
    ),
  deleteItems: (author, canvasId, ids) => withLayouts(author, canvasId, () => WRITES.deleteItems(author, canvasId, ids)),
  restoreItems: async (author, canvasId, ids) => (await withLayouts(author, canvasId, () => WRITES.restoreItems(author, canvasId, ids))).map(asLaid),
  moveItems: async (author, canvasId, moves) => (await withLayouts(author, canvasId, () => WRITES.moveItems(author, canvasId, moves))).map(asLaid),
  arrangeItems: async (author, canvasId, ids, to) => (await withLayouts(author, canvasId, () => WRITES.arrangeItems(author, canvasId, ids, to))).map(asLaid),
};

/** What an assistant gives an item, with colours it names (set_colours) as those. In the change's own turn, so they're there. */
function withStyle<T extends { style?: ShapeStyle } | object>(canvasId: string, given: T): T {
  const { style } = given as { style?: ShapeStyle };
  return style ? { ...given, style: withNamed(style, canvases.get(canvasId)?.colours ?? []) } : given;
}

/** An item of any kind as stored (deleted ones too), with its kind: what the MCP item tools change. */
type McpItem = {
  /** In a snapshot of an item of a linked copy: what was its own. */
  own?: readonly OwnField[];
} & (
  | { kind: "note"; item: StoredNote }
  | { kind: "checklist"; item: StoredChecklist }
  | { kind: "diagram"; item: StoredDiagram }
  | { kind: "shape"; item: StoredShape }
  | { kind: "image"; item: StoredImage }
  | { kind: "video"; item: StoredVideo }
  | { kind: "widget"; item: StoredWidget }
  | { kind: "model"; item: StoredModel }
  | { kind: "stroke"; item: StoredStroke }
);

/** Every kind that can be in a component: all but the canvas's assistants. */
const ITEM_KINDS_ALL = ["note", "checklist", "diagram", "shape", "image", "video", "widget", "model", "stroke"] as const satisfies readonly McpItem["kind"][];

/** Every item on a canvas, deleted ones too. */
const everything = (canvasId: string): McpItem[] => [
  ...notes.all(canvasId).map((item) => ({ kind: "note" as const, item })),
  ...checklists.all(canvasId).map((item) => ({ kind: "checklist" as const, item })),
  ...diagrams.all(canvasId).map((item) => ({ kind: "diagram" as const, item })),
  ...shapes.all(canvasId).map((item) => ({ kind: "shape" as const, item })),
  ...images.all(canvasId).map((item) => ({ kind: "image" as const, item })),
  ...videos.all(canvasId).map((item) => ({ kind: "video" as const, item })),
  ...widgets.all(canvasId).map((item) => ({ kind: "widget" as const, item })),
  ...models.all(canvasId).map((item) => ({ kind: "model" as const, item })),
  ...strokes.all(canvasId).map((item) => ({ kind: "stroke" as const, item })),
];
const liveItems = (canvasId: string): McpItem[] => everything(canvasId).filter((f) => f.item.deletedAt === null);
/** The items that aren't deleted, by id. */
const itemsOn = (canvasId: string): Map<string, McpItem> => new Map(liveItems(canvasId).map((f) => [f.item.id, f]));

/** These items' boxes for frames and layouts, with their links, as framedItems() has a canvas's. */
const boxesWith = (items: readonly McpItem[]): LaidItem[] =>
  withLinks(
    items.map((f): LaidItem => {
      const shape = f.kind === "shape" ? f.item : null;
      const frame = shape?.type === "frame";
      return {
        id: f.item.id,
        ...boxOf(f),
        frame,
        loose: f.kind === "stroke",
        stretchy: shape !== null && canStretch(shape),
        ...(frame && { layout: shape.layout, own: shape.ownSizes, scales: shape.scales, clips: shape.clips }),
      };
    }),
    items.flatMap((f) => (f.kind === "shape" ? [f.item] : [])),
  );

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
  note: { count: (c) => notes.count(c), max: NOTE_RULES.max, name: NOTE_RULES.plural },
  checklist: { count: (c) => checklists.count(c), max: CHECKLIST_RULES.max, name: CHECKLIST_RULES.plural },
  diagram: { count: (c) => diagrams.count(c), max: DIAGRAM_RULES.max, name: DIAGRAM_RULES.plural },
  shape: { count: (c) => shapes.count(c), max: SHAPE_RULES.max, name: SHAPE_RULES.plural },
  image: { count: (c) => images.count(c), max: IMAGE_RULES.max, name: IMAGE_RULES.plural },
  video: { count: (c) => videos.count(c), max: VIDEO_RULES.max, name: VIDEO_RULES.plural },
  widget: { count: (c) => widgets.count(c), max: WIDGET_RULES.max, name: WIDGET_RULES.plural },
  model: { count: (c) => models.count(c), max: MODEL_RULES.max, name: MODEL_RULES.plural },
  stroke: { count: (c) => strokes.count(c), max: STROKE_RULES.max, name: STROKE_RULES.plural },
};

/** Whose request a change answers. */
interface Asker {
  ws: WebSocket;
  requestId?: string;
}

/** Comments pinned to an item that moved by (dx, dy) go with it. */
async function movePinned(canvasId: string, itemId: string, dx: number, dy: number): Promise<void> {
  const moved = moveNoteThreads(store.list(canvasId), itemId, dx, dy);
  await Promise.all(moved.map((t) => store.save(t)));
  if (moved.length > 0) broadcast({ type: "threads.upsert", threads: moved }, canvasId);
}

/** How the shared path's changes reach people: the sender's copy carries the request id. */
const ITEM_OUTLET: ItemOutlet<Asker> = {
  publish(canvasId, msg, to) {
    broadcast(msg, canvasId, to?.requestId ? to.ws : undefined);
    this.answer(msg, to);
  },
  answer(msg, to) {
    if (to?.requestId) send(to.ws, { ...msg, requestId: to.requestId } as ServerMessage);
  },
  movePinned,
  record,
  lastRecorded: async (canvasId) => (await history.read(canvasId)).at(-1),
};

/** Notes what someone gives an item of a linked copy as its own (keepOwn()). */
const watch = (kind: McpItem["kind"]) => ({ changed: (before: McpItem["item"], item: McpItem["item"]) => keepOwn(kind, before, item) });
const sharedShapes = new SharedItems<StoredShape, Asker>(SHAPE_RULES, shapes, ITEM_OUTLET, undefined, watch("shape"));
const sharedModels = new SharedItems(MODEL_RULES, models, ITEM_OUTLET);

/** Every kind of item, changed, deleted and brought back in one place, by people and assistants alike (sharedItems.ts). */
const SHARED: Record<
  SharedKind,
  SharedItems<StoredImage | StoredVideo | StoredDiagram | StoredNote | StoredChecklist | StoredWidget | StoredStroke | StoredShape | StoredModel, Asker>
> = {
  image: new SharedItems(IMAGE_RULES, images, ITEM_OUTLET),
  video: new SharedItems(VIDEO_RULES, videos, ITEM_OUTLET),
  diagram: new SharedItems(DIAGRAM_RULES, diagrams, ITEM_OUTLET, undefined, watch("diagram")),
  note: new SharedItems(NOTE_RULES, notes, ITEM_OUTLET, undefined, watch("note")),
  checklist: new SharedItems(CHECKLIST_RULES, checklists, ITEM_OUTLET, undefined, watch("checklist")),
  stroke: new SharedItems(STROKE_RULES, strokes, ITEM_OUTLET, undefined, watch("stroke")),
  shape: sharedShapes,
  model: sharedModels,
  // Feeds only the changed widget showed stop, and ones new to the canvas start and are sent to everyone on it.
  widget: new SharedItems(WIDGET_RULES, widgets, ITEM_OUTLET, (canvasId) => {
    const before = feedsOn(canvasId);
    return () => widgetsChanged(canvasId, before);
  }),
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

/** A copy of an item as it is now, for undoing an assistant's change (lastBatches). */
const snapshot = (f: McpItem): McpItem => {
  const link = linkOf(shapes.all(f.item.canvasId), f.item.id);
  return structuredClone(link ? { ...f, own: link.copy.parts![link.of]!.own } : f);
};

/** The live item with this id on the canvas, or a UserError the assistant can read. */
function liveItem(canvasId: string, itemId: string): McpItem {
  const found = mcpItem(canvasId, itemId);
  if (!found || found.item.deletedAt !== null) throw new UserError(`There's no item with the id ${itemId} on this canvas. Use get_canvas to see them.`);
  return found;
}

/** Where an item put in a laid out frame starts: near its end, for the assistant's pointer. The layout does the rest. */
const placeIn = ({ x, y, w, h, layout }: StoredShape): Point =>
  layout!.direction === "row" ? { x: x + w, y: y + layout!.padding } : { x: x + layout!.padding, y: y + h };

/**
 * An assistant's change to a freeform shape, as the fields that draw it: new points say where it goes, unless a place or
 * size is given too (or it's `placed`, by a frame's layout), and it stays as smooth as it was unless it's told otherwise.
 */
function repathed(shape: StoredShape, changes: ItemChanges, placed: boolean): ItemChanges {
  const { points, smooth, corners, ...rest } = changes;
  if (shape.type !== "path") {
    if (smooth !== undefined || corners) throw new UserError("Only a freeform shape is smooth.");
    return changes;
  }
  const closed = rest.closed ?? shape.closed;
  const box = (path: ItemChanges): ItemChanges => {
    const { x, y, ...drawn } = path;
    return { ...drawn, ...(!placed && rest.x === undefined && { x, y }), ...rest };
  };
  // With as many points as before, the same ones stay sharp.
  const n = (points ?? shape.points!).length;
  const sharp = corners ?? (smooth === undefined && shape.curves && n === shape.points!.length ? cornersOf(shape) : undefined);
  const curved = smooth ?? (corners !== undefined || shape.curves !== null);
  if (points) {
    const curves = pathCurves(points, closed, curved, curved ? sharp : corners);
    return box({ ...boxOfPoints(points, curves), points, curves }); // one outline: new points take holes away
  }
  if (smooth === undefined && corners === undefined) return closed === shape.closed ? rest : box(closedOutline(shape, closed));
  const seen = seenOutline(shape);
  return box(throughPoints({ ...seen, curves: pathCurves(seen.points, closed, curved, corners, seen.starts) }, shape.rotation));
}

/** An assistant's new text box, when it doesn't say: at least this, and larger for words that need it (fitTexts()). */
const NEW_TEXT_SIZE = { w: 240, h: 48 };
/** One that lies in no frame gets no wider than this many times its font size, or its longest word. */
const NEW_TEXT_EMS = 20;

/**
 * Makes an assistant's new text boxes fit their words where it left out the width or height, before they're on the canvas:
 * in a column up to the frame's width, by itself up to NEW_TEXT_EMS, and then as high as its lines need. In a row the
 * width stays, as others share it. What layouts do with the new items is worked out first, as they may stretch them.
 */
function fitNewTexts(canvasId: string, asked: readonly { made: McpItem; item: NewItem }[], joins: ReadonlyMap<string, Join>): void {
  const open = asked.flatMap(({ made, item }) =>
    made.kind === "shape" && made.item.type === "text" && item.kind === "shape" && (item.w === undefined || item.h === undefined)
      ? [{ shape: made.item, given: item }]
      : [],
  );
  if (open.length === 0) return;
  for (const { shape, given } of open) if (given.w === undefined) shape.w = Math.max(shape.w, Math.min(textWidths(shape).word, LIMITS.shapeSizeMax));
  const before = framedItems(canvasId);
  fitTexts(open, before, [...before, ...asked.map(({ made }) => laidItem(made))], joins);
}

/** Makes text boxes fit their words, where a side isn't `given`. `before` and `after`: the items without and with them. */
function fitTexts(
  open: readonly { shape: StoredShape; given: { w?: number; h?: number } }[],
  before: readonly LaidItem[],
  after: readonly LaidItem[],
  joins: ReadonlyMap<string, Join>,
): void {
  if (open.length === 0) return;
  const laid = layOut(before, after, joins);
  const boxes = new Map(after.map((i) => [i.id, { ...i, ...laid.get(i.id)?.size }]));
  const owner = framesOf(after);
  for (const { shape, given } of open) {
    const frame = boxes.get(joins.get(shape.id)?.frame ?? owner.get(shape.id) ?? "");
    const layout = frame?.layout;
    const inner = layout?.direction === "column" && !layout.wrap ? frame!.w - 2 * layout.padding : 0;
    if (given.w === undefined) {
      const room = layout ? inner : frame ? frame.x + frame.w - shape.x : NEW_TEXT_EMS * shape.fontSize;
      shape.w = Math.max(shape.w, Math.min(textWidths(shape).whole, Math.floor(room)));
    }
    if (given.h !== undefined) continue;
    const width = layout ? Math.max(shape.w, boxes.get(shape.id)!.w) : shape.w;
    shape.h = Math.min(Math.max(shape.h, textHeight(shape, width)), LIMITS.shapeSizeMax);
  }
}

/** A new item that isn't on the canvas yet, as its layouts see it. */
const laidItem = (f: McpItem): LaidItem => ({
  id: f.item.id,
  ...boxOf(f),
  frame: f.kind === "shape" && f.item.type === "frame",
  ...(f.kind === "shape" && {
    stretchy: canStretch(f.item),
    layout: f.item.type === "frame" ? f.item.layout : null,
    own: f.item.ownSizes,
    scales: f.item.scales,
    clips: f.item.clips,
  }),
});

/** The message that would add an assistant's new item from the app, with the defaults the item tools give what's left out. */
async function createMessage(item: NewItem): Promise<NewItemMessage> {
  const { x, y } = item;
  switch (item.kind) {
    case "note":
      return { type: "note.create", x, y, color: item.color ?? "yellow", text: item.text };
    case "checklist":
      return { type: "checklist.create", x, y, w: item.w, title: item.title, tasks: item.tasks };
    case "diagram":
      return { type: "diagram.create", x, y, w: item.w, h: item.h, source: item.mermaid };
    case "shape": {
      const { style, text, layout, points, curves, starts, closed } = item;
      const shapeType = cleanShapeType(style?.shapeType ?? (points ? "path" : "rect"));
      if (shapeType === "path") {
        if (!points) throw new UserError("A path needs points: where it goes on the canvas, as x0, y0, x1, y1 and so on.");
        const clean = cleanShapePoints(points, curves, starts);
        const own = boxOfPoints(clean.points, clean.curves, clean.starts);
        return {
          ...style,
          type: "shape.create",
          shapeType,
          x,
          y,
          w: item.w ?? own.w,
          h: item.h ?? own.h,
          text,
          points,
          curves,
          starts,
          closed,
        } as NewItemMessage;
      }
      const side = layout ? newFrameSide(layout) : 0;
      const frameSize = layout ? { w: side, h: side } : FRAME_DEFAULT_SIZE;
      const size = shapeType === "text" ? NEW_TEXT_SIZE : shapeType === "line" ? { w: 200, h: 0 } : shapeType === "frame" ? frameSize : { w: 200, h: 120 };
      // Its look and layout are checked when it's made (cleanShapeFields()).
      return { ...style, type: "shape.create", shapeType, x, y, w: item.w ?? size.w, h: item.h ?? size.h, text, layout, points, closed } as NewItemMessage;
    }
    case "video":
      return { type: "video.create", x, y, url: item.url, ...pairedSize(VIDEO_DEFAULT_SIZE, item.w, item.h, true) };
    case "image": {
      const { file, width, height, name } = item.ready!; // fetched before the change took its turn
      return {
        type: "image.create",
        x,
        y,
        file,
        name: item.name ?? name,
        ...initialSize(width, height),
        ...pairedSize({ w: width, h: height }, item.w, item.h, true),
      };
    }
    case "widget": {
      refuseFeed(item.feed, item.key);
      const view = item.view ?? viewsFor(item.feed)[0]!;
      return { type: "widget.create", x, y, feedId: item.feed, view, key: item.key, ...pairedSize(WIDGET_DEFAULT_SIZE[view], item.w, item.h, false) };
    }
    case "model": {
      refuseLook(await cleanMcpModel(item.model), item.look);
      return {
        type: "model.create",
        assetId: item.model,
        x,
        y,
        ...pairedSize({ w: MODEL_DEFAULT_SIZE, h: MODEL_DEFAULT_SIZE }, item.w, item.h, true),
        ...wholeLook(item.look, { shape: DEFAULT_SHAPE, orientation: DEFAULT_ORIENTATION }),
      };
    }
  }
}

/** A new item from its kind's create message, by its kind's rules: made, but not on the canvas yet (addMade()). */
async function makeItem(canvasId: string, author: string, msg: NewItemMessage): Promise<McpItem> {
  switch (msg.type) {
    case "note.create": {
      const text = msg.text === undefined ? "" : cleanNoteText(msg.text);
      const note = createNote(canvasId, author, cleanNoteCoordinate(msg.x), cleanNoteCoordinate(msg.y), cleanNoteColor(msg.color), text);
      return { kind: "note", item: note };
    }
    case "checklist.create": {
      const place = { x: cleanNoteCoordinate(msg.x), y: cleanNoteCoordinate(msg.y), w: msg.w === undefined ? undefined : cleanChecklistWidth(msg.w) };
      const title = msg.title === undefined ? DEFAULT_CHECKLIST_TITLE : cleanChecklistTitle(msg.title);
      return { kind: "checklist", item: createChecklist(canvasId, author, place, title, msg.tasks === undefined ? [] : cleanNewTasks(msg.tasks)) };
    }
    case "diagram.create":
      return { kind: "diagram", item: createDiagram(canvasId, author, cleanDiagramFields(msg)) };
    case "shape.create": {
      const type = cleanShapeType(msg.shapeType);
      return { kind: "shape", item: createShape(canvasId, author, type, cleanShapeFields(msg as unknown as Record<string, unknown>, type)) };
    }
    case "image.create": {
      const image = createImage(canvasId, author, cleanImageFields(msg));
      if (!(await uploads.has(image.file))) throw new UserError("That picture's upload is missing. Add it again.");
      return { kind: "image", item: image };
    }
    case "video.create":
      return { kind: "video", item: createVideo(canvasId, author, cleanVideoFields(msg)) };
    case "widget.create":
      return { kind: "widget", item: createWidget(canvasId, author, cleanWidgetFields(msg)) };
    case "model.create": {
      const fields = cleanModelFields(msg);
      await requireModelFile(fields.assetId);
      return { kind: "model", item: createModel(canvasId, author, fields) };
    }
    case "stroke.create":
      return { kind: "stroke", item: createStroke(canvasId, author, cleanStrokePoints(msg.points), cleanStrokeColor(msg.color), cleanStrokeWidth(msg.width)) };
  }
}

/** Saves items of one kind on a canvas, in one write. */
function saveItems(canvasId: string, kind: McpItem["kind"], made: readonly McpItem[]): Promise<void> {
  const items = <K extends McpItem["kind"]>(k: K) => made.flatMap((f) => (f.kind === k ? [f.item as Extract<McpItem, { kind: K }>["item"]] : []));
  switch (kind) {
    case "note":
      return notes.putAll(canvasId, items(kind));
    case "checklist":
      return checklists.putAll(canvasId, items(kind));
    case "diagram":
      return diagrams.putAll(canvasId, items(kind));
    case "shape":
      return shapes.putAll(canvasId, items(kind));
    case "image":
      return images.putAll(canvasId, items(kind));
    case "video":
      return videos.putAll(canvasId, items(kind));
    case "widget":
      return widgets.putAll(canvasId, items(kind));
    case "model":
      return models.putAll(canvasId, items(kind));
    case "stroke":
      return strokes.putAll(canvasId, items(kind));
  }
}

/**
 * Puts new items (makeItem()) on a canvas, on top of the others in the order given, if there's room for them all: saved, sent to
 * everyone on it (`to`: whose request it answers, and whether that was items.create) and recorded. One is its kind's upsert; several are one
 * message, items.added, and one line in the history.
 */
async function addMade(
  canvasId: string,
  author: string,
  made: readonly McpItem[],
  to?: { ws?: WebSocket; requestId?: string; batch?: boolean; said?: { type: HistoryType; fields: Partial<HistoryEntry> } },
): Promise<void> {
  requireCanvas(canvasId); // making them may have waited
  const kinds = [...new Set(made.map((f) => f.kind))];
  for (const kind of kinds) {
    const { count, max, name } = ROOM[kind];
    const [here, adding] = [count(canvasId), made.filter((f) => f.kind === kind).length];
    if (here + adding <= max) continue;
    const room = made.length > 1 ? ` Nothing was added: there's room for ${Math.max(0, max - here)} more, not ${adding}.` : "";
    throw new UserError(`A canvas can hold at most ${max} ${name}.${room}`);
  }
  requireRoomToFollow(canvasId, { added: made });
  const feedsBefore = kinds.includes("widget") ? feedsOn(canvasId) : null;
  const top = topZ(canvasId);
  made.forEach((f, i) => (f.item.z = top + i));
  // All at once: each is in memory before anything waits, so nobody else can take their room.
  await Promise.all(kinds.map((kind) => saveItems(canvasId, kind, made)));
  const added = made.map(mcpPublic);
  const [first] = added;
  const msg = (
    added.length === 1 && !to?.batch ? { type: `${first!.kind}.upsert`, [first!.kind]: first!.item } : { type: "items.added", items: added }
  ) as ServerMessage;
  broadcast(msg, canvasId, to?.requestId ? to.ws : undefined);
  if (to?.requestId && to.ws) send(to.ws, { ...msg, requestId: to.requestId } as ServerMessage);
  if (feedsBefore) widgetsChanged(canvasId, feedsBefore);
  if (to?.said) return record(canvasId, to.said.type, author, to.said.fields, made[0]!.item.createdAt);
  if (made.length > 1) return record(canvasId, "items.added", author, { count: made.length }, made[0]!.item.createdAt);
  const f = made[0]!;
  if (f.kind === "stroke") return recordStroke(f.item, "stroke.added", author, f.item.createdAt); // lines drawn in a row are one entry
  const subject = f.kind === "note" ? undefined : SHARED[f.kind].rules.subject(f.item);
  await record(canvasId, `${f.kind}.added`, author, { [`${f.kind}Id`]: f.item.id, ...(subject !== undefined && { subject }) }, f.item.createdAt);
}

/** Refuses fields an item's kind doesn't have, so a mistake isn't silently ignored. */
function refuseFields(
  found: McpItem,
  fields: Partial<
    Record<
      | "w"
      | "h"
      | "text"
      | "color"
      | "title"
      | "tasks"
      | "mermaid"
      | "url"
      | "feed"
      | "view"
      | "key"
      | "style"
      | "ownColours"
      | "layout"
      | "points"
      | "curves"
      | "starts"
      | "closed"
      | "smooth"
      | "corners"
      | "model"
      | "look",
      unknown
    >
  >,
): void {
  const sized = ["w", "h"];
  const allowed = (<Record<McpItem["kind"], string[]>>{
    note: ["text", "color"],
    checklist: ["w", "title", "tasks"],
    diagram: ["w", "h", "mermaid"],
    shape: ["w", "h", "text", "style", "ownColours", "layout", "points", "curves", "starts", "closed", "smooth", "corners"],
    image: sized,
    video: ["w", "h", "url"],
    widget: ["w", "h", "feed", "view", "key"],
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

/** Refuses an assistant a feed that would never show anything here, or one thing of it that it hasn't got: a person sees only what there is. */
function refuseFeed(feedId: string, key: string | null | undefined): void {
  const feed = feedInfo(feedId);
  if (!feed) throw new UserError(`There's no feed "${feedId}". Use list_feeds to see the ids.`);
  if (feed.needsKey && !CLIENT_CONFIG.keyedFeeds.includes(feedId))
    throw new UserError(`${feed.name} isn't set up on this server. Use list_feeds to see what is.`);
  if (key == null || feed.keys?.includes(key)) return;
  throw new UserError(feed.keys ? `${feed.name} has no "${key}", only ${feed.keys.join(", ")}.` : `${feed.name} has no key to choose: leave key out.`);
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
  async made(model) {
    await record(model.canvasId, "model.generated", model.createdBy, { modelId: model.id, subject: modelSubject(model) });
    await withLayouts(model.createdBy, model.canvasId, async () => {}); // linked copies of a component it's in get it now
  },
});
modelJobs.resume(models.unfinished());

/** An item as an assistant's change left it, for undoing that: a 3D model that was still being made then and has come along since, or a shape whose named colour is another now, isn't changed by anyone. */
function asMade(after: McpItem, current: McpItem): McpItem["item"] {
  if (after.kind === "shape" && current.kind === "shape") return { ...after.item, ...withTheirNames(after.item, current.item) };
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
 * Changes some of a live item's fields, as `author`, with the same rules, saving, broadcast,
 * pinned-comment moves and history as its WebSocket update. True if anything changed. For update_item, move_items, arrange_items and undo.
 */
async function applyItemChanges(author: string, found: McpItem, changes: AssistantChanges): Promise<boolean> {
  const { x: _x, y: _y, z: _z, part: _part, piece: _piece, ...own } = changes; // every kind has a place and a layer; only undo gives a part
  refuseFields(found, own);
  return SHARED[found.kind].change(found.item, changes, author);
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
interface LayoutRun {
  steps: BatchStep[] | null;
  laying: boolean;
  shown: (() => void)[];
  /** Linked copies whose own words or link changed, sent with what follows. */
  links: Set<StoredShape>;
  /** New items that are laid out already: where they lie is where they stay, as for those that were here before. */
  placed?: LaidItem[];
}
const layoutRun = new AsyncLocalStorage<LayoutRun>();

/** A canvas's items for its layouts, and to settle what's in which frame; or null when it has no frames: then there's nothing to do. */
const laidItems = (canvasId: string): LaidItem[] | null => (shapes.live(canvasId).some((s) => s.type === "frame") ? framedItems(canvasId) : null);

/**
 * Makes a change (`run`), then has the canvas's layouts arrange their frames again, as `author`: every change to
 * items goes through here once, from the app (the message handler) and from assistants (MCP_WRITES), one at a time for each
 * canvas. So `run` mustn't wait for anything slow, such as another service. `joins`: items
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
  return itemTurns.run(canvasId, () => layingOut(author, canvasId, run, joins, undoing));
}

/** One change to a canvas's items at a time (InTurn): each is worked out from where the one before left them. */
const itemTurns = new InTurn();

/** withLayouts(), when it's this change's turn. */
async function layingOut<T>(
  author: string,
  canvasId: string,
  run: () => Promise<T>,
  joins: ((result: T) => ReadonlyMap<string, Join>) | undefined,
  undoing: boolean,
): Promise<T> {
  const before = laidItems(canvasId);
  const change: LayoutRun = { steps: null, laying: false, shown: [], links: new Set() };
  return layoutRun.run(change, async () => {
    let into: ReadonlyMap<string, Join> | undefined;
    try {
      const result = await run();
      into = joins?.(result);
      return result;
    } finally {
      change.laying = true;
      const known = change.placed ? [...(before ?? []), ...change.placed] : before;
      const moved = await relayout(author, canvasId, known, into);
      // Linked copies follow once their components are laid out. A copy that got larger makes room for itself in a layout round it.
      for (let n = 0; n < FOLLOW_ROUNDS; n++) {
        const laid = laidItems(canvasId);
        if (!(await followOriginals(author, canvasId, change.links))) break;
        change.links.clear();
        moved.push(...(await relayout(author, canvasId, laid, undefined)));
      }
      if (moved.length > 0 && actingAs.getStore() && !undoing) keepLaid(canvasId, author, change.steps, moved);
      // Once all is where it ends up: which frame it's in can say what a named colour is.
      await followColours(author, canvasId);
      for (const show of change.shown) show();
    }
  });
}

/** Where each canvas's items lay in laid out frames before they were moved or deleted, so undoing that is exact. In memory only: without it, they go by where they lie. */
const layoutHomes = new Map<string, Homes>();

/** Moves and resizes what the layouts say, without a line in the history for each. */
async function relayout(author: string, canvasId: string, before: LaidItem[] | null, joins: ReadonlyMap<string, Join> | undefined): Promise<BatchStep[]> {
  // Also when the last layout has just gone: what it stretched gets its own size back.
  const after = laidItems(canvasId) ?? (before && framedItems(canvasId));
  if (!after) return [];
  let homes = layoutHomes.get(canvasId);
  if (!homes) layoutHomes.set(canvasId, (homes = new Homes()));
  if (before) homes.record(before, after);
  const moved: BatchStep[] = [];
  for (const [id, { dx, dy, size, own }] of layOut(before, after, joins, homes)) {
    const found = mcpItem(canvasId, id);
    if (!found || found.item.deletedAt !== null) continue;
    const was = snapshot(found);
    if (own !== undefined && found.kind === "shape") {
      found.item.ownSizes = own;
      // With its new place or size, if it has one; or else by itself.
      if (!dx && !dy && !size) {
        await shapes.put(found.item);
        broadcast({ type: "shape.upsert", shape: publicShape(found.item) }, canvasId);
        continue;
      }
    }
    const to = dx || dy ? { x: Math.round((found.item.x + dx) * 10) / 10, y: Math.round((found.item.y + dy) * 10) / 10 } : {};
    if (await applyItemChanges(author, found, { ...to, ...size })) moved.push({ before: was, after: snapshot(found) });
  }
  return moved;
}

// ---------- Named colours (shared/colours.ts) ----------

/** An assistant's change to one of a canvas's named colours: as it was, and as it left it. Null: there was none, or it was deleted. */
interface ColourStep {
  before: NamedColour | null;
  after: NamedColour | null;
}
/** The changes to named colours among an assistant's changes, by their steps: those are for items only. */
const coloursIn = new WeakMap<readonly BatchStep[], ColourStep[]>();

const sameColour = (a: NamedColour | null | undefined, b: NamedColour | null | undefined) => (a ?? null) === (b ?? null) || (!!a && !!b && sameValue(a, b));

/** Saves a canvas's named colours as an assistant's change, or undoing one, leaves them, and tells everyone, with a line in the history for each. */
async function saveColours(canvas: Canvas, colours: NamedColour[], steps: readonly ColourStep[], author: string): Promise<void> {
  canvas.colours = colours;
  await canvases.save(canvas);
  broadcast({ type: "canvas.upsert", canvas }, canvas.id);
  broadcastCanvases();
  for (const { before, after } of steps) {
    const type = !before ? "colour.added" : !after ? "colour.deleted" : before.value !== after.value ? "colour.changed" : "colour.renamed";
    await COLOUR_SERVER.record(canvas.id, type, author, (after ?? before)!.name);
  }
}

/** Undoes an assistant's changes to named colours, latest first, but for those someone has changed since. Answers how many were, and weren't. */
async function putColoursBack(canvas: Canvas, steps: readonly ColourStep[], author: string): Promise<{ undone: number; skipped: number }> {
  let colours = [...canvas.colours];
  const done: ColourStep[] = [];
  const left = new Set<string>();
  for (const { before, after } of [...steps].reverse()) {
    const now = colours.find((c) => c.id === (after ?? before)!.id);
    const others = colours.filter((c) => c !== now);
    // Its name may be another one's by now, or the canvas full.
    const fits = !before || (others.length < LIMITS.coloursMax && !others.some((c) => sameName(c.name, before.name)));
    if (!sameColour(now, after) || !fits) {
      left.add((after ?? before)!.id);
      continue;
    }
    colours = !before ? others : now ? colours.map((c) => (c === now ? before : c)) : [...colours, before];
    done.push({ before: after, after: before });
  }
  if (done.length > 0) await saveColours(canvas, colours, done, author);
  // One that was changed twice is one.
  return { undone: new Set(done.map((d) => (d.after ?? d.before)!.id)).size, skipped: left.size };
}

/** A frame on the canvas, by the id an assistant gives. */
function requireFrame(canvasId: string, id: string): McpItem & { kind: "shape" } {
  const found = liveItem(canvasId, id);
  if (found.kind !== "shape" || found.item.type !== "frame") throw new UserError(`${id} isn't a frame: only a frame has colours of its own.`);
  return found;
}

/** A frame's own values as an assistant gives them, by name, as a change to them by id, checked. */
const ownColoursOf = (given: Record<string, string | null>, colours: readonly NamedColour[]): OwnColoursPatch =>
  cleanShapeFields({ ownColours: Object.fromEntries(Object.entries(given).map(([name, value]) => [colourNamed(name, colours).id, value])) }, "frame")
    .ownColours!;

/**
 * The shapes whose colours an assistant gives a name, each with its new names; `left`: how many aren't, as they're locked, or another
 * assistant is working on them. What's in a linked copy gets its names from the component.
 */
function takersOf(canvas: Canvas, taking: readonly Taking[], colours: readonly NamedColour[]): { takers: Map<StoredShape, Partial<Shape>>; left: number } {
  const takers = new Map<StoredShape, Partial<Shape>>();
  const left = new Set<string>();
  if (taking.length === 0) return { takers, left: 0 };
  const live = shapes.liveItems(canvas.id);
  const contents = frameContents(framedItems(canvas.id));
  const key = actingAs.getStore()?.key;
  const components = new Set(live.filter((s) => s.component).map((s) => s.id));
  const following = linkedParts(live.filter((s) => s.copyOf !== null && components.has(s.copyOf)));
  for (const { colour, replace, in: frame } of taking) {
    const inside = frame === undefined ? null : new Set([requireFrame(canvas.id, frame).item.id, ...contents.get(frame)!]);
    for (const shape of live) {
      if (inside && !inside.has(shape.id)) continue;
      const copy = following.get(shape.id);
      const own = copy && Object.values(copy.parts!).find((p) => p.id === shape.id)!.own;
      const had = takers.get(shape);
      const fields = COLOUR_FIELDS.filter(
        (field) =>
          shape[field] !== null &&
          replace.includes(shape[field]) &&
          !nameOf(shape, field, colours) &&
          had?.[NAME_FIELD[field]] === undefined &&
          (!own || own.includes(withoutName(field) as OwnField)),
      );
      if (fields.length === 0) continue;
      if (canvas.lockedItems.includes(shape.id) || (key && claims.heldByOther(canvas.id, [shape.id], key))) left.add(shape.id);
      else takers.set(shape, { ...had, ...Object.fromEntries(fields.map((field) => [NAME_FIELD[field], colour.id])) });
    }
  }
  return { takers, left: left.size };
}

/** Gives every shape the colours its names have now, without a line in the history, or its being changed by anyone. */
async function followColours(author: string, canvasId: string): Promise<void> {
  const colours = canvases.get(canvasId)?.colours ?? [];
  if (colours.length === 0) return;
  const live = shapes.liveItems(canvasId);
  const at = live.some((s) => s.ownColours) ? coloursAt(colours, live, framesOf(framedItems(canvasId))) : () => colours;
  const changed = live.filter((shape) => {
    const fields = recoloured(shape, at(shape.id));
    if (fields) Object.assign(shape, fields);
    return fields !== null;
  });
  if (changed.length > 0) await sendShapes(canvasId, changed, author);
}

/** Saves shapes that aren't changed by anyone, only by what they follow, and tells everyone, in one message. */
async function sendShapes(canvasId: string, changed: readonly StoredShape[], by: string): Promise<void> {
  await shapes.putAll(canvasId, changed);
  broadcast({ type: "items.change", items: changed.map((item) => mcpPublic({ kind: "shape", item })), removed: [], by }, canvasId);
}

/** What people's messages about named colours need of the server (colourMessages.ts). */
const COLOUR_SERVER: ColourServer<Asker> = {
  requireCanvas: ({ ws }) => currentCanvas(ws),
  saveCanvas: (canvas) => canvases.save(canvas),
  shapesOn: (canvasId) => shapes.liveItems(canvasId),
  sendNames: sendShapes,
  publish: (canvasId, change, to) => publish(to.ws, canvasId, change, to.requestId),
  async record(canvasId, type, by, name) {
    const last = (await history.read(canvasId)).at(-1);
    // A colour being tried out is one change.
    if (type === "colour.changed" && last?.type === type && last.subject === name && last.by === by && Date.now() - Date.parse(last.at) < EDIT_WINDOW_MS)
      return;
    await record(canvasId, type, by, { subject: name });
  },
};

// ---------- Components (shared/components.ts) ----------

/** How often layouts and linked copies take turns after one change, at most: a copy in a row settles in two, and each component inside another can take two more. */
const FOLLOW_ROUNDS = 12;

/**
 * Makes every linked copy like its component again, without a line in the history: worked out and changed in memory at
 * once, so nobody else's change comes in between, then saved and sent as one message. `links`: copies to send though
 * nothing follows. True if anything on the canvas changed.
 */
async function followOriginals(author: string, canvasId: string, links: ReadonlySet<StoredShape>): Promise<boolean> {
  const put = new Set<McpItem>([...links].flatMap((item) => (item.deletedAt === null ? [{ kind: "shape", item }] : [])));
  const feedsBefore = feedsOn(canvasId);
  const removed: string[] = [];
  /** Kinds to save. */
  const kinds = new Set<McpItem["kind"]>();
  const shifts: { id: string; dx: number; dy: number }[] = [];
  let changed = false;
  if (shapes.liveItems(canvasId).some((s) => s.copyOf !== null)) {
    const all = new Map(everything(canvasId).map((f) => [f.item.id, f]));
    const live = new Map([...all].filter(([, f]) => f.item.deletedAt === null));
    const at = new Date();
    const counts = new Map(ITEM_KINDS_ALL.map((kind) => [kind, ROOM[kind].count(canvasId)]));
    const takeRoom = (kind: ComponentItemKind) => {
      const here = counts.get(kind)!;
      if (here >= ROOM[kind].max) return false;
      counts.set(kind, here + 1);
      return true;
    };
    let top = topZ(canvasId);
    let boxes = boxesWith([...live.values()]);
    let { contents } = componentsOn(boxes, live);
    // What's in a component follows first, if it's a copy of another: then that component's own copies do.
    for (const componentId of inOrderOfUse(contents)) {
      const component = shapes.find(canvasId, componentId);
      const here = contents.get(componentId);
      if (!component || !here) continue;
      const laid = new Map(boxes.map((b) => [b.id, b]));
      const { inside } = here;
      let any = false;
      for (const copy of shapes.liveItems(canvasId).filter((s) => s.copyOf === componentId)) {
        const result = followed(component, inside, copy, {
          find: (id) => {
            const item = all.get(id);
            return item && { item, deleted: item.item.deletedAt !== null };
          },
          newId: randomUUID,
          top,
          room: takeRoom,
          boxes: laid,
        });
        for (const { id, kind, of, fields, state } of result.changes) {
          let found = all.get(id);
          if (found && state !== "new") {
            const before = { ...found.item };
            Object.assign(found.item, structuredClone(fields), { updatedBy: author, updatedAt: at.toISOString(), deletedAt: null, deletedBy: null });
            const { dx, dy } = SHARED[kind].rules.commentsMove?.(before, found.item) ?? { dx: found.item.x - before.x, dy: found.item.y - before.y };
            if (dx !== 0 || dy !== 0) shifts.push({ id, dx, dy });
          } else {
            found = newPart(all.get(of)!, id, fields, author, at) as McpItem;
            all.set(id, found);
          }
          live.set(id, found);
          put.add(found);
          kinds.add(kind);
        }
        for (const id of result.removed) {
          const gone = all.get(id)!;
          Object.assign(gone.item, { deletedAt: at.toISOString(), deletedBy: author });
          live.delete(id);
          put.delete(gone);
          kinds.add(gone.kind);
          counts.set(gone.kind, counts.get(gone.kind)! - 1);
          removed.push(id);
        }
        if (result.parts) {
          copy.parts = result.parts;
          put.add(all.get(copy.id)!);
        }
        top += result.changes.length;
        any ||= result.changes.length > 0 || result.removed.length > 0;
      }
      if (!any) continue;
      changed = true;
      boxes = boxesWith([...live.values()]);
      ({ contents } = componentsOn(boxes, live));
    }
  }
  if (put.size === 0 && removed.length === 0) return false;
  for (const { kind } of put) kinds.add(kind);
  const sent = [...put].filter((f) => f.item.deletedAt === null);
  await Promise.all([...kinds].map((kind) => saveItems(canvasId, kind, [...put])));
  broadcast({ type: "items.change", items: sent.map(mcpPublic), removed, by: author }, canvasId);
  if (kinds.has("widget")) widgetsChanged(canvasId, feedsBefore);
  for (const { id, dx, dy } of shifts) await movePinned(canvasId, id, dx, dy);
  return changed;
}

/** Keeps what someone gave an item of a linked copy as its own: called as soon as it's changed (SharedItems). */
function keepOwn(kind: McpItem["kind"], before: McpItem["item"], item: McpItem["item"]): void {
  const run = layoutRun.getStore();
  if (run?.laying) return;
  const link = linkOf(shapes.all(item.canvasId), item.id);
  if (!link) return;
  const part = link.copy.parts![link.of]!;
  const was = { ...part };
  part.own = ownAfter(part.own, ownFieldsOf(kind, link.copy.id === item.id), before, item, mcpItem(item.canvasId, link.of)?.item);
  if (!part.own.includes("w")) delete part.w;
  else if (kind === "shape" && (before as StoredShape).w !== (item as StoredShape).w) part.w = (item as StoredShape).w;
  if (!sameValue(was, part)) run?.links.add(link.copy);
}

/** Refuses changes to a linked copy that only its component can have. A copy whose component has gone is detached by them. */
function requireOwn(canvasId: string, edits: readonly Edit[]): void {
  for (const copy of refuseTrespass(shapes.all(canvasId), edits, (id) => mcpItem(canvasId, id))) {
    copy.copyOf = null;
    copy.parts = null;
    layoutRun.getStore()?.links.add(copy);
  }
}

/** What's said when a component would have a linked copy of itself in it, by a detour or not. */
const IN_ITSELF = "A component can't have a linked copy of itself in it.";

/**
 * Refuses a change to a component beforehand when there's no room for what its copies would get, it would have too many
 * items, or it would be in itself. `moved`: items' new places and sizes; `added` and `back`: those that are new, or were deleted.
 */
function requireRoomToFollow(
  canvasId: string,
  change: { moved?: readonly { id: string; x?: unknown; y?: unknown; w?: unknown; h?: unknown }[]; added?: readonly McpItem[]; back?: readonly string[] },
): void {
  if (!shapes.liveItems(canvasId).some((s) => s.component)) return;
  const moved = new Map(change.moved?.map((m) => [m.id, m]));
  const place = (f: McpItem): McpItem => {
    const { x, y, w, h } = moved.get(f.item.id) ?? {};
    const given = Object.fromEntries(Object.entries({ x, y, w, h }).filter(([, v]) => typeof v === "number"));
    return { ...f, item: { ...f.item, ...given } } as McpItem;
  };
  const live = liveItems(canvasId);
  const back = (change.back ?? []).flatMap((id) => mcpItem(canvasId, id) ?? []).filter((f) => f.item.deletedAt !== null);
  const after = [...live.map(place), ...(change.added ?? []), ...back];
  const state = (items: readonly McpItem[]) => {
    const byId = new Map(items.map((f) => [f.item.id, f]));
    const { contents, loops } = componentsOn(boxesWith(items), byId);
    return { ...needsOf(contents, byId), loops };
  };
  const [was, now] = [state(live), state(after)];
  // One that grows over its own copies isn't stopped: they grow too, and those left in it are left out (componentsOn()).
  const resized = live.some((f) => {
    const m = moved.get(f.item.id);
    const b = boxOf(f);
    return m !== undefined && ((typeof m.w === "number" && m.w !== b.w) || (typeof m.h === "number" && m.h !== b.h));
  });
  if (now.loops && !was.loops && !resized) throw new UserError(IN_ITSELF);
  for (const [id, size] of now.sizes)
    if (size > LIMITS.componentItemsMax && size > (was.sizes.get(id) ?? 0))
      throw new UserError(`A component can have at most ${LIMITS.componentItemsMax} items, with its frame: this would make ${size}.`);
  for (const [kind, more] of now.more) {
    const { max, name } = ROOM[kind];
    const room = max - after.filter((f) => f.kind === kind).length;
    if (more > 0 && more > room)
      throw new UserError(`A canvas can hold at most ${max} ${name}: the linked copies would need ${more} more, and there's room for ${Math.max(0, room)}.`);
  }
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
  if (linkOf(shapes.liveItems(canvasId), frame.id))
    throw new UserError("That frame is a linked copy, or in one: what's in it comes from its component. Put the item in the component instead.");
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

/** Items an assistant just added: shown on the canvas, and their adding kept as its last change. */
function agentAdded(canvasId: string, owner: string, made: readonly McpItem[]): void {
  keepChange(
    canvasId,
    owner,
    made.map((f) => ({ before: null, after: snapshot(f) })),
  );
  // New, so nobody else has them. More than an assistant can hold aren't claimed.
  claimToChange(canvasId, owner, made.length <= CLAIMS_MAX ? made.map((f) => f.item.id) : []);
  agentShowed(canvasId, owner, "adding", made);
}

/** The fields to put an item back as it was, for applyItemChanges(). */
function fieldsOf(f: McpItem): AssistantChanges {
  switch (f.kind) {
    case "note":
      return { x: f.item.x, y: f.item.y, z: f.item.z, text: f.item.text, color: f.item.color };
    case "checklist":
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, title: f.item.title, tasks: f.item.tasks };
    case "diagram":
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, h: f.item.h, mermaid: f.item.source };
    case "shape": {
      const {
        x,
        y,
        z,
        w,
        h,
        text,
        type,
        rotation,
        fill,
        fillOpacity,
        fade,
        fadeOpacity,
        fadeAngle,
        fadeFrom,
        fadeTo,
        stroke,
        strokeWidth,
        radius,
        fontSize,
        fontWeight,
        align,
        textColor,
        fillName,
        fadeName,
        strokeName,
        textColorName,
        clips,
      } = f.item;
      return {
        x,
        y,
        z,
        w,
        h,
        text,
        style: {
          shapeType: type,
          rotation,
          fill,
          fillOpacity,
          fade,
          fadeOpacity,
          fadeAngle,
          fadeFrom,
          fadeTo,
          stroke,
          strokeWidth,
          radius,
          fontSize,
          fontWeight,
          align,
          textColor,
          fillName,
          fadeName,
          strokeName,
          textColorName,
          clips,
        },
        ownColours: f.item.ownColours,
        layout: f.item.layout,
        points: f.item.points,
        curves: f.item.curves,
        starts: f.item.starts,
        closed: f.item.closed,
      };
    }
    case "model": {
      const { x, y, z, w, h, assetId, part, piece, color, finish, materials, wireframe, explode, shape, orientation } = f.item;
      return { x, y, z, w, h, model: assetId, part, piece, look: { color, finish, materials, wireframe, explode, shape, orientation } };
    }
    case "stroke":
      return { x: f.item.x, y: f.item.y, z: f.item.z };
    case "video":
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, h: f.item.h, url: f.item.url };
    case "widget":
      return { x: f.item.x, y: f.item.y, z: f.item.z, w: f.item.w, h: f.item.h, feed: f.item.feedId, view: f.item.view, key: f.item.key };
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
  const result = await undoSteps(owner, canvasId, steps, coloursIn.get(steps));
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
    const result = await undoSteps(
      owner,
      canvasId,
      netSteps<McpItem["item"], BatchStep>(changes.flat()),
      changes.flatMap((c) => coloursIn.get(c) ?? []),
    );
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

/** Undoes these steps, latest first, and then `colours`, the changes to named colours that came with them. */
const undoSteps = (owner: string, canvasId: string, steps: readonly BatchStep[], colours: readonly ColourStep[] = []): Promise<Undone> =>
  savingOnce(() =>
    withLayouts(
      owner,
      canvasId,
      async () => {
        const items = await putBack(owner, canvasId, steps);
        const { undone, skipped } = await putColoursBack(requireCanvas(canvasId), colours, owner);
        return { ...items, undone: items.undone + undone, skipped: items.skipped + skipped };
      },
      undefined,
      true,
    ),
  );

/** Undoing a change to an item of a linked copy: what wasn't its own before follows the component again. */
function followAgain({ before, after }: BatchStep, current: McpItem): void {
  if (!before?.own) return;
  const { canvasId, id } = current.item;
  const link = linkOf(shapes.all(canvasId), id);
  if (!link) return;
  const part = link.copy.parts![link.of]!;
  const [was, left, now] = [before.item, after.item, current.item].map((item) => item as unknown as Record<string, unknown>);
  const undone = ownFieldsOf(current.kind, link.copy.id === id).filter((key) => !sameOwn(key, was!, left!) && sameOwn(key, now!, was!));
  part.own = part.own.filter((key) => !undone.includes(key) || before.own!.includes(key));
  if (!part.own.includes("w")) delete part.w;
  layoutRun.getStore()?.links.add(link.copy);
}

/** The linked copies an assistant added in these steps, by their frames, and the items in them. */
function addedCopies(steps: readonly BatchStep[]): { frames: ReadonlySet<string>; parts: ReadonlySet<string> } {
  const added = steps.flatMap(({ before, after }) => (before === null && after.kind === "shape" && after.item.copyOf !== null ? [after.item] : []));
  const frames = new Set(added.map((s) => s.id));
  return { frames, parts: new Set(added.flatMap((s) => Object.values(s.parts ?? {}).flatMap(({ id }) => (frames.has(id) ? [] : [id])))) };
}

/**
 * Whether nobody has worked on a linked copy since an assistant added it, so undoing that takes it all away, with what it
 * has been given since: following its component isn't work on it. `placed`: a layout says where it is.
 */
function untouchedCopy(copy: StoredShape, steps: readonly BatchStep[], locked: ReadonlySet<string>, placed: boolean): boolean {
  if (copy.deletedAt !== null || copy.copyOf === null) return false;
  const left = new Map(steps.map(({ after }) => [after.item.id, after.item as unknown as Record<string, unknown>]));
  const was = left.get(copy.id)!;
  if (!placed && (copy.x !== was.x || copy.y !== was.y)) return false;
  return Object.values(copy.parts!).every(({ id, own }) => {
    const item = mcpItem(copy.canvasId, id)?.item as Record<string, unknown> | undefined;
    return !item || (!locked.has(id) && own.every((key) => left.has(id) && sameOwn(key, item, left.get(id)!)));
  });
}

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
  const copies = addedCopies(steps);
  for (const step of [...steps].reverse()) {
    const itemId = step.after.item.id;
    if (copies.parts.has(itemId) || (copies.frames.has(itemId) && undone.has(itemId))) continue; // goes, or went, with its linked copy
    if (copies.frames.has(itemId)) {
      const copy = shapes.find(canvasId, itemId);
      const held = key && claims.heldByOther(canvasId, [itemId], key);
      if (!copy || held || !untouchedCopy(copy, steps, locked, laidOut.has(itemId))) skipped.add(itemId);
      else {
        boxes.push(boxOf({ kind: "shape", item: copy }));
        for (const { id } of Object.values(copy.parts!)) {
          const found = mcpItem(canvasId, id);
          if (!found || found.item.deletedAt !== null) continue;
          await SHARED[found.kind].remove(found.item, owner);
          undone.add(id);
        }
      }
      continue;
    }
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
    if (wasLive && leftLive) {
      // It was made a component.
      if (
        step.before?.kind === "shape" &&
        step.after.kind === "shape" &&
        current.kind === "shape" &&
        !step.before.item.component &&
        step.after.item.component
      ) {
        if (current.item.component) {
          await changeLink(COMPONENT_SERVER, current.item, { component: false }, "component.unmade", owner);
          undone.add(itemId);
          boxes.push(boxOf(current));
        } else skipped.add(itemId);
        if (sameValue(fieldsOf(step.before), fieldsOf(step.after))) continue; // and nothing else
      }
      // It was changed: what it changed goes back, except what's been changed again since.
      const { fields, kept } = undoFields(fieldsOf(step.before!), fieldsOf(step.after), fieldsOf(current));
      if (kept || !fields) skipped.add(itemId);
      if (!fields) continue;
      try {
        const changed = await applyItemChanges(owner, current, fields);
        followAgain(step, current);
        if (!changed) continue;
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
      await SHARED[current.kind].remove(current.item, owner); // it was added or brought back
    } else {
      const full = ROOM[current.kind].count(canvasId) >= ROOM[current.kind].max;
      if (!wasLive || !restorable(current.item) || full) {
        skipped.add(itemId);
        continue;
      }
      await SHARED[current.kind].bringBack(current.item, owner); // it was deleted, maybe after other changes in the same answer
      const { fields } = undoFields(fieldsOf(step.before!), fieldsOf(step.after), fieldsOf(current));
      if (fields) await applyItemChanges(owner, current, fields);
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
  canvasFile: async (id) => {
    const now = await canvasNow(id);
    return now && wholeDocument(now.canvas, now.items, uploads);
  },
  keyedFeeds: () => CLIENT_CONFIG.keyedFeeds,
  claims: (id) => claims.on(id),
  colours: (id) => canvases.get(id)?.colours ?? [],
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

/** Why `account` (undefined: not signed in) can't ask an assistant here, for them to read; null if they can. */
function whyNotAsk(provider: AiProvider, account: Account | undefined): string | null {
  const { company, assistant: name } = AI_PROVIDER_INFO[provider];
  if (provider === "ollama") {
    if (!ollama) return "This server has no Ollama set up, so it can't answer here.";
    return account || !ollamaNeedsSignIn ? null : "Sign in with Google or GitHub to ask Ollama.";
  }
  if (!apiKeys) return `This server can't use API keys, so ${name} can't answer here.`;
  if (!account) return `Sign in with Google or GitHub to ask ${name}, with your own ${company} API key.`;
  return apiKeys.get(account.id, provider) ? null : `Add your ${company} API key under API keys on the dashboard to ask ${name}.`;
}

/** Whether an assistant can answer for an account (null: someone not signed in, who may ask only Ollama, and only where nobody can sign in). */
function canAnswer(provider: AiProvider, accountId: string | null): boolean {
  if (provider === "ollama") return ollama !== null && (accountId !== null || !ollamaNeedsSignIn);
  return accountId !== null && !!apiKeys?.get(accountId, provider);
}

/** Has an assistant answer for an account: with its key and model, or Ollama as set up. `conversation` gives what it's told with tools, or without. */
async function answerAs(
  provider: AiProvider,
  accountId: string | null,
  conversation: (withTools: boolean) => Conversation,
  fetchFn: typeof fetch,
  tools: ProviderTool[],
): Promise<Answer> {
  if (provider === "ollama") {
    if (!ollama) throw new AiError("This server has no Ollama set up, so it can't answer here.");
    return answerWithOllama(ollama, conversation, fetchFn, tools);
  }
  const key = accountId === null ? null : apiKeys?.get(accountId, provider);
  if (!apiKeys || accountId === null || !key) throw new AiError(`The ${AI_PROVIDER_INFO[provider].company} API key is no longer there.`);
  const got = await answer(provider, key, conversation(true), fetchFn, tools, apiKeys.model(accountId, provider));
  apiKeys.checked(accountId, provider);
  return got;
}

/**
 * Answers an assistant's pending question with the asker's key (or with Ollama), then adds the answer (or the
 * problem) to the conversation and sends it to the canvas. If the conversation was cleared while
 * waiting, the answer is dropped; if the assistant was deleted, it's kept for a restore.
 */
async function answerQuestion(assistant: StoredAssistant, accountId: string | null, author: string): Promise<void> {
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
    const got = await actAs(canvasId, mentionReplyName(provider, author), () =>
      answerAs(provider, accountId, (withTools) => conversationFor(assistant, content, withTools), fetch, tools),
    );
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
 * A comment that mentions @Claude, @ChatGPT, @Gemini, @OpenRouter or @Ollama (shared/mentions.ts) asks those assistants to
 * act on its thread, one after another in the order they're named, with the writer's own keys, as the
 * writer (answerMention()), reopening the thread if it was resolved. For those that can't, only the
 * writer is told why, with an error that answers no request; if none can, the thread is left as it
 * was. The comment stays posted either way.
 */
async function summonFromComment(ws: WebSocket, thread: Thread, comment: Comment, author: string): Promise<void> {
  const mentioned = mentionedProviders(comment.body);
  if (!mentioned.length) return;
  const tell = (why: string) => send(ws, { type: "error", message: `${why} Your comment was posted.` });
  const account = signedIn.get(ws);
  const refusals = mentioned.flatMap((p) => whyNotAsk(p, account) ?? []);
  const asked = mentioned.filter((p) => whyNotAsk(p, account) === null);
  if (refusals.length) tell(refusals.join(" "));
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
      accountId: account?.id ?? null,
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
  if (found) return itemView(mcpPublic(found), canvases.get(canvasId)?.colours);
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
  await record(thread.canvasId, "thread.reopened", author, aboutThread(thread), thread.events.at(-1)!.at);
}

/** The item a thread is pinned to, in words for an assistant: as the MCP tools show it, or its kind and id. */
function pinnedText(canvasId: string, objectId: string | null): string | null {
  if (!objectId) return null;
  const found = mcpItem(canvasId, objectId);
  if (found) return JSON.stringify(itemView(mcpPublic(found), canvases.get(canvasId)?.colours));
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
  if (!start || !comment || !mentionedIn || !canAnswer(provider, accountId)) return;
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
    const others = turn.handovers < HANDOVERS_MAX ? AI_PROVIDERS.filter((p) => p !== provider && canAnswer(p, accountId)) : [];
    const pinned = pinnedText(canvasId, start.anchor.objectId);
    const turnInfo = {
      me: AI_PROVIDER_INFO[provider].assistant,
      asked: mentionedProviders(comment.body).map((p) => AI_PROVIDER_INFO[p].assistant),
      canHandTo: others.map((p) => AI_PROVIDER_INFO[p].assistant),
      ...(turn.handovers > 0 ? { handover: mentionedIn } : {}),
    };
    const claimable = canvas.locked && canvas.createdBy !== author ? null : start.anchor.objectId;
    const got = await actAs(
      canvasId,
      name,
      () =>
        answerAs(
          provider,
          accountId,
          (withTools) => {
            if (withTools && claimable) claimForAnswer(canvasId, claimable);
            return mentionConversation(start, comment, pinned, content, turnInfo, withTools);
          },
          stoppable,
          tools,
        ),
      stopped,
      changes,
    );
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
    await record(canvasId, "comment.added", name, { ...aboutThread(thread), to: excerpt(reply.body) }, reply.createdAt);
    if (next && !stopped.aborted) mentionTurns.handOver(turn, next, reply.id);
  } catch (err) {
    if (!(err instanceof UserError)) console.error("Posting a mention's reply failed:", err instanceof Error ? err.name : "unknown");
  }
}

/** Records a stroke being drawn or erased, unless the last line in the history says the same of this person, less than EDIT_WINDOW_MS before. */
async function recordStroke(stroke: StoredStroke, type: "stroke.added" | "stroke.erased", author: string, at: string): Promise<void> {
  const last = (await history.read(stroke.canvasId)).at(-1);
  if (last?.type === type && last.by === author && Date.parse(at) - Date.parse(last.at) < EDIT_WINDOW_MS) return;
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
    await record(canvasId, "comment.added", author, { ...aboutThread(thread), to: excerpt(comment.body) }, comment.createdAt);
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

/** What people's messages about comments and threads need of the server (threadMessages.ts). */
const THREAD_SERVER: ThreadServer<Asker> = {
  threads: store,
  trash,
  canvasOf: ({ ws }) => canvases.get(rooms.get(ws) ?? ""),
  requireCanvas: ({ ws }) => currentCanvas(ws),
  requireThread: ({ ws }, id) => requireThread(ws, id),
  publish: (canvasId, change, { ws, requestId }) => publish(ws, canvasId, change, requestId),
  answer: (change, { ws, requestId }) => {
    if (requestId) send(ws, { ...change, requestId });
  },
  record,
  setTyping: ({ ws }, threadId) => setTyping(ws, threadId),
  async mentions({ ws }, thread, comment, author) {
    await summonFromComment(ws, thread, comment, author);
    await queueAgentMentions(ws, thread, comment, author);
  },
};

/** What people's messages about whole canvases need of the server (canvasMessages.ts). */
const CANVAS_SERVER: CanvasServer<Asker> = {
  canvases,
  items: { notes, diagrams, widgets, models, checklists, strokes, videos, images, assistants, shapes },
  threads: store,
  trash,
  reads,
  history,
  thumbnails,
  hasUpload: (file) => uploads.has(file),
  takeFile: (id) => readFiles.take(id),
  fill: (canvasId, author, items) =>
    withLayouts(author, canvasId, async () => {
      for (const kind of new Set(items.map((f) => f.kind))) await saveItems(canvasId, kind, items as McpItem[]);
    }),
  requireCanvas,
  isOn: ({ ws }, canvasId) => rooms.get(ws) === canvasId,
  addTemplateThumbnail,
  addStartingChecklists: seedCanvasChecklists,
  publish(canvasId, change, to) {
    if (to) return publish(to.ws, canvasId, change, to.requestId);
    broadcast(change, canvasId);
    broadcastCanvases();
  },
  record,
  clearTyping,
  closed(canvasId, by) {
    broadcast({ type: "canvas.remove", canvasId, by }, canvasId);
    // Everyone who had it open is now on no canvas: their next hello takes them elsewhere.
    for (const [client, room] of rooms) {
      if (room !== canvasId) continue;
      setTyping(client, null);
      cursors.set(client, null); // nobody is left on the canvas to tell
      rooms.delete(client);
    }
    robots.stop(canvasId);
    agents.forget(canvasId);
    claims.forget(canvasId);
    inbox.forget(canvasId);
    lastBatches.forget(canvasId);
    answerChanges.forget(canvasId);
    layoutHomes.delete(canvasId);
    syncFeeds();
    broadcastCanvases();
  },
};

/** What people's messages about items need of the server (itemMessages.ts). */
const ITEM_SERVER: ItemServer<Asker, McpItem> = {
  requireCanvas: ({ ws }) => currentCanvas(ws),
  saveCanvas: (canvas) => canvases.save(canvas),
  tellCanvas(canvas) {
    broadcast({ type: "canvas.upsert", canvas }, canvas.id);
    broadcastCanvases();
  },
  shapesOn: (canvasId) => shapes.liveItems(canvasId),
  shared: SHARED,
  shapes: sharedShapes,
  models: { require: (canvasId, id) => sharedModels.require(canvasId, id), store: models },
  strokes,
  linkedItems: (canvasId) => linkedParts(shapes.liveItems(canvasId)).keys(),
  kindOf: itemKindOf,
  nameOf(canvasId, id) {
    const found = mcpItem(canvasId, id);
    return found ? { subject: SHARED[found.kind].rules.subject(found.item) } : null;
  },
  make: makeItem,
  add: (canvasId, author, made, to, batch) => addMade(canvasId, author, made, { ...to, batch }),
  requireModelFile,
  topZ,
  one: ({ ws }, msg, carried = NONE_CARRIED) => handle(ws, msg, carried),
  carriedWhileLocked,
  async putBack(frame, places, author) {
    const inside = new Set(frameContents(framedItems(frame.canvasId)).get(frame.id));
    for (const { id, x, y } of places) {
      const found = inside.has(id) ? mcpItem(frame.canvasId, id) : undefined;
      if (found && x !== undefined)
        await layoutRun.run({ steps: null, laying: true, shown: [], links: new Set() }, () => applyItemChanges(author, found, { x, y }));
    }
  },
  async scaleInside(frame, items, by, author) {
    const inside = new Set(frameContents(framedItems(frame.canvasId)).get(frame.id));
    const found = items.flatMap(({ id, ...fields }) => {
      const item = inside.has(id) ? mcpItem(frame.canvasId, id) : undefined;
      return item ? [{ item, fields }] : [];
    });
    // Tried on copies first, so one that's refused leaves everything as it was.
    for (const { item, fields } of found) SHARED[item.kind].check(item.item, fields, author);
    // What a layout stretches gets a size of its own back when it's taken out: that's as many times larger.
    const larger = (sizes: StoredShape["ownSizes"]) =>
      sizes &&
      Object.fromEntries(
        Object.entries(sizes).map(([id, { w, h }]) => [id, { ...(w !== undefined && { w: tenth(w * by) }), ...(h !== undefined && { h: tenth(h * by) }) }]),
      );
    frame.ownSizes = larger(frame.ownSizes);
    await layoutRun.run({ steps: null, laying: true, shown: [], links: new Set() }, async () => {
      for (const { item, fields } of found) {
        if (item.kind === "shape") item.item.ownSizes = larger(item.item.ownSizes);
        await SHARED[item.kind].update(item.item, fields, author);
      }
    });
  },
  publish(canvasId, change, to) {
    if (change.type === "canvas.upsert") publish(to.ws, canvasId, change, to.requestId);
    else ITEM_OUTLET.publish(canvasId, change, to);
  },
  record,
  recordErased: (stroke, author, at) => recordStroke(stroke, "stroke.erased", author, at),
};

const NONE_CARRIED: ReadonlySet<string> = new Set();

const COMPONENT_SERVER: ComponentServer<Asker> = {
  requireCanvas: ({ ws }) => currentCanvas(ws),
  shapes: sharedShapes,
  store: shapes,
  itemsOn,
  boxesOn: framedItems,
  find(canvasId, id) {
    const item = mcpItem(canvasId, id);
    return item && { item, deleted: item.item.deletedAt !== null };
  },
  update: ({ kind, item }, fields, author) => SHARED[kind].update(item as McpItem["item"], fields, author),
  publish: (shape, to) => ITEM_OUTLET.publish(shape.canvasId, { type: "shape.upsert", shape: publicShape(shape) }, to),
  sendAfter: (copy) => void layoutRun.getStore()?.links.add(copy),
  add: (canvasId, author, made, to, said, about) =>
    addMade(canvasId, author, made as McpItem[], {
      ...to,
      batch: true,
      said: { type: said, fields: { shapeId: about.id, subject: SHAPE_RULES.subject(about) } },
    }),
  record: (shape, type, by) => record(shape.canvasId, type, by, { shapeId: shape.id, subject: SHAPE_RULES.subject(shape) }),
};

/** Messages that can change what's in a laid out frame, or a component. */
const CHANGES_ITEMS = /^(note|diagram|widget|model|checklist|stroke|video|image|shape|frame|component|items|strokes|models|colour)\./;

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
    newsWatchers.delete(ws); // asked again on the index
    rooms.set(ws, canvas?.id ?? null);
    if (color && avatars.set(author, color)) broadcast({ type: "avatars", avatars: avatars.all() }, "everyone");
    else send(ws, { type: "avatars", avatars: avatars.all() });
    send(ws, { type: "accounts", accounts: accounts.public() });
    if (account) send(ws, { type: "reads", reads: reads.of(account.id) }); // before the threads, so none looks new for a moment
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
  const edits = carried ? [] : editsOf(msg); // a part of a larger change was looked at with it
  if (edits.length > 0) requireOwn(currentCanvas(ws).id, edits);
  const moved = edits.flatMap(({ id, fields }) =>
    fields && (fields.x !== undefined || fields.w !== undefined || fields.h !== undefined) ? [{ id, ...fields }] : [],
  );
  const back = carried ? [] : restoredBy(msg);
  if (moved.length > 0 || back.length > 0) requireRoomToFollow(currentCanvas(ws).id, { moved, back });

  const to: Asker = { ws, requestId: cleanRequestId((msg as { requestId?: unknown }).requestId) };
  if (isThreadMessage(msg)) return handleThreadMessage(THREAD_SERVER, msg, author, to);
  if (isCanvasMessage(msg)) return handleCanvasMessage(CANVAS_SERVER, msg, author, to);
  if (isColourMessage(msg)) return handleColourMessage(COLOUR_SERVER, msg, author, to);
  if (isComponentMessage(msg)) return handleComponentMessage(COMPONENT_SERVER, msg, author, to);
  if (isItemMessage(msg)) return handleItemMessage(ITEM_SERVER, msg, author, to);
  switch (msg.type) {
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
      const account = signedIn.get(ws);
      const refusal = whyNotAsk(assistant.provider, account);
      if (refusal) throw new UserError(refusal);
      if (assistant.pending)
        throw new UserError(`${AI_PROVIDER_INFO[assistant.provider].assistant} is still answering ${assistant.pending.by}. Ask when it's done.`);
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
      void answerQuestion(assistant, account?.id ?? null, author);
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
    case "threads.read": {
      const account = signedIn.get(ws);
      if (!account) throw new UserError("What you've read is kept with your account: sign in first.");
      const read = cleanRead(msg.read, (id) => store.get(id));
      if (!reads.read(account.id, read)) return;
      newsChanged();
      const now: ServerMessage = { type: "reads", reads: reads.of(account.id) };
      for (const [client, { id }] of signedIn) if (id === account.id && client !== ws) send(client, now);
      return send(ws, { ...now, requestId: to.requestId });
    }
    case "news.watch": {
      if (rooms.get(ws) !== null) throw new UserError("Open the dashboard first.");
      newsWatchers.set(ws, { reads: signedIn.has(ws) ? null : cleanReads(msg.reads), sent: "" });
      return sendNews(ws, undefined, to.requestId);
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
  // A message that's too big or isn't valid WebSocket data: ws closes the connection by itself, and says so here. Without
  // a listener, Node would stop the whole server, for everyone.
  ws.on("error", (err) => console.warn("Closed a connection after a bad message:", err.message));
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
      const message = `You're ${what} too quickly. Try again in ${allowed.retryAfterS} s.`;
      // Nothing works without a hello, so the client tries this one again by itself.
      return msg.type === "hello" ? send(ws, { type: "error", message, code: "hello-too-soon" }) : fail(message);
    }
    // Every request gets one answer: if handling it sent nothing carrying its id, an "ok".
    const answers = answered.get(ws) ?? answered.set(ws, new Set()).get(ws)!;
    try {
      const [canvasId, author] = [rooms.get(ws), authors.get(ws)];
      const change = () => (canvasId && author && CHANGES_ITEMS.test(msg.type) ? withLayouts(author, canvasId, () => handle(ws, msg)) : handle(ws, msg));
      // Several items at once are one write.
      await (msg.type.startsWith("items.") || msg.type === "frame.scale" ? savingOnce(change) : change());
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
    newsWatchers.delete(ws);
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
      .prune(new Set([...images.files(), ...models.files(), ...wallpaperFiles(canvases.list()), ...readFiles.uploads()]), UPLOAD_GRACE_MS)
      .catch((err) => console.error("Couldn't prune uploaded pictures:", err));
  }
}, 30_000);

server.listen(PORT, () => {
  const address = server.address(); // PORT=0 takes any free one (testkit.ts)
  console.log(
    `canvas-comments listening on :${typeof address === "object" ? address?.port : PORT} (${store.size} threads on ${canvases.size} canvases in ${DATA_ROOT})`,
  );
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
