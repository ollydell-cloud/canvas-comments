// The docs' picture indexes: every image and diagram in docs-site/docs, with the page and section
// it appears in, written to two generated pages: Images and diagrams (technical/images.md, every
// picture, for maintainers) and Screens at a glance (user-guide/screens.md, the user guide's, in
// plain words). Run by docs-site/docusaurus.config.ts each time the docs are built or previewed, so
// they can't go stale; both are in .gitignore. The heading anchors follow Docusaurus's (github-slugger), and the
// docs build fails on a broken one (onBrokenAnchors), so a wrong link can't slip through.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";

/** Anchors as Docusaurus makes them (github-slugger): lower case, punctuation gone, spaces to hyphens, repeats numbered. */
export function createSlugger() {
  const occurrences = new Map();
  return (text) => {
    const base = text
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    let slug = base;
    while (occurrences.has(slug)) {
      const n = occurrences.get(base) + 1;
      occurrences.set(base, n);
      slug = `${base}-${n}`;
    }
    occurrences.set(slug, 0);
    return slug;
  };
}

/** A heading's or link's Markdown as the plain text a reader sees: no emphasis, code ticks or link targets. */
export function plainText(markdown) {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__|\*|_)(.+?)\1/g, "$2")
    .replace(/<[^>]+>/g, "")
    .trim();
}

const HEADING = /^(#{1,6})\s+(.*?)\s*(?:\{#([\w-]+)\})?\s*$/;
const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)/;
const MD_IMAGE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const HTML_IMAGE = /<img\b[^>]*>/gi;
const attr = (tag, name) =>
  tag
    .match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))
    ?.slice(1)
    .find((v) => v !== undefined) ?? null;

/**
 * A page's title and its pictures, in order: Markdown and HTML images (not ones quoted in code) and
 * Mermaid diagrams (fenced ```mermaid blocks), each with the section it's under (the nearest
 * heading above it, from ##; null before any) and its line.
 */
export function readPage(markdown) {
  const lines = markdown.split("\n");
  const slug = createSlugger();
  let title = null;
  let section = null;
  let fence = null;
  let start = 0;
  const pictures = [];
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      for (const line of lines.slice(1, end)) {
        const m = line.match(/^title:\s*["']?(.*?)["']?\s*$/);
        if (m) title = m[1];
      }
      start = end + 1;
    }
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const f = line.match(FENCE);
    if (fence) {
      if (f && f[1][0] === fence.mark[0] && f[1].length >= fence.mark.length && !f[2]) fence = null;
      else if (fence.mermaid && !fence.type && line.trim()) fence.type = fence.picture.alt = `Mermaid diagram: ${line.trim().split(/\s+/)[0]}`;
      continue;
    }
    if (f) {
      fence = { mark: f[1], mermaid: f[2] === "mermaid", type: null, picture: null };
      if (fence.mermaid) {
        fence.picture = { kind: "diagram", src: null, alt: "Mermaid diagram", section, line: i + 1 };
        pictures.push(fence.picture);
      }
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      const text = plainText(h[2]);
      const anchor = h[3] ?? slug(text);
      if (h[1].length === 1) title ??= text;
      else section = { title: text, anchor };
      continue;
    }
    const prose = line.replace(/`[^`]*`/g, "");
    for (const m of prose.matchAll(MD_IMAGE)) pictures.push({ kind: "image", src: m[2], alt: m[1], section, line: i + 1 });
    for (const m of prose.matchAll(HTML_IMAGE)) {
      const src = attr(m[0], "src");
      if (src) pictures.push({ kind: "image", src, alt: attr(m[0], "alt") ?? "", section, line: i + 1 });
    }
  }
  return { title, pictures };
}

/** Text for a Markdown table cell in MDX: characters that would start syntax, escaped. */
const cell = (text) => text.replace(/[\\|{}<>[\]*_`]/g, (c) => `\\${c}`);
const toPosix = (p) => p.split(sep).join(posix.sep);

/**
 * The two indexes. `technical`: every picture, with its file, for maintainers. `user`: the user
 * guide's pictures only, in plain words for the people the guide is for, without files or how the
 * page is made.
 */
export const VARIANTS = {
  technical: {
    title: "Images and diagrams",
    columns: ["Picture", "What it shows", "Appears in"],
    showFiles: true,
    intro: (count, pages) => [
      `Every picture in this documentation: ${count} on ${pages} pages, in reading order. Each links to the page and the section it appears in; select a picture to open it full size. The user guide's are also on [Screens at a glance](../user-guide/screens.md), for its readers.`,
      "",
      "This page is made from the other pages each time the docs are built or previewed (`scripts/docs-image-index.mjs`, run from `docusaurus.config.ts`), so it's always up to date. See [Maintaining the documentation](documentation.md#images-and-diagrams).",
    ],
    none: "There are no pictures in the documentation yet.",
  },
  user: {
    title: "Screens at a glance",
    columns: null,
    showFiles: false,
    intro: (count) => [
      `All ${count} screens shown in this guide, in the order the guide shows them. Find the one that looks like what's in front of you, then follow its link to the part of the guide that explains it. Select a picture to see it full size.`,
    ],
    none: "There are no pictures in the guide yet.",
  },
};

