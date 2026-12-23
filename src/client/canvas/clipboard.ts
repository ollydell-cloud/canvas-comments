import type { AddedItem, NewItemMessage, NoteColor, WidgetView } from "../../shared/protocol.js";
import type { Finish, ModelOrientation, ModelShape } from "../../shared/modelLibrary.js";

/** What copying a selection, or one sticky note, diagram, widget, 3D model, checklist, video or picture, keeps: enough to make another one like it. */
export type CopiedItem =
  | CopiedItems
  | { kind: "note"; x: number; y: number; text: string; color: NoteColor }
  | { kind: "checklist"; x: number; y: number; w: number; title: string; tasks: { text: string; done: boolean }[] }
  | { kind: "diagram"; x: number; y: number; w: number; h: number; source: string }
  /** A video's link is its text for other apps. */
  | { kind: "video"; x: number; y: number; w: number; h: number; url: string }
  /** A picture: the same uploaded file again. Its name is its text for other apps. */
  | { kind: "image"; x: number; y: number; w: number; h: number; file: string; name: string }
  /** `label`: its name, the text other apps get. */
  | { kind: "widget"; x: number; y: number; w: number; h: number; feedId: string; view: WidgetView; key: string | null; label: string }
  | {
      kind: "model";
      x: number;
      y: number;
      size: number;
      assetId: string;
      /** The name of one made to order; null for a library model. */
      name: string | null;
      /** The one part it shows, or null for the whole model. */
      part: string | null;
      /** The one piece of that part it shows, or null for the whole part. */
      piece: number | null;
      color: string;
      finish: Finish;
      materials: Record<string, string>;
      wireframe: boolean;
      explode: number;
      shape: ModelShape;
      orientation: ModelOrientation;
      label: string;
    };

/** Several items, or a shape or highlighter stroke, with what's in the frames among them: added again with one items.create. */
export interface CopiedItems {
  kind: "items";
  /** The top left corner of the box round them. */
  x: number;
  y: number;
  /** Their messages, the lowest first. */
  items: NewItemMessage[];
  /** The places in `items` of those that were selected, to select their copies: not what came along in a frame. */
  picked: number[];
  /**
   * The size of the box round a selection with a frame, whose copies go side by side, where nothing lies: a frame holds
   * whatever is on it. Null for the usual step.
   */
  beside: { w: number; h: number } | null;
  label: string;
}

/** The message that adds an item like this one, in the same place. */
export function createMessageFor({ kind, item: i }: AddedItem): NewItemMessage {
  const { x, y } = i;
  switch (kind) {
    case "note":
      return { type: "note.create", x, y, color: i.color, text: i.text };
    case "checklist":
      return { type: "checklist.create", x, y, w: i.w, title: i.title, tasks: i.tasks.map((t) => ({ text: t.text, done: t.done })) };
    case "diagram":
      return { type: "diagram.create", x, y, w: i.w, h: i.h, source: i.source };
    case "shape": {
      const { type, w, h, rotation, fill, stroke, strokeWidth, radius, text, fontSize, fontWeight, align, textColor, layout, points, curves, closed } = i;
      const look = { fill, stroke, strokeWidth, radius, text, fontSize, fontWeight, align, textColor };
      return {
        type: "shape.create",
        shapeType: type,
        x,
        y,
        w,
        h,
        rotation,
        ...look,
        ...(layout && { layout }),
        ...(points && { points, ...(curves && { curves }), closed }),
      };
    }
    case "image":
      return { type: "image.create", x, y, w: i.w, h: i.h, file: i.file, name: i.name };
    case "video":
      return { type: "video.create", x, y, w: i.w, h: i.h, url: i.url };
    case "widget":
      return { type: "widget.create", x, y, w: i.w, h: i.h, feedId: i.feedId, view: i.view, key: i.key };
    case "model": {
      const { w, h, assetId, name, part, piece, color, finish, materials, wireframe, explode, shape, orientation } = i;
      return { type: "model.create", x, y, w, h, assetId, name, part, piece, color, finish, materials, wireframe, explode, shape, orientation };
    }
    case "stroke":
      return { type: "stroke.create", points: i.points.map((p, k) => p + (k % 2 === 0 ? x : y)), color: i.color, width: i.width };
  }
}

