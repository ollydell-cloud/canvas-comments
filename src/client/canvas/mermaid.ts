import type { Theme } from "../theme.js";

/**
 * Drawing Mermaid diagrams. The library is large, so it's loaded the first time a diagram is
 * drawn: canvases without diagrams never fetch it. It runs with `securityLevel: "strict"`, so a
 * diagram's text can't add scripts, links that run code, or HTML: everyone on a canvas sees what
 * anyone writes. Labels are SVG text: Mermaid 13 draws HTML labels only with its `html-labels`
 * plugin, which isn't registered.
 */
export type Drawn = { svg: string; width: number; height: number } | { error: string };

type Mermaid = (typeof import("mermaid"))["default"];
let library: Promise<Mermaid> | null = null;
const load = () => (library ??= import("mermaid").then((m) => m.default));

/** Drawn diagrams by theme and text: the same diagram on many canvases, or drawn again after a pan, is drawn once. */
const cache = new Map<string, Promise<Drawn>>();
const CACHE_MAX = 200;
/** Mermaid's settings are global, so diagrams are drawn one at a time. */
let queue: Promise<unknown> = Promise.resolve();
let configured: Theme | null = null;
let next = 0;

/** The size Mermaid drew the diagram at, from its viewBox (its width and height are often 100%). */
function sizeOf(svg: string): { width: number; height: number } {
  const box = /viewBox="[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)"/.exec(svg);
  return box ? { width: Number(box[1]), height: Number(box[2]) } : { width: 400, height: 300 };
}

/** Mermaid's error, without its stack and parser dumps: the first line or two. */
function shortError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.split("\n").slice(0, 2).join("\n").trim() || "This isn't a diagram Mermaid can draw.";
}

export function drawDiagram(source: string, theme: Theme): Promise<Drawn> {
  const key = `${theme}\n${source}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const drawn = (queue = queue.then(async (): Promise<Drawn> => {
    if (!source.trim()) return { error: "Empty: write a diagram in Mermaid." };
    const mermaid = await load();
    if (configured !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: theme === "dark" ? "dark" : "default",
        fontFamily: "ui-sans-serif, system-ui, sans-serif",
      });
      configured = theme;
    }
    try {
      const { svg } = await mermaid.render(`mermaid-${++next}`, source);
      return { svg, ...sizeOf(svg) };
    } catch (err) {
      // A failed render can leave its scratch element in the page.
      document.getElementById(`dmermaid-${next}`)?.remove();
      return { error: shortError(err) };
    }
  })) as Promise<Drawn>;
  cache.set(key, drawn);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return drawn;
}

/** Room around a drawing inside its frame, in world pixels. */
export const DIAGRAM_PADDING = 16;

/**
 * The size a diagram's frame gets for a drawing: its own size plus padding, scaled down to fit
 * within `max` on its longer side, and no smaller than the protocol's minimum.
 */
export function frameSize(drawn: { width: number; height: number }, limits: { min: number; max: number }): { w: number; h: number } {
  const w = drawn.width + DIAGRAM_PADDING * 2;
  const h = drawn.height + DIAGRAM_PADDING * 2;
  const scale = Math.min(1, limits.max / Math.max(w, h));
  return { w: Math.max(limits.min, Math.round(w * scale)), h: Math.max(limits.min, Math.round(h * scale)) };
}

/** Diagram types Mermaid knows: text starting with one of these is taken as a diagram when pasted. */
const KEYWORDS =
  /^(flowchart|graph|sequenceDiagram|classDiagram(-v2)?|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|mindmap|timeline|zenuml|sankey(-beta)?|xychart(-beta)?|block(-beta)?|packet(-beta)?|kanban|architecture(-beta)?|radar(-beta)?|treemap(-beta)?)\b/;

/** Whether text looks like a Mermaid diagram: its first line that isn't front matter, a comment or a directive names a diagram type. */
export function looksLikeMermaid(text: string): boolean {
  let inFrontMatter = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "---") {
      inFrontMatter = !inFrontMatter;
      continue;
    }
    if (inFrontMatter || !line || line.startsWith("%%")) continue;
    return KEYWORDS.test(line);
  }
  return false;
}

/** The text a new diagram starts with. */
export const STARTER_DIAGRAM = `flowchart TD
  A[Start] --> B{Does it work?}
  B -->|Yes| C([Ship it])
  B -->|No| D[Fix it]
  D --> B
`;

/** A file name for a diagram's download: its title or first words, made safe, with .mmd. */
export function fileNameFor(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "diagram"}.mmd`;
}
