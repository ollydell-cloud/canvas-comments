import { FILL_DEFAULTS, type FillPart } from "./fade.js";
import { byName, COLOUR_FIELDS, NAME_FIELD, NAME_FIELDS, nameOf, patched } from "./colours.js";
import { keptFile, PENDING_ASSET } from "./modelLibrary.js";
import {
  type AddedItem,
  type Canvas,
  type CanvasOptions,
  type CanvasTemplate,
  isWallpaperFile,
  LIMITS,
  type NamedColour,
  type OwnSizes,
  type CopyParts,
  type Shape,
} from "./protocol.js";

/**
 * A whole canvas as one file, <name>.canvas.json: readable JSON, laid out so that Git shows what changed. The server
 * writes it (canvasFiles.ts), the browser takes its pictures and 3D models out to send them one by one (client/canvasFile.ts),
 * and the server reads the rest. The format is described in docs-site/docs/technical/canvas-file.md. See DECISIONS.md (167).
 */
export const CANVAS_FILE_FORMAT = "canvas-comments-canvas";
/** Goes up when a file written now couldn't be read by the app as it was before, as with a new field. Older ones keep opening: see readCanvasFile(). */
export const CANVAS_FILE_VERSION = 8; // 2: named colours; 3: a frame's own values for them; 4: see-through fills; 5: holes in freeform shapes, and frames without a background; 6: frames that resize what's in them; 7: fading fills; 8: frames that cut off what sticks out. A file has the lowest that says what's in it
export const CANVAS_FILE_ENDING = ".canvas.json";

export type FileKind = AddedItem["kind"];
/** An item in the file: its id, only for others in the file to point to, its kind, and its fields (FILE_FIELDS). */
export type FileItem = { id: string; kind: FileKind; hidden?: true; locked?: true } & Record<string, unknown>;
/** The file without its pictures and 3D models: what the browser sends to be opened. */
export interface CanvasDocument {
  format: typeof CANVAS_FILE_FORMAT;
  version: number;
  name: string;
  canvas: { template: CanvasTemplate; colours?: NamedColour[] } & CanvasOptions;
  /** From the lowest layer up. */
  items: FileItem[];
}
export interface CanvasFile extends CanvasDocument {
  /** The pictures and 3D models it uses, by their names (their contents' hash and type), as base64. */
  files: Record<string, string>;
}

/** What's kept of each kind of item, in the order it's written. Who made it and when isn't. A new field of an item belongs here too. */
export const FILE_FIELDS: Record<FileKind, readonly string[]> = {
  note: ["x", "y", "color", "text"],
  checklist: ["x", "y", "w", "title", "tasks"],
  diagram: ["x", "y", "w", "h", "source"],
  shape:
    "type x y w h rotation text fill fillOpacity fillName fade fadeName fadeOpacity fadeAngle fadeFrom fadeTo stroke strokeName strokeWidth radius textColor textColorName fontSize fontWeight align points curves starts closed layout scales clips ownSizes ownColours component copyOf parts".split(
      " ",
    ),
  image: ["x", "y", "w", "h", "file", "name"],
  video: ["x", "y", "w", "h", "url"],
  widget: ["x", "y", "w", "h", "feedId", "view", "key"],
  model: ["assetId", "name", "part", "piece", "x", "y", "w", "h", "color", "finish", "materials", "wireframe", "explode", "shape", "orientation"],
  stroke: ["x", "y", "color", "width", "points"],
};
/** Fields left out of the file when they're null or false (and the parts of a fill, FILL_DEFAULTS), as that's what they are for a new item. */
const LEFT_OUT = new Set([
  "fade",
  "points",
  "curves",
  "starts",
  "closed",
  "layout",
  "scales",
  "clips",
  "ownSizes",
  "ownColours",
  "component",
  "copyOf",
  "parts",
  "name",
  "part",
  "piece",
  "wireframe",
  "key",
  ...NAME_FIELDS,
]);

/** The uploaded file an item shows, or null. */
export const fileOf = ({ kind, item }: AddedItem): string | null => (kind === "image" ? item.file : kind === "model" ? keptFile(item.assetId) : null);

/** The lowest version that has all that's in a file. */
function versionOf(items: readonly FileItem[], colours: readonly unknown[]): number {
  const has = (key: string) => items.some((i) => key in i);
  if (has("clips")) return 8;
  if (has("fade")) return 7;
  if (has("scales")) return 6;
  if (has("starts") || items.some((i) => i.fillOpacity === 0)) return 5;
  if (has("fillOpacity")) return 4;
  if (has("ownColours")) return 3;
  return colours.length > 0 ? 2 : 1;
}

