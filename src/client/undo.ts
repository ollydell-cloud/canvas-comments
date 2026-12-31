import type {
  AddedItem,
  Anchor,
  Canvas,
  CanvasImage,
  ScaledItem,
  Shape,
  ShapeFieldsInput,
  ShapeType,
  CanvasModel,
  CanvasOptions,
  Checklist,
  Diagram,
  FrameLayout,
  Note,
  Stroke,
  Thread,
  Video,
  Widget,
  ItemFlagChange,
  ItemPlacementChange,
  OwnChange,
  OwnField,
  OwnValues,
  NamedColour,
} from "../shared/protocol.js";
import type { Request, WithoutId } from "./useRealtime.js";
import { COLOUR_FIELDS, NAME_FIELD, NAME_FIELDS, type OwnColours, patchTo, sameField, sameOwn, withoutName } from "../shared/colours.js";
import { type Kind, type Link, linkOf, ownFieldsOf, withNames } from "../shared/components.js";
import { sameMaterials } from "../shared/modelLibrary.js";

/**
 * Undo and redo, after Figma's multiplayer undo: each person undoes only their own changes, and a
 * step is applied to the canvas as it is now, not as it was. Undoing a step records, at that
 * moment, the step that redoes it (and redoing records the undo), so undoing a lot and redoing
 * back to the present leaves the canvas as it was, even if others changed it in between.
 *
 * A step says what a thing should become ("this thread resolved", "this comment's text is …").
 * Deleting and restoring are steps too: the server keeps a deleted comment for a day, and only
 * whoever deleted it can restore it (comment.restore).
 */
export type Step =
  | { kind: "delete"; threadId: string; commentId: string }
  | { kind: "restore"; threadId: string; commentId: string }
  | { kind: "edit"; threadId: string; commentId: string; body: string }
  | { kind: "resolve"; threadIds: string[]; resolved: boolean }
  | { kind: "move"; threadId: string; anchor: Anchor }
  | { kind: "like"; threadId: string; commentId: string; liked: boolean }
  | { kind: "rename"; canvasId: string; name: string }
  | { kind: "lock"; canvasId: string; locked: boolean }
  | { kind: "options"; canvasId: string; options: Partial<CanvasOptions> }
  | { kind: "note"; noteId: string; fields: NoteFields }
  | { kind: "noteDelete"; noteId: string }
  | { kind: "noteRestore"; noteId: string }
  | { kind: "diagram"; diagramId: string; fields: DiagramFields }
  | { kind: "diagramDelete"; diagramId: string }
  | { kind: "diagramRestore"; diagramId: string }
  | { kind: "widget"; widgetId: string; fields: WidgetFields }
  | { kind: "widgetDelete"; widgetId: string }
  | { kind: "widgetRestore"; widgetId: string }
  | { kind: "model"; modelId: string; fields: ModelFields }
  | { kind: "modelDelete"; modelId: string }
  | { kind: "modelRestore"; modelId: string }
  /** Bring back the models `restore` and delete the models `remove`, together: undoing taking a model apart, and redoing it. */
  | { kind: "modelSwap"; restore: string[]; remove: string[] }
  | { kind: "checklist"; checklistId: string; fields: ChecklistFields }
  | { kind: "checklistTick"; checklistId: string; taskId: string; done: boolean }
  | { kind: "checklistDelete"; checklistId: string }
  | { kind: "checklistRestore"; checklistId: string }
  | { kind: "stroke"; strokeId: string; fields: StrokeFields }
  | { kind: "strokeDelete"; strokeId: string }
  | { kind: "strokeRestore"; strokeId: string }
  | { kind: "video"; videoId: string; fields: VideoFields }
  | { kind: "videoDelete"; videoId: string }
  | { kind: "videoRestore"; videoId: string }
  | { kind: "image"; imageId: string; fields: ImageFields }
  | { kind: "imageDelete"; imageId: string }
  | { kind: "imageRestore"; imageId: string }
  | { kind: "shape"; shapeId: string; fields: ShapeFields }
  /** A frame's layout, with its size and the places of what was in it, which a layout moved. */
  | { kind: "layout"; shapeId: string; layout: FrameLayout | null; w?: number; h?: number; items: { id: string; x: number; y: number }[] }
  /** A frame and what's in it, each with this place and these measures (frame.scale). */
  | { kind: "scale"; shapeId: string; items: ScaledItem[] }
  /** A frame is a component, or not. */
  | { kind: "component"; shapeId: string; on: boolean }
  /** A linked copy follows its component, or is detached. */
  | { kind: "linked"; shapeId: string; on: boolean }
  /**
   * What some items of a linked copy have of their own (component.own). `was`: how they looked, for when the copy
   * doesn't follow its component any more, and so can't take that from it.
   */
  | { kind: "own"; copyId: string; parts: (OwnChange & { was: OwnValues })[] }
  | { kind: "shapeDelete"; shapeId: string }
  | { kind: "shapeRestore"; shapeId: string }
  /** Bring back the strokes `restore` and delete the strokes `remove`, together: undoing an erase, and redoing it. */
  | { kind: "strokeSwap"; restore: string[]; remove: string[] }
  /** Several items of any kinds, each to a place or layer: a selection moved, aligned or layered (items.update). */
  | { kind: "items"; items: ItemPlacementChange[] }
  /** Items hidden, shown, locked or unlocked (items.flags), each to what it was. */
  | { kind: "flags"; canvasId: string; items: ItemFlagChange[] }
  /** A named colour is there, like this. */
  | { kind: "colour"; colour: NamedColour }
  | { kind: "colourDelete"; colourId: string }
  /** `colours`: the named colours that came with the items, as a web page's do, and go with them if nothing else uses them. */
  | { kind: "itemsDelete"; itemIds: string[]; colours?: NamedColour[] }
  | { kind: "itemsRestore"; itemIds: string[]; colours?: NamedColour[] };

/** Where each kind of item is among the canvas's. */
export const LISTS = {
  note: "notes",
  checklist: "checklists",
  diagram: "diagrams",
  shape: "shapes",
  image: "images",
  video: "videos",
  widget: "widgets",
  model: "models",
  stroke: "strokes",
} as const satisfies Record<Kind, keyof State>;
type Items = Pick<State, (typeof LISTS)[Kind]>;
const KINDS = Object.keys(LISTS) as Kind[];

