import { FILL_DEFAULTS, FILL_PARTS } from "../../shared/fade.js";
import { NAME_FIELDS, namesThere } from "../../shared/colours.js";
import { boundsOf } from "../../shared/arrange.js";
import { PENDING_ASSET } from "../../shared/modelLibrary.js";
import type { AddedItem, NamedColour, NewItemMessage, Shape } from "../../shared/protocol.js";

/** What copying one selected item or several keeps, with what's in the frames among them: enough to add them again, with one items.create. */
export interface Copied {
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
  /** Their text, for other apps. */
  text: string;
  canvasId: string;
  /** The canvas's named colours then: pasted on another, shapes take those it has the same of. */
  colours: readonly NamedColour[];
  /**
   * The components and linked copies that were selected: pasted on the same canvas, each is a linked copy. `at`: its
   * frame's place in `items`; `covers`: the places of what a linked copy brings itself.
   */
  links: { shapeId: string; componentId: string; at: number; covers: number[] }[];
}

/**
 * Copies the items with these ids, and what's `inside` the frames among them. `boxes`: each item's box and name.
 * Null when there's nothing to copy: a 3D model that's still being made has nothing yet.
 */
export function copyOf(
  ids: readonly string[],
  all: readonly AddedItem[],
  inside: ReadonlyMap<string, readonly string[]>,
  boxes: ReadonlyMap<string, Box & { label: string }>,
  colours: readonly NamedColour[] = [],
): Copied | null {
  const wanted = new Set(ids.flatMap((id) => [id, ...(inside.get(id) ?? [])]));
  const found = all
    .filter(({ kind, item }) => wanted.has(item.id) && !(kind === "model" && item.assetId === PENDING_ASSET))
    .sort((a, b) => a.item.z - b.item.z);
  const bounds = boundsOf(found.map(({ item }) => boxes.get(item.id) ?? { x: item.x, y: item.y, w: 0, h: 0 }));
  if (!bounds) return null;
  const [only] = found;
  const shapes = new Map(all.flatMap(({ kind, item }) => (kind === "shape" ? [[item.id, item] as const] : [])));
  const hasFrame = found.some(({ kind, item }) => kind === "shape" && item.type === "frame");
  return {
    x: bounds.x,
    y: bounds.y,
    items: found.map(createMessageFor),
    picked: found.flatMap(({ item }, i) => (ids.includes(item.id) ? [i] : [])),
    beside: hasFrame ? { w: bounds.w, h: bounds.h } : null,
    canvasId: only!.item.canvasId,
    colours,
    links: ids.flatMap((id) => {
      const frame = shapes.get(id);
      if (!frame || !(frame.component || frame.copyOf)) return [];
      const theirs = new Set(brings(frame, inside, all));
      const covers = found.flatMap(({ item }, i) => (theirs.has(item.id) ? [i] : []));
      return [{ shapeId: id, componentId: frame.copyOf ?? id, at: found.findIndex((f) => f.item.id === id), covers }];
    }),
    // A widget or 3D model has no words of its own: on its own, other apps get its name.
    text: (found.length === 1 && (only!.kind === "widget" || only!.kind === "model") && boxes.get(only!.item.id)?.label) || wordsOf(found),
  };
}

