import type { NoteColor, WidgetView } from "../../shared/protocol.js";
import type { Finish, ModelOrientation, ModelShape } from "../../shared/modelLibrary.js";

/** What copying a sticky note, diagram, widget, 3D model, checklist, video or picture keeps: enough to make another one like it. */
export type CopiedItem =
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
 * `offset` world units right of and below the last, so repeated pastes cascade.
 */
export function itemToPaste(token: string, text: string, offset: number): CopiedItem | null {
  if (!copied) return null;
  const matches = token ? token === copied.token : text !== "" && text.replace(/\r\n/g, "\n") === copied.text;
  if (!matches) return null;
  copied.last = { x: Math.round(copied.last.x + offset), y: Math.round(copied.last.y + offset) };
  return { ...copied.item, ...copied.last };
}

/** Forgets the copy (tests). */
export function clearCopied(): void {
  copied = null;
}
