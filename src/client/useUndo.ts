import { shownFill } from "../shared/colours.js";
import { useCallback, useRef, useState } from "react";
import {
  type CanvasOptions,
  type Anchor,
  type CanvasModel,
  type Checklist,
  type ClientMessage,
  type HighlighterColor,
  type Stroke,
  type Diagram,
  LIMITS,
  type Note,
  type NoteColor,
  type Thread,
  type Video,
  type CanvasImage,
  type ScaledItem,
  type Shape,
  type ShapeType,
  type Widget,
  type WidgetView,
  type FrameLayout,
  type ItemFlagChange,
  type ItemPlacementChange,
  type AddedItem,
  type NewItemMessage,
  type OwnChange,
  type NamedColour,
} from "../shared/protocol.js";
import type { Answer, ModelsChange, Realtime, StrokesChange } from "./useRealtime.js";
import {
  type Change,
  type ChecklistFields,
  type StrokeFields,
  type DiagramFields,
  type Entry,
  type ModelFields,
  type NoteFields,
  type State,
  type VideoFields,
  type ImageFields,
  type ShapeFields,
  type WidgetFields,
  addedStep,
  inverse,
  messageFor,
  pushEntry,
  undoFor,
} from "./undo.js";

/** Changes that can be undone: sending one through the hook records how to undo it. */
const UNDOABLE = new Set<ClientMessage["type"]>([
  "thread.create",
  "comment.add",
  "comment.edit",
  "comment.like",
  "comment.delete",
  "thread.resolve",
  "threads.resolve",
  "thread.move",
  "canvas.rename",
  "canvas.lock",
  "canvas.options",
  "note.create",
  "note.update",
  "note.delete",
  "diagram.create",
  "diagram.update",
  "diagram.delete",
  "widget.create",
  "widget.update",
  "widget.delete",
  "model.create",
  "model.update",
  "model.delete",
  "model.extract",
  "checklist.create",
  "checklist.update",
  "checklist.tick",
  "checklist.delete",
  "stroke.create",
  "stroke.update",
  "stroke.delete",
  "stroke.erase",
  "video.create",
  "video.update",
  "video.delete",
  "image.create",
  "image.update",
  "image.delete",
  "shape.create",
  "shape.update",
  "shape.delete",
  "items.create",
  "items.update",
  "items.flags",
  "frame.layout",
  "frame.scale",
  "component.make",
  "component.copy",
  "component.detach",
  "component.own",
  "items.delete",
  "colour.put",
  "colour.delete",
]);

/** How long an undo's own notice stays before what follows from it may take its place (tell()). */
const TELL_AFTER_MS = 2000;

/** What happened at the last undo or redo, to show and announce. `id` changes each time. */
export interface UndoNotice {
  text: string;
  id: number;
}