/** The items a linked copy like this frame has: its own frame, and what's in the component, or what stands for that. */
function brings(frame: Shape, inside: ReadonlyMap<string, readonly string[]>, all: readonly AddedItem[]): string[] {
  if (frame.copyOf !== null) return Object.values(frame.parts ?? {}).map((p) => p.id);
  // Not another component dragged into it, with what's in that (componentsOn()).
  const components = new Set(all.flatMap(({ kind, item }) => (kind === "shape" && item.component ? [item.id] : [])));
  const within = inside.get(frame.id) ?? [];
  const others = new Set(within.flatMap((id) => (components.has(id) ? [id, ...(inside.get(id) ?? [])] : [])));
  return [frame.id, ...within.filter((id) => !others.has(id))];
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
      const {
        type,
        w,
        h,
        rotation,
        fill,
        stroke,
        strokeWidth,
        radius,
        text,
        fontSize,
        fontWeight,
        align,
        textColor,
        layout,
        scales,
        clips,
        points,
        curves,
        starts,
        closed,
      } = i;
      const names = Object.fromEntries(NAME_FIELDS.flatMap((key) => (i[key] ? [[key, i[key]]] : [])));
      const look = {
        fill,
        ...Object.fromEntries(FILL_PARTS.flatMap((key) => (key !== "fadeName" && i[key] !== FILL_DEFAULTS[key] ? [[key, i[key]]] : []))),
        stroke,
        strokeWidth,
        radius,
        text,
        fontSize,
        fontWeight,
        align,
        textColor,
        ...names,
        ...(i.ownColours && { ownColours: i.ownColours }),
      };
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
        ...(scales && { scales }),
        ...(clips && { clips }),
        ...(points && { points, ...(curves && { curves }), ...(starts && { starts }), closed }),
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

/** A copy's messages for the canvas it's pasted on, by that one's named colours. */
export function itemsFor({ items, colours }: Copied, there: readonly NamedColour[]): NewItemMessage[] {
  const shapes = items.filter((msg) => msg.type === "shape.create");
  const named = new Map(namesThere(shapes, colours, there).map((msg, i) => [shapes[i] as NewItemMessage, msg]));
  return items.map((msg) => named.get(msg) ?? msg);
}

/** A new item's message, moved. */
const shifted = (msg: NewItemMessage, dx: number, dy: number): NewItemMessage =>
  msg.type === "stroke.create" ? { ...msg, points: msg.points.map((p, k) => p + (k % 2 === 0 ? dx : dy)) } : { ...msg, x: msg.x + dx, y: msg.y + dy };

/** The words in some items, a paragraph each, for other apps; how many there are when they have none. */
function wordsOf(items: readonly AddedItem[]): string {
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

/** The first free place to the right of a box, for one of the same size. */
export function besideOf(box: Box, isFree: (box: Box) => boolean): { x: number; y: number } {
  const { w, h, y } = box;
  const step = Math.ceil(w) + BESIDE_GAP;
  let { x } = box;
  do x += step;
  while (!isFree({ x, y, w, h }) && x < box.x + step * BESIDE_TRIES);
  return { x, y };
}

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
 * The last copy made in this tab. Module-level, so it survives moving to another canvas. The
 * system clipboard gets the items' text (a note's words, a diagram's Mermaid) for other apps, and
 * a token in CLIPBOARD_TYPE; pasting matches either back to this copy.
 */
let latest: { copy: Copied; token: string; last: { x: number; y: number } } | null = null;

/** A checklist as text for other apps: its title, then a Markdown task list ("- [x] Done"). */
export const checklistText = (c: { title: string; tasks: readonly { text: string; done: boolean }[] }) =>
  [c.title, ...c.tasks.map((t) => `- [${t.done ? "x" : " "}] ${t.text}`)].filter((line, i) => i > 0 || line !== "").join("\n");

/** Remembers a copy; returns the token to put on the clipboard alongside its text. */
export function keepCopy(copy: Copied): string {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  latest = { copy, token, last: { x: copy.x, y: copy.y } };
  return token;
}

/**
 * What to paste for what's on the clipboard, or null if it isn't this tab's last copy: the
 * token matches, or (where the browser drops custom types) the text does. Each paste lands
 * `offset` world units right of and below the last, so repeated pastes cascade; one with a frame, beside it, in the next
 * place that `isFree`.
 */
export function copyToPaste(token: string, text: string, offset: number, isFree: (box: Box) => boolean = () => true): Copied | null {
  if (!latest) return null;
  const { copy, last } = latest;
  if (token ? token !== latest.token : text === "" || text.replace(/\r\n/g, "\n") !== copy.text) return null;
  const { beside } = copy;
  if (beside) {
    latest.last = besideOf({ ...last, ...beside }, isFree);
  } else latest.last = { x: Math.round(last.x + offset), y: Math.round(last.y + offset) };
  const [dx, dy] = [latest.last.x - copy.x, latest.last.y - copy.y];
  return { ...copy, ...latest.last, items: copy.items.map((msg) => shifted(msg, dx, dy)) };
}

/** Forgets the copy (tests). */
export function clearCopied(): void {
  latest = null;
}