/** Any item on the canvas by its id, with its kind. */
export function foundIn(state: Items, id: string): AddedItem | undefined {
  for (const kind of KINDS) {
    const item = state[LISTS[kind]].get(id);
    if (item) return { kind, item } as AddedItem;
  }
  return undefined;
}
/** Every item on the canvas, by its id. */
export const allIn = (state: Items): Map<string, AddedItem> =>
  new Map(KINDS.flatMap((kind) => [...state[LISTS[kind]]].map(([id, item]) => [id, { kind, item } as AddedItem] as const)));
/** Any item on the canvas by its id, whatever its kind: for steps on a selection. */
export const itemIn = (state: Items, id: string): { x: number; y: number; z: number } | undefined => foundIn(state, id)?.item;

/** Each change's fields that differ from its item now; items gone are left out. */
function placementsToMake(state: State, items: readonly ItemPlacementChange[]): ItemPlacementChange[] {
  const out: ItemPlacementChange[] = [];
  for (const change of items) {
    const item = itemIn(state, change.id);
    if (!item) continue;
    const moves = change.x !== undefined && (change.x !== item.x || change.y !== item.y);
    const layers = change.z !== undefined && change.z !== item.z;
    if (moves || layers) out.push({ id: change.id, ...(moves && { x: change.x, y: change.y }), ...(layers && { z: change.z }) });
  }
  return out;
}

/** An item's place and measures now, of those that `change` sets, in its order. */
function measuresNow(state: State, change: ScaledItem): ScaledItem {
  const item = itemIn(state, change.id) as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.keys(change).map((key) => [key, item[key]])) as unknown as ScaledItem;
}

/** Each change's flags that differ from the canvas's now. */
function flagsToSet(canvas: Canvas, items: readonly ItemFlagChange[]): ItemFlagChange[] {
  const out: ItemFlagChange[] = [];
  for (const { id, hidden, locked } of items) {
    const hides = hidden !== undefined && hidden !== canvas.hiddenItems.includes(id);
    const locks = locked !== undefined && locked !== canvas.lockedItems.includes(id);
    if (hides || locks) out.push({ id, ...(hides && { hidden }), ...(locks && { locked }) });
  }
  return out;
}

/** The linked copy an item is in, if it follows a component that's here. */
export function followingLink(state: Pick<State, "shapes">, id: string): Link | null {
  const link = linkOf(state.shapes.values(), id);
  return link && state.shapes.get(link.copy.copyOf!)?.component ? link : null;
}

/** The fields a change to them names, whatever their values. */
const ownKeys = (values: object): OwnField[] => [...new Set(Object.keys(values).map((key) => withoutName(key) as OwnField))];
const ownValues = ({ own = {}, follow = [] }: OwnChange): OwnValues => ({ ...own, ...Object.fromEntries(follow.map((key) => [key, null])) });
const valueOf = ({ item }: AddedItem, key: string): unknown => (item as unknown as Record<string, unknown>)[key];
/** Those of these values that an item doesn't have now. */
const ownDiffering = (found: AddedItem, values: OwnValues): OwnValues => {
  const { ownColours, ...rest } = Object.fromEntries(Object.entries(values).filter(([key]) => !sameOwn(withoutName(key), found.item, values))) as OwnValues;
  // A change to those it has now.
  return { ...rest, ...(ownColours !== undefined && { ownColours: patchTo((found.item as Shape).ownColours, ownColours as OwnColours | null) }) };
};

/** What takes an item's words, colours and width back to how they are now, its own or not. */
function ownNow(link: Link, found: AddedItem, keys: readonly OwnField[]): OwnChange & { was: OwnValues } {
  const { own } = link.copy.parts![link.of]!;
  const values = (list: readonly OwnField[]): OwnValues => Object.fromEntries(withNames(list).map((key) => [key, valueOf(found, key)]));
  return { id: found.item.id, own: values(keys.filter((k) => own.includes(k))), follow: keys.filter((k) => !own.includes(k)), was: values(keys) };
}

/** The step back from a change to what a linked copy can have of its own, or null if it's another change. */
function ownStep(state: State, id: string, fields: object): Step | null {
  const keys = ownKeys(fields);
  const found = foundIn(state, id);
  const link = found && followingLink(state, id);
  if (!link || !keys.every((key) => ownFieldsOf(found.kind, link.copy.id === id).includes(key))) return null;
  return { kind: "own", copyId: link.copy.id, parts: [ownNow(link, found, keys)] };
}

/** These items, and all of each linked copy among them: it goes and comes back whole, with what it has been given since. */
function wholeCopies(state: State, itemIds: readonly string[]): string[] {
  const parts = itemIds.flatMap((id) => {
    const shape = state.shapes.get(id);
    return shape?.copyOf ? Object.values(shape.parts ?? {}).flatMap((p) => (itemIn(state, p.id) ? [p.id] : [])) : [];
  });
  return [...new Set([...itemIds, ...parts])];
}

/** The parts of a sticky note a step can set. */
export type NoteFields = Partial<Pick<Note, "text" | "color" | "x" | "y" | "z">>;
/** The parts of a diagram a step can set. */
export type DiagramFields = Partial<Pick<Diagram, "source" | "x" | "y" | "w" | "h" | "z">>;
/** The parts of a video a step can set. */
export type VideoFields = Partial<Pick<Video, "url" | "x" | "y" | "w" | "h" | "z">>;
/** The parts of a shape a step can set: any, as shape.update names them (its type is `shapeType`). */
export type ShapeFields = Omit<ShapeFieldsInput, "type"> & { shapeType?: ShapeType };
/** A shape's fields as shape.update names them, to compare and copy. */
const shapeView = (shape: Shape): ShapeFields => ({ ...shape, shapeType: shape.type });
/** A colour and the name it comes from go together: a colour given without one comes from none. */
const withBothOfColours = (shape: Shape, fields: ShapeFields): ShapeFields => {
  const both = { ...fields };
  for (const key of COLOUR_FIELDS) {
    const name = NAME_FIELD[key];
    if (!(key in fields || name in fields)) continue;
    both[key] = key in fields ? fields[key] : shape[key];
    both[name] = name in fields ? fields[name] : fields[key] === shape[key] ? shape[name] : null;
  }
  return both;
};
/** A shape's fields that differ from `fields`: a path's points, curves and other outlines are compared one by one, and go together. */
const shapeDiffering = (shape: Shape, fields: ShapeFields): ShapeFields => {
  const { points, curves = null, starts = null, ownColours, ...rest } = withBothOfColours(shape, fields);
  const own = Object.entries(ownColours ?? {}).filter(([id, value]) => (shape.ownColours?.[id] ?? null) !== value);
  for (const key of COLOUR_FIELDS) if (key in rest && sameField(key, shape, rest)) for (const k of [key, NAME_FIELD[key]] as const) delete rest[k];
  const same = points === undefined || JSON.stringify([points, curves, starts]) === JSON.stringify([shape.points, shape.curves, shape.starts]);
  const colours = Object.fromEntries(Object.entries(rest).filter(([key]) => ([...COLOUR_FIELDS, ...NAME_FIELDS] as string[]).includes(key)));
  return {
    ...differing(shapeView(shape), rest),
    ...colours,
    ...(own.length > 0 && { ownColours: Object.fromEntries(own) }),
    ...(!same && { points, curves, starts }),
  };
};

