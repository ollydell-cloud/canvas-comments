import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { boundsOf, encloses, touches } from "../shared/arrange.js";
import type { Checklist, Diagram, CanvasImage, CanvasModel, Note, Shape, Stroke, Video, Widget } from "../shared/protocol.js";
import type { Rect } from "./canvas/camera.js";
import type { CanvasItem } from "./canvas/items.js";
import { isFrameItem } from "./canvas/Shapes.js";
import { NOTHING, type Selection, type SelectKind, toggled, withOne, withSeveral, withThese } from "./selection.js";

/** The items shown on the canvas, by kind. */
interface Items {
  notes: Note[];
  diagrams: Diagram[];
  widgets: Widget[];
  models: CanvasModel[];
  checklists: Checklist[];
  videos: Video[];
  images: CanvasImage[];
  shapes: Shape[];
  strokes: Stroke[];
}

interface Options {
  items: Items;
  /** The same items as boxes on the canvas. */
  onCanvas: readonly CanvasItem[];
  locked: ReadonlySet<string>;
  /** Nothing can change: several can't be selected, as that's for changing them. */
  readOnly: boolean;
}

/**
 * What this person has selected on the canvas: one item, or several. The rules are in selection.ts; here are the
 * items themselves, as they are now, so one that's deleted or hidden by anyone is no longer selected.
 */