/** A new item's message, moved. */
const shifted = (msg: NewItemMessage, dx: number, dy: number): NewItemMessage =>
  msg.type === "stroke.create" ? { ...msg, points: msg.points.map((p, k) => p + (k % 2 === 0 ? dx : dy)) } : { ...msg, x: msg.x + dx, y: msg.y + dy };

/** The words in some items, a paragraph each, for other apps; how many there are when they have none. */
export function wordsOf(items: readonly AddedItem[]): string {
  const words = items.map(({ kind, item }) =>
    kind === "note" || kind === "shape"
      ? item.text
      : kind === "checklist"
        ? checklistText(item)
        : kind === "diagram"
          ? item.source
          : kind === "video"
            ? item.url
            : kind === "image"
              ? item.name
              : "",
  );
  return words.filter((w) => w.trim() !== "").join("\n\n") || `${items.length} ${items.length === 1 ? "item" : "items"} from Canvas Comments`;
}

/** The gap between copies side by side, in world units, and how many places to try for one. */
const BESIDE_GAP = 48;
const BESIDE_TRIES = 200;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far each paste lands from the one before, in screen pixels at the zoom when pasting. */
export const PASTE_OFFSET = 24;

/** The clipboard type that marks a copy as this app's, so pasting it makes the item again. */
export const CLIPBOARD_TYPE = "application/x-canvas-comments+json";

/**
 * The last item copied in this tab. Module-level, so it survives moving to another canvas. The
 * system clipboard gets the item's text (a note's words, a diagram's Mermaid) for other apps, and
 * a token in CLIPBOARD_TYPE; pasting matches either back to this copy.
 */
let copied: { item: CopiedItem; token: string; text: string; last: { x: number; y: number } } | null = null;

/** What goes on the system clipboard for an item: its text, for pasting into other apps. */
export const clipboardText = (item: CopiedItem) =>
  item.kind === "note"
    ? item.text
    : item.kind === "diagram"
      ? item.source
      : item.kind === "checklist"
        ? checklistText(item)
        : item.kind === "video"
          ? item.url
          : item.kind === "image"
            ? item.name
            : item.label;

/** A checklist as text for other apps: its title, then a Markdown task list ("- [x] Done"). */
export const checklistText = (c: { title: string; tasks: readonly { text: string; done: boolean }[] }) =>
  [c.title, ...c.tasks.map((t) => `- [${t.done ? "x" : " "}] ${t.text}`)].filter((line, i) => i > 0 || line !== "").join("\n");

/** Remembers a copied item; returns the token to put on the clipboard alongside its text. */
export function copyItem(item: CopiedItem): string {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  copied = { item, token, text: clipboardText(item), last: { x: item.x, y: item.y } };
  return token;
}

/**
 * The item to paste for what's on the clipboard, or null if it isn't this tab's last copy: the
 * token matches, or (where the browser drops custom types) the text does. Each paste lands
 * `offset` world units right of and below the last, so repeated pastes cascade; one with a frame, beside it, in the next
 * place that `isFree`.
 */
export function itemToPaste(token: string, text: string, offset: number, isFree: (box: Box) => boolean = () => true): CopiedItem | null {
  if (!copied) return null;
  const matches = token ? token === copied.token : text !== "" && text.replace(/\r\n/g, "\n") === copied.text;
  if (!matches) return null;
  const { item } = copied;
  const beside = item.kind === "items" ? item.beside : null;
  if (beside) {
    const step = Math.ceil(beside.w) + BESIDE_GAP;
    let { x } = copied.last;
    do x += step;
    while (!isFree({ x, y: copied.last.y, ...beside }) && x < copied.last.x + step * BESIDE_TRIES);
    copied.last = { x, y: copied.last.y };
  } else copied.last = { x: Math.round(copied.last.x + offset), y: Math.round(copied.last.y + offset) };
  if (item.kind === "items") {
    const [dx, dy] = [copied.last.x - item.x, copied.last.y - item.y];
    return { ...item, ...copied.last, items: item.items.map((msg) => shifted(msg, dx, dy)) };
  }
  return { ...item, ...copied.last };
}

/** Forgets the copy (tests). */
export function clearCopied(): void {
  copied = null;
}