export interface Undo {
  /** Like Realtime.send; changes that can be undone are recorded once the server has them. */
  send: (msg: ClientMessage) => boolean;
  createThread: (body: string, anchor: Anchor) => Promise<Thread> | null;
  resolveThreads: (threadIds: string[]) => Promise<Thread[]> | null;
  moveThread: (threadId: string, anchor: Anchor) => Promise<Thread> | null;
  renameCanvas: (canvasId: string, name: string) => boolean;
  lockCanvas: (canvasId: string, locked: boolean) => boolean;
  /** Background, grid or snapping (**Background and grid…** in the ⋯ menu). */
  setCanvasOptions: (canvasId: string, options: Partial<CanvasOptions>) => boolean;
  /**
   * Adds a sticky note; resolves with it. `merge` makes the first text typed into it part of the
   * same step (see Entry.merge): undoing removes the note with its text.
   */
  /** Adds a note; `text` only for a pasted copy, which arrives with its words. */
  createNote: (x: number, y: number, color: NoteColor, merge?: string, text?: string) => Promise<Note> | null;
  /** Changes a note; changes with the same `merge` key in a row are undone together. Resolves once the server has answered. */
  updateNote: (noteId: string, fields: NoteFields, merge?: string) => Promise<Answer> | null;
  deleteNote: (noteId: string) => boolean;
  /** Adds a diagram; resolves with it. */
  createDiagram: (fields: { x: number; y: number; source: string; w?: number; h?: number }) => Promise<Diagram> | null;
  /** Changes a diagram; changes with the same `merge` key in a row are undone together. */
  updateDiagram: (diagramId: string, fields: DiagramFields, merge?: string) => Promise<Answer> | null;
  deleteDiagram: (diagramId: string) => boolean;
  /** Adds a widget; resolves with it. */
  createWidget: (fields: NewWidget) => Promise<Widget> | null;
  /** Changes a widget; resolves once the server has answered. */
  updateWidget: (widgetId: string, fields: WidgetFields) => Promise<Answer> | null;
  deleteWidget: (widgetId: string) => boolean;
  /** Adds a 3D model from the library; resolves with it. */
  createModel: (fields: NewModel) => Promise<CanvasModel> | null;
  /** Changes a model; changes with the same `merge` key in a row are undone together. Resolves once the server has answered. */
  updateModel: (modelId: string, fields: ModelFields, merge?: string) => Promise<Answer> | null;
  deleteModel: (modelId: string) => boolean;
  /** Takes a model with parts apart: a model for each part, in the frame given for it. Resolves with the new models. */
  extractModel: (modelId: string, parts: { part: string; piece?: number; x: number; y: number; size: number }[]) => Promise<ModelsChange> | null;
  /** Adds a checklist; resolves with it. `tasks` only for a pasted copy. */
  createChecklist: (fields: NewChecklist) => Promise<Checklist> | null;
  /** Changes a checklist; changes with the same `merge` key in a row are undone together (typing in it). */
  updateChecklist: (checklistId: string, fields: ChecklistFields, merge?: string) => Promise<Answer> | null;
  /** Ticks or unticks a task. */
  tickTask: (checklistId: string, taskId: string, done: boolean) => boolean;
  deleteChecklist: (checklistId: string) => boolean;
  /** Adds a highlighter stroke through `points` (world coordinates, flat); resolves with it. */
  createStroke: (points: number[], color: HighlighterColor, width: number) => Promise<Stroke> | null;
  /** Recolours, moves or restacks a stroke. Resolves once the server has answered. */
  updateStroke: (strokeId: string, fields: StrokeFields) => Promise<Answer> | null;
  deleteStroke: (strokeId: string) => boolean;
  /** Adds a video from a link; resolves with it. */
  createVideo: (fields: { x: number; y: number; url: string; w?: number; h?: number }) => Promise<Video> | null;
  /** Changes a video's link, place, size or layer. Resolves once the server has answered. */
  updateVideo: (videoId: string, fields: VideoFields) => Promise<Answer> | null;
  deleteVideo: (videoId: string) => boolean;
  /** Adds a picture of an uploaded file; resolves with it. */
  createImage: (fields: { x: number; y: number; w: number; h: number; file: string; name: string }) => Promise<CanvasImage> | null;
  /** Moves, resizes or restacks a picture. Resolves once the server has answered. */
  updateImage: (imageId: string, fields: ImageFields) => Promise<Answer> | null;
  deleteImage: (imageId: string) => boolean;
  /** Adds a shape or text box of `shapeType`; the rest default by type. Resolves with it. */
  createShape: (fields: { shapeType: ShapeType; x: number; y: number; w: number; h: number } & Omit<ShapeFields, "shapeType">) => Promise<Shape> | null;
  /** Changes any of a shape's fields. Resolves once the server has answered. `merge`: steps with the same key are one undo step (typing). */
  updateShape: (shapeId: string, fields: ShapeFields, merge?: string) => Promise<Answer> | null;
  deleteShape: (shapeId: string) => boolean;
  /** Adds several items of any kinds at once (a paste), with named colours they bring: one undo step. Resolves with them, in the order given. */
  createItems: (items: NewItemMessage[], colours?: NamedColour[]) => Promise<AddedItem[]> | null;
  /** Moves or re-layers several items of any kinds at once: one undo step. */
  updateItems: (items: ItemPlacementChange[]) => Promise<Answer> | null;
  /** Gives a frame a layout, or none; `inside`: what's in it, put back where it was when this is undone. */
  /** Resizes a frame with what's in it (scaledFrame()). */
  scaleFrame: (shapeId: string, items: ScaledItem[]) => Promise<unknown> | null;
  setLayout: (shapeId: string, layout: FrameLayout | null, inside: readonly string[]) => void;
  /** Hides, shows, locks or unlocks items (the layers panel): one step, or one per LIMITS.batchMax. */
  setFlags: (items: ItemFlagChange[]) => void;
  /** Makes a frame a component, for linked copies that follow it. */
  makeComponent: (shapeId: string) => Promise<Answer> | null;
  /** Adds linked copies of components, or like other linked copies; resolves with their shapes, each frame before what's in it. */
  addLinkedCopies: (copies: { shapeId: string; x: number; y: number }[]) => Promise<AddedItem[]> | null;
  /** Makes a linked copy an ordinary frame. */
  detachCopy: (shapeId: string) => Promise<Answer> | null;
  /** Has items of a linked copy follow its component again in words and colours of their own. */
  resetCopy: (shapeId: string, parts: OwnChange[]) => Promise<Answer> | null;
  /** Adds a named colour, or changes the one with its id; `use`: what takes a new one at once. */
  putColour: (colour: NamedColour, use?: ColourUse, merge?: string) => Promise<Answer> | null;
  deleteColour: (colourId: string) => void;
  /** Shows a notice where undo's go, unless one of those has only just come. */
  tell: (text: string) => void;
  /** Deletes several items of any kinds at once: one undo step. */
  deleteItems: (itemIds: string[]) => boolean;
  /** Rubs the eraser along `path` (world coordinates, flat), `radius` either side. Resolves with what changed, or null if it touched nothing. */
  eraseStrokes: (path: number[], radius: number) => Promise<Answer> | null;
  undo: () => void;
  redo: () => void;
  /** What the next undo and redo would take back or do again ("reply", "resolve"), or null when there's none. */
  undoLabel: string | null;
  redoLabel: string | null;
  notice: UndoNotice | null;
}