export function useSelection({ items, onCanvas, locked, readOnly }: Options) {
  const [selection, setSelection] = useState<Selection>(NOTHING);
  const { one, several, writing, modelEditor } = selection;

  // ---------- What's selected ----------
  /** The selected item's id, if it's of this kind. */
  const selectedOf = (kind: SelectKind) => (one?.kind === kind ? one.id : null);
  const find = <T extends { id: string }>(kind: SelectKind, list: readonly T[]): T | null =>
    one?.kind === kind ? (list.find((i) => i.id === one.id) ?? null) : null;
  const selectedNote = find("note", items.notes);
  const selectedDiagram = find("diagram", items.diagrams);
  const selectedWidget = find("widget", items.widgets);
  const selectedModel = find("model", items.models);
  const selectedChecklist = find("checklist", items.checklists);
  const selectedVideo = find("video", items.videos);
  const selectedImage = find("image", items.images);
  const selectedShape = find("shape", items.shapes);
  const selectedStroke = find("stroke", items.strokes);
  const selectedItem =
    selectedNote ??
    selectedDiagram ??
    selectedWidget ??
    selectedModel ??
    selectedChecklist ??
    selectedVideo ??
    selectedImage ??
    selectedShape ??
    selectedStroke;

  const { notes, diagrams, widgets, models, checklists, videos, images, shapes, strokes } = items;
  /** Each item's kind, to select one by its id. */
  const kinds = useMemo(() => {
    const m = new Map<string, SelectKind>();
    const add = (kind: SelectKind, list: readonly { id: string }[]) => list.forEach((i) => m.set(i.id, kind));
    add("note", notes);
    add("diagram", diagrams);
    add("widget", widgets);
    add("model", models);
    add("checklist", checklists);
    add("stroke", strokes);
    add("video", videos);
    add("image", images);
    add("shape", shapes);
    return m;
  }, [notes, diagrams, widgets, models, checklists, strokes, videos, images, shapes]);
  /** Each item's box (a line's or stroke's too, whatever its stored point). */
  const boxes = useMemo(() => new Map(onCanvas.map((i) => [i.id, i])), [onCanvas]);
  /** The several, without items deleted meanwhile; shown only with two or more left. */
  const group = useMemo(() => several.filter((id) => boxes.has(id)), [several, boxes]);
  const grouped = group.length >= 2 && !readOnly;
  const groupBoxes = useMemo(() => group.map((id) => ({ ...boxes.get(id)!, id })), [group, boxes]);
  const groupBounds = useMemo(() => boundsOf(groupBoxes), [groupBoxes]);
  /** What's selected now, as ids: the several, or the one. */
  const selectedIds: readonly string[] = grouped ? group : selectedItem ? [selectedItem.id] : [];

  // ---------- Changing it ----------
  /** Selects one item in place of what was selected; null lets go of the selected one, if it's of this kind. */
  const selectOne = useCallback((kind: SelectKind, id: string | null) => setSelection((was) => withOne(was, kind, id)), []);
  const selectNote = useCallback((id: string | null) => selectOne("note", id), [selectOne]);
  const selectDiagram = useCallback((id: string | null) => selectOne("diagram", id), [selectOne]);
  const selectWidget = useCallback((id: string | null) => selectOne("widget", id), [selectOne]);
  const selectModel = useCallback((id: string | null) => selectOne("model", id), [selectOne]);
  const selectChecklist = useCallback((id: string | null) => selectOne("checklist", id), [selectOne]);
  const selectStroke = useCallback((id: string | null) => selectOne("stroke", id), [selectOne]);
  const selectVideo = useCallback((id: string | null) => selectOne("video", id), [selectOne]);
  const selectImage = useCallback((id: string | null) => selectOne("image", id), [selectOne]);
  const selectShape = useCallback((id: string | null) => selectOne("shape", id), [selectOne]);
  const deselectAll = useCallback(() => setSelection(NOTHING), []);
  /** Selects items that were just added together: they may not be on this page yet. */
  const selectAdded = useCallback((ids: readonly string[]) => setSelection(withSeveral(ids)), []);
  const setWriting = useCallback((id: string | null) => setSelection((was) => ({ ...was, writing: id })), []);
  const setModelEditor = useCallback((open: boolean) => setSelection((was) => ({ ...was, modelEditor: open })), []);
  /** Selects these items, whatever their kinds; not the locked ones. */
  const selectIds = (ids: readonly string[]) => setSelection((was) => withThese(was, ids, kinds, locked));
  /** Adds an item to the selection, or takes it out. */
  const toggle = (id: string) => selectIds(toggled(selectedIds, id));
  /** Adds what a rectangle touches to the selection; a frame only when it's all inside. */
  const addWithin = (rect: Rect) =>
    selectIds([...new Set([...selectedIds, ...onCanvas.filter((i) => (isFrameItem(i) ? encloses(rect, i) : touches(i, rect))).map((i) => i.id)])]);
  /** Selects one of the several on its own, or nothing. */
  const pickFromGroup = (id: string | null) => (id && kinds.has(id) ? selectOne(kinds.get(id)!, id) : deselectAll());

  const latest = useRef(selection);
  useEffect(() => {
    latest.current = selection;
  });
  /** Lets go of the one selected item at once, for a picture without its ring and handles. Gives what puts it back, unless something else was selected meanwhile. */
  const setAside = (): (() => void) => {
    if (!one) return () => {};
    flushSync(deselectAll);
    return () => {
      if (!latest.current.one && latest.current.several.length === 0) setSelection({ ...NOTHING, one, modelEditor });
    };
  };

  return {
    selectedOf,
    selectedNote,
    selectedDiagram,
    selectedWidget,
    selectedModel,
    selectedChecklist,
    selectedVideo,
    selectedImage,
    selectedShape,
    selectedStroke,
    selectedItem,
    selectedIds,
    /** Anything's selected or being written in. */
    anySelected: one !== null || several.length > 0 || writing !== null,
    kinds,
    boxes,
    group,
    grouped,
    groupBoxes,
    groupBounds,
    writing,
    modelEditor,
    selectOne,
    selectNote,
    selectDiagram,
    selectWidget,
    selectModel,
    selectChecklist,
    selectStroke,
    selectVideo,
    selectImage,
    selectShape,
    selectAdded,
    selectIds,
    toggle,
    addWithin,
    pickFromGroup,
    deselectAll,
    setWriting,
    setModelEditor,
    setAside,
  };
}