/** The parts of a picture a step can set: not its file. */
export type ImageFields = Partial<Pick<CanvasImage, "x" | "y" | "w" | "h" | "z">>;
/** The parts of a widget a step can set. */
export type WidgetFields = Partial<Pick<Widget, "feedId" | "view" | "key" | "x" | "y" | "w" | "h" | "z">>;
/** The parts of a checklist a step can set. `tasks` is the whole list; a task's `done` comes back only with a task that comes back. */
export type ChecklistFields = Partial<Pick<Checklist, "title" | "tasks" | "x" | "y" | "w" | "z">>;
/** The parts of a highlighter stroke a step can set: its points are fixed once drawn. */
export type StrokeFields = Partial<Pick<Stroke, "color" | "x" | "y" | "z">>;
/** The parts of a 3D model a step can set. */
export type ModelFields = Partial<
  Pick<
    CanvasModel,
    "assetId" | "name" | "part" | "piece" | "color" | "finish" | "materials" | "wireframe" | "explode" | "shape" | "orientation" | "x" | "y" | "w" | "h" | "z"
  >
>;

/** A step on the undo or redo list, with what the person did, for the buttons: "reply", "resolve". */
export interface Entry {
  step: Step;
  label: string;
  /**
   * Entries with the same key in a row are one step: the first is kept (it takes things back to
   * before them all). Used for typing in a sticky note, saved as you go.
   */
  merge?: string;
}

/** The canvas now, and who's asking. */
export interface State {
  me: string;
  threads: ReadonlyMap<string, Thread>;
  notes: ReadonlyMap<string, Note>;
  diagrams: ReadonlyMap<string, Diagram>;
  widgets: ReadonlyMap<string, Widget>;
  models: ReadonlyMap<string, CanvasModel>;
  checklists: ReadonlyMap<string, Checklist>;
  strokes: ReadonlyMap<string, Stroke>;
  videos: ReadonlyMap<string, Video>;
  images: ReadonlyMap<string, CanvasImage>;
  shapes: ReadonlyMap<string, Shape>;
  canvas: Canvas | null;
}

/** A message that can carry a request id, without it. */
export type Change = WithoutId<Request>;

const commentIn = (state: State, threadId: string, commentId: string) => state.threads.get(threadId)?.comments.find((c) => c.id === commentId);
/** The fields of `fields` that differ from the item's (a note's or diagram's). */
const differing = <F extends object>(item: F, fields: Partial<F>): Partial<F> =>
  Object.fromEntries(Object.entries(fields).filter(([key, value]) => item[key as keyof F] !== value)) as Partial<F>;
/** The item's current values of the fields given. */
const currentOf = <F extends object>(item: F, fields: Partial<F>): Partial<F> =>
  Object.fromEntries(Object.keys(fields).map((key) => [key, item[key as keyof F]])) as Partial<F>;
/** x and y go together in note.update and diagram.update. */
const withBothCoordinates = <F extends NoteFields | DiagramFields | WidgetFields | StrokeFields | VideoFields | ImageFields | ShapeFields>(
  item: { x: number; y: number },
  fields: F,
): F => ("x" in fields || "y" in fields ? { ...fields, x: fields.x ?? item.x, y: fields.y ?? item.y } : fields);
/** w and h go together in diagram.update. */
const withBothSizes = <F extends DiagramFields | WidgetFields | VideoFields | ImageFields>(item: { w: number; h: number }, fields: F): F =>
  "w" in fields || "h" in fields ? { ...fields, w: fields.w ?? item.w, h: fields.h ?? item.h } : fields;
const diagramPairs = (diagram: Diagram, fields: DiagramFields) => withBothSizes(diagram, withBothCoordinates(diagram, fields));
const videoPairs = (video: Video, fields: VideoFields) => withBothSizes(video, withBothCoordinates(video, fields));
const imagePairs = (image: CanvasImage, fields: ImageFields) => withBothSizes(image, withBothCoordinates(image, fields));
/** A widget's feed, view and key go together: a view must suit its feed, and a key belongs to one feed. */
const withWholeSetup = (widget: Widget, fields: WidgetFields): WidgetFields =>
  "feedId" in fields || "view" in fields || "key" in fields
    ? { ...fields, feedId: fields.feedId ?? widget.feedId, view: fields.view ?? widget.view, key: fields.key !== undefined ? fields.key : widget.key }
    : fields;
const widgetPairs = (widget: Widget, fields: WidgetFields) => withWholeSetup(widget, withBothSizes(widget, withBothCoordinates(widget, fields)));
/** The part and piece shown go with the library model: another one is whole, so undoing that must say which part it was. */
const withWholeAsset = (model: CanvasModel, fields: ModelFields): ModelFields =>
  "assetId" in fields || "part" in fields || "piece" in fields
    ? { ...fields, assetId: fields.assetId ?? model.assetId, part: fields.part ?? null, piece: fields.piece ?? null }
    : fields;
const modelPairs = (model: CanvasModel, fields: ModelFields) => withWholeAsset(model, withBothSizes(model, withBothCoordinates(model, fields)));
/** A model's fields that differ from `fields`: its materials, shape and orientation are objects, compared by their values. */
const modelDiffering = (model: CanvasModel, fields: ModelFields): ModelFields => {
  // Which library model, part and piece go together: all of them, if any differs.
  const whole = (["assetId", "part", "piece"] as const).some((key) => key in fields && fields[key] !== model[key]);
  return Object.fromEntries(
    Object.entries(fields).filter(([key, value]) =>
      key === "assetId" || key === "part" || key === "piece"
        ? whole
        : key === "materials"
          ? !sameMaterials(model.materials, value as Record<string, string>)
          : key === "shape" || key === "orientation"
            ? JSON.stringify(model[key]) !== JSON.stringify(value)
            : model[key as keyof CanvasModel] !== value,
    ),
  ) as ModelFields;
};
/** A checklist's fields that differ from `fields`: its tasks are compared by their ids and text (ticks are their own steps). */
const taskWords = (tasks: readonly { id: string; text: string }[]) => JSON.stringify(tasks.map((t) => [t.id, t.text]));
const checklistDiffering = (checklist: Checklist, fields: ChecklistFields): ChecklistFields =>
  Object.fromEntries(
    Object.entries(fields).filter(([key, value]) =>
      key === "tasks" ? taskWords(checklist.tasks) !== taskWords(value as Checklist["tasks"]) : checklist[key as keyof Checklist] !== value,
    ),
  ) as ChecklistFields;
