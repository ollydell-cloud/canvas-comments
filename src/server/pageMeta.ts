import { type CanvasSummary, thumbnailUrl } from "../shared/protocol.js";

/** Text made safe to put inside HTML, attribute values included. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * The site's address as the visitor reached it, for absolute links in link previews: Slack and
 * similar apps need full URLs. Behind Railway's proxy, the scheme comes from X-Forwarded-Proto.
 * Null if the Host header isn't a plain host name.
 */
export function originOf(headers: Record<string, string | string[] | undefined>): string | null {
  const host = String(headers["x-forwarded-host"] ?? headers.host ?? "").split(",")[0]!.trim();
  if (!/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host)) return null;
  const proto = String(headers["x-forwarded-proto"] ?? "http").split(",")[0]!.trim();
  return `${proto === "https" ? "https" : "http"}://${host}`;
}

export interface PageMeta {
  title: string;
  description: string;
  /** Absolute. */
  url: string;
  /** Absolute. */
  image: string;
  /** A wide picture (shown large), rather than an icon (shown small). */
  large: boolean;
}

/** The app's icon (public/icon-512.png): the preview's picture when a canvas has no thumbnail. */
export const ICON_PATH = "/icon-512.png";

/** The link preview of a canvas: its name, its comments, and its thumbnail, or the app's icon without one. */
export function canvasMeta(canvas: CanvasSummary, origin: string): PageMeta {
  const comments =
    canvas.threads === 0
      ? "No comments yet."
      : `${canvas.open} open ${canvas.open === 1 ? "thread" : "threads"}, ${canvas.threads} in all.`;
  return {
    title: `${canvas.name} · Canvas Comments`,
    description: `A canvas on Canvas Comments. ${comments}${canvas.locked ? " Locked." : ""}`,
    url: `${origin}/c/${encodeURIComponent(canvas.id)}`,
    image: origin + (canvas.thumbnail ? thumbnailUrl(canvas.id, canvas.thumbnail) : ICON_PATH),
    large: canvas.thumbnail !== null,
  };
}

/**
 * The app's index.html with the page's title, and Open Graph and Twitter tags for link previews,
 * which apps such as Slack read without running the app.
 */
export function withPageMeta(html: string, meta: PageMeta): string {
  const tag = (attr: "property" | "name", key: string, value: string) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  const tags = [
    tag("property", "og:site_name", "Canvas Comments"),
    tag("property", "og:type", "website"),
    tag("property", "og:title", meta.title),
    tag("property", "og:description", meta.description),
    tag("property", "og:url", meta.url),
    tag("name", "description", meta.description),
    tag("property", "og:image", meta.image),
    tag("name", "twitter:card", meta.large ? "summary_large_image" : "summary"),
    tag("name", "twitter:image", meta.image),
  ];
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(meta.title)}</title>`)
    .replace("</head>", `    ${tags.join("\n    ")}\n  </head>`);
}