/** What takes a new named colour at once: one colour of one shape, or every one that looks like it. */
export type ColourUse = Extract<ClientMessage, { type: "colour.put" }>["use"];

/** What a new widget needs: a place, a feed and a view; a key and size are optional. */
export interface NewWidget {
  x: number;
  y: number;
  feedId: string;
  view: WidgetView;
  key?: string | null;
  w?: number;
  h?: number;
}

/** What a new checklist needs: a place; a width, title and tasks (a pasted copy's) are optional. */
export interface NewChecklist {
  x: number;
  y: number;
  w?: number;
  title?: string;
  tasks?: { text: string; done?: boolean }[];
}

/** What a new model needs: a place and a library model; the rest defaults to the library's. */
export type NewModel = { x: number; y: number; assetId: string; part?: string | null; piece?: number | null } & ModelFields;

const isChange = (msg: ClientMessage): msg is ClientMessage & Change => UNDOABLE.has(msg.type);
const isThread = (answer: Answer): answer is Thread => answer !== null && !Array.isArray(answer) && "comments" in answer;
const isDiagram = (answer: Answer): answer is Diagram => answer !== null && !Array.isArray(answer) && "source" in answer;
const isWidget = (answer: Answer): answer is Widget => answer !== null && !Array.isArray(answer) && "feedId" in answer && "view" in answer;
const isModel = (answer: Answer): answer is CanvasModel => answer !== null && !Array.isArray(answer) && "assetId" in answer;
const isChecklist = (answer: Answer): answer is Checklist => answer !== null && !Array.isArray(answer) && "tasks" in answer;
const isStroke = (answer: Answer): answer is Stroke => answer !== null && !Array.isArray(answer) && "points" in answer && "width" in answer;
const isStrokesChange = (answer: Answer): answer is StrokesChange => answer !== null && !Array.isArray(answer) && "removed" in answer && "strokes" in answer;
const isVideo = (answer: Answer): answer is Video => answer !== null && !Array.isArray(answer) && "url" in answer && "w" in answer;
const isImage = (answer: Answer): answer is CanvasImage => answer !== null && !Array.isArray(answer) && "file" in answer && "name" in answer;
const isShape = (answer: Answer): answer is Shape => answer !== null && !Array.isArray(answer) && "strokeWidth" in answer && "fontSize" in answer;
const isModelsChange = (answer: Answer): answer is ModelsChange => answer !== null && !Array.isArray(answer) && "removed" in answer && "models" in answer;
const isNote = (answer: Answer): answer is Note => answer !== null && !Array.isArray(answer) && "color" in answer && "text" in answer;