const checklistPairs = (checklist: Checklist, fields: ChecklistFields) =>
  "x" in fields || "y" in fields ? { ...fields, x: fields.x ?? checklist.x, y: fields.y ?? checklist.y } : fields;
const sameAnchor = (a: Anchor, b: Anchor) => a.x === b.x && a.y === b.y && a.zoom === b.zoom && a.objectId === b.objectId;

/**
 * The message that applies `step` to the canvas now. "unchanged" if it's already that way (someone
 * else got there first: nothing to do). A step about a thread that has gone is still sent, so the
 * server says why it can't be done.
 */
export function messageFor(step: Step, state: State): Change | "unchanged" {
  switch (step.kind) {
    case "delete": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (state.threads.has(step.threadId) && (!comment || comment.deleted)) return "unchanged";
      return { type: "comment.delete", threadId: step.threadId, commentId: step.commentId };
    }
    case "restore": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (comment && !comment.deleted) return "unchanged";
      return { type: "comment.restore", threadId: step.threadId, commentId: step.commentId };
    }
    case "edit": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (comment?.body === step.body) return "unchanged";
      return { type: "comment.edit", threadId: step.threadId, commentId: step.commentId, body: step.body };
    }
    case "like": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (comment && comment.likes.includes(state.me) === step.liked) return "unchanged";
      return { type: "comment.like", threadId: step.threadId, commentId: step.commentId };
    }
    case "move": {
      const thread = state.threads.get(step.threadId);
      if (thread && sameAnchor(thread.anchor, step.anchor)) return "unchanged";
      return { type: "thread.move", threadId: step.threadId, anchor: step.anchor };
    }
    case "resolve": {
      const present = step.threadIds.filter((id) => state.threads.has(id));
      const toChange = present.filter((id) => state.threads.get(id)!.resolved !== step.resolved);
      if (present.length > 0 && toChange.length === 0) return "unchanged";
      const ids = present.length > 0 ? toChange : step.threadIds.slice(0, 1); // all gone: let the server say so
      if (ids.length === 1) return { type: "thread.resolve", threadId: ids[0]!, resolved: step.resolved };
      return { type: "threads.resolve", threadIds: ids, resolved: step.resolved };
    }
    case "rename":
      if (state.canvas?.id === step.canvasId && state.canvas.name === step.name) return "unchanged";
      return { type: "canvas.rename", canvasId: step.canvasId, name: step.name };
    case "lock":
      if (state.canvas?.id === step.canvasId && state.canvas.locked === step.locked) return "unchanged";
      return { type: "canvas.lock", canvasId: step.canvasId, locked: step.locked };
    case "options": {
      if (state.canvas?.id === step.canvasId && Object.keys(differing(state.canvas, step.options)).length === 0) return "unchanged";
      return { type: "canvas.options", canvasId: step.canvasId, ...step.options };
    }
    case "note": {
      const note = state.notes.get(step.noteId);
      if (!note) return { type: "note.update", noteId: step.noteId, ...step.fields }; // gone: the server says so
      const fields = differing(note, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "note.update", noteId: step.noteId, ...withBothCoordinates(note, fields) };
    }
    case "noteDelete":
      if (!state.notes.has(step.noteId)) return "unchanged";
      return { type: "note.delete", noteId: step.noteId };
    case "noteRestore":
      if (state.notes.has(step.noteId)) return "unchanged";
      return { type: "note.restore", noteId: step.noteId };
    case "diagram": {
      const diagram = state.diagrams.get(step.diagramId);
      if (!diagram) return { type: "diagram.update", diagramId: step.diagramId, ...step.fields }; // gone: the server says so
      const fields = differing(diagram, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "diagram.update", diagramId: step.diagramId, ...diagramPairs(diagram, fields) };
    }
    case "diagramDelete":
      if (!state.diagrams.has(step.diagramId)) return "unchanged";
      return { type: "diagram.delete", diagramId: step.diagramId };
    case "diagramRestore":
      if (state.diagrams.has(step.diagramId)) return "unchanged";
      return { type: "diagram.restore", diagramId: step.diagramId };
    case "video": {
      const video = state.videos.get(step.videoId);
      if (!video) return { type: "video.update", videoId: step.videoId, ...step.fields }; // gone: the server says so
      const fields = differing(video, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "video.update", videoId: step.videoId, ...videoPairs(video, fields) };
    }
    case "videoDelete":
      if (!state.videos.has(step.videoId)) return "unchanged";
      return { type: "video.delete", videoId: step.videoId };
    case "videoRestore":
      if (state.videos.has(step.videoId)) return "unchanged";
      return { type: "video.restore", videoId: step.videoId };
    case "image": {
      const image = state.images.get(step.imageId);
      if (!image) return { type: "image.update", imageId: step.imageId, ...step.fields }; // gone: the server says so
      const fields = differing(image, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "image.update", imageId: step.imageId, ...imagePairs(image, fields) };
    }
    case "imageDelete":
      if (!state.images.has(step.imageId)) return "unchanged";
      return { type: "image.delete", imageId: step.imageId };
    case "imageRestore":
      if (state.images.has(step.imageId)) return "unchanged";
      return { type: "image.restore", imageId: step.imageId };
    case "shape": {
      const shape = state.shapes.get(step.shapeId);
      if (!shape) return { type: "shape.update", shapeId: step.shapeId, ...step.fields }; // gone: the server says so
      const fields = shapeDiffering(shape, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "shape.update", shapeId: step.shapeId, ...withBothCoordinates(shape, fields) };
    }
    case "layout": {
      const frame = state.shapes.get(step.shapeId);
      if (frame && JSON.stringify(frame.layout) === JSON.stringify(step.layout)) return "unchanged";
      const { shapeId, layout, w, h, items } = step;
      return { type: "frame.layout", shapeId, layout, w, h, items };
    }
    case "component": {
      if ((state.shapes.get(step.shapeId)?.component ?? !step.on) === step.on) return "unchanged";
      return { type: step.on ? "component.make" : "component.unmake", shapeId: step.shapeId };
    }
    case "linked": {
      const frame = state.shapes.get(step.shapeId);
      if (frame && (frame.copyOf !== null) === step.on) return "unchanged";
      return { type: step.on ? "component.attach" : "component.detach", shapeId: step.shapeId };
    }
    case "own": {
      const parts = step.parts.flatMap(({ id, own = {}, follow = [], was }) => {
        const found = foundIn(state, id);
        const link = found && followingLink(state, id);
        if (!found) return [];
        const has: readonly OwnField[] = link ? link.copy.parts![link.of]!.own : [];
        const [values, back] = [ownDiffering(found, own), follow.filter((key) => has.includes(key))];
        return Object.keys(values).length || back.length ? [{ id, own: values, ...(back.length && { follow: back }), was }] : [];
      });
      const [first] = step.parts;
      const alone = step.parts.length === 1 && first ? foundIn(state, first.id) : undefined;
      if (alone && !followingLink(state, first!.id)) {
        const fields = ownDiffering(alone, first!.was);
        const { kind } = alone;
        return Object.keys(fields).length ? ({ type: `${kind}.update`, [`${kind}Id`]: first!.id, ...fields } as WithoutId<Request>) : "unchanged";
      }
      if (parts.length === 0) return "unchanged";
      return { type: "component.own", shapeId: step.copyId, parts: parts.map(({ was: _was, ...change }) => change) };
    }
    case "shapeDelete":
      if (!state.shapes.has(step.shapeId)) return "unchanged";
      return { type: "shape.delete", shapeId: step.shapeId };
    case "shapeRestore":
      if (state.shapes.has(step.shapeId)) return "unchanged";
      return { type: "shape.restore", shapeId: step.shapeId };
    case "widget": {
      const widget = state.widgets.get(step.widgetId);
      if (!widget) return { type: "widget.update", widgetId: step.widgetId, ...step.fields }; // gone: the server says so
      const fields = differing(widget, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "widget.update", widgetId: step.widgetId, ...widgetPairs(widget, fields) };
    }
    case "widgetDelete":
      if (!state.widgets.has(step.widgetId)) return "unchanged";
      return { type: "widget.delete", widgetId: step.widgetId };
    case "widgetRestore":
      if (state.widgets.has(step.widgetId)) return "unchanged";
      return { type: "widget.restore", widgetId: step.widgetId };
    case "model": {
      const model = state.models.get(step.modelId);
      if (!model) return { type: "model.update", modelId: step.modelId, ...step.fields }; // gone: the server says so
      const fields = modelDiffering(model, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "model.update", modelId: step.modelId, ...modelPairs(model, fields) };
    }
    case "modelDelete":
      if (!state.models.has(step.modelId)) return "unchanged";
      return { type: "model.delete", modelId: step.modelId };
    case "modelRestore":
      if (state.models.has(step.modelId)) return "unchanged";
      return { type: "model.restore", modelId: step.modelId };
    case "modelSwap": {
      const restore = step.restore.filter((id) => !state.models.has(id));
      const remove = step.remove.filter((id) => state.models.has(id));
      if (restore.length === 0 && remove.length === 0) return "unchanged";
      return { type: "models.swap", restore, remove };
    }
    case "checklist": {
      const checklist = state.checklists.get(step.checklistId);
      if (!checklist) return { type: "checklist.update", checklistId: step.checklistId, ...step.fields }; // gone: the server says so
      const fields = checklistDiffering(checklist, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "checklist.update", checklistId: step.checklistId, ...checklistPairs(checklist, fields) };
    }
    case "checklistTick": {
      const task = state.checklists.get(step.checklistId)?.tasks.find((t) => t.id === step.taskId);
      if (task?.done === step.done) return "unchanged";
      return { type: "checklist.tick", checklistId: step.checklistId, taskId: step.taskId, done: step.done };
    }
    case "checklistDelete":
      if (!state.checklists.has(step.checklistId)) return "unchanged";
      return { type: "checklist.delete", checklistId: step.checklistId };
    case "checklistRestore":
      if (state.checklists.has(step.checklistId)) return "unchanged";
      return { type: "checklist.restore", checklistId: step.checklistId };
    case "stroke": {
      const stroke = state.strokes.get(step.strokeId);
      if (!stroke) return { type: "stroke.update", strokeId: step.strokeId, ...step.fields }; // gone: the server says so
      const fields = differing(stroke, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "stroke.update", strokeId: step.strokeId, ...withBothCoordinates(stroke, fields) };
    }
    case "strokeDelete":
      if (!state.strokes.has(step.strokeId)) return "unchanged";
      return { type: "stroke.delete", strokeId: step.strokeId };
    case "strokeRestore":
      if (state.strokes.has(step.strokeId)) return "unchanged";
      return { type: "stroke.restore", strokeId: step.strokeId };
    case "strokeSwap": {
      const restore = step.restore.filter((id) => !state.strokes.has(id));
      const remove = step.remove.filter((id) => state.strokes.has(id));
      if (restore.length === 0 && remove.length === 0) return "unchanged";
      return { type: "strokes.swap", restore, remove };
    }
    case "scale": {
      if (!state.shapes.has(step.shapeId)) return "unchanged";
      const items = step.items.filter(({ id }) => itemIn(state, id));
      const same = items.every((item) => JSON.stringify(measuresNow(state, item)) === JSON.stringify(item));
      return same ? "unchanged" : { type: "frame.scale", shapeId: step.shapeId, items };
    }
    case "items": {
      const items = placementsToMake(state, step.items);
      return items.length ? { type: "items.update", items } : "unchanged";
    }
    case "flags": {
      const items = state.canvas?.id === step.canvasId ? flagsToSet(state.canvas, step.items) : step.items;
      return items.length ? { type: "items.flags", items } : "unchanged";
    }
    case "colour": {
      const { id, name, value } = step.colour;
      if (state.canvas?.colours.some((c) => c.id === id && c.name === name && c.value === value)) return "unchanged";
      return { type: "colour.put", colour: step.colour };
    }
    case "colourDelete":
      if (state.canvas && !state.canvas.colours.some((c) => c.id === step.colourId)) return "unchanged";
      return { type: "colour.delete", colourId: step.colourId };
    case "itemsDelete": {
      const itemIds = wholeCopies(state, step.itemIds).filter((id) => itemIn(state, id));
      return itemIds.length ? { type: "items.delete", itemIds, ...(step.colours && { colourIds: step.colours.map((c) => c.id) }) } : "unchanged";
    }
    case "itemsRestore": {
      const itemIds = step.itemIds.filter((id) => !itemIn(state, id));
      return itemIds.length ? { type: "items.restore", itemIds, ...(step.colours && { colours: step.colours }) } : "unchanged";
    }
  }
}

