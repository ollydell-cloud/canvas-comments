import { randomUUID } from "node:crypto";
import { LIMITS, VIDEO_DEFAULT_SIZE, type Video } from "../shared/protocol.js";
import { parseVideoLink, videoName } from "../shared/video.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import { type ItemRules, pairedSize } from "./sharedItems.js";
import { UserError } from "./threads.js";

/** A video as saved: deleted ones are kept for LIMITS.trashTtlMs, for video.restore (undo). */
export type StoredVideo = Video & { deletedAt: string | null; deletedBy: string | null };

/** What a video.update changed, for History. */
export type VideoChange = "url" | "position" | "size" | "order";

/**
 * A video's link, in its canonical form: a YouTube, Vimeo, Loom or Google Drive link, or an https
 * link to a video file (parseVideoLink()). Anything else is refused, so a browser is only ever
 * asked to play from those sites, or to load a file into a <video>.
 */
export function cleanVideoUrl(value: unknown): string {
  if (typeof value !== "string") throw new UserError("A video's link must be text.");
  if (value.length > LIMITS.videoUrlMax) throw new UserError(`Video links can be at most ${LIMITS.videoUrlMax.toLocaleString("en")} characters.`);
  const source = parseVideoLink(value, LIMITS.videoUrlMax);
  if (!source) throw new UserError("That isn't a link to a video on YouTube, Vimeo, Loom or Google Drive, or to a video file.");
  return source.url;
}

/** A width or height: a finite number from LIMITS.videoSizeMin to videoSizeMax, rounded to a whole unit. */
export function cleanVideoSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.videoSizeMin || value > LIMITS.videoSizeMax) {
    throw new UserError(`A video's size must be from ${LIMITS.videoSizeMin} to ${LIMITS.videoSizeMax}.`);
  }
  return Math.round(value);
}

/** The fields of a video.create or video.update, cleaned; only the ones given. */
export interface VideoFields {
  url?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
}

export function cleanVideoFields(msg: { url?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown; z?: unknown }): VideoFields {
  const fields: VideoFields = {};
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if (msg.url !== undefined) fields.url = cleanVideoUrl(msg.url);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a video with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if ((msg.w === undefined) !== (msg.h === undefined)) throw new UserError("Size a video with both w and h.");
  if (msg.w !== undefined) {
    fields.w = cleanVideoSize(msg.w);
    fields.h = cleanVideoSize(msg.h);
  }
  return fields;
}

export function createVideo(canvasId: string, author: string, fields: VideoFields, now = new Date()): StoredVideo {
  if (fields.x === undefined || fields.y === undefined || fields.url === undefined) throw new UserError("A new video needs a place and a link.");
  const at = now.toISOString();
  return {
    id: randomUUID(),
    canvasId,
    x: fields.x,
    y: fields.y,
    w: fields.w ?? VIDEO_DEFAULT_SIZE.w,
    h: fields.h ?? VIDEO_DEFAULT_SIZE.h,
    url: fields.url,
    z: Date.parse(at), // the server puts a new video on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/** Applies `fields` to the video, and says what changed (nothing if they were already so). */
export function updateVideo(video: StoredVideo, fields: VideoFields, author: string, now = new Date()): VideoChange[] {
  const changes: VideoChange[] = [];
  if (fields.url !== undefined && fields.url !== video.url) {
    video.url = fields.url;
    changes.push("url");
  }
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== video.x || fields.y !== video.y)) {
    video.x = fields.x;
    video.y = fields.y;
    changes.push("position");
  }
  if (fields.w !== undefined && fields.h !== undefined && (fields.w !== video.w || fields.h !== video.h)) {
    video.w = fields.w;
    video.h = fields.h;
    changes.push("size");
  }
  if (fields.z !== undefined && fields.z !== video.z) {
    video.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    video.updatedBy = author;
    video.updatedAt = now.toISOString();
  }
  return changes;
}

/** A video as clients see it: without the deleted fields. */
export function publicVideo({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...video }: StoredVideo): Video {
  return video;
}

/** "YouTube video": what History calls it. */
export function videoSubject(video: { url: string }): string {
  const source = parseVideoLink(video.url);
  return source ? videoName(source) : "Video";
}

/** What's particular to videos when one is changed, deleted or brought back (sharedItems.ts). */
export const VIDEO_RULES: ItemRules<StoredVideo, VideoChange> = {
  kind: "video",
  name: "video",
  plural: "videos",
  max: LIMITS.videosMax,
  update: (video, fields, author) => updateVideo(video, cleanVideoFields(fields), author),
  // Given only a width or a height, the other stays as it is.
  fromAssistant: (video, { x, y, w, h, z, url }) => ({ x, y, z, url, ...pairedSize(video, w, h, false) }),
  toPublic: publicVideo,
  subject: videoSubject,
  history: { url: "video.changed", position: "video.moved", size: "video.resized", order: null },
};