/**
 * Undo and redo for one canvas page: the person's own changes, LIMITS.undoMax steps each way,
 * kept until the page is left or reloaded. See undo.ts for how steps are worked out. Undo and
 * redo run one at a time, each against the canvas as the server last described it, and after the
 * changes made before them are answered: until then, those aren't on the list.
 */
export function useUndo(rt: Realtime, me: string): Undo {
  const { request, now, send: sendRaw } = rt;
  const lists = useRef<{ undo: Entry[]; redo: Entry[] }>({ undo: [], redo: [] });
  const [labels, setLabels] = useState<{ undo: string | null; redo: string | null }>({ undo: null, redo: null });
  const [notice, setNotice] = useState<UndoNotice | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Changes the server hasn't answered yet, oldest first: whether each was made, known once its step is on the list. */
  const unanswered = useRef(new Set<Promise<boolean>>());
  const noticeId = useRef(0);

  const showLists = useCallback(() => {
    const { undo, redo } = lists.current;
    setLabels({ undo: undo.at(-1)?.label ?? null, redo: redo.at(-1)?.label ?? null });
  }, []);
  /** When the last undo or redo was announced. */
  const told = useRef(0);
  const announce = useCallback((text: string) => {
    told.current = Date.now();
    setNotice({ text, id: ++noticeId.current });
  }, []);
  const state = useCallback((): State => ({ me, ...now() }), [me, now]);

  /** A new change of the person's own: it can be undone, and what was undone can't be redone any more. */
  const record = useCallback(
    (entry: Entry | null) => {
      if (!entry) return;
      lists.current = { undo: pushEntry(lists.current.undo, entry, LIMITS.undoMax), redo: [] };
      showLists();
    },
    [showLists],
  );

  /** Sends a change; once the server has it, records how to undo it. */
  const change = useCallback(
    (msg: Change, merge?: string, undo?: Entry | null): Promise<Answer> | null => {
      const before = state();
      const found = undo ?? undoFor(msg, before);
      const entry = found && merge !== undefined ? { ...found, merge } : found;
      const sent = request(msg);
      const recorded = sent?.then(
        (answer) => {
          if (msg.type === "note.create") {
            if (isNote(answer)) record({ step: { kind: "noteDelete", noteId: answer.id }, label: "new note", ...(merge !== undefined && { merge }) });
          } else if (msg.type === "diagram.create") {
            if (isDiagram(answer)) record({ step: { kind: "diagramDelete", diagramId: answer.id }, label: "new diagram" });
          } else if (msg.type === "widget.create") {
            if (isWidget(answer)) record({ step: { kind: "widgetDelete", widgetId: answer.id }, label: "new widget" });
          } else if (msg.type === "model.create") {
            if (isModel(answer)) record({ step: { kind: "modelDelete", modelId: answer.id }, label: "new model" });
          } else if (msg.type === "model.extract") {
            // Undo brings back the whole model and takes away its parts.
            if (isModelsChange(answer))
              record({ step: { kind: "modelSwap", restore: answer.removed, remove: answer.models.map((m) => m.id) }, label: "extract" });
          } else if (msg.type === "checklist.create") {
            if (isChecklist(answer)) record({ step: { kind: "checklistDelete", checklistId: answer.id }, label: "new checklist" });
          } else if (msg.type === "stroke.create") {
            if (isStroke(answer)) record({ step: { kind: "strokeDelete", strokeId: answer.id }, label: "highlight" });
          } else if (msg.type === "video.create") {
            if (isVideo(answer)) record({ step: { kind: "videoDelete", videoId: answer.id }, label: "new video" });
          } else if (msg.type === "image.create") {
            if (isImage(answer)) record({ step: { kind: "imageDelete", imageId: answer.id }, label: "new picture" });
          } else if (msg.type === "shape.create") {
            if (isShape(answer)) record({ step: { kind: "shapeDelete", shapeId: answer.id }, label: "new shape" });
          } else if (msg.type === "component.copy") {
            const itemIds = Array.isArray(answer) ? (answer as AddedItem[]).map((a) => a.item.id) : [];
            if (itemIds.length) record({ step: { kind: "itemsDelete", itemIds }, label: msg.copies.length === 1 ? "linked copy" : "linked copies" });
          } else if (msg.type === "items.create") {
            const itemIds = Array.isArray(answer) ? (answer as AddedItem[]).map((a) => a.item.id) : [];
            if (itemIds.length)
              record({
                step: { kind: "itemsDelete", itemIds, ...(msg.colours && { colours: msg.colours }) },
                label: itemIds.length === 1 ? "paste" : "paste items",
              });
          } else if (msg.type === "stroke.erase") {
            // Undo brings back the whole strokes and takes away the pieces left of them.
            if (isStrokesChange(answer) && answer.removed.length > 0)
              record({ step: { kind: "strokeSwap", restore: answer.removed, remove: answer.strokes.map((s) => s.id) }, label: "erase" });
          } else if (
            (msg.type === "note.update" ||
              msg.type === "diagram.update" ||
              msg.type === "widget.update" ||
              msg.type === "model.update" ||
              msg.type === "checklist.update" ||
              msg.type === "checklist.tick" ||
              msg.type === "stroke.update" ||
              msg.type === "video.update" ||
              msg.type === "image.update" ||
              msg.type === "shape.update") &&
            answer === null
          ) {
            // Nothing changed ("ok"): nothing to undo.
          } else if (msg.type === "thread.create" || msg.type === "comment.add") {
            if (isThread(answer)) record(addedStep(answer, before.threads.get(answer.id), me));
          } else if (msg.type === "threads.resolve") {
            // Exactly the threads the server changed (it skips ones already that way).
            const changed = Array.isArray(answer) ? (answer as Thread[]) : [];
            if (changed.length > 0)
              record({
                step: { kind: "resolve", threadIds: changed.map((t) => t.id), resolved: msg.resolved === false },
                label: entry?.label ?? "resolve all",
              });
          } else {
            record(entry);
          }
          return true;
        },
        () => false, // refused, or the connection was lost: shown as an error; nothing to undo
      );
      if (recorded) {
        unanswered.current.add(recorded);
        void recorded.finally(() => unanswered.current.delete(recorded));
      }
      return sent;
    },
    [state, request, record, me],
  );

  const send = useCallback((msg: ClientMessage) => (isChange(msg) ? change(msg) !== null : sendRaw(msg)), [change, sendRaw]);
  const createThread = useCallback((body: string, anchor: Anchor) => change({ type: "thread.create", body, anchor }) as Promise<Thread> | null, [change]);
  const moveThread = useCallback((threadId: string, anchor: Anchor) => change({ type: "thread.move", threadId, anchor }) as Promise<Thread> | null, [change]);
  const renameCanvas = useCallback((canvasId: string, name: string) => change({ type: "canvas.rename", canvasId, name }) !== null, [change]);
  const lockCanvas = useCallback((canvasId: string, locked: boolean) => change({ type: "canvas.lock", canvasId, locked }) !== null, [change]);
  const setCanvasOptions = useCallback(
    (canvasId: string, options: Partial<CanvasOptions>) => change({ type: "canvas.options", canvasId, ...options }) !== null,
    [change],
  );
  const createNote = useCallback(
    (x: number, y: number, color: NoteColor, merge?: string, text?: string) =>
      change({ type: "note.create", x, y, color, ...(text ? { text } : {}) }, merge) as Promise<Note> | null,
    [change],
  );
  const updateNote = useCallback((noteId: string, fields: NoteFields, merge?: string) => change({ type: "note.update", noteId, ...fields }, merge), [change]);
  const deleteNote = useCallback((noteId: string) => change({ type: "note.delete", noteId }) !== null, [change]);
  const createDiagram = useCallback(
    (fields: { x: number; y: number; source: string; w?: number; h?: number }) => change({ type: "diagram.create", ...fields }) as Promise<Diagram> | null,
    [change],
  );
  const updateDiagram = useCallback(
    (diagramId: string, fields: DiagramFields, merge?: string) => change({ type: "diagram.update", diagramId, ...fields }, merge),
    [change],
  );
  const deleteDiagram = useCallback((diagramId: string) => change({ type: "diagram.delete", diagramId }) !== null, [change]);
  const createWidget = useCallback((fields: NewWidget) => change({ type: "widget.create", ...fields }) as Promise<Widget> | null, [change]);
  const updateWidget = useCallback((widgetId: string, fields: WidgetFields) => change({ type: "widget.update", widgetId, ...fields }), [change]);
  const deleteWidget = useCallback((widgetId: string) => change({ type: "widget.delete", widgetId }) !== null, [change]);
  const createModel = useCallback((fields: NewModel) => change({ type: "model.create", ...fields }) as Promise<CanvasModel> | null, [change]);
  const updateModel = useCallback(
    (modelId: string, fields: ModelFields, merge?: string) => change({ type: "model.update", modelId, ...fields }, merge),
    [change],
  );
  const deleteModel = useCallback((modelId: string) => change({ type: "model.delete", modelId }) !== null, [change]);
  const extractModel = useCallback(
    (modelId: string, parts: { part: string; piece?: number; x: number; y: number; size: number }[]) =>
      change({ type: "model.extract", modelId, parts }) as Promise<ModelsChange> | null,
    [change],
  );
  const createChecklist = useCallback((fields: NewChecklist) => change({ type: "checklist.create", ...fields }) as Promise<Checklist> | null, [change]);
  const updateChecklist = useCallback(
    (checklistId: string, fields: ChecklistFields, merge?: string) => change({ type: "checklist.update", checklistId, ...fields }, merge),
    [change],
  );
  const tickTask = useCallback(
    (checklistId: string, taskId: string, done: boolean) => change({ type: "checklist.tick", checklistId, taskId, done }) !== null,
    [change],
  );
  const deleteChecklist = useCallback((checklistId: string) => change({ type: "checklist.delete", checklistId }) !== null, [change]);
  const createStroke = useCallback(
    (points: number[], color: HighlighterColor, width: number) => change({ type: "stroke.create", points, color, width }) as Promise<Stroke> | null,
    [change],
  );
  const updateStroke = useCallback((strokeId: string, fields: StrokeFields) => change({ type: "stroke.update", strokeId, ...fields }), [change]);
  const deleteStroke = useCallback((strokeId: string) => change({ type: "stroke.delete", strokeId }) !== null, [change]);
  const createVideo = useCallback(
    (fields: { x: number; y: number; url: string; w?: number; h?: number }) => change({ type: "video.create", ...fields }) as Promise<Video> | null,
    [change],
  );
  const updateVideo = useCallback((videoId: string, fields: VideoFields) => change({ type: "video.update", videoId, ...fields }), [change]);
  const deleteVideo = useCallback((videoId: string) => change({ type: "video.delete", videoId }) !== null, [change]);
  const createImage = useCallback(
    (fields: { x: number; y: number; w: number; h: number; file: string; name: string }) =>
      change({ type: "image.create", ...fields }) as Promise<CanvasImage> | null,
    [change],
  );
  const updateImage = useCallback((imageId: string, fields: ImageFields) => change({ type: "image.update", imageId, ...fields }), [change]);
  const deleteImage = useCallback((imageId: string) => change({ type: "image.delete", imageId }) !== null, [change]);
  const createShape = useCallback(
    (fields: { shapeType: ShapeType; x: number; y: number; w: number; h: number } & Omit<ShapeFields, "shapeType">) =>
      change({ type: "shape.create", ...fields }) as Promise<Shape> | null,
    [change],
  );
  const updateShape = useCallback(
    (shapeId: string, fields: ShapeFields, merge?: string) => {
      const shape = state().shapes.get(shapeId);
      return change({ type: "shape.update", shapeId, ...(shape ? shownFill(shape, fields) : fields) }, merge);
    },
    [change, state],
  );
  const deleteShape = useCallback((shapeId: string) => change({ type: "shape.delete", shapeId }) !== null, [change]);
  const createItems = useCallback(
    (items: NewItemMessage[], colours: NamedColour[] = []) =>
      change({ type: "items.create", items, ...(colours.length > 0 && { colours }) }) as Promise<AddedItem[]> | null,
    [change],
  );
  const updateItems = useCallback((items: ItemPlacementChange[]) => change({ type: "items.update", items }), [change]);
  const setLayout = useCallback(
    (shapeId: string, layout: FrameLayout | null, inside: readonly string[]) => {
      // More than the server takes at once can't be put back one by one: then undo only takes the layout away.
      const items = inside.length <= LIMITS.batchMax ? inside.map((id) => ({ id, x: 0, y: 0 })) : [];
      const step = inverse({ kind: "layout", shapeId, layout, items }, state());
      change({ type: "frame.layout", shapeId, layout }, undefined, step && { step, label: "layout" })?.catch(() => {});
    },
    [change, state],
  );
  const scaleFrame = useCallback((shapeId: string, items: ScaledItem[]) => change({ type: "frame.scale", shapeId, items }), [change]);
  const setFlags = useCallback(
    (items: ItemFlagChange[]) => {
      for (let i = 0; i < items.length; i += LIMITS.batchMax) change({ type: "items.flags", items: items.slice(i, i + LIMITS.batchMax) })?.catch(() => {});
    },
    [change],
  );
  const makeComponent = useCallback((shapeId: string) => change({ type: "component.make", shapeId }), [change]);
  const addLinkedCopies = useCallback(
    (copies: { shapeId: string; x: number; y: number }[]) => change({ type: "component.copy", copies }) as Promise<AddedItem[]> | null,
    [change],
  );
  const detachCopy = useCallback((shapeId: string) => change({ type: "component.detach", shapeId }), [change]);
  const resetCopy = useCallback((shapeId: string, parts: OwnChange[]) => change({ type: "component.own", shapeId, parts }), [change]);
  const putColour = useCallback(
    (colour: NamedColour, use?: ColourUse, merge?: string) => change({ type: "colour.put", colour, ...(use && { use }) }, merge),
    [change],
  );
  const deleteColour = useCallback((colourId: string) => void change({ type: "colour.delete", colourId })?.catch(() => {}), [change]);
  const tell = useCallback((text: string) => Date.now() - told.current > TELL_AFTER_MS && announce(text), [announce]);
  const deleteItems = useCallback((itemIds: string[]) => change({ type: "items.delete", itemIds }) !== null, [change]);
  const eraseStrokes = useCallback((path: number[], radius: number) => change({ type: "stroke.erase", path, radius }), [change]);
  const resolveThreads = useCallback(
    (threadIds: string[]) => {
      // One request per LIMITS.batchMax threads, each its own step.
      const batches: Promise<Thread[]>[] = [];
      for (let i = 0; i < threadIds.length; i += LIMITS.batchMax) {
        const batch = change({ type: "threads.resolve", threadIds: threadIds.slice(i, i + LIMITS.batchMax) }) as Promise<Thread[]> | null;
        if (!batch) return null;
        batches.push(batch);
      }
      return Promise.all(batches).then((changed) => changed.flat());
    },
    [change],
  );

  /** Takes the last step off one list, applies it to the canvas now, and puts its reverse on the other. */
  const travel = useCallback(
    (from: "undo" | "redo") => {
      const before = [...unanswered.current]; // what was done before the key was pressed
      queue.current = queue.current.then(async () => {
        const made = await Promise.all(before);
        if (from === "undo" && made.at(-1) === false) return; // what they meant to undo was refused: not the change before it
        const entry = lists.current[from].at(-1);
        if (!entry) return;
        const to = from === "undo" ? "redo" : "undo";
        const current = state();
        const msg = messageFor(entry.step, current);
        const take = () => {
          lists.current = { ...lists.current, [from]: lists.current[from].slice(0, -1) };
          showLists();
        };
        if (msg === "unchanged") {
          take();
          announce(`Nothing to ${from} for “${entry.label}”: someone already changed it ${from === "undo" ? "back" : "that way"}.`);
          return;
        }
        const back = inverse(entry.step, current); // worked out now, against the canvas now
        const sent = request(msg);
        if (!sent) return; // not connected: shown as an error; the step stays for later
        take();
        try {
          await sent;
          if (back) {
            lists.current = { ...lists.current, [to]: pushEntry(lists.current[to], { step: back, label: entry.label }, LIMITS.undoMax) };
            showLists();
          }
          announce(`${from === "undo" ? "Undid" : "Redid"} “${entry.label}”.`);
        } catch {
          announce(`Couldn't ${from} “${entry.label}”.`); // the reason is shown as an error
        }
      });
    },
    [state, request, showLists, announce],
  );
  const undo = useCallback(() => travel("undo"), [travel]);
  const redo = useCallback(() => travel("redo"), [travel]);

  return {
    send,
    createThread,
    resolveThreads,
    moveThread,
    renameCanvas,
    lockCanvas,
    setCanvasOptions,
    createNote,
    updateNote,
    deleteNote,
    createDiagram,
    updateDiagram,
    deleteDiagram,
    createWidget,
    updateWidget,
    deleteWidget,
    createModel,
    updateModel,
    deleteModel,
    extractModel,
    createChecklist,
    updateChecklist,
    tickTask,
    deleteChecklist,
    createVideo,
    updateVideo,
    deleteVideo,
    createImage,
    updateImage,
    deleteImage,
    createShape,
    updateShape,
    deleteShape,
    createItems,
    updateItems,
    setFlags,
    setLayout,
    scaleFrame,
    makeComponent,
    addLinkedCopies,
    detachCopy,
    resetCopy,
    putColour,
    deleteColour,
    tell,
    deleteItems,
    createStroke,
    updateStroke,
    deleteStroke,
    eraseStrokes,
    undo,
    redo,
    undoLabel: labels.undo,
    redoLabel: labels.redo,
    notice,
  };
}