/**
 * The step that takes the canvas back to how it is now, once `step` is applied: worked out from
 * the canvas now, just before applying it. Null when there's nothing to take back to (e.g. the
 * thread has gone).
 */
export function inverse(step: Step, state: State): Step | null {
  switch (step.kind) {
    case "delete":
      return { kind: "restore", threadId: step.threadId, commentId: step.commentId };
    case "restore":
      return { kind: "delete", threadId: step.threadId, commentId: step.commentId };
    case "edit": {
      const comment = commentIn(state, step.threadId, step.commentId);
      return comment && !comment.deleted ? { ...step, body: comment.body } : null;
    }
    case "like": {
      const comment = commentIn(state, step.threadId, step.commentId);
      return comment ? { ...step, liked: comment.likes.includes(state.me) } : null;
    }
    case "move": {
      const thread = state.threads.get(step.threadId);
      return thread ? { ...step, anchor: thread.anchor } : null;
    }
    case "resolve": {
      const ids = step.threadIds.filter((id) => state.threads.has(id) && state.threads.get(id)!.resolved !== step.resolved);
      return ids.length > 0 ? { kind: "resolve", threadIds: ids, resolved: !step.resolved } : null;
    }
    case "rename":
      return state.canvas?.id === step.canvasId ? { ...step, name: state.canvas.name } : null;
    case "lock":
      return state.canvas?.id === step.canvasId ? { ...step, locked: state.canvas.locked } : null;
    case "options":
      return state.canvas?.id === step.canvasId ? { ...step, options: currentOf(state.canvas, step.options) } : null;
    case "note": {
      const note = state.notes.get(step.noteId);
      return note ? { ...step, fields: currentOf(note, withBothCoordinates(note, step.fields)) } : null;
    }
    case "noteDelete":
      return { kind: "noteRestore", noteId: step.noteId };
    case "noteRestore":
      return { kind: "noteDelete", noteId: step.noteId };
    case "diagram": {
      const diagram = state.diagrams.get(step.diagramId);
      return diagram ? { ...step, fields: currentOf(diagram, diagramPairs(diagram, step.fields)) } : null;
    }
    case "diagramDelete":
      return { kind: "diagramRestore", diagramId: step.diagramId };
    case "diagramRestore":
      return { kind: "diagramDelete", diagramId: step.diagramId };
    case "video": {
      const video = state.videos.get(step.videoId);
      return video ? { ...step, fields: currentOf(video, videoPairs(video, step.fields)) } : null;
    }
    case "videoDelete":
      return { kind: "videoRestore", videoId: step.videoId };
    case "videoRestore":
      return { kind: "videoDelete", videoId: step.videoId };
    case "image": {
      const image = state.images.get(step.imageId);
      return image ? { ...step, fields: currentOf(image, imagePairs(image, step.fields)) } : null;
    }
    case "imageDelete":
      return { kind: "imageRestore", imageId: step.imageId };
    case "imageRestore":
      return { kind: "imageDelete", imageId: step.imageId };
    case "shape": {
      const shape = state.shapes.get(step.shapeId);
      if (!shape) return null;
      const fields = currentOf(shapeView(shape), withBothOfColours(shape, withBothCoordinates(shape, step.fields)));
      if (!step.fields.ownColours) return { ...step, fields };
      // Only the ones the step sets: someone else may have changed others in the same frame.
      const own = Object.keys(step.fields.ownColours).map((id) => [id, shape.ownColours?.[id] ?? null]);
      return { ...step, fields: { ...fields, ownColours: Object.fromEntries(own) } };
    }
    case "layout": {
      const frame = state.shapes.get(step.shapeId);
      if (!frame) return null;
      const items = step.items.flatMap(({ id }) => {
        const item = itemIn(state, id);
        return item ? [{ id, x: item.x, y: item.y }] : [];
      });
      return { kind: "layout", shapeId: frame.id, layout: frame.layout, w: frame.w, h: frame.h, items };
    }
    case "component":
    case "linked":
      return { ...step, on: !step.on };
    case "own": {
      const parts = step.parts.flatMap(({ id, was }) => {
        const found = foundIn(state, id);
        const link = found && linkOf(state.shapes.values(), id);
        return link ? [ownNow(link, found, ownKeys(was))] : [];
      });
      const [first] = step.parts;
      const alone = parts.length === 0 && first ? foundIn(state, first.id) : undefined; // detached since
      if (alone)
        return { ...step, parts: [{ id: first!.id, was: Object.fromEntries(withNames(ownKeys(first!.was)).map((key) => [key, valueOf(alone, key)])) }] };
      if (parts.length === 0) return null;
      return { ...step, parts };
    }
    case "shapeDelete":
      return { kind: "shapeRestore", shapeId: step.shapeId };
    case "shapeRestore":
      return { kind: "shapeDelete", shapeId: step.shapeId };
    case "widget": {
      const widget = state.widgets.get(step.widgetId);
      return widget ? { ...step, fields: currentOf(widget, widgetPairs(widget, step.fields)) } : null;
    }
    case "widgetDelete":
      return { kind: "widgetRestore", widgetId: step.widgetId };
    case "widgetRestore":
      return { kind: "widgetDelete", widgetId: step.widgetId };
    case "model": {
      const model = state.models.get(step.modelId);
      return model ? { ...step, fields: currentOf(model, modelPairs(model, step.fields)) } : null;
    }
    case "modelDelete":
      return { kind: "modelRestore", modelId: step.modelId };
    case "modelRestore":
      return { kind: "modelDelete", modelId: step.modelId };
    case "modelSwap":
      return { kind: "modelSwap", restore: step.remove, remove: step.restore };
    case "checklist": {
      const checklist = state.checklists.get(step.checklistId);
      return checklist ? { ...step, fields: currentOf(checklist, checklistPairs(checklist, step.fields)) } : null;
    }
    case "checklistTick": {
      const task = state.checklists.get(step.checklistId)?.tasks.find((t) => t.id === step.taskId);
      return task ? { ...step, done: task.done } : null;
    }
    case "checklistDelete":
      return { kind: "checklistRestore", checklistId: step.checklistId };
    case "checklistRestore":
      return { kind: "checklistDelete", checklistId: step.checklistId };
    case "stroke": {
      const stroke = state.strokes.get(step.strokeId);
      return stroke ? { ...step, fields: currentOf(stroke, withBothCoordinates(stroke, step.fields)) } : null;
    }
    case "strokeDelete":
      return { kind: "strokeRestore", strokeId: step.strokeId };
    case "strokeRestore":
      return { kind: "strokeDelete", strokeId: step.strokeId };
    case "strokeSwap":
      return { kind: "strokeSwap", restore: step.remove, remove: step.restore };
    case "scale": {
      if (!state.shapes.has(step.shapeId)) return null;
      return { ...step, items: step.items.flatMap((item) => (itemIn(state, item.id) ? [measuresNow(state, item)] : [])) };
    }
    case "items": {
      // Each item back to where it is now, for the fields the step sets.
      const items: ItemPlacementChange[] = [];
      for (const change of step.items) {
        const item = itemIn(state, change.id);
        if (!item) continue;
        items.push({ id: change.id, ...(change.x !== undefined && { x: item.x, y: item.y }), ...(change.z !== undefined && { z: item.z }) });
      }
      return items.length ? { kind: "items", items } : null;
    }
    case "flags": {
      // Only what the step changes goes back.
      if (state.canvas?.id !== step.canvasId) return null;
      const items = flagsToSet(state.canvas, step.items).map(({ id, hidden, locked }) => ({
        id,
        ...(hidden !== undefined && { hidden: !hidden }),
        ...(locked !== undefined && { locked: !locked }),
      }));
      return items.length ? { ...step, items } : null;
    }
    case "colour":
    case "colourDelete": {
      const id = step.kind === "colour" ? step.colour.id : step.colourId;
      const now = state.canvas?.colours.find((c) => c.id === id);
      if (now) return { kind: "colour", colour: now };
      return step.kind === "colour" ? { kind: "colourDelete", colourId: id } : null;
    }
    case "itemsDelete":
      return {
        kind: "itemsRestore",
        itemIds: wholeCopies(state, step.itemIds),
        // As they are by now.
        ...(step.colours && { colours: step.colours.map((c) => state.canvas?.colours.find((n) => n.id === c.id) ?? c) }),
      };
    case "itemsRestore":
      return { kind: "itemsDelete", itemIds: step.itemIds, ...(step.colours && { colours: step.colours }) };
  }
}

