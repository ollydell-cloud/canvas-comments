/**
 * Video links: which sites' videos a canvas can show, and how. A video item stores only a link; the
 * server keeps the link in this file's canonical form (videoLink()), and each browser plays it from
 * the site itself (videoEmbed()). Nothing is uploaded or copied. See DECISIONS.md (109).
 */

export type VideoProvider = "youtube" | "vimeo" | "loom" | "drive" | "file";

/** What a video link points at. */
export interface VideoSource {
  provider: VideoProvider;
  /** The site's id for the video (for "file", the link itself). */
  id: string;
  /** Vimeo: the hash of an unlisted video, without which it won't play. */
  hash?: string;
  /** Where to start, in whole seconds (YouTube and Vimeo links can say). */
  start?: number;
  /** The link, in a canonical form: what's stored, and what "Open" opens. */
  url: string;
}

/** The sites' names, for labels and the History panel. */
export const VIDEO_PROVIDER_NAMES: Record<VideoProvider, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  loom: "Loom",
  drive: "Google Drive",
  file: "Video file",
};

/** File types a browser can play itself, by the link's extension. */
const FILE_EXTENSIONS = /\.(mp4|m4v|webm|ogv|ogg|mov)$/i;

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,20}$/i;
const LOOM_ID = /^[0-9a-f]{32}$/i;
const DRIVE_ID = /^[A-Za-z0-9_-]{20,100}$/;

/** "1h2m3s", "90s", "90", as whole seconds; undefined for anything else or zero. */
export function parseStart(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  let seconds: number;
  if (/^\d+$/.test(v)) seconds = Number(v);
  else {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
    if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
    seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  }
  return seconds > 0 && seconds < 100 * 3600 ? seconds : undefined;
}

const hostOf = (url: URL) => url.hostname.toLowerCase().replace(/^(www|m)\./, "");

function youtube(url: URL): VideoSource | null {
  const host = hostOf(url);
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | undefined;
  if (host === "youtu.be") id = parts[0];
  else if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") id = url.searchParams.get("v") ?? undefined;
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1];
  } else return null;
  if (!id || !YOUTUBE_ID.test(id)) return null;
  const start = parseStart(url.searchParams.get("t") ?? url.searchParams.get("start"));
  return { provider: "youtube", id, start, url: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ""}` };
}

function vimeo(url: URL): VideoSource | null {
  const host = hostOf(url);
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  // player.vimeo.com/video/<id>?h=<hash>; vimeo.com/<id>, vimeo.com/<id>/<hash>,
  // vimeo.com/channels/<name>/<id>, vimeo.com/groups/<name>/videos/<id>, vimeo.com/showcase/<n>/video/<id>.
  const at = parts.findIndex((p) => VIMEO_ID.test(p));
  if (at < 0) return null;
  const id = parts[at]!;
  const after = parts[at + 1];
  const hashParam = url.searchParams.get("h");
  const hash = hashParam && VIMEO_HASH.test(hashParam) ? hashParam : after && VIMEO_HASH.test(after) ? after : undefined;
  const start = parseStart(url.hash.match(/t=([0-9hms]+)/i)?.[1]);
  return {
    provider: "vimeo",
    id,
    hash,
    start,
    url: `https://vimeo.com/${id}${hash ? `/${hash.toLowerCase()}` : ""}${start ? `#t=${start}s` : ""}`,
  };
}

function loom(url: URL): VideoSource | null {
  if (hostOf(url) !== "loom.com") return null;
  const [kind, id] = url.pathname.split("/").filter(Boolean);
  if ((kind !== "share" && kind !== "embed") || !id || !LOOM_ID.test(id)) return null;
  return { provider: "loom", id: id.toLowerCase(), url: `https://www.loom.com/share/${id.toLowerCase()}` };
}

function drive(url: URL): VideoSource | null {
  if (hostOf(url) !== "drive.google.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  // drive.google.com/file/d/<id>/view (or /u/0/file/d/<id>/...), /open?id=<id>, /uc?id=<id>
  const at = parts.indexOf("d");
  const id = parts[at - 1] === "file" && at >= 0 ? parts[at + 1] : url.searchParams.get("id");
  if (!id || !DRIVE_ID.test(id)) return null;
  return { provider: "drive", id, url: `https://drive.google.com/file/d/${id}/view` };
}

function file(url: URL): VideoSource | null {
  if (!FILE_EXTENSIONS.test(url.pathname)) return null;
  url.hash = "";
  return { provider: "file", id: url.href, url: url.href };
}

/**
 * What a link the person pasted points at, or null if it isn't a video this app can show: a
 * YouTube, Vimeo, Loom or Google Drive link, or an https link to a video file. Spaces around it and
 * a missing "https://" are forgiven.
 */
export function parseVideoLink(text: string, maxLength = 2000): VideoSource | null {
  let value = text.trim();
  if (!value || value.length > maxLength || /\s/.test(value)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // Only https: an http video wouldn't play in an https page anyway, and no other schemes (javascript:, data:).
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return youtube(url) ?? vimeo(url) ?? loom(url) ?? drive(url) ?? file(url);
}

/** The address of a site's player, playing at once (it's opened by pressing play); null for a file, which plays in a <video>. */
export function videoEmbed(source: VideoSource): string | null {
  switch (source.provider) {
    case "youtube":
      // The no-cookie domain: YouTube doesn't set its cookies until the video plays.
      return `https://www.youtube-nocookie.com/embed/${source.id}?autoplay=1&rel=0${source.start ? `&start=${source.start}` : ""}`;
    case "vimeo":
      return `https://player.vimeo.com/video/${source.id}?autoplay=1${source.hash ? `&h=${source.hash}` : ""}${source.start ? `#t=${source.start}s` : ""}`;
    case "loom":
      return `https://www.loom.com/embed/${source.id}?autoplay=1`;
    case "drive":
      return `https://drive.google.com/file/d/${source.id}/preview`;
    case "file":
      return null;
  }
}

/** A still picture of the video, shown until it plays, where the site gives one without a key; else null. */
export function videoPoster(source: VideoSource): string | null {
  switch (source.provider) {
    case "youtube":
      return `https://i.ytimg.com/vi/${source.id}/hqdefault.jpg`;
    case "drive":
      // Only for files shared with anyone who has the link; otherwise it fails, and the placeholder shows.
      return `https://drive.google.com/thumbnail?id=${source.id}&sz=w640`;
    default:
      return null;
  }
}

/** "YouTube video", "Video file · clip.mp4": a video's name, from its link, for labels and History. */
export function videoName(source: VideoSource): string {
  if (source.provider !== "file") return `${VIDEO_PROVIDER_NAMES[source.provider]} video`;
  const name = decodeURIComponent(new URL(source.url).pathname.split("/").pop() ?? "");
  return name ? `Video file · ${name}` : "Video file";
}