/** A canvas as a document, with its items' links only to what's in it, and the names of the files it needs. */
export function canvasDocument(canvas: Canvas, all: readonly AddedItem[]): { document: CanvasDocument; files: string[] } {
  const kept = all
    .filter((f) => !(f.kind === "model" && f.item.assetId === PENDING_ASSET)) // still being made
    .sort((a, b) => a.item.z - b.item.z || (a.item.id < b.item.id ? -1 : 1));
  const ids = new Set(kept.map((f) => f.item.id));
  const components = new Set(kept.flatMap((f) => (f.kind === "shape" && f.item.component ? [f.item.id] : [])));
  const [hidden, locked] = [new Set(canvas.hiddenItems), new Set(canvas.lockedItems)];
  const items = kept.map((f): FileItem => {
    const { id } = f.item;
    const values = { ...f.item } as unknown as Record<string, unknown>;
    if (f.kind === "checklist") values.tasks = f.item.tasks.map(({ text, done }) => ({ text, done })); // their ids are only for comments
    if (f.kind === "shape") Object.assign(values, linksIn(f.item, ids, components), namesIn(f.item, canvas.colours));
    const fields = FILE_FIELDS[f.kind].flatMap((key) => {
      const value = values[key];
      return value === undefined ||
        (LEFT_OUT.has(key) && (value === null || value === false)) ||
        (Object.hasOwn(FILL_DEFAULTS, key) && value === FILL_DEFAULTS[key as FillPart])
        ? []
        : [[key, value] as const];
    });
    return { id, kind: f.kind, ...(hidden.has(id) && { hidden: true }), ...(locked.has(id) && { locked: true }), ...Object.fromEntries(fields) } as FileItem;
  });
  const { template, background, wallpaper, grid, snap } = canvas;
  const colours = byName(canvas.colours).map(({ id, name, value }) => ({ id, name, value }));
  const files = [...kept.map(fileOf), wallpaper && isWallpaperFile(wallpaper) ? wallpaper : null].filter((name) => name !== null);
  return {
    document: {
      format: CANVAS_FILE_FORMAT,
      version: versionOf(items, colours),
      name: canvas.name,
      canvas: { template, background, wallpaper, grid, snap, ...(colours.length > 0 && { colours }) },
      items,
    },
    files: [...new Set(files)].sort(),
  };
}

/** A shape's named colours, without those that have been deleted. */
const namesIn = (shape: Shape, colours: readonly NamedColour[]) => ({
  ...Object.fromEntries(COLOUR_FIELDS.map((key) => [NAME_FIELD[key], nameOf(shape, key, colours)?.id ?? null])),
  ownColours: patched(null, Object.fromEntries(Object.entries(shape.ownColours ?? {}).filter(([id]) => colours.some((c) => c.id === id)))),
});

/** A shape's links to other items, without those that aren't in the file: a copy whose component has gone is an ordinary frame there. */
function linksIn(
  { ownSizes, copyOf, parts }: { ownSizes: OwnSizes | null; copyOf: string | null; parts: CopyParts | null },
  ids: ReadonlySet<string>,
  components: ReadonlySet<string>,
) {
  const sorted = <T>(entries: [string, T][]) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
  const sizes = Object.entries(ownSizes ?? {}).filter(([id]) => ids.has(id));
  const follows = copyOf !== null && components.has(copyOf);
  return {
    ownSizes: sizes.length > 0 ? sorted(sizes) : null,
    copyOf: follows ? copyOf : null,
    parts: follows ? sorted(Object.entries(parts ?? {}).filter(([of, part]) => ids.has(of) && ids.has(part.id))) : null,
  };
}

/** The document as text, up to where its files go: each item on a line of its own. */
export function documentText({ format, version, name, canvas, items }: CanvasDocument): string {
  const head = JSON.stringify({ format, version, name, canvas }, null, 2).slice(0, -2);
  const lines = items.map((item) => `    ${JSON.stringify(item)}`).join(",\n");
  return `${head},\n  "items": [${lines && `\n${lines}\n  `}]`;
}

/** How long some bytes are as base64. */
export const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;

/** Why this isn't a file that can be opened, by its first fields alone; null if it may be. */
export function canvasFileProblem(value: unknown): string | null {
  const { format, version } = (typeof value === "object" && value !== null ? value : {}) as Partial<CanvasFile>;
  if (format !== CANVAS_FILE_FORMAT) return "That isn't a canvas file. Choose one saved with Download as a file.";
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return "That canvas file doesn't say which version it is.";
  if (version > CANVAS_FILE_VERSION) return "That file was made by a newer version of this app, so it can't be opened here.";
  return null;
}

/** A canvas's name as a file's: without characters that files can't have. */
export function canvasFileName(name: string): string {
  const safe = name
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, LIMITS.canvasNameMax);
  return `${safe || "Canvas"}${CANVAS_FILE_ENDING}`;
}