/**
 * How to undo a change the person is sending, worked out from the canvas just before it, with a
 * label for the buttons. Null for messages that can't be undone (or need the server's answer
 * first: a new thread or reply is undone with addedStep()).
 */
export function undoFor(msg: Change, state: State): Entry | null {
  switch (msg.type) {
    case "comment.edit": {
      const step = inverse({ kind: "edit", threadId: msg.threadId, commentId: msg.commentId, body: msg.body }, state);
      return step && { step, label: "edit" };
    }
    case "comment.like": {
      const comment = commentIn(state, msg.threadId, msg.commentId);
      if (!comment) return null;
      const liked = comment.likes.includes(state.me);
      return { step: { kind: "like", threadId: msg.threadId, commentId: msg.commentId, liked }, label: liked ? "unlike" : "like" };
    }
    case "comment.delete":
      return { step: { kind: "restore", threadId: msg.threadId, commentId: msg.commentId }, label: "delete" };
    case "thread.resolve": {
      const step = inverse({ kind: "resolve", threadIds: [msg.threadId], resolved: msg.resolved }, state);
      return step && { step, label: msg.resolved ? "resolve" : "reopen" };
    }
    case "threads.resolve": {
      const resolved = msg.resolved !== false;
      const step = inverse({ kind: "resolve", threadIds: msg.threadIds, resolved }, state);
      return step && { step, label: resolved ? "resolve all" : "reopen all" };
    }
    case "thread.move": {
      const step = inverse({ kind: "move", threadId: msg.threadId, anchor: msg.anchor }, state);
      return step && { step, label: "move" };
    }
    case "canvas.rename": {
      const step = inverse({ kind: "rename", canvasId: msg.canvasId, name: msg.name }, state);
      return step && { step, label: "rename" };
    }
    case "canvas.lock": {
      const step = inverse({ kind: "lock", canvasId: msg.canvasId, locked: msg.locked }, state);
      return step && { step, label: msg.locked ? "lock" : "unlock" };
    }
    case "canvas.options": {
      const { type: _type, canvasId, ...options } = msg;
      const step = inverse({ kind: "options", canvasId, options }, state);
      const label = "background" in options ? "background" : "wallpaper" in options ? "background picture" : "grid" in options ? "grid" : "snap to grid";
      return step && { step, label };
    }
    case "note.update": {
      const { type: _type, noteId, ...fields } = msg;
      const step = ownStep(state, noteId, fields) ?? inverse({ kind: "note", noteId, fields }, state);
      const label = "text" in fields ? "note text" : "color" in fields ? "note colour" : "z" in fields ? "layer order" : "move note";
      return step && { step, label };
    }
    case "note.delete":
      return state.notes.has(msg.noteId) ? { step: { kind: "noteRestore", noteId: msg.noteId }, label: "delete note" } : null;
    case "diagram.update": {
      const { type: _type, diagramId, ...fields } = msg;
      const step = ownStep(state, diagramId, fields) ?? inverse({ kind: "diagram", diagramId, fields }, state);
      const label = "source" in fields ? "diagram text" : "x" in fields ? "move diagram" : "z" in fields ? "layer order" : "resize diagram";
      return step && { step, label };
    }
    case "diagram.delete":
      return state.diagrams.has(msg.diagramId) ? { step: { kind: "diagramRestore", diagramId: msg.diagramId }, label: "delete diagram" } : null;
    case "video.update": {
      const { type: _type, videoId, ...fields } = msg;
      const step = inverse({ kind: "video", videoId, fields }, state);
      const label = "url" in fields ? "video link" : "x" in fields ? "move video" : "z" in fields ? "layer order" : "resize video";
      return step && { step, label };
    }
    case "video.delete":
      return state.videos.has(msg.videoId) ? { step: { kind: "videoRestore", videoId: msg.videoId }, label: "delete video" } : null;
    case "image.update": {
      const { type: _type, imageId, ...fields } = msg;
      const step = inverse({ kind: "image", imageId, fields }, state);
      const label = "x" in fields ? "move picture" : "z" in fields ? "layer order" : "resize picture";
      return step && { step, label };
    }
    case "image.delete":
      return state.images.has(msg.imageId) ? { step: { kind: "imageRestore", imageId: msg.imageId }, label: "delete picture" } : null;
    case "shape.update": {
      const { type: _type, shapeId, ...fields } = msg;
      const step = ownStep(state, shapeId, fields) ?? inverse({ kind: "shape", shapeId, fields }, state);
      const label =
        "closed" in fields
          ? msg.closed
            ? "close shape"
            : "open shape"
          : "points" in fields
            ? "shape points"
            : "shapeType" in fields
              ? "shape type"
              : "text" in fields
                ? "shape text"
                : "rotation" in fields
                  ? "turn shape"
                  : "w" in fields || "h" in fields
                    ? "resize shape"
                    : "x" in fields
                      ? "move shape"
                      : "z" in fields
                        ? "layer order"
                        : "ownColours" in fields
                          ? "frame colours"
                          : "shape style";
      return step && { step, label };
    }
    case "frame.scale": {
      const step = inverse({ kind: "scale", shapeId: msg.shapeId, items: msg.items }, state);
      return step && { step, label: "resize frame" };
    }
    case "component.make":
      return { step: { kind: "component", shapeId: msg.shapeId, on: false }, label: "make component" };
    case "component.detach":
      return { step: { kind: "linked", shapeId: msg.shapeId, on: true }, label: "detach" };
    case "component.own": {
      const step = inverse({ kind: "own", copyId: msg.shapeId, parts: msg.parts.map((p) => ({ ...p, was: ownValues(p) })) }, state);
      return step && { step, label: "reset" };
    }
    case "shape.delete":
      return state.shapes.has(msg.shapeId) ? { step: { kind: "shapeRestore", shapeId: msg.shapeId }, label: "delete shape" } : null;
    case "items.update": {
      const step = inverse({ kind: "items", items: msg.items }, state);
      const moves = msg.items.some((i) => i.x !== undefined);
      return step && { step, label: moves ? "move items" : "layer order" };
    }
    case "colour.put": {
      const was = state.canvas?.colours.find((c) => c.id === msg.colour.id);
      const step = inverse({ kind: "colour", colour: msg.colour }, state);
      return step && { step, label: !was ? "name colour" : was.name !== msg.colour.name ? "rename colour" : "change colour" };
    }
    case "colour.delete": {
      const step = inverse({ kind: "colourDelete", colourId: msg.colourId }, state);
      return step && { step, label: "delete colour" };
    }
    case "items.flags": {
      const step = state.canvas && inverse({ kind: "flags", canvasId: state.canvas.id, items: msg.items }, state);
      const first = msg.items[0];
      const label = first?.hidden !== undefined ? (first.hidden ? "hide" : "show") : first?.locked ? "lock" : "unlock";
      return step && { step, label };
    }
    case "items.delete": {
      const itemIds = msg.itemIds.filter((id) => itemIn(state, id));
      return itemIds.length ? { step: { kind: "itemsRestore", itemIds }, label: "delete items" } : null;
    }
    case "widget.update": {
      const { type: _type, widgetId, ...fields } = msg;
      const step = inverse({ kind: "widget", widgetId, fields }, state);
      const label =
        "feedId" in fields || "view" in fields || "key" in fields
          ? "widget setup"
          : "x" in fields
            ? "move widget"
            : "z" in fields
              ? "layer order"
              : "resize widget";
      return step && { step, label };
    }
    case "widget.delete":
      return state.widgets.has(msg.widgetId) ? { step: { kind: "widgetRestore", widgetId: msg.widgetId }, label: "delete widget" } : null;
    case "model.update": {
      const { type: _type, modelId, ...fields } = msg;
      const step = inverse({ kind: "model", modelId, fields }, state);
      const label =
        "assetId" in fields
          ? "model shape"
          : "color" in fields
            ? "model colour"
            : "finish" in fields
              ? "model finish"
              : "materials" in fields
                ? "model materials"
                : "wireframe" in fields
                  ? "wireframe"
                  : "explode" in fields
                    ? "explode model"
                    : "shape" in fields
                      ? "reshape model"
                      : "orientation" in fields
                        ? "turn model"
                        : "x" in fields
                          ? "move model"
                          : "z" in fields
                            ? "layer order"
                            : "resize model";
      return step && { step, label };
    }
    case "model.delete":
      return state.models.has(msg.modelId) ? { step: { kind: "modelRestore", modelId: msg.modelId }, label: "delete model" } : null;
    case "checklist.update": {
      const { type: _type, checklistId, ...rest } = msg;
      const fields: ChecklistFields = { ...rest, tasks: rest.tasks?.map((t) => ({ id: t.id, text: t.text, done: t.done ?? false })) };
      if (!rest.tasks) delete fields.tasks;
      const step = ownStep(state, checklistId, fields) ?? inverse({ kind: "checklist", checklistId, fields }, state);
      const label =
        "tasks" in fields || "title" in fields ? "checklist text" : "x" in fields ? "move checklist" : "z" in fields ? "layer order" : "resize checklist";
      return step && { step, label };
    }
    case "checklist.tick": {
      const step =
        ownStep(state, msg.checklistId, { tasks: [] }) ??
        inverse({ kind: "checklistTick", checklistId: msg.checklistId, taskId: msg.taskId, done: msg.done }, state);
      return step && { step, label: msg.done ? "tick" : "untick" };
    }
    case "checklist.delete":
      return state.checklists.has(msg.checklistId) ? { step: { kind: "checklistRestore", checklistId: msg.checklistId }, label: "delete checklist" } : null;
    case "stroke.update": {
      const { type: _type, strokeId, ...fields } = msg;
      const step = ownStep(state, strokeId, fields) ?? inverse({ kind: "stroke", strokeId, fields }, state);
      const label = "color" in fields ? "highlight colour" : "z" in fields ? "layer order" : "move highlight";
      return step && { step, label };
    }
    case "stroke.delete":
      return state.strokes.has(msg.strokeId) ? { step: { kind: "strokeRestore", strokeId: msg.strokeId }, label: "delete highlight" } : null;
    default:
      return null;
  }
}

/**
 * How to undo a new thread or reply, from the thread the server sent back and the thread before
 * (undefined for a new thread): delete the person's comment that wasn't there before.
 */
export function addedStep(after: Thread, before: Thread | undefined, me: string): Entry | null {
  const had = new Set(before?.comments.map((c) => c.id));
  const added = [...after.comments].reverse().find((c) => c.author === me && !had.has(c.id));
  if (!added) return null;
  return { step: { kind: "delete", threadId: after.id, commentId: added.id }, label: before ? "reply" : "new comment" };
}

/** Adds an entry to the end of a list, keeping the latest `max`; one with the last entry's merge key is already covered by it. */
export function pushEntry(list: Entry[], entry: Entry, max: number): Entry[] {
  if (entry.merge !== undefined && list.at(-1)?.merge === entry.merge) return list;
  return [...list, entry].slice(-max);
}