/**
 * An index page's Markdown, from the pages (`file`: a path under `docsDir`, in reading order) and
 * what readPage() found in each. Each picture once, in order of first appearance, with every page
 * and section it appears in; thumbnails link to the full picture. Worded for `variant` (VARIANTS).
 */
export function renderIndex(pages, { docsDir, outFile, baseUrl = "/", variant = "technical" }) {
  const v = VARIANTS[variant];
  const outDir = dirname(outFile);
  const link = (file) => {
    const rel = toPosix(relative(outDir, file));
    return rel.startsWith(".") ? rel : `./${rel}`;
  };
  const byKey = new Map();
  for (const page of pages) {
    const pageTitle = page.title ?? toPosix(relative(docsDir, page.file));
    page.pictures.forEach((p, i) => {
      const local = p.src && !/^[a-z]+:|^\/\//i.test(p.src) && !p.src.startsWith("/");
      const target = local ? resolve(dirname(page.file), p.src.split(/[?#]/)[0]) : null;
      const key = p.kind === "diagram" ? `${page.file}#diagram-${i}` : (target ?? p.src);
      let entry = byKey.get(key);
      if (!entry) {
        entry = { ...p, target, uses: [] };
        byKey.set(key, entry);
      }
      entry.uses.push({ page: page.file, pageTitle, section: p.section });
    });
  }
  const entries = [...byKey.values()];
  const pageCount = new Set(entries.flatMap((e) => e.uses.map((u) => u.page))).size;
  const thumb = (e, card = false) => {
    if (e.kind === "diagram") return "Diagram";
    const src = e.target ? `require(${JSON.stringify(link(e.target))}).default` : JSON.stringify(e.src.startsWith("/") ? posix.join(baseUrl, e.src) : e.src);
    const size = card ? "" : ` width="200" style={{ maxWidth: "none" }}`;
    return `<a href={${src}}><img src={${src}} alt={${JSON.stringify(e.alt)}}${size} /></a>`;
  };
  const where = (u) => {
    const page = `[${cell(u.pageTitle)}](${link(u.page)})`;
    if (u.section) return `${page} › [${cell(u.section.title)}](${link(u.page)}#${u.section.anchor})`;
    return v.showFiles ? `${page} (top)` : page;
  };
  const description = (e) => cell(e.alt || "(no description)");
  // A table (`columns`), or with none, a grid of cards (.picture-grid in custom.css) that's one
  // across on a phone: each card's picture, description and links, Markdown between blank lines.
  const body = v.columns
    ? [
        `| ${v.columns.join(" | ")} |`,
        "|---|---|---|",
        ...entries.map((e) => {
          const file = !v.showFiles ? "" : e.target ? `<br />\`${toPosix(relative(docsDir, e.target))}\`` : e.src ? `<br />\`${e.src}\`` : "";
          return `| ${thumb(e)} | ${description(e)}${file} | ${e.uses.map(where).join("<br />")} |`;
        }),
      ]
    : [
        '<div className="picture-grid">',
        "",
        ...entries.flatMap((e) => [
          '<div className="picture-card">',
          "",
          thumb(e, true),
          "",
          description(e),
          "",
          `Explained in ${e.uses.map(where).join(", and in ")}`,
          "",
          "</div>",
          "",
        ]),
        "</div>",
      ];
  return [
    "---",
    `title: ${v.title}`,
    `sidebar_label: ${v.title}`,
    "---",
    "",
    "{/* Generated by scripts/docs-image-index.mjs when the docs are built or previewed. Don't edit: change the pages it lists. */}",
    "",
    `# ${v.title}`,
    "",
    ...v.intro(entries.length, pageCount),
    "",
    ...(entries.length ? body : [v.none]),
    "",
  ].join("\n");
}

/** Every Markdown page under `dir`, as absolute paths. */
function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const path = join(dir, d.name);
    if (d.isDirectory()) return markdownFiles(path);
    return /\.mdx?$/.test(d.name) ? [path] : [];
  });
}

/**
 * Writes an index page: reads the pages under `docsDir` (only those under the folder `only`, if
 * given, such as "user-guide"), not the generated indexes (`skip`) or the page itself, in the order
 * of `order` (doc ids, as in sidebars.ts), then any others alphabetically. Writes only when it
 * changed, so a preview doesn't reload for nothing. Returns the number of pictures.
 */
export function writeImageIndex({ docsDir, outFile, order = [], baseUrl = "/", variant = "technical", only = null, skip = [] }) {
  const id = (file) => toPosix(relative(docsDir, file)).replace(/\.mdx?$/, "");
  const rank = (file) => {
    const i = order.indexOf(id(file));
    return i < 0 ? order.length : i;
  };
  const files = markdownFiles(docsDir)
    .filter((f) => ![outFile, ...skip].some((g) => resolve(g) === resolve(f)))
    .filter((f) => !only || id(f).startsWith(`${only}/`))
    .sort((a, b) => rank(a) - rank(b) || id(a).localeCompare(id(b)));
  const pages = files.map((file) => ({ file, ...readPage(readFileSync(file, "utf8")) }));
  const text = renderIndex(pages, { docsDir, outFile, baseUrl, variant });
  mkdirSync(dirname(outFile), { recursive: true });
  if (!existsSync(outFile) || readFileSync(outFile, "utf8") !== text) writeFileSync(outFile, text);
  return pages.reduce((n, p) => n + p.pictures.length, 0);
}
