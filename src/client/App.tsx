import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ThemeButton } from "./theme.js";
import {
  type Anchor,
  CHECKLIST_DEFAULT_WIDTH,
  DIAGRAM_DEFAULT_SIZE,
  FEEDS,
  HIGHLIGHTER_COLORS,
  ERASER_SIZES,
  HIGHLIGHTER_SIZES,
  type HighlighterColor,
  LIMITS,
  type Shape,
  NOTE_COLORS,
  type Assistant,
  NOTE_SIZE,
  RENAMED_FEEDS,
  type NoteColor,
  type Thread,
  GRID_SIZE,
  VIDEO_DEFAULT_SIZE,
  WIDGET_DEFAULT_SIZE,
  MODEL_DEFAULT_SIZE,
  type CanvasModel,
  type WidgetView,
  type AddedItem,
} from "../shared/protocol.js";
import { CommentsPanel, type Filter, FilterTabs, PlayButton, ThreadPopover } from "./CommentsPanel.js";
import { PlaybackBar } from "./PlaybackBar.js";
import { HistoryPanel } from "./HistoryPanel.js";
import { PersonButton, PersonContext, PersonPanel } from "./PersonPanel.js";
import { ShortcutsDialog } from "./ShortcutsDialog.js";
import { CanvasIndex, CanvasName, ChangeName, HelpLink, NotFound, StatusLabel, openCopy } from "./CanvasIndex.js";
import { UsernameGate } from "./UsernameGate.js";
import { AccountsContext, Avatar, AvatarContext, fallbackColor } from "./avatar.js";
import { COLOR_KEY, NAME_KEY, useAuth } from "./auth.js";
import { CommentPins, type Draft } from "./canvas/CommentPins.js";
import { ClaimOutlines } from "./canvas/ClaimOutlines.js";
import { RemoteCursors } from "./canvas/RemoteCursors.js";
import { type CanvasHandle, type DrawHandler, InfiniteCanvas, type SelectHandler } from "./canvas/InfiniteCanvas.js";
import { elementsOf, SelectionGroup } from "./canvas/Selection.js";
import { alignBoxes, boundsOf as boxAround, distributeBoxes, encloses, groupZ, touches } from "../shared/arrange.js";
import { boundsOf } from "./canvas/camera.js";
import { snapPoint } from "./canvas/world.js";
import { type CanvasItem, TEMPLATE_ITEMS, itemAt } from "./canvas/items.js";
import { itemsKey as fingerprint } from "./canvas/thumbnail.js";
import { btnLink, btnSecondary } from "./ui.js";
import { Tooltip } from "./Tooltip.js";
import { CloseButton } from "./CloseButton.js";
import { undoesTyping } from "./keys.js";
import { WIDE, useMediaQuery } from "./media.js";
import { WidgetPage } from "./WidgetPage.js";
import { WidgetsIndex } from "./WidgetsIndex.js";
import { type PlaybackState, type PlaybackStep, playbackSteps, positionOf } from "./playback.js";
import { DASHBOARD, Link, navigate, setBeforeLeave, useRoute, widgetPath } from "./route.js";
import { ConnectionBanner } from "./ConnectionBanner.js";
import { useRealtime } from "./useRealtime.js";
import { useUndo } from "./useUndo.js";
import { UndoButtons, UndoNoticeBar } from "./UndoButtons.js";
import { AssistantButton, CanvasToolbar, ContextToolbar, DownloadFrameButton, GroupToolbar, type Placeable, overCanvas } from "./CanvasToolbar.js";
import { NotesLayer, type Tool, noteItems as asItems } from "./canvas/Notes.js";
import { DiagramsLayer, diagramItems as diagramsAsItems } from "./canvas/Diagrams.js";
import { ChecklistsLayer, checklistItems as checklistsAsItems } from "./canvas/Checklists.js";
import { VideosLayer, videoItems as videosAsItems } from "./canvas/Videos.js";
import { ImagesLayer, imageItems as imagesAsItems } from "./canvas/Images.js";
import { type ShapePreview, ShapesLayer, isFrameItem, shapeItems as shapesAsItems } from "./canvas/Shapes.js";
import type { ShapeFields } from "./undo.js";
import { imageName, initialSize, isImageFile, prepareImage, uploadImage } from "./imageUpload.js";
import { AssistantPanel } from "./AssistantPanel.js";
import { imageFileName, saveImage } from "./canvas/frameImage.js";
import { LayersButton, LayersPanel } from "./LayersPanel.js";
import type { TreeItem } from "./layerTree.js";
import { ApiKeysDialog } from "./ApiKeys.js";
import { useApiKeys } from "./useApiKeys.js";
import { MentionsContext, useMyAgents } from "./mentionsContext.js";
import { isAssistantName } from "../shared/mentions.js";
import { useConfig } from "./config.js";
import { type AiProvider, isAiProvider } from "../shared/ai.js";
import { VideoLinkDialog } from "./VideoLinkDialog.js";
import { parseVideoLink } from "../shared/video.js";
import {
  absolutePoints,
  eraserCursor,
  simplifyStroke,
  StrokePreview,
  type StrokePreviewHandle,
  StrokesLayer,
  strokeItems as strokesAsItems,
} from "./canvas/Strokes.js";
import { eraseStroke } from "../shared/stroke.js";
import { PENDING_ASSET, materialsFor } from "../shared/modelLibrary.js";
import type { ChecklistFields } from "./undo.js";
import { WidgetsLayer, viewFor, widgetItems as widgetsAsItems, widgetLabel } from "./canvas/Widgets.js";
import { type ModelPreview, ModelsLayer, modelItems as modelsAsItems, modelLabel } from "./canvas/Models.js";
import { isModelFile, modelFileName, uploadModel } from "./modelUpload.js";
import { ModelBrowser } from "./ModelBrowser.js";
import { ModelEditor } from "./ModelEditor.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { ShapeEditor } from "./ShapeEditor.js";
import { STARTER_DIAGRAM, looksLikeMermaid } from "./canvas/mermaid.js";
import { DiagramEditor, downloadDiagram } from "./DiagramEditor.js";
import { canStretch, flowOrders, type LaidItem, shiftToIndex } from "../shared/autoLayout.js";
import { fewestPoints } from "../shared/path.js";
import { curved, type Drawn, NOTHING_DRAWN, penTarget, pickedIn, type PointEdit, redrawn, withoutLast, withoutPoint, withPoint } from "./canvas/pen.js";
import { PenPreview, type PenPreviewHandle, PointEditor } from "./canvas/Pen.js";
import { carried, frameContents, framesOf } from "../shared/frames.js";
import { FRAME_DEFAULT_SIZE } from "../shared/shapeLook.js";
import { type Arrange, arrangeOptions, arrangedZ, layerRanks, placedZ } from "../shared/layers.js";
import { CLIPBOARD_TYPE, type CopiedItem, PASTE_OFFSET, clipboardText, copyItem, createMessageFor, itemToPaste, wordsOf } from "./canvas/clipboard.js";

const VIEW_KEY = "canvas-comments:view";
/** Where an open thread is shown: in the side panel, or in a card beside its pin. */
type View = "panel" | "pinned";
const MAX_ONLINE_AVATARS = 4;
/**
 * How long the items must stay the same before a thumbnail is captured. Items moving all the
 * time restart the wait, so there's one capture when they stop, not one per change. Leaving the
 * canvas, or hiding its tab, captures at once.
 */
const THUMBNAIL_DELAY_MS = 1500;
const NO_ITEMS: CanvasItem[] = [];

/** The kinds of item that can be selected, each with its own selected state. */
type SelectKind = "note" | "diagram" | "widget" | "model" | "checklist" | "video" | "image" | "shape" | "stroke";

export function App() {
  const route = useRoute();
  const auth = useAuth();
  const [typed, setAuthor] = useState<string | null>(() => localStorage.getItem(NAME_KEY));
  const [color, setColor] = useState<string | null>(() => localStorage.getItem(COLOR_KEY));
  const [changing, setChanging] = useState(false);
  /** The typed name turned out to belong to a signed-in account: ask for another. */
  const [taken, setTaken] = useState<string | null>(null);

  if (route.page === "home") return <Redirect to={DASHBOARD} />;
  if (!auth) return null; // a moment, while the server says who's signed in
  // Signed in: the account's name, and no name screen.
  const author = auth.account?.name ?? typed;
  if (!author || (!auth.account && (changing || taken === author))) {
    return (
      <UsernameGate
        initialName={author ?? ""}
        initialColor={color}
        providers={auth.providers}
        error={taken === author && author ? "taken" : auth.failed ? "signin-failed" : null}
        onCancel={author && taken !== author ? () => setChanging(false) : undefined}
        onTaken={setTaken}
        onSubmit={(name, chosen) => {
          localStorage.setItem(NAME_KEY, name);
          localStorage.setItem(COLOR_KEY, chosen);
          setAuthor(name);
          setColor(chosen);
          setChanging(false);
        }}
      />
    );
  }

  const user = { author, color: color ?? fallbackColor(author), onChange: () => setChanging(true), signedIn: !!auth.account };
  if (route.page === "index") return <CanvasIndex {...user} />;
  if (route.page === "missing") return <NotFound what="page" />;
  if (route.page === "widgets") return <WidgetsIndex {...user} />;
  // Keyed, so another feed gets its own connection and data.
  if (route.page === "widget") {
    // An old address (aircraft.london is now aircraft.LHR): the same page under its new one, keeping ?view= and ?key=.
    const renamed = RENAMED_FEEDS[route.feedId];
    if (renamed) return <Redirect to={`${widgetPath(renamed)}${location.search}`} />;
    return <WidgetPage key={route.feedId} feedId={route.feedId} {...user} />;
  }
  // Keyed, so another canvas starts afresh: a new connection, no open thread, no draft.
  return <Board key={route.canvasId} canvasId={route.canvasId} {...user} />;
}

const NO_IDS: readonly string[] = [];
/** How near the first or last point a press with the Pen tool ends the shape, in screen pixels: more for a finger. */
const PEN_REACH = 10;
const PEN_REACH_TOUCH = 22;
/** How far a press with the Pen is dragged, in screen pixels, before it curves the line: a click or tap often moves a little. */
const PEN_SLOP = 4;
const PEN_SLOP_TOUCH = 12;

/** A kind's items without the hidden ones: the same list when none is, so nothing is drawn again. */
function useShown<T extends { id: string }>(items: T[], hidden: ReadonlySet<string>): T[] {
  return useMemo(() => (items.some((i) => hidden.has(i.id)) ? items.filter((i) => !hidden.has(i.id)) : items), [items, hidden]);
}

function Board({ author, color, onChange, signedIn, canvasId }: { author: string; color: string; onChange: () => void; signedIn: boolean; canvasId: string }) {
  const live = useRealtime(author, color, canvasId);
  // Changes go through undo, so the person's own can be undone and redone.
  const changes = useUndo(live, author);
  // Hidden and locked in the layers panel, for everyone. `rt` has only the items shown; `live` has them all, for
  // the layers panel and for what frames carry.
  const hiddenIds = live.canvas?.hiddenItems ?? NO_IDS;
  const hidden = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const lockedItemIds = live.canvas?.lockedItems ?? NO_IDS;
  const lockedIds = useMemo(() => new Set(lockedItemIds), [lockedItemIds]);
  const rt = {
    ...live,
    notes: useShown(live.notes, hidden),
    diagrams: useShown(live.diagrams, hidden),
    widgets: useShown(live.widgets, hidden),
    models: useShown(live.models, hidden),
    checklists: useShown(live.checklists, hidden),
    videos: useShown(live.videos, hidden),
    images: useShown(live.images, hidden),
    shapes: useShown(live.shapes, hidden),
    strokes: useShown(live.strokes, hidden),
  };
  const canvasName = rt.canvas?.name;
  useEffect(fixPageZoom, []);
  useEffect(() => {
    document.title = canvasName ? `${canvasName} · Canvas Comments` : "Canvas Comments";
  }, [canvasName]);
  /** The canvas's items: a fixed set for its template, empty on a blank canvas (or until it has loaded). */
  const items = rt.canvas ? TEMPLATE_ITEMS[rt.canvas.template] : NO_ITEMS;
  // One stack for notes, diagrams and widgets (shared/layers.ts): each one's z-index, and moving the selected one.
  const everyStacked = useMemo(
    () => [
      ...live.notes,
      ...live.diagrams,
      ...live.widgets,
      ...live.models,
      ...live.checklists,
      ...live.videos,
      ...live.images,
      ...live.shapes,
      ...live.strokes,
    ],
    [live.notes, live.diagrams, live.widgets, live.models, live.checklists, live.videos, live.images, live.shapes, live.strokes],
  );
  const stacked = useShown(everyStacked, hidden);
  const layers = useMemo(() => layerRanks(everyStacked), [everyStacked]);
  /**
   * The sticky notes, diagrams and widgets as items: comments can be pinned to them, and the thumbnail
   * shows them. Bottom first, so the thumbnail's fingerprint changes with their layer order too.
   */
  const everyItem = useMemo(
    () =>
      [
        ...modelsAsItems(live.models),
        ...widgetsAsItems(live.widgets),
        ...videosAsItems(live.videos),
        ...imagesAsItems(live.images),
        ...shapesAsItems(live.shapes),
        ...diagramsAsItems(live.diagrams),
        ...checklistsAsItems(live.checklists),
        ...asItems(live.notes),
        ...strokesAsItems(live.strokes),
      ].sort((a, b) => layers.get(a.id)! - layers.get(b.id)!),
    [live.notes, live.diagrams, live.widgets, live.models, live.checklists, live.videos, live.images, live.shapes, live.strokes, layers],
  );
  const noteItems = useShown(everyItem, hidden);
  const allItems = useMemo(() => (noteItems.length ? [...items, ...noteItems] : items), [items, noteItems]);
  /** Locked by someone else: read and play back, but no changes (the server refuses them too). */
  const readOnly = !!rt.canvas?.locked && rt.canvas.createdBy !== author;

  // My own colour applies straight away, before the server echoes it back.
  const avatars = useMemo(() => ({ ...rt.avatars, [author]: color }), [rt.avatars, author, color]);
  const connected = rt.status === "open";
  const [showComments, setShowComments] = useState(() => window.matchMedia(WIDE).matches);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === "pinned" ? "pinned" : "panel"));
  // Narrower screens always use the panel, over the canvas: a card beside a pin would cover most of a phone.
  const wide = useMediaQuery(WIDE);
  /** Pinned view: the panel is rolled up to its filters; this unrolls the list under them. */
  const [listOpen, setListOpen] = useState(false);
  const chooseView = (next: View) => {
    localStorage.setItem(VIEW_KEY, next);
    setView(next);
  };
  const [filter, setFilter] = useState<Filter>("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const canvas = useRef<CanvasHandle>(null);
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  /** Whose panel is open (PersonPanel); a name anywhere on the page opens it. */
  const [person, setPerson] = useState<string | null>(null);
  /** The thread being moved with Move: the next click on the canvas places its pin. */
  const [moving, setMoving] = useState<string | null>(null);

  // ---------- Tools and sticky notes ----------
  /** What a click on the canvas does. Kept in a ref too, so a key can change it and click at once (C). */
  // Select to start with, so a first click on a canvas looks rather than adds; C or the toolbar's Comment adds comments.
  const [tool, setToolState] = useState<Tool>("select");
  const toolRef = useRef<Tool>("select");
  /** Ends what's being drawn with the Pen tool, when another tool is chosen. */
  const leavePen = useRef<(() => void) | null>(null);
  const chooseTool = useCallback((next: Tool) => {
    if (toolRef.current === "pen" && next !== "pen") leavePen.current?.();
    toolRef.current = next;
    setToolState(next);
  }, []);
  /** What's drawn so far with the Pen tool: its points and curves. The ref is what the handlers read; the state draws it. */
  const [penPath, setPenState] = useState<Drawn>(NOTHING_DRAWN);
  const penDrawn = useRef<Drawn>(NOTHING_DRAWN);
  const setPenPath = useCallback((drawn: Drawn) => {
    penDrawn.current = drawn;
    setPenState(drawn);
  }, []);
  const undoPenPoint = () => setPenPath(withoutLast(penDrawn.current));
  /** Undo takes back the last point while drawing with the Pen tool. */
  const undo = () => (tool === "pen" && penDrawn.current.points.length > 0 ? undoPenPoint() : changes.undo());
  const [noteColor, setNoteColor] = useState<NoteColor>("yellow");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  /** The note being written in, and its editing session: one session is one undo step. */
  const [editing, setEditing] = useState<{ noteId: string; session: string } | null>(null);
  const sessions = useRef(0);
  const selectedNote = rt.notes.find((n) => n.id === selectedNoteId) ?? null;
  /** The selected diagram, and the one open in the editor (with its editing session: one undo step). */
  const [selectedDiagramId, setSelectedDiagramId] = useState<string | null>(null);
  const [editingDiagram, setEditingDiagram] = useState<{ diagramId: string; session: string } | null>(null);
  const selectedDiagram = rt.diagrams.find((d) => d.id === selectedDiagramId) ?? null;
  const openDiagram = editingDiagram ? (rt.diagrams.find((d) => d.id === editingDiagram.diagramId) ?? null) : null;
  /** The selected widget, and the feed new widgets show. */
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [widgetFeed, setWidgetFeed] = useState<string>(FEEDS[0]!.id);
  const selectedWidget = rt.widgets.find((w) => w.id === selectedWidgetId) ?? null;
  /** The selected 3D model; the library model new ones are; whether its editor or the library is open; a change being tried out. */
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [modelAssetId, setModelAssetId] = useState("cube");
  const [editingModel, setEditingModel] = useState(false);
  const [browsing, setBrowsing] = useState<{ place: { x: number; y: number } | null } | null>(null);
  const [modelPreview, setModelPreview] = useState<ModelPreview | null>(null);
  const selectedModel = rt.models.find((m) => m.id === selectedModelId) ?? null;
  /** The selected checklist, and the one being edited in place (with its editing session: one undo step). */
  const [selectedChecklistId, setSelectedChecklistId] = useState<string | null>(null);
  const [editingChecklist, setEditingChecklist] = useState<{ checklistId: string; session: string } | null>(null);
  const selectedChecklist = rt.checklists.find((c) => c.id === selectedChecklistId) ?? null;
  /** The selected video, and the link dialog: for a new one at `place`, or (place null) to change the selected one's link. */
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [videoDialog, setVideoDialog] = useState<{ place: { x: number; y: number } | null } | null>(null);
  const selectedVideo = rt.videos.find((v) => v.id === selectedVideoId) ?? null;
  /** The selected picture; pictures and 3D models being uploaded, how many; and where the next ones chosen in the file picker go. */
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const selectedImage = rt.images.find((i) => i.id === selectedImageId) ?? null;
  const [uploading, setUploading] = useState(0);
  const [uploadingModels, setUploadingModels] = useState(0);
  const imagePicker = useRef<HTMLInputElement>(null);
  const imagePlace = useRef<{ x: number; y: number } | null>(null);
  /** The selected shape or text box, and the one being written in. */
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [editingShapeId, setEditingShapeId] = useState<string | null>(null);
  /** The shape whose look is open in the editor: shown while it's the selected one. And its change not yet sent. */
  const [shapeLookId, setShapeLookId] = useState<string | null>(null);
  const [shapePreview, setShapePreview] = useState<ShapePreview | null>(null);
  const selectedShape = rt.shapes.find((s) => s.id === selectedShapeId) ?? null;
  /** Several items selected at once, with Shift or ⌘/Ctrl + A: their ids. One selected item uses its kind's own state. */
  const [group, setGroup] = useState<string[]>([]);
  /** The AI assistant's panel, each person's own to open; and the API keys dialog opened from it (on its provider). */
  const [showAssistant, setShowAssistant] = useState(false);
  /** The layers panel, each person's own to open. */
  const [showLayers, setShowLayers] = useState(false);
  const toggleLayers = useCallback(() => setShowLayers((v) => !v), []);
  const [keysFor, setKeysFor] = useState<AiProvider | null>(null);
  /** The selected highlighter stroke, and the highlighter's colour and size (an index into HIGHLIGHTER_SIZES). */
  const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>(null);
  const selectedStroke = rt.strokes.find((s) => s.id === selectedStrokeId) ?? null;
  const [highlighterColor, setHighlighterColor] = useState<HighlighterColor>("yellow");
  const [highlighterSize, setHighlighterSize] = useState(1);
  /** The eraser's size: an index into ERASER_SIZES. */
  const [eraserSize, setEraserSize] = useState(1);
  const notesReadOnly = readOnly || !connected;

  const selected = rt.threads.find((t) => t.id === selectedId) ?? null;
  // In Pinned view, the open thread is a card beside its pin; threads without a pin stay in the panel.
  const pinnedView = view === "pinned" && wide;
  const popover = pinnedView ? selected : null;
  // Other people typing, by thread (useRealtime leaves out my own typing).
  const typing = rt.typing;
  const openCount = rt.threads.filter((t) => !t.resolved).length;
  const threadIds = useMemo(() => new Set(rt.threads.map((t) => t.id)), [rt.threads]);
  // The canvas shows the pins that match the filter, plus the open thread.
  const pinned = rt.threads.filter((t) => t.id === selectedId || filter === "all" || t.resolved === (filter === "resolved"));

  // The same pins for the minimap, in the colours they have on the canvas (the starter's avatar).
  const markers = useMemo(
    () =>
      rt.threads
        .filter((t) => t.id === selectedId || filter === "all" || t.resolved === (filter === "resolved"))
        .map((t) => {
          const first = t.comments[0];
          const starter = first && !first.deleted ? first.author : "";
          return { x: t.anchor.x, y: t.anchor.y, resolved: t.resolved, color: starter ? (avatars[starter] ?? fallbackColor(starter)) : "#8e8e93" };
        }),
    [rt.threads, selectedId, filter, avatars],
  );

  // Playback goes through the comments in the list, oldest first.
  const listed = useMemo(() => rt.threads.filter((t) => filter === "all" || t.resolved === (filter === "resolved")), [rt.threads, filter]);
  const steps = useMemo(() => playbackSteps(listed), [listed]);
  const at = playback ? positionOf(steps, playback) : null;
  const current = at?.exact ? steps[at.index]! : null;
  const nextIndex = at ? (at.exact ? at.index + 1 : at.index) : 0;
  const ended = !!playback?.ended;

  const showOnCanvas = useCallback((thread: Thread) => {
    canvas.current?.focus(thread.anchor.x, thread.anchor.y, thread.anchor.zoom);
  }, []);

  /** Shows one comment: opens its thread and, for a different thread, moves the canvas to its pin. */
  const showStep = (step: PlaybackStep, playing: boolean) => {
    setPlayback((p) => ({ commentId: step.comment.id, createdAt: step.comment.createdAt, playing, ended: false, run: (p?.run ?? 0) + 1 }));
    setDraft(null);
    if (!pinnedView) setShowComments(true);
    if (step.thread.id !== selectedId) {
      setSelectedId(step.thread.id);
      showOnCanvas(step.thread);
    }
  };
  const playbackNext = () => {
    const step = steps[nextIndex];
    if (step) showStep(step, playback?.playing ?? true);
    else setPlayback((p) => p && { ...p, playing: false, ended: true });
  };
  const playbackPrev = () => {
    const step = steps[(at?.index ?? 0) - 1];
    if (step) showStep(step, playback?.playing ?? false);
  };
  const playbackToggle = () => {
    if (!playback || ended) {
      if (steps[0]) showStep(steps[0], true);
    } else {
      setPlayback({ ...playback, playing: !playback.playing });
    }
  };
  /** Choosing something else to look at pauses playback. */
  const pausePlayback = useCallback(() => setPlayback((p) => p && { ...p, playing: false }), []);

  // Escape closes the new-comment box, then playback, then the open thread.
  // During playback, Space plays or pauses, and the arrow keys step through the comments.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as Element;
    // ⌘Z / Ctrl+Z undoes, ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y redoes; in a text box they undo typing instead.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !undoesTyping(target)) {
      const key = e.key.toLowerCase();
      if (key === "z" || (key === "y" && e.ctrlKey)) {
        e.preventDefault();
        if (key === "z" && !e.shiftKey) undo();
        else changes.redo();
        return;
      }
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // In a thread card, Escape in an empty comment box closes the card (a box with text keeps it).
    if (
      e.key === "Escape" &&
      !e.defaultPrevented &&
      target instanceof HTMLTextAreaElement &&
      target.value.trim() === "" &&
      target.closest("[data-thread-card]")
    ) {
      setSelectedId(null);
      return;
    }
    if (target.closest?.("input, textarea")) return;
    if (e.key === "?") {
      e.preventDefault();
      setShowShortcuts(true);
      return;
    }
    if (e.key === "Escape") {
      if (e.defaultPrevented) return; // used for a note or tool
      if (moving) setMoving(null);
      else if (draft) setDraft(null);
      else if (playback) setPlayback(null);
      else if (selectedId) setSelectedId(null);
      // Over the canvas (narrow screens), the panel closes too.
      else if (!wide && showComments) setShowComments(false);
      else setListOpen(false);
      return;
    }
    if (!playback) return;
    if (e.key === " " && !target.closest?.("button, a, select")) {
      e.preventDefault();
      playbackToggle();
    } else if (e.key === "ArrowRight") {
      playbackNext();
    } else if (e.key === "ArrowLeft") {
      playbackPrev();
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Moves a thread's pin to a world point, onto the item there, at `zoom`. */
  const sendMove = changes.moveThread;
  const moveThread = useCallback(
    (threadId: string, { x, y, zoom }: { x: number; y: number; zoom: number }) =>
      sendMove(threadId, { objectId: itemAt(allItems, x, y)?.id ?? null, x, y, zoom }),
    [sendMove, allItems],
  );
  const startMove = useCallback((threadId: string) => {
    setDraft(null);
    setMoving(threadId);
  }, []);

  /** Where a new item's top left goes: on the nearest grid point when the canvas snaps to the grid. */
  const snap = rt.canvas?.snap ?? false;
  const place = useCallback((x: number, y: number) => (snap ? snapPoint(x, y, true) : { x: Math.round(x), y: Math.round(y) }), [snap]);

  /** Adds a note centred on a world point, then opens it for writing (its first text is part of the same undo step). */
  const { createNote, updateNote, deleteNote } = changes;
  const addNote = useCallback(
    (x: number, y: number) => {
      const session = `n${++sessions.current}`;
      const at = snap ? place(x - NOTE_SIZE / 2, y - NOTE_SIZE / 2) : { x: x - NOTE_SIZE / 2, y: y - NOTE_SIZE / 2 };
      const created = createNote(at.x, at.y, noteColor, session);
      chooseTool("select");
      created?.then(
        (note) => {
          setSelectedNoteId(note.id);
          setEditing({ noteId: note.id, session });
        },
        () => {},
      );
    },
    [createNote, noteColor, chooseTool, snap, place],
  );

  const editNote = useCallback(
    (id: string) => {
      if (notesReadOnly) return;
      setSelectedNoteId(id);
      setEditing({ noteId: id, session: `n${++sessions.current}` });
    },
    [notesReadOnly],
  );
  const stopEditingNote = useCallback((id: string) => setEditing((e) => (e?.noteId === id ? null : e)), []);
  const moveNote = useCallback((id: string, x: number, y: number) => updateNote(id, { x, y }), [updateNote]);
  const writeNote = useCallback((id: string, text: string, session: string) => void updateNote(id, { text }, session), [updateNote]);
  const pickNoteColor = (color: NoteColor) => {
    setNoteColor(color);
    if (selectedNote && selectedNote.color !== color) void updateNote(selectedNote.id, { color });
  };
  const removeSelectedNote = () => {
    if (!selectedNote) return;
    deleteNote(selectedNote.id);
    setSelectedNoteId(null);
    setEditing(null);
  };

  // ---------- Diagrams ----------
  const { createDiagram, updateDiagram, deleteDiagram } = changes;
  /** Selects one note, diagram, widget, model, checklist, video, picture or stroke, never two; another closes the model editor. */
  const selectOne = useCallback((kind: SelectKind, id: string | null) => {
    if (id) setGroup([]);
    if (kind === "shape" || id) {
      setSelectedShapeId(kind === "shape" ? id : null);
      setEditingShapeId((was) => (kind === "shape" && was === id ? was : null));
    }
    if (kind === "note" || id) setSelectedNoteId(kind === "note" ? id : null);
    if (kind === "video" || id) setSelectedVideoId(kind === "video" ? id : null);
    if (kind === "image" || id) setSelectedImageId(kind === "image" ? id : null);
    if (kind === "stroke" || id) setSelectedStrokeId(kind === "stroke" ? id : null);
    if (kind === "checklist" || id) setSelectedChecklistId(kind === "checklist" ? id : null);
    if (kind === "diagram" || id) setSelectedDiagramId(kind === "diagram" ? id : null);
    if (kind === "widget" || id) setSelectedWidgetId(kind === "widget" ? id : null);
    if (kind === "model" || id) {
      setSelectedModelId((was) => {
        if (was !== (kind === "model" ? id : null)) setEditingModel(false);
        return kind === "model" ? id : null;
      });
    }
  }, []);
  const selectNote = useCallback((id: string | null) => selectOne("note", id), [selectOne]);
  const selectDiagram = useCallback((id: string | null) => selectOne("diagram", id), [selectOne]);
  const selectWidget = useCallback((id: string | null) => selectOne("widget", id), [selectOne]);
  const selectModel = useCallback((id: string | null) => selectOne("model", id), [selectOne]);
  const selectChecklist = useCallback((id: string | null) => selectOne("checklist", id), [selectOne]);
  const selectStroke = useCallback((id: string | null) => selectOne("stroke", id), [selectOne]);
  const selectVideo = useCallback((id: string | null) => selectOne("video", id), [selectOne]);
  const selectImage = useCallback((id: string | null) => selectOne("image", id), [selectOne]);
  const selectShape = useCallback((id: string | null) => selectOne("shape", id), [selectOne]);
  const deselectAll = () => {
    setGroup([]);
    deselectEach();
  };
  /** Clears each kind's one selected item, leaving a selection of several. */
  const deselectEach = () => {
    setSelectedNoteId(null);
    setSelectedShapeId(null);
    setEditingShapeId(null);
    setSelectedVideoId(null);
    setSelectedImageId(null);
    setSelectedStrokeId(null);
    setSelectedChecklistId(null);
    setSelectedDiagramId(null);
    setSelectedWidgetId(null);
    setSelectedModelId(null);
    setEditingModel(false);
  };

  // The list's thumbnail: when this canvas's items differ from the ones its thumbnail shows (or it
  // has none), capture them once they've stayed the same for a while, and send the picture. Leaving
  // the canvas in the app, or hiding its tab, doesn't wait: the items are captured at once.
  const itemsKey = fingerprint(allItems);
  const thumbnailKey = rt.canvas?.thumbnail?.key ?? null;
  const thumbnailDue = !!itemsKey && itemsKey !== thumbnailKey && rt.status === "open" && !readOnly;
  /** The fingerprint being captured or sent, so a timer and leaving don't both send it. */
  const sending = useRef<string | null>(null);
  /** What's selected now, for after a capture (which is async). */
  const selection = useRef({
    note: selectedNoteId,
    diagram: selectedDiagramId,
    widget: selectedWidgetId,
    model: selectedModelId,
    checklist: selectedChecklistId,
    stroke: selectedStrokeId,
    video: selectedVideoId,
    image: selectedImageId,
    shape: selectedShapeId,
  });
  useEffect(() => {
    selection.current = {
      note: selectedNoteId,
      diagram: selectedDiagramId,
      widget: selectedWidgetId,
      model: selectedModelId,
      checklist: selectedChecklistId,
      stroke: selectedStrokeId,
      video: selectedVideoId,
      image: selectedImageId,
      shape: selectedShapeId,
    };
  });
  const sendThumbnail = useEffectEvent(async (key: string) => {
    if (key !== itemsKey || !thumbnailDue || sending.current === key) return;
    sending.current = key;
    // Nothing selected or focused in the picture: no selection rings, resize handles or a widget's
    // edit controls. The selection comes back afterwards, unless another was made meanwhile.
    const was = {
      note: selectedNoteId,
      diagram: selectedDiagramId,
      widget: selectedWidgetId,
      model: selectedModelId,
      checklist: selectedChecklistId,
      stroke: selectedStrokeId,
      video: selectedVideoId,
      image: selectedImageId,
      shape: selectedShapeId,
      editingModel,
    };
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused.closest("[data-note], [data-diagram], [data-widget], [data-model], [data-checklist], [data-video], [data-image], [data-shape]")
    )
      focused.blur();
    if (was.note || was.diagram || was.widget || was.model || was.checklist || was.stroke || was.video || was.image || was.shape) flushSync(deselectAll);
    const image = await canvas.current?.captureItems().catch(() => null);
    if (!Object.values(selection.current).some(Boolean)) {
      setSelectedNoteId(was.note);
      setSelectedDiagramId(was.diagram);
      setSelectedWidgetId(was.widget);
      setSelectedModelId(was.model);
      setSelectedChecklistId(was.checklist);
      setSelectedStrokeId(was.stroke);
      setSelectedVideoId(was.video);
      setSelectedImageId(was.image);
      setSelectedShapeId(was.shape);
      setEditingModel(was.editingModel);
    }
    if (image) rt.notify({ type: "canvas.thumbnail", canvasId, key, image });
    else sending.current = null;
  });
  // Captured on a timer only when nothing is selected or being written in; leaving the canvas or
  // hiding its tab captures at once, deselecting first.
  const anySelected = !!(
    selectedNoteId ||
    selectedDiagramId ||
    selectedWidgetId ||
    selectedModelId ||
    selectedChecklistId ||
    selectedStrokeId ||
    selectedVideoId ||
    selectedImageId ||
    selectedShapeId ||
    editingShapeId ||
    group.length > 0 ||
    editing ||
    editingChecklist
  );
  useEffect(() => {
    if (!thumbnailDue || !itemsKey) return;
    const timer = anySelected ? undefined : setTimeout(() => void sendThumbnail(itemsKey), THUMBNAIL_DELAY_MS);
    const onHide = () => document.visibilityState === "hidden" && void sendThumbnail(itemsKey);
    document.addEventListener("visibilitychange", onHide);
    const removeBeforeLeave = setBeforeLeave(() => sendThumbnail(itemsKey));
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onHide);
      removeBeforeLeave();
    };
  }, [thumbnailDue, itemsKey, anySelected]);
  /** Adds a diagram centred on a world point; a new one from the toolbar opens in the editor. */
  const addDiagram = useCallback(
    (x: number, y: number, source: string, open: boolean) => {
      const { w, h } = DIAGRAM_DEFAULT_SIZE;
      const created = createDiagram({ ...place(x - w / 2, y - h / 2), source });
      chooseTool("select");
      created?.then(
        (diagram) => {
          selectDiagram(diagram.id);
          if (open) setEditingDiagram({ diagramId: diagram.id, session: `d${++sessions.current}` });
        },
        () => {},
      );
    },
    [createDiagram, chooseTool, selectDiagram, place],
  );
  const editDiagram = useCallback(
    (id: string) => {
      selectDiagram(id);
      setEditingDiagram({ diagramId: id, session: `d${++sessions.current}` });
    },
    [selectDiagram],
  );
  const moveDiagram = useCallback((id: string, x: number, y: number) => updateDiagram(id, { x, y }), [updateDiagram]);
  const saveDiagram = useCallback(
    (id: string, fields: { source: string; w?: number; h?: number }, session: string) => void updateDiagram(id, fields, session),
    [updateDiagram],
  );
  const removeDiagram = useCallback(
    (id: string) => {
      deleteDiagram(id);
      setSelectedDiagramId(null);
      setEditingDiagram(null);
    },
    [deleteDiagram],
  );
  // ---------- Widgets ----------
  const { createWidget, updateWidget, deleteWidget } = changes;
  /** Adds a widget of the chosen feed, in its first view, centred on a world point, and selects it. */
  const addWidget = useCallback(
    (x: number, y: number, feedId: string) => {
      const view = viewFor(feedId, "map");
      const { w, h } = WIDGET_DEFAULT_SIZE[view];
      const created = createWidget({ ...place(x - w / 2, y - h / 2), feedId, view });
      chooseTool("select");
      created?.then(
        (widget) => selectWidget(widget.id),
        () => {},
      );
    },
    [createWidget, chooseTool, selectWidget, place],
  );
  const moveWidget = useCallback((id: string, x: number, y: number) => updateWidget(id, { x, y }), [updateWidget]);
  const resizeWidget = useCallback((id: string, w: number, h: number) => updateWidget(id, { w, h }), [updateWidget]);
  const setupWidget = useCallback(
    (id: string, fields: { view?: WidgetView; key?: string | null; feedId?: string }) => {
      // Another airport: its feed, from the start, and new widgets' too.
      if (fields.feedId) setWidgetFeed(fields.feedId);
      void updateWidget(id, fields.feedId ? { ...fields, key: null } : fields);
    },
    [updateWidget],
  );
  /** The feed menu in the toolbar: the selected widget's (keeping its view if it suits the new feed), or new widgets'. */
  const pickWidgetFeed = (feedId: string) => {
    setWidgetFeed(feedId);
    if (selectedWidget && selectedWidget.feedId !== feedId)
      void updateWidget(selectedWidget.id, { feedId, view: viewFor(feedId, selectedWidget.view), key: null });
  };
  const removeWidget = (id: string) => {
    deleteWidget(id);
    setSelectedWidgetId(null);
  };

  // ---------- 3D models ----------
  const { createModel, updateModel, deleteModel, extractModel } = changes;
  /** Adds a library model centred on a world point, and selects it. */
  const addModel = useCallback(
    (x: number, y: number, assetId: string) => {
      const size = MODEL_DEFAULT_SIZE;
      const created = createModel({ ...place(x - size / 2, y - size / 2), assetId });
      chooseTool("select");
      created?.then(
        (model) => selectModel(model.id),
        () => {},
      );
    },
    [createModel, chooseTool, selectModel, place],
  );
  const moveModel = useCallback((id: string, x: number, y: number) => updateModel(id, { x, y }), [updateModel]);
  const resizeModel = useCallback((id: string, size: number) => updateModel(id, { w: size, h: size }), [updateModel]);
  const editModel = useCallback(
    (id: string) => {
      selectModel(id);
      setEditingModel(true);
    },
    [selectModel],
  );
  /** A model chosen in the library: the selected one's new shape, or a new one where the tool was clicked (or for new ones). */
  const pickModel = (assetId: string) => {
    const place = browsing?.place ?? null;
    setBrowsing(null);
    if (selectedModel && !place) {
      // Parts the new model shares (a chair's legs and a sofa's) keep their material; with it, undo brings back the old ones.
      // One part of a model is replaced by a whole one, its own whole model too.
      if (selectedModel.assetId !== assetId || selectedModel.part !== null)
        void updateModel(selectedModel.id, { assetId, part: null, piece: null, materials: materialsFor(assetId, selectedModel.materials) });
      return;
    }
    setModelAssetId(assetId);
    if (place) addModel(place.x, place.y, assetId);
  };
  /**
   * Adds 3D models from files (chosen in the library, or dropped) in a row centred on a world point,
   * or puts the first in the place of the model `replace`. Each is made ready and uploaded first; one
   * that fails says why and the rest go on. The last is selected.
   */
  const { showError } = rt;
  const addModelFiles = useCallback(
    async (files: readonly File[], at: { x: number; y: number }, replace: string | null = null) => {
      const chosen = replace ? files.slice(0, 1) : files;
      chooseTool("select");
      setUploadingModels((n) => n + chosen.length);
      const ready: { assetId: string; name: string }[] = [];
      // One at a time: opening a big one takes a lot of memory.
      for (const file of chosen) {
        const name = modelFileName(file);
        try {
          ready.push({ assetId: await uploadModel(file), name });
        } catch (err) {
          showError(`${name}: ${(err as Error).message}`);
        } finally {
          setUploadingModels((n) => n - 1);
        }
      }
      if (replace) {
        if (ready[0]) void updateModel(replace, { ...ready[0], part: null, piece: null, materials: {} });
        return;
      }
      const size = MODEL_DEFAULT_SIZE;
      const step = size + 24;
      let last: Promise<{ id: string }> | null = null;
      ready.forEach((model, i) => {
        const x = at.x - size / 2 + (i - (ready.length - 1) / 2) * step;
        last = createModel({ ...place(x, at.y - size / 2), ...model }) ?? last;
      });
      (last as Promise<{ id: string }> | null)?.then(
        (model) => selectModel(model.id),
        () => {},
      );
    },
    [chooseTool, createModel, updateModel, place, selectModel, showError],
  );
  /** Files chosen in the library: for the selected model's place, where the tool was clicked, or the centre of the view. */
  const uploadModels = (files: File[]) => {
    const where = browsing?.place ?? null;
    setBrowsing(null);
    const at = where ?? canvas.current?.centre();
    if (at && files.length > 0) void addModelFiles(files, at, selectedModel && !where ? selectedModel.id : null);
  };
  const removeModel = (id: string) => {
    deleteModel(id);
    setSelectedModelId(null);
    setEditingModel(false);
  };
  /** Takes a model apart (into its parts, or a part into its pieces), as it looks in the editor: each where it was drawn, side by side; selects the first, and brings them all into view. */
  const extractParts = async (model: CanvasModel) => {
    const [{ partPlaces }, { layoutParts }] = await Promise.all([import("./canvas/modelScene.js"), import("./canvas/extractLayout.js")]);
    const others = rt.models.filter((m) => m.id !== model.id);
    const sent = extractModel(model.id, layoutParts(model, await partPlaces(model), others));
    if (!sent) throw new Error("Not connected"); // shown as an error
    const change = await sent;
    setEditingModel(false);
    if (change.models[0]) selectModel(change.models[0].id);
    // They may have gone beyond the view (moved down past other models, or a long row): show them all.
    if (change.models.length > 0) canvas.current?.reveal(boundsOf(change.models));
  };

  // ---------- Checklists ----------
  const { createChecklist, updateChecklist, tickTask, deleteChecklist } = changes;
  const editChecklist = useCallback(
    (id: string) => {
      if (notesReadOnly) return;
      selectChecklist(id);
      setEditingChecklist({ checklistId: id, session: `k${++sessions.current}` });
    },
    [notesReadOnly, selectChecklist],
  );
  /** Adds a checklist with its top centre at a world point, selected and open for writing its title and tasks. */
  const addChecklist = useCallback(
    (x: number, y: number) => {
      const w = CHECKLIST_DEFAULT_WIDTH;
      const created = createChecklist(place(x - w / 2, y - 40));
      chooseTool("select");
      created?.then(
        (checklist) => {
          selectChecklist(checklist.id);
          setEditingChecklist({ checklistId: checklist.id, session: `k${++sessions.current}` });
        },
        () => {},
      );
    },
    [createChecklist, chooseTool, selectChecklist, place],
  );
  const stopEditingChecklist = useCallback((id: string) => setEditingChecklist((e) => (e?.checklistId === id ? null : e)), []);
  const moveChecklist = useCallback((id: string, x: number, y: number) => updateChecklist(id, { x, y }), [updateChecklist]);
  const writeChecklist = useCallback(
    (id: string, fields: Pick<ChecklistFields, "title" | "tasks">, session: string) => void updateChecklist(id, fields, session),
    [updateChecklist],
  );
  const tickChecklistTask = useCallback((id: string, taskId: string, done: boolean) => void tickTask(id, taskId, done), [tickTask]);
  const removeChecklist = (id: string) => {
    deleteChecklist(id);
    setSelectedChecklistId(null);
    setEditingChecklist(null);
  };

  // ---------- Videos ----------
  const { createVideo, updateVideo, deleteVideo } = changes;
  /** Adds a video from a link, centred on a world point, and selects it. */
  const addVideo = useCallback(
    (x: number, y: number, url: string) => {
      const { w, h } = VIDEO_DEFAULT_SIZE;
      const created = createVideo({ ...place(x - w / 2, y - h / 2), url });
      chooseTool("select");
      created?.then(
        (video) => selectVideo(video.id),
        () => {},
      );
    },
    [createVideo, chooseTool, selectVideo, place],
  );
  const moveVideo = useCallback((id: string, x: number, y: number) => updateVideo(id, { x, y }), [updateVideo]);
  const resizeVideo = useCallback((id: string, w: number, h: number) => updateVideo(id, { w, h }), [updateVideo]);
  /** The link dialog's answer: a new video where the tool was used, or the selected one's new link. */
  const submitVideoLink = (url: string) => {
    const at = videoDialog?.place ?? null;
    setVideoDialog(null);
    if (at) addVideo(at.x, at.y, url);
    else if (selectedVideo && selectedVideo.url !== url) void updateVideo(selectedVideo.id, { url });
  };
  const removeVideo = (id: string) => {
    deleteVideo(id);
    setSelectedVideoId(null);
  };

  // ---------- Pictures ----------
  const { createImage, updateImage, deleteImage } = changes;
  /**
   * Adds pictures from files (chosen, pasted or dropped) around a world point: each is opened,
   * made small enough, uploaded, then added in a row centred there, in the order given. The last
   * is selected. Files that aren't pictures are skipped; one that fails says why and the rest go on.
   */
  const addImages = useCallback(
    async (files: readonly File[], at: { x: number; y: number }, pasted = false) => {
      const pictures = files.filter(isImageFile);
      if (pictures.length === 0) return;
      chooseTool("select");
      setUploading((n) => n + pictures.length);
      const added = await Promise.all(
        pictures.map(async (file) => {
          try {
            const prepared = await prepareImage(file);
            return { file: await uploadImage(prepared.blob), name: imageName(file, pasted), ...initialSize(prepared.width, prepared.height) };
          } catch (err) {
            showError(`${imageName(file, pasted)}: ${(err as Error).message}`);
            return null;
          } finally {
            setUploading((n) => n - 1);
          }
        }),
      );
      const ready = added.filter((a) => a !== null);
      const gap = 24;
      let x = at.x - (ready.reduce((sum, a) => sum + a.w, 0) + gap * (ready.length - 1)) / 2;
      let last: Promise<{ id: string }> | null = null;
      for (const a of ready) {
        last = createImage({ ...place(x, at.y - a.h / 2), w: a.w, h: a.h, file: a.file, name: a.name }) ?? last;
        x += a.w + gap;
      }
      last?.then(
        (image) => selectImage(image.id),
        () => {},
      );
    },
    [chooseTool, createImage, place, selectImage, showError],
  );
  /** The file picker, for pictures at a world point (the Image tool's click) or, with none, the centre of the view. */
  const pickImages = useCallback(
    (at: { x: number; y: number } | null) => {
      if (readOnly || !connected) return;
      imagePlace.current = at;
      imagePicker.current?.click();
    },
    [readOnly, connected],
  );
  const onImagesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // the same file can be chosen again
    const at = imagePlace.current ?? canvas.current?.centre();
    imagePlace.current = null;
    if (at && files.length) void addImages(files, at);
  };
  const moveImage = useCallback((id: string, x: number, y: number) => updateImage(id, { x, y }), [updateImage]);
  const resizeImage = useCallback((id: string, w: number, h: number) => updateImage(id, { w, h }), [updateImage]);
  const removeImage = (id: string) => {
    deleteImage(id);
    setSelectedImageId(null);
  };

  // ---------- Shapes and text ----------
  const { createShape, updateShape, deleteShape, createItems, updateItems, deleteItems } = changes;
  /** The items' boxes, to tell what's in the frames; and what each frame holds, which moves with it. */
  const framed = useMemo((): LaidItem[] => {
    const shapes = new Map(live.shapes.map((s) => [s.id, s]));
    return everyItem.map((i) => {
      const shape = shapes.get(i.id);
      return {
        id: i.id,
        x: i.x,
        y: i.y,
        w: i.w,
        h: i.h,
        frame: isFrameItem(i),
        layout: shape?.layout,
        own: shape?.ownSizes,
        stretchy: shape !== undefined && canStretch(shape),
        loose: i.kind === "stroke",
      };
    });
  }, [everyItem, live.shapes]);
  const contents = useMemo(() => frameContents(framed), [framed]);
  /** A frame being deleted that has something in it: asks what to do with that. */
  const [deletingFrame, setDeletingFrame] = useState<string | null>(null);
  /** Adds a rectangle (Shape tool), a text box (Text tool, then writing in it) or a frame centred on a world point. */
  const addShape = useCallback(
    (x: number, y: number, kind: "shape" | "text" | "frame") => {
      const size = kind === "text" ? { w: 240, h: 48 } : kind === "frame" ? FRAME_DEFAULT_SIZE : { w: 200, h: 120 };
      const at = place(x - size.w / 2, y - size.h / 2);
      const created = createShape({ shapeType: kind === "shape" ? "rect" : kind, ...at, ...size });
      chooseTool("select");
      created?.then(
        (shape) => {
          setSelectedShapeId(shape.id);
          if (kind === "text") setEditingShapeId(shape.id);
        },
        () => {},
      );
    },
    [createShape, chooseTool, place],
  );
  const changeShape = useCallback((id: string, fields: ShapeFields, merge?: string) => updateShape(id, fields, merge), [updateShape]);
  const stored = useMemo(() => new Map(everyStacked.map((i) => [i.id, i])), [everyStacked]);
  /** What's deleted with a frame: not what's locked. */
  const deletable = (frameId: string | null) => (frameId ? (contents.get(frameId) ?? []).filter((id) => !lockedIds.has(id)) : []);
  /** Moves each of these items by its own shift, and what the frames among them hold: one change, one undo step. */
  const shiftItems = useCallback(
    (shifts: ReadonlyMap<string, { dx: number; dy: number }>) => {
      const changes = [...carried(framed, shifts)].flatMap(([id, { dx, dy }]) => {
        const item = stored.get(id);
        return item ? [{ id, x: Math.round((item.x + dx) * 10) / 10, y: Math.round((item.y + dy) * 10) / 10 }] : [];
      });
      return changes.length ? updateItems(changes) : null;
    },
    [framed, stored, updateItems],
  );
  /** A frame that's dragged takes what's in it along. */
  const moveFrame = useCallback(
    (id: string, x: number, y: number) => {
      const frame = stored.get(id);
      return frame ? shiftItems(new Map([[id, { dx: x - frame.x, dy: y - frame.y }]])) : null;
    },
    [stored, shiftItems],
  );
  /** A picture of a frame is being made. */
  const [downloadingFrame, setDownloadingFrame] = useState(false);
  /** Saves the selected frame, with what's in it and shown, as a picture. */
  const downloadFrame = async () => {
    if (selectedShape?.type !== "frame" || !canvas.current || downloadingFrame) return;
    const { id, x, y, w, h, text, stroke } = selectedShape;
    setDownloadingFrame(true);
    try {
      const picture = await canvas.current.captureFrame({ id, x, y, w, h, outlined: stroke !== null }, elementsOf([id, ...(contents.get(id) ?? [])]));
      await saveImage(picture, imageFileName(text));
    } catch (err) {
      showError(`Couldn't make the picture. ${err instanceof Error ? err.message : ""}`.trim());
    } finally {
      setDownloadingFrame(false);
    }
  };
  /** The freeform shape whose points are being changed, and the point picked, by its place in the list. */
  const [pointEdit, setPointEdit] = useState<PointEdit | null>(null);
  const { now } = live;
  const editShape = useCallback(
    (id: string | null) => {
      if (id && notesReadOnly) return;
      if (id) setSelectedShapeId(id);
      if (id && now().shapes.get(id)?.type === "path") {
        setPointEdit((was) => (was?.id === id ? null : { id, index: null }));
        return;
      }
      setEditingShapeId(id);
    },
    [notesReadOnly, now],
  );
  /** The selected freeform shape, while its points are being changed. */
  const reshaping =
    rt.shapes.find((s) => s.type === "path" && s.id === pointEdit?.id && s.id === selectedShapeId && !notesReadOnly && !lockedIds.has(s.id)) ?? null;
  const picked = pickedIn(reshaping, pointEdit);
  /** A shape as it's shown, if a change to it is still on its way. */
  const asShown = (shape: Shape): Shape => ({ ...shape, ...(shapePreview?.id === shape.id && shapePreview) });
  /** Takes the picked point out of the shape; the one before it is picked next. */
  const deletePoint = () => {
    if (!reshaping || picked.index === null || !picked.canGo) return;
    void updateShape(reshaping.id, withoutPoint(asShown(reshaping), picked.index))?.catch(() => {});
    setPointEdit({ id: reshaping.id, index: Math.max(0, picked.index - 1) });
  };
  /** Curves the selected freeform shape through its points or makes it straight; only the picked point while one is. */
  const curveShape = () => selectedShape?.type === "path" && void updateShape(selectedShape.id, curved(asShown(selectedShape), picked.index))?.catch(() => {});
  const removeShape = (id: string) => {
    if (deletable(id).length) return setDeletingFrame(id);
    deleteShape(id);
    setSelectedShapeId(null);
    setEditingShapeId(null);
  };

  // ---------- AI assistants ----------
  const config = useConfig();
  const apiKeys = useApiKeys(signedIn && config.apiKeys);
  // The keys that answer questions: not one for making 3D models, which the assistant uses by itself.
  const answering = useMemo(() => apiKeys?.flatMap((k) => (isAiProvider(k.provider) ? [k.provider] : [])) ?? null, [apiKeys]);
  const asking = useMemo(() => ({ available: config.apiKeys, signedIn, providers: answering }), [config.apiKeys, signedIn, answering]);
  const sendRequest = rt.request;
  const myAgents = useMyAgents(signedIn);
  // What a comment box offers after "@": my assistants (the providers I have a key for) and who's here; and Stop for my mentions.
  const mentionables = useMemo(
    () => ({
      assistants: (config.apiKeys && answering) || [],
      agents: myAgents,
      people: rt.online.filter((name) => name !== author && !isAssistantName(name)),
      me: author,
      waiting: rt.turnsWaiting,
      stop: (threadId: string) => void sendRequest({ type: "mention.stop", threadId })?.catch(() => {}),
      undoable: rt.undoable,
      undoAnswer: rt.undoAnswer,
    }),
    [config.apiKeys, answering, myAgents, rt.online, rt.turnsWaiting, rt.undoable, rt.undoAnswer, author, sendRequest],
  );
  // Its conversation is the canvas's, not something on it: changes to it go straight to the server, outside undo.
  const { request } = rt;
  const setAssistantProvider = useCallback(
    (id: string, provider: AiProvider) => void request({ type: "assistant.update", assistantId: id, provider })?.catch(() => {}),
    [request],
  );
  /** Asks in a conversation, first starting the canvas's one if there's none. Its place is only for canvases from when assistants were items. */
  const askAssistant = useCallback(
    (id: string | null, provider: AiProvider, question: string) => {
      const ask = async (assistantId: string) => {
        const sent = request({ type: "assistant.ask", assistantId, question });
        if (!sent) throw new Error("Not connected. Try again in a moment.");
        await sent;
        return assistantId;
      };
      if (id) return ask(id);
      const started = request({ type: "assistant.create", x: 0, y: 0, provider });
      return started && started.then((answer) => ask((answer as Assistant).id));
    },
    [request],
  );
  const clearAssistant = useCallback((id: string) => void request({ type: "assistant.clear", assistantId: id })?.catch(() => {}), [request]);
  const assistantButton = useRef<HTMLButtonElement>(null);
  const closeAssistant = useCallback(() => {
    setShowAssistant(false);
    assistantButton.current?.focus({ preventScroll: true });
  }, []);
  /** Opens or closes the panel; opening it rolls up the comments list it would cover. */
  const toggleAssistant = () => {
    if (!showAssistant) setListOpen(false);
    setShowAssistant(!showAssistant);
  };

  // ---------- Highlighter ----------
  const { createStroke, updateStroke, deleteStroke } = changes;
  const strokePreview = useRef<StrokePreviewHandle>(null);
  /** The line being drawn: its thickness in world units, its colour, and the zoom it's drawn at. */
  const drawingAt = useRef<{ width: number; zoom: number; color: HighlighterColor } | null>(null);
  /** The highlighter's colour and size, and deselecting, for the draw handler, which stays the same object. */
  const pen = useRef({ color: highlighterColor, size: highlighterSize, deselect: () => {} });
  useEffect(() => {
    pen.current = { color: highlighterColor, size: highlighterSize, deselect: deselectAll };
  });
  const draw = useMemo<DrawHandler>(
    () => ({
      start(at, zoom) {
        const { color, size, deselect } = pen.current;
        const width = Math.min(LIMITS.strokeWidthMax, Math.max(LIMITS.strokeWidthMin, Math.round((HIGHLIGHTER_SIZES[size]! / zoom) * 100) / 100));
        drawingAt.current = { width, zoom, color };
        deselect();
        strokePreview.current?.start(at, color, width);
      },
      move: (at) => strokePreview.current?.add(at),
      end(cancel) {
        const line = strokePreview.current?.finish();
        const drawn = drawingAt.current;
        drawingAt.current = null;
        if (!line || !drawn) return;
        if (cancel) return line.remove();
        // Points closer than half a screen pixel to the line add nothing.
        const sent = createStroke(simplifyStroke(line.points, 0.5 / drawn.zoom), drawn.color, drawn.width);
        if (!sent) return line.remove();
        // Shown until the saved stroke replaces it (or it couldn't be saved).
        void sent.then(line.remove, line.remove);
      },
    }),
    [createStroke],
  );
  const moveStroke = useCallback((id: string, x: number, y: number) => updateStroke(id, { x, y }), [updateStroke]);
  const pickHighlighterColor = (color: HighlighterColor) => {
    if (selectedStroke) {
      if (selectedStroke.color !== color) void updateStroke(selectedStroke.id, { color });
    } else setHighlighterColor(color);
  };
  const pickHighlighterSize = (size: number) => setHighlighterSize(Math.min(HIGHLIGHTER_SIZES.length - 1, Math.max(0, size)));

  // ---------- Pen ----------
  const penPreview = useRef<PenPreviewHandle>(null);
  /** Adds what's drawn as a shape, or a line if it isn't closed, and selects it if `select`. Kept if it can't be added. */
  const finishPen = useCallback(
    (closed: boolean, select: boolean) => {
      const drawn = penDrawn.current;
      if (drawn.points.length / 2 < fewestPoints(closed)) return;
      const created = createShape({ shapeType: "path", ...redrawn({ closed, rotation: 0 }, drawn), closed });
      if (!created) return;
      setPenPath(NOTHING_DRAWN);
      if (select) chooseTool("select");
      created.then(
        (shape) => select && setSelectedShapeId(shape.id),
        () => penDrawn.current.points.length === 0 && setPenPath(drawn),
      );
    },
    [createShape, chooseTool, setPenPath],
  );
  useEffect(() => {
    leavePen.current = () => {
      finishPen(false, false);
      if (penDrawn.current.points.length === 2) setPenPath(NOTHING_DRAWN); // one point is nothing yet
    };
  }, [finishPen, setPenPath]);
  const drawPen = useMemo<DrawHandler>(() => {
    type At = { x: number; y: number };
    /** The press under way: where it is, what it does, how near counts, and how far it was dragged, to curve the line there. */
    let press: { at: At; does: ReturnType<typeof penTarget>; slop: number; pull: At | null } | null = null;
    const aim = (at: At | null, reach: number) => {
      const does = at ? penTarget(penDrawn.current.points, at, reach) : "add";
      penPreview.current?.aim(at && snapPoint(at.x, at.y, snap), does);
      return does;
    };
    return {
      start(at, zoom, touch) {
        // The press doesn't move the focus by itself: Enter is for the line, not the tool's button.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        press = {
          at: snapPoint(at.x, at.y, snap),
          does: aim(at, (touch ? PEN_REACH_TOUCH : PEN_REACH) / zoom),
          slop: (touch ? PEN_SLOP_TOUCH : PEN_SLOP) / zoom,
          pull: null,
        };
      },
      move(at) {
        if (press?.does !== "add") return;
        const pull = { x: at.x - press.at.x, y: at.y - press.at.y };
        press.pull = Math.hypot(pull.x, pull.y) > press.slop ? pull : null;
        penPreview.current?.aim(press.at, "add", press.pull);
      },
      end(cancel) {
        const p = press;
        press = null;
        if (!p) return;
        penPreview.current?.aim(null, "add");
        if (cancel) return;
        if (p.does === "add") setPenPath(withPoint(penDrawn.current, p.at, p.pull));
        else finishPen(p.does === "close", true);
      },
      hover: (at, zoom) => void aim(at, PEN_REACH / zoom),
    };
  }, [snap, finishPen, setPenPath, penPreview]);

  // ---------- Eraser ----------
  const { eraseStrokes } = changes;
  /** What's left of each stroke the eraser has touched, shown while it rubs and until the server answers. */
  const [erasing, setErasing] = useState<ReadonlyMap<string, number[][]> | null>(null);
  /** The rub under way: the eraser's path (world, flat), its radius, the zoom, and the strokes it has touched. */
  const rub = useRef<{ path: number[]; radius: number; zoom: number; touched: Set<string>; checked: number; frame: number } | null>(null);
  /** The canvas's strokes and the eraser's size, for the erase handler, which stays the same object. */
  const eraserState = useRef({ strokes: rt.strokes, size: eraserSize, deselect: () => {} });
  useEffect(() => {
    // Not locked ones, which the server keeps whole too.
    eraserState.current = { strokes: rt.strokes.filter((s) => !lockedIds.has(s.id)), size: eraserSize, deselect: deselectAll };
  });
  const erase = useMemo<DrawHandler>(() => {
    // Once a frame: finds the strokes near the path's new part, then cuts every stroke touched with the whole path.
    const update = () => {
      const r = rub.current;
      if (!r) return;
      r.frame = 0;
      const { path, radius } = r;
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (let i = Math.max(0, r.checked - 2); i < path.length; i += 2) {
        minX = Math.min(minX, path[i]!);
        maxX = Math.max(maxX, path[i]!);
        minY = Math.min(minY, path[i + 1]!);
        maxY = Math.max(maxY, path[i + 1]!);
      }
      r.checked = path.length;
      const strokes = eraserState.current.strokes;
      for (const s of strokes) {
        const reach = radius + s.width / 2;
        if (s.x - reach <= maxX && s.x + s.w + reach >= minX && s.y - reach <= maxY && s.y + s.h + reach >= minY) r.touched.add(s.id);
      }
      const next = new Map<string, number[][]>();
      for (const s of strokes) {
        if (!r.touched.has(s.id)) continue;
        const pieces = eraseStroke(absolutePoints(s), s.width, path, radius);
        if (pieces) next.set(s.id, pieces);
      }
      setErasing((before) => (next.size === 0 && !before?.size ? before : next));
    };
    return {
      start(at, zoom) {
        eraserState.current.deselect();
        const radius = Math.min(LIMITS.strokeWidthMax, Math.max(LIMITS.strokeWidthMin, ERASER_SIZES[eraserState.current.size]! / 2 / zoom));
        rub.current = { path: [at.x, at.y], radius, zoom, touched: new Set(), checked: 0, frame: requestAnimationFrame(update) };
      },
      move(at) {
        const r = rub.current;
        if (!r) return;
        r.path.push(at.x, at.y);
        r.frame ||= requestAnimationFrame(update);
      },
      end(cancel) {
        const r = rub.current;
        if (!r) return;
        cancelAnimationFrame(r.frame);
        update();
        rub.current = null;
        if (cancel || r.touched.size === 0) return setErasing(null);
        const sent = eraseStrokes(simplifyStroke(r.path, 0.5 / r.zoom), Math.round(r.radius * 1000) / 1000);
        if (!sent) return setErasing(null);
        // Shown until the server's pieces replace the strokes (or it couldn't erase them).
        const clear = () => setErasing(null);
        void sent.then(clear, clear);
      },
    };
  }, [eraseStrokes]);
  // The same handler, with a pointer the eraser's size.
  const eraser = useMemo<DrawHandler>(() => ({ ...erase, cursor: eraserCursor(ERASER_SIZES[eraserSize]!) }), [erase, eraserSize]);
  const pickEraserSize = (size: number) => setEraserSize(Math.min(ERASER_SIZES.length - 1, Math.max(0, size)));
  const removeStroke = (id: string) => {
    deleteStroke(id);
    setSelectedStrokeId(null);
  };

  // ---------- Layer order ----------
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
  const selectedItemId = selectedItem?.id;
  /** The one selected item is locked: it can only be unlocked, or change layer. */
  const selectedLocked = !!selectedItemId && lockedIds.has(selectedItemId);
  const arrangeable = useMemo(
    () => (selectedItemId && !notesReadOnly ? arrangeOptions(stacked, selectedItemId) : null),
    [selectedItemId, notesReadOnly, stacked],
  );
  const arrangeSelected = (to: Arrange) => {
    if (!selectedItem || notesReadOnly) return;
    const z = arrangedZ(stacked, selectedItem.id, to);
    if (z === null) return;
    if (selectedNote) void updateNote(selectedNote.id, { z });
    else if (selectedDiagram) void updateDiagram(selectedDiagram.id, { z });
    else if (selectedWidget) void updateWidget(selectedWidget.id, { z });
    else if (selectedModel) void updateModel(selectedModel.id, { z });
    else if (selectedChecklist) void updateChecklist(selectedChecklist.id, { z });
    else if (selectedVideo) void updateVideo(selectedVideo.id, { z });
    else if (selectedImage) void updateImage(selectedImage.id, { z });
    else if (selectedShape) void updateShape(selectedShape.id, { z });
    else if (selectedStroke) void updateStroke(selectedStroke.id, { z });
  };

  /** Delete in the toolbar or on the keyboard: the selected note, diagram, widget, model, checklist, video, picture or highlight. */
  const removeSelected = () =>
    selectedShape
      ? removeShape(selectedShape.id)
      : selectedStroke
        ? removeStroke(selectedStroke.id)
        : selectedImage
          ? removeImage(selectedImage.id)
          : selectedVideo
            ? removeVideo(selectedVideo.id)
            : selectedChecklist
              ? removeChecklist(selectedChecklist.id)
              : selectedModel
                ? removeModel(selectedModel.id)
                : selectedWidget
                  ? removeWidget(selectedWidget.id)
                  : selectedDiagram
                    ? removeDiagram(selectedDiagram.id)
                    : removeSelectedNote();

  // ---------- Several items selected ----------
  /** Each live item's kind, to select one by its id. */
  const kinds = useMemo(() => {
    const m = new Map<string, SelectKind>();
    const add = (kind: SelectKind, list: readonly { id: string }[]) => list.forEach((i) => m.set(i.id, kind));
    add("note", rt.notes);
    add("diagram", rt.diagrams);
    add("widget", rt.widgets);
    add("model", rt.models);
    add("checklist", rt.checklists);
    add("stroke", rt.strokes);
    add("video", rt.videos);
    add("image", rt.images);
    add("shape", rt.shapes);
    return m;
  }, [rt.notes, rt.diagrams, rt.widgets, rt.models, rt.checklists, rt.strokes, rt.videos, rt.images, rt.shapes]);
  /** Each live item's box (a line's or stroke's too, whatever its stored point). */
  const boxes = useMemo(() => new Map(noteItems.map((i) => [i.id, i])), [noteItems]);
  /** The selection of several, without items deleted meanwhile; shown only with two or more left. */
  const liveGroup = useMemo(() => group.filter((id) => boxes.has(id)), [group, boxes]);
  const grouped = liveGroup.length >= 2 && !notesReadOnly;
  const groupBoxes = useMemo(() => liveGroup.map((id) => ({ ...boxes.get(id)!, id })), [liveGroup, boxes]);
  const groupBounds = useMemo(() => boxAround(groupBoxes), [groupBoxes]);
  /** Whether an item can be one of several selected: a locked one would hold the others back. */
  const pickable = (id: string) => kinds.has(id) && !lockedIds.has(id);
  /** What's selected now, as ids: the several, or the one. */
  const selectedIds = () => (grouped ? liveGroup : selectedItemId ? [selectedItemId] : []);
  /** Selects these items: two or more as a group, one on its own, none for nothing. */
  const selectIds = (ids: string[]) => {
    const found = ids.filter(pickable).slice(0, LIMITS.batchMax);
    if (found.length >= 2) {
      deselectEach();
      setGroup(found);
    } else if (found.length === 1) selectOne(kinds.get(found[0]!)!, found[0]!);
    else deselectAll();
  };
  const selectHandler: SelectHandler | null =
    tool === "select" && !notesReadOnly && !playback && !moving
      ? {
          toggle: (id) => {
            const now = selectedIds();
            selectIds(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
          },
          marquee: (rect) =>
            selectIds([...new Set([...selectedIds(), ...noteItems.filter((i) => (isFrameItem(i) ? encloses(rect, i) : touches(i, rect))).map((i) => i.id)])]),
        }
      : null;
  const moveGroup = (dx: number, dy: number) => shiftItems(new Map(liveGroup.map((id) => [id, { dx, dy }])));
  const arrangeGroup = (to: Arrange) => {
    const z = groupZ(stacked, liveGroup, to === "front" || to === "forward" ? "front" : "back");
    if (z.size) void updateItems([...z].map(([id, value]) => ({ id, z: value })));
  };
  /** What moves with the selection without being in it: the contents of its frames. */
  const groupCarries = useMemo(
    () => [...new Set(liveGroup.flatMap((id) => contents.get(id) ?? []))].filter((id) => !liveGroup.includes(id)),
    [liveGroup, contents],
  );
  /** Adds a frame round the selected items, with some room, and selects it. */
  const frameGroup = () => {
    if (!groupBounds) return;
    const { x, y, w, h } = groupBounds;
    const pad = GRID_SIZE * 2;
    createShape({ shapeType: "frame", x: x - pad, y: y - pad, w: w + 2 * pad, h: h + 2 * pad })?.then(
      (frame) => selectOne("shape", frame.id),
      () => {},
    );
  };
  // ---------- Layers panel ----------
  /** The panel's items: a note by its words, which its label leaves to its text. */
  const treeItems = useMemo((): TreeItem[] => {
    if (!showLayers) return [];
    return everyItem.map((i) => ({ id: i.id, kind: i.kind, label: i.kind === "note" ? i.text : i.label, ...(i.kind === "shape" && { type: i.type }) }));
  }, [showLayers, everyItem]);
  const frameOf = useMemo(() => (showLayers ? framesOf(framed) : new Map<string, string>()), [showLayers, framed]);
  const orders = useMemo(() => (showLayers ? flowOrders(framed) : new Map<string, string[]>()), [showLayers, framed]);
  const pickLayer = (id: string, add: boolean) => {
    if (add) return selectHandler?.toggle(id);
    const kind = kinds.get(id);
    const box = boxes.get(id);
    if (!kind || !box) return;
    if (toolRef.current !== "select") chooseTool("select");
    selectOne(kind, id);
    canvas.current?.reveal({ x: box.x, y: box.y, w: box.w, h: box.h });
  };
  const placeLayer = (id: string, where: "over" | "under", other: string) => {
    // In a frame with a layout, before or after the other: a move there, which the layout then makes exact.
    const order = [...orders.values()].find((o) => o.includes(id) && o.includes(other))?.filter((i) => i !== id);
    if (order) {
      const by = shiftToIndex(framed, id, order.indexOf(other) + (where === "under" ? 1 : 0));
      if (by) void shiftItems(new Map([[id, by]]))?.catch(() => {});
      return;
    }
    const z = placedZ(everyStacked, id, where, other);
    if (z.size) void updateItems([...z].map(([itemId, value]) => ({ id: itemId, z: value })))?.catch(() => {});
  };
  /** Whose look is open in an editor, where the layers panel would be. */
  const editingLook =
    notesReadOnly || playback || selectedLocked
      ? null
      : selectedModel && selectedModel.assetId !== PENDING_ASSET && editingModel
        ? "model"
        : selectedShape && selectedShape.type !== "frame" && shapeLookId === selectedShape.id
          ? "shape"
          : null;
  const removeGroup = () => {
    deleteItems(liveGroup);
    deselectAll();
  };
  /** A click in the selection's box without dragging: that item alone, or nothing. */
  const pickFromGroup = (id: string | null) => (id && kinds.has(id) ? selectOne(kinds.get(id)!, id) : deselectAll());

  const onCanvasClick = useCallback(
    ({ x, y, zoom }: { x: number; y: number; zoom: number }) => {
      // Moving a thread: this click is its new place.
      if (moving) {
        setMoving(null);
        void moveThread(moving, { x, y, zoom })?.catch(() => {});
        return;
      }
      setSelectedNoteId(null);
      setSelectedDiagramId(null);
      setSelectedWidgetId(null);
      setSelectedModelId(null);
      setSelectedChecklistId(null);
      setSelectedStrokeId(null);
      setSelectedVideoId(null);
      setSelectedImageId(null);
      setSelectedShapeId(null);
      setEditingShapeId(null);
      setEditingModel(false);
      setGroup([]);
      if (toolRef.current === "select") {
        if (popover) setSelectedId(null);
        return;
      }
      if (toolRef.current === "note") {
        if (!readOnly) addNote(x, y);
        return;
      }
      if (toolRef.current === "diagram") {
        if (!readOnly) addDiagram(x, y, STARTER_DIAGRAM, true);
        return;
      }
      if (toolRef.current === "widget") {
        if (!readOnly) addWidget(x, y, widgetFeed);
        return;
      }
      if (toolRef.current === "model") {
        if (!readOnly) addModel(x, y, modelAssetId);
        return;
      }
      if (toolRef.current === "checklist") {
        if (!readOnly) addChecklist(x, y);
        return;
      }
      if (toolRef.current === "video") {
        if (!readOnly) setVideoDialog({ place: { x, y } });
        return;
      }
      if (toolRef.current === "image") {
        pickImages({ x, y });
        return;
      }
      if (toolRef.current === "shape" || toolRef.current === "text" || toolRef.current === "frame") {
        if (!readOnly) addShape(x, y, toolRef.current);
        return;
      }
      // A click away from a thread card closes it. Otherwise the click starts a new comment there,
      // or moves an open new comment box (keeping its text) to the new spot.
      pausePlayback();
      if (readOnly) return popover && setSelectedId(null); // nothing to add here
      if (popover && !draft) return setSelectedId(null);
      setSelectedId(null);
      setDraft({ x, y, zoom, objectId: itemAt(allItems, x, y)?.id ?? null });
    },
    [
      draft,
      popover,
      pausePlayback,
      allItems,
      readOnly,
      moving,
      moveThread,
      addNote,
      addDiagram,
      addWidget,
      widgetFeed,
      addModel,
      modelAssetId,
      addChecklist,
      addShape,
      pickImages,
    ],
  );

  // A click on a note with the comment tool comments on it: the same as a click on the canvas there.
  const latestClick = useRef(onCanvasClick);
  useEffect(() => {
    latestClick.current = onCanvasClick;
  });
  const commentOnNote = useCallback((at: { x: number; y: number; zoom: number }) => latestClick.current(at), []);

  /** A note or comment dragged from the toolbar and dropped on the canvas, or added in the centre from the keyboard. */
  const placeFromToolbar = (what: Placeable, where: { x: number; y: number } | "centre") => {
    const c = canvas.current;
    if (!c || readOnly || !connected) return;
    let at = where === "centre" ? c.centre() : null;
    if (where !== "centre") {
      // Only onto the canvas itself: not the comments panel, a thread card, the map or the controls.
      if (!overCanvas(where.x, where.y)) return;
      at = c.pointAt(where.x, where.y);
    }
    if (!at) return;
    if (what === "note") return addNote(at.x, at.y);
    if (what === "diagram") return addDiagram(at.x, at.y, STARTER_DIAGRAM, true);
    if (what === "widget") return addWidget(at.x, at.y, widgetFeed);
    if (what === "model") return addModel(at.x, at.y, modelAssetId);
    if (what === "checklist") return addChecklist(at.x, at.y);
    if (what === "video") return setVideoDialog({ place: { x: at.x, y: at.y } });
    if (what === "image") return pickImages({ x: at.x, y: at.y });
    if (what === "shape" || what === "text" || what === "frame") return addShape(at.x, at.y, what);
    chooseTool("comment");
    setMoving(null);
    setSelectedNoteId(null);
    setSelectedId(null);
    setDraft({ ...at, objectId: itemAt(allItems, at.x, at.y)?.id ?? null });
  };

  // Tool keys: V select, N sticky note (again: add one in the centre), C comment, 1–6 a note colour,
  // Delete, Enter and Escape for the selected note. Before the canvas's own keys (1 fits, C comments).
  const onToolKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as Element;
    if (target.closest?.("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
    if (playback || !rt.canvas) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === "a") {
      // Also on a locked canvas: its conversation can be read.
      toggleAssistant();
      e.preventDefault();
      return;
    }
    if (key === "p") {
      toggleLayers();
      e.preventDefault();
      return;
    }
    if (readOnly) return;
    // Drawing with the pen: Enter and Escape end the line, Backspace takes back a point.
    if (
      toolRef.current === "pen" &&
      penPath.points.length > 0 &&
      /^(Enter|Escape|Backspace|Delete)$/.test(key) &&
      !(key === "Enter" && target.closest?.("button, a"))
    ) {
      if (key === "Backspace" || key === "Delete") undoPenPoint();
      else if (penPath.points.length >= 4) finishPen(false, true);
      else if (key === "Escape") setPenPath(NOTHING_DRAWN);
      e.preventDefault();
      return;
    }
    // Changing a freeform shape's points: Delete is for the point, never the shape.
    if (reshaping && /^(Escape|Backspace|Delete)$/.test(key)) {
      if (key === "Escape") setPointEdit(null);
      else deletePoint();
      e.preventDefault();
      return;
    }
    // A locked item only takes Escape: nothing about it can change.
    if (selectedLocked && /^(Delete|Backspace|Enter|[1-6])$/.test(key) && !(key === "Enter" && target.closest?.("button, a"))) {
      e.preventDefault();
      return;
    }
    if (key === "v") {
      chooseTool("select");
    } else if (key === "n") {
      if (toolRef.current !== "note") chooseTool("note");
      else if (connected && canvas.current) addNote(canvas.current.centre().x, canvas.current.centre().y);
    } else if (key === "d") {
      if (toolRef.current !== "diagram") chooseTool("diagram");
      else if (connected && canvas.current) addDiagram(canvas.current.centre().x, canvas.current.centre().y, STARTER_DIAGRAM, true);
    } else if (key === "w") {
      if (toolRef.current !== "widget") chooseTool("widget");
      else if (connected && canvas.current) addWidget(canvas.current.centre().x, canvas.current.centre().y, widgetFeed);
    } else if (key === "o") {
      if (toolRef.current !== "model") chooseTool("model");
      else if (connected && canvas.current) addModel(canvas.current.centre().x, canvas.current.centre().y, modelAssetId);
    } else if (key === "l") {
      if (toolRef.current !== "checklist") chooseTool("checklist");
      else if (connected && canvas.current) addChecklist(canvas.current.centre().x, canvas.current.centre().y);
    } else if (key === "y") {
      if (toolRef.current !== "video") chooseTool("video");
      else if (connected && canvas.current) setVideoDialog({ place: { x: canvas.current.centre().x, y: canvas.current.centre().y } });
    } else if (key === "i") {
      if (toolRef.current !== "image") chooseTool("image");
      else pickImages(null);
    } else if (key === "s") {
      if (toolRef.current !== "shape") chooseTool("shape");
      else if (connected && canvas.current) addShape(canvas.current.centre().x, canvas.current.centre().y, "shape");
    } else if (key === "t") {
      if (toolRef.current !== "text") chooseTool("text");
      else if (connected && canvas.current) addShape(canvas.current.centre().x, canvas.current.centre().y, "text");
    } else if (key === "f") {
      if (toolRef.current !== "frame") chooseTool("frame");
      else if (connected && canvas.current) addShape(canvas.current.centre().x, canvas.current.centre().y, "frame");
    } else if (key === "b") {
      chooseTool("pen");
      deselectAll();
    } else if (key === "h") {
      chooseTool("highlighter");
      deselectAll();
    } else if (key === "e") {
      chooseTool("eraser");
      deselectAll();
    } else if (key === "c") {
      chooseTool("comment");
      return; // the canvas then adds a comment in the centre
    } else if (/^[1-6]$/.test(key) && (selectedStroke || (toolRef.current === "highlighter" && !selectedNote))) {
      pickHighlighterColor(HIGHLIGHTER_COLORS[Number(key) - 1]!);
    } else if ((key === "[" || key === "]") && toolRef.current === "highlighter") {
      pickHighlighterSize(highlighterSize + (key === "]" ? 1 : -1));
    } else if ((key === "[" || key === "]") && toolRef.current === "eraser") {
      pickEraserSize(eraserSize + (key === "]" ? 1 : -1));
    } else if (/^[1-6]$/.test(key) && (toolRef.current === "note" || selectedNote)) {
      pickNoteColor(NOTE_COLORS[Number(key) - 1]!);
    } else if ((key === "Delete" || key === "Backspace") && grouped) {
      removeGroup();
    } else if (key === "Escape" && grouped) {
      deselectAll();
    } else if (
      (key === "Delete" || key === "Backspace") &&
      (selectedNote ||
        selectedDiagram ||
        selectedWidget ||
        selectedModel ||
        selectedChecklist ||
        selectedVideo ||
        selectedImage ||
        selectedShape ||
        selectedStroke)
    ) {
      removeSelected();
    } else if (key === "Enter" && selectedShape && selectedShape.type !== "line" && !target.closest?.("button, a, select")) {
      editShape(selectedShape.id);
    } else if (key === "Enter" && selectedVideo && !target.closest?.("button, a")) {
      setVideoDialog({ place: null });
    } else if (key === "Enter" && selectedModel && selectedModel.assetId !== PENDING_ASSET && !target.closest?.("button, a")) {
      editModel(selectedModel.id);
    } else if (key === "Enter" && selectedChecklist && !target.closest?.("button, a, input")) {
      editChecklist(selectedChecklist.id);
    } else if (key === "Enter" && selectedDiagram && !target.closest?.("button, a")) {
      editDiagram(selectedDiagram.id);
    } else if (key === "Enter" && selectedNote && !target.closest?.("button, a")) {
      editNote(selectedNote.id);
    } else if (
      key === "Escape" &&
      (selectedNote ||
        selectedDiagram ||
        selectedWidget ||
        selectedModel ||
        selectedChecklist ||
        selectedVideo ||
        selectedImage ||
        selectedShape ||
        selectedStroke)
    ) {
      deselectAll();
    } else if (key === "Escape" && toolRef.current !== "select") {
      chooseTool("select");
    } else {
      return;
    }
    e.preventDefault();
  });
  useEffect(() => {
    window.addEventListener("keydown", onToolKey, true);
    return () => window.removeEventListener("keydown", onToolKey, true);
  }, []);

  // ⌘/Ctrl + ] or [: bring forward or send backward; with ⌥ (Mac) or Shift, all the way. By code: ⌥ changes the character.
  const onArrangeKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || (e.code !== "BracketRight" && e.code !== "BracketLeft")) return;
    if ((e.target as Element).closest?.("input, textarea, select, [contenteditable], [role=dialog]")) return;
    if (playback) return;
    if (grouped) {
      arrangeGroup(e.code === "BracketRight" ? "front" : "back");
      e.preventDefault();
      return;
    }
    if (!arrangeable) return;
    const all = e.altKey || e.shiftKey;
    arrangeSelected(e.code === "BracketRight" ? (all ? "front" : "forward") : all ? "back" : "backward");
    e.preventDefault(); // ⌘[ is also the browser's Back
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => onArrangeKey(e);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  // ⌘/Ctrl + A with the Select tool: every item on the canvas (up to LIMITS.batchMax).
  const onSelectAllKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "a") return;
    if ((e.target as Element).closest?.("input, textarea, select, [contenteditable], [role=dialog]")) return;
    if (!selectHandler) return;
    selectIds(stacked.map((i) => i.id)); // not the locked ones
    e.preventDefault();
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => onSelectAllKey(e);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  /** Not while typing, in a dialog, or with text selected on the page: then copy and paste are the browser's. */
  const ownsClipboard = (e: ClipboardEvent) =>
    !(e.target as Element).closest?.("input, textarea, select, [contenteditable], dialog") && !window.getSelection()?.toString();

  /** What copying these items keeps, with what's shown in the frames among them; null if there's nothing, or too much. */
  const copyOf = (ids: readonly string[]): CopiedItem | null => {
    const wanted = new Set(ids.flatMap((id) => [id, ...(contents.get(id) ?? [])]));
    const all: AddedItem[] = [
      ...rt.notes.map((item) => ({ kind: "note" as const, item })),
      ...rt.checklists.map((item) => ({ kind: "checklist" as const, item })),
      ...rt.diagrams.map((item) => ({ kind: "diagram" as const, item })),
      ...rt.shapes.map((item) => ({ kind: "shape" as const, item })),
      ...rt.images.map((item) => ({ kind: "image" as const, item })),
      ...rt.videos.map((item) => ({ kind: "video" as const, item })),
      ...rt.widgets.map((item) => ({ kind: "widget" as const, item })),
      ...rt.models.filter((m) => m.assetId !== PENDING_ASSET).map((item) => ({ kind: "model" as const, item })), // nothing to copy until it's made
      ...rt.strokes.map((item) => ({ kind: "stroke" as const, item })),
    ];
    const found = all.filter(({ item }) => wanted.has(item.id)).sort((a, b) => a.item.z - b.item.z);
    const bounds = boxAround(found.map(({ item }) => boxes.get(item.id) ?? { x: item.x, y: item.y, w: 0, h: 0 }));
    if (!bounds) return null;
    const items = found.map(createMessageFor);
    if (items.length > LIMITS.batchMax || JSON.stringify(items).length > LIMITS.messageBytesMax * 0.9) {
      showError(`That's too much to copy at once: choose fewer than ${items.length} items (at most ${LIMITS.batchMax}).`);
      return null;
    }
    const hasFrame = found.some(({ kind, item }) => kind === "shape" && item.type === "frame");
    return {
      kind: "items",
      x: bounds.x,
      y: bounds.y,
      items,
      picked: found.flatMap(({ item }, i) => (ids.includes(item.id) ? [i] : [])),
      beside: hasFrame ? { w: bounds.w, h: bounds.h } : null,
      label: wordsOf(found),
    };
  };

  // Copying the selected note or diagram (⌘/Ctrl+C): its text for other apps, and a token so pasting it here makes another.
  const onCopyItem = useEffectEvent((e: ClipboardEvent) => {
    if (!ownsClipboard(e) || !e.clipboardData) return;
    const several = grouped ? liveGroup : (selectedShape ?? selectedStroke) ? [(selectedShape ?? selectedStroke)!.id] : null;
    const item: CopiedItem | null = several
      ? copyOf(several)
      : selectedImage
        ? { kind: "image", x: selectedImage.x, y: selectedImage.y, w: selectedImage.w, h: selectedImage.h, file: selectedImage.file, name: selectedImage.name }
        : selectedVideo
          ? { kind: "video", x: selectedVideo.x, y: selectedVideo.y, w: selectedVideo.w, h: selectedVideo.h, url: selectedVideo.url }
          : selectedChecklist
            ? {
                kind: "checklist",
                x: selectedChecklist.x,
                y: selectedChecklist.y,
                w: selectedChecklist.w,
                title: selectedChecklist.title,
                tasks: selectedChecklist.tasks.map((t) => ({ text: t.text, done: t.done })),
              }
            : selectedNote
              ? { kind: "note", x: selectedNote.x, y: selectedNote.y, text: selectedNote.text, color: selectedNote.color }
              : selectedDiagram
                ? { kind: "diagram", x: selectedDiagram.x, y: selectedDiagram.y, w: selectedDiagram.w, h: selectedDiagram.h, source: selectedDiagram.source }
                : selectedWidget
                  ? {
                      kind: "widget",
                      x: selectedWidget.x,
                      y: selectedWidget.y,
                      w: selectedWidget.w,
                      h: selectedWidget.h,
                      feedId: selectedWidget.feedId,
                      view: selectedWidget.view,
                      key: selectedWidget.key,
                      label: widgetLabel(selectedWidget),
                    }
                  : selectedModel && selectedModel.assetId !== PENDING_ASSET // nothing to copy until it's made
                    ? {
                        kind: "model",
                        x: selectedModel.x,
                        y: selectedModel.y,
                        size: selectedModel.w,
                        assetId: selectedModel.assetId,
                        name: selectedModel.name,
                        part: selectedModel.part,
                        piece: selectedModel.piece,
                        color: selectedModel.color,
                        finish: selectedModel.finish,
                        materials: selectedModel.materials,
                        wireframe: selectedModel.wireframe,
                        explode: selectedModel.explode,
                        shape: selectedModel.shape,
                        orientation: selectedModel.orientation,
                        label: modelLabel(selectedModel),
                      }
                    : null;
    if (!item) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", clipboardText(item));
    e.clipboardData.setData(CLIPBOARD_TYPE, copyItem(item));
  });

  /** Pastes a copied item, or several, a step right of and below the last, and selects them. One undo step each time. */
  const pasteItem = (item: CopiedItem) => {
    chooseTool("select");
    if (item.kind === "items") {
      createItems(item.items)?.then(
        (added) => {
          const picked = item.picked.flatMap((i) => (added[i] ? [added[i]] : []));
          if (item.beside) canvas.current?.reveal({ x: item.x, y: item.y, ...item.beside }); // it may be out of view
          if (picked.length === 1) return selectOne(picked[0]!.kind, picked[0]!.item.id);
          deselectEach();
          setGroup(picked.map((a) => a.item.id));
        },
        () => {},
      );
      return;
    }
    if (item.kind === "model") {
      const { x, y, size, assetId, name, part, piece, color, finish, materials, wireframe, explode, shape, orientation } = item;
      createModel({ x, y, w: size, h: size, assetId, name, part, piece, color, finish, materials, wireframe, explode, shape, orientation })?.then(
        (model) => selectModel(model.id),
        () => {},
      );
      return;
    }
    if (item.kind === "widget") {
      const { x, y, w, h, feedId, view, key } = item;
      createWidget({ x, y, w, h, feedId, view, key })?.then(
        (widget) => selectWidget(widget.id),
        () => {},
      );
      return;
    }
    if (item.kind === "image") {
      const { x, y, w, h, file, name } = item;
      createImage({ x, y, w, h, file, name })?.then(
        (image) => selectImage(image.id),
        () => {},
      );
      return;
    }
    if (item.kind === "video") {
      const { x, y, w, h, url } = item;
      createVideo({ x, y, w, h, url })?.then(
        (video) => selectVideo(video.id),
        () => {},
      );
      return;
    }
    if (item.kind === "checklist") {
      const { x, y, w, title, tasks } = item;
      createChecklist({ x, y, w, title, tasks })?.then(
        (checklist) => selectChecklist(checklist.id),
        () => {},
      );
      return;
    }
    if (item.kind === "diagram") {
      const { x, y, w, h, source } = item;
      createDiagram({ x, y, w, h, source })?.then(
        (diagram) => selectDiagram(diagram.id),
        () => {},
      );
      return;
    }
    // The words go with the note, so it never shows empty (with its placeholder) first.
    createNote(item.x, item.y, item.color, undefined, item.text)?.then(
      (note) => selectNote(note.id),
      () => {},
    );
  };

  /** Whether no item lies in a box: a frame it's wholly inside doesn't count. */
  const isFree = (box: { x: number; y: number; w: number; h: number }) => !framed.some((i) => touches(i, box) && !(i.frame && encloses(i, box)));

  // Pasting: a copied note or diagram; pictures (a screenshot, an image copied in another app); or, importing a diagram, Mermaid
  // text from elsewhere. Also pictures, 3D models and .mmd files dropped on the canvas.
  const onPasteDiagram = useEffectEvent((e: ClipboardEvent) => {
    if (!ownsClipboard(e)) return;
    if (readOnly || playback || !connected || !canvas.current) return;
    const text = e.clipboardData?.getData("text/plain") ?? "";
    const copy = itemToPaste(e.clipboardData?.getData(CLIPBOARD_TYPE) ?? "", text, PASTE_OFFSET / canvas.current.centre().zoom, isFree);
    if (copy) {
      e.preventDefault();
      pasteItem(copy);
      return;
    }
    // Pictures: new pictures in the centre.
    const pictures = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
    if (pictures.length > 0) {
      e.preventDefault();
      void addImages(pictures, canvas.current.centre(), true);
      return;
    }
    // A link to a video: a new video in the centre.
    const video = parseVideoLink(text, LIMITS.videoUrlMax);
    if (video) {
      e.preventDefault();
      const at = canvas.current.centre();
      addVideo(at.x, at.y, video.url);
      return;
    }
    if (!looksLikeMermaid(text)) return;
    e.preventDefault();
    const at = canvas.current.centre();
    addDiagram(at.x, at.y, text, false);
  });
  const onDropDiagram = useEffectEvent((e: DragEvent) => {
    const files = [...(e.dataTransfer?.files ?? [])];
    const file = files.find((f) => /\.(mmd|mermaid)$/i.test(f.name));
    const pictures = files.filter(isImageFile);
    const solids = files.filter(isModelFile);
    if (!file && pictures.length === 0 && solids.length === 0) return;
    e.preventDefault();
    if (readOnly || playback || !connected || !canvas.current || !overCanvas(e.clientX, e.clientY)) return;
    const at = canvas.current.pointAt(e.clientX, e.clientY);
    if (!at) return;
    if (file) void file.text().then((text) => addDiagram(at.x, at.y, text, false));
    else {
      void addImages(pictures, at);
      if (solids.length > 0) void addModelFiles(solids, at);
    }
  });
  useEffect(() => {
    const paste = (e: ClipboardEvent) => onPasteDiagram(e);
    const copy = (e: ClipboardEvent) => onCopyItem(e);
    window.addEventListener("copy", copy);
    const drop = (e: DragEvent) => onDropDiagram(e);
    // Without this, the browser opens a dropped file instead of letting the page have it.
    const over = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    window.addEventListener("paste", paste);
    window.addEventListener("drop", drop);
    window.addEventListener("dragover", over);
    return () => {
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragover", over);
    };
  }, []);

  const createThread = (body: string) => {
    if (!draft) return false;
    const anchor: Anchor = { objectId: draft.objectId, x: draft.x, y: draft.y, zoom: draft.zoom };
    const created = changes.createThread(body, anchor);
    if (!created) return false;
    setDraft(null);
    // Open the new thread once the server has saved it. A refusal is already shown as an error.
    created.then(
      (thread) => {
        setSelectedId(thread.id);
        if (!pinnedView) setShowComments(true);
      },
      () => {},
    );
    return true;
  };

  /** Shows a thread's pin as its author saw it: centred, at the zoom they commented at. */
  // Stable callbacks for the memoised pins and list entries: they read the latest threads from
  // a ref instead of depending on them, so a change to one thread doesn't re-render every pin.
  const latestThreads = useRef(rt.threads);
  useEffect(() => {
    latestThreads.current = rt.threads;
  });
  const hideComments = useCallback(() => setShowComments(false), []);
  const showOnCanvasAndClose = useCallback(
    (thread: Thread) => {
      setShowComments(false);
      showOnCanvas(thread);
    },
    [showOnCanvas],
  );
  const selectFromList = useCallback(
    (id: string | null) => {
      pausePlayback();
      setSelectedId(id);
      const thread = latestThreads.current.find((t) => t.id === id);
      if (thread) setListOpen(false); // roll up, so the card beside the pin is in view
      if (thread) showOnCanvas(thread);
    },
    [pausePlayback, showOnCanvas],
  );
  const selectPin = useCallback(
    (id: string) => {
      pausePlayback();
      setDraft(null);
      if (!pinnedView) {
        setSelectedId(id);
        setShowComments(true);
      } else {
        setSelectedId((current) => (current === id ? null : id)); // a second click closes the card
      }
    },
    [pausePlayback, pinnedView],
  );

  const errorBanner = rt.error && (
    <div
      className="flex justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_12%,var(--card))] px-3 py-2 text-sm"
      role="alert"
    >
      {rt.error}
      <button className={btnLink} onClick={rt.clearError}>
        dismiss
      </button>
    </div>
  );
  const panelProps = {
    threads: rt.threads,
    selected: popover ? null : selected,
    activeId: popover?.id ?? null,
    filter,
    onFilter: setFilter,
    onSelect: selectFromList,
    // Over the canvas (narrow screens), the panel gets out of the way to show the pin.
    onShow: wide ? showOnCanvas : showOnCanvasAndClose,
    onClose: wide ? undefined : hideComments,
    me: author,
    disabled: !connected || readOnly,
    lockedBy: readOnly ? rt.canvas!.createdBy : null,
    owner: rt.canvas?.createdBy ?? null,
    onStartMove: startMove,
    send: changes.send,
    highlightId: current?.comment.id ?? null,
    notify: rt.notify,
    typing,
    focusOnOpen: !playback,
    onResolveAll: changes.resolveThreads,
    removedBy: rt.removedBy,
    onPlay: steps.length > 0 ? playbackToggle : null,
  };

  const assistantToggle = rt.canvas && !playback && (
    <AssistantButton ref={assistantButton} open={showAssistant} answering={rt.assistants.some((a) => a.pending)} onClick={toggleAssistant} />
  );

  if (rt.notFound) return <NotFound what="canvas" />;
  if (rt.deletedBy) return <NotFound what="deleted" by={rt.deletedBy === author ? undefined : rt.deletedBy} />;

  return (
    <AvatarContext value={avatars}>
      <AccountsContext value={rt.accounts}>
        <PersonContext value={setPerson}>
          <MentionsContext value={mentionables}>
            <div className="flex h-dvh flex-col">
              <header className="z-10 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5 compact:gap-y-1.5 compact:py-2">
                <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2">
                  <Tooltip side="bottom" label="Dashboard" detail="All canvases">
                    <Link href={DASHBOARD} className="shrink-0 text-muted hover:text-accent">
                      Dashboard
                    </Link>
                  </Tooltip>
                  <span aria-hidden="true" className="text-muted">
                    /
                  </span>
                  <CanvasName
                    canvas={rt.canvas}
                    me={author}
                    disabled={!connected}
                    threadCount={rt.threads.length}
                    onRename={changes.renameCanvas}
                    onLock={changes.lockCanvas}
                    onOptions={changes.setCanvasOptions}
                    onDelete={(id) => rt.deleteCanvas(id) && navigate(DASHBOARD)}
                    onCopy={(id) => openCopy(rt.copyCanvas(id))}
                  />
                </nav>
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted">
                  <StatusLabel status={rt.status} />
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    {/* Each avatar has its own tooltip (PersonButton); the count lists everyone. */}
                    <span className="flex -space-x-1">
                      {rt.online.slice(0, MAX_ONLINE_AVATARS).map((name) => (
                        <PersonButton key={name} name={name} className="rounded-full">
                          <Avatar name={name} size="sm" className="ring-2 ring-card" titled={false} />
                        </PersonButton>
                      ))}
                    </span>
                    <Tooltip side="bottom" label={`${rt.online.length} online`} detail={rt.online.join(", ")}>
                      <span>
                        {rt.online.length > MAX_ONLINE_AVATARS && <span aria-hidden="true">+{rt.online.length - MAX_ONLINE_AVATARS} </span>}
                        <span className="compact:sr-only">{rt.online.length} online</span>
                        <span className="sr-only">: {rt.online.join(", ")}</span>
                      </span>
                    </Tooltip>
                  </span>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <Avatar name={author} size="sm" titled={false} className="compact:hidden" />
                    {/* On small screens, only change and sign out: the name is in the tooltips, and room is short. */}
                    <span className="compact:sr-only">{author} · </span>
                    <ChangeName author={author} onChange={onChange} signedIn={signedIn} />
                  </span>
                  {wide && (
                    <div role="group" aria-label="Open threads in" className="flex items-center gap-1.5">
                      <span>Threads in</span>
                      <div className="flex rounded-lg border border-line bg-bg p-0.5">
                        {(
                          [
                            ["panel", "Panel", "Open threads in the side panel"],
                            ["pinned", "Pinned", "Open threads beside their pin on the canvas"],
                          ] as const
                        ).map(([key, label, title]) => (
                          <Tooltip key={key} side="bottom" label={label} detail={title}>
                            <button
                              aria-pressed={view === key}
                              onClick={() => chooseView(key)}
                              className={`cursor-pointer rounded-md px-2 py-0.5 ${view === key ? "bg-card text-fg shadow-sm" : "hover:text-fg"}`}
                            >
                              {label}
                            </button>
                          </Tooltip>
                        ))}
                      </div>
                    </div>
                  )}
                  <Tooltip side="bottom" label="History" detail="Everything that has changed on this canvas">
                    <button className="cursor-pointer text-muted hover:text-accent" onClick={() => setShowHistory(true)} aria-haspopup="dialog">
                      History
                    </button>
                  </Tooltip>
                  <Tooltip side="bottom" label="Keyboard shortcuts" keys={["?"]}>
                    {/* Not on phones, which have no keyboard to use them with. */}
                    <button
                      className="cursor-pointer text-muted hover:text-accent compact:hidden"
                      onClick={() => setShowShortcuts(true)}
                      aria-haspopup="dialog"
                    >
                      Shortcuts
                    </button>
                  </Tooltip>
                  <ThemeButton />
                  <HelpLink href="/docs/user-guide/" />
                  {!pinnedView && (
                    <Tooltip
                      side="bottom"
                      label={showComments ? "Hide the comments panel" : "Show the comments panel"}
                      detail={showComments ? "More room for the canvas" : `${openCount} open`}
                    >
                      {/* Narrow screens have a button on the canvas instead, within reach of a thumb. */}
                      <button
                        className={`${btnSecondary} max-md:hidden`}
                        onClick={() => setShowComments((v) => !v)}
                        aria-expanded={showComments}
                        aria-controls="comments-panel"
                      >
                        {showComments ? "Hide comments" : `Comments (${openCount})`}
                      </button>
                    </Tooltip>
                  )}
                </div>
              </header>

              <div className="relative flex min-h-0 flex-1">
                <main className="@container relative min-w-0 flex-1">
                  {/* The Image tool's file picker: one or more pictures. */}
                  <input ref={imagePicker} type="file" accept="image/*" multiple hidden onChange={onImagesPicked} />
                  {uploading + uploadingModels > 0 && (
                    <div
                      role="status"
                      className="pointer-events-none absolute top-3 left-1/2 z-30 flex w-52 -translate-x-1/2 items-center justify-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-sm shadow-lg"
                    >
                      <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                      {uploadingModels === 0
                        ? uploading === 1
                          ? "Adding a picture…"
                          : `Adding ${uploading} pictures…`
                        : uploading > 0
                          ? `Adding ${uploading + uploadingModels} files…`
                          : uploadingModels === 1
                            ? "Adding a 3D model…"
                            : `Adding ${uploadingModels} 3D models…`}
                    </div>
                  )}
                  {rt.canvas ? (
                    <InfiniteCanvas
                      ref={canvas}
                      items={items}
                      background={rt.canvas?.background}
                      wallpaper={rt.canvas?.wallpaper ?? null}
                      grid={rt.canvas?.grid}
                      snap={snap}
                      controls={!playback && wide && <LayersButton open={showLayers} onClick={toggleLayers} />}
                      noteItems={noteItems}
                      notes={
                        <>
                          <ModelsLayer
                            models={rt.models}
                            tool={tool}
                            selectedId={selectedModelId}
                            preview={modelPreview}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectModel}
                            onMove={moveModel}
                            onResize={resizeModel}
                            onEdit={editModel}
                            onComment={commentOnNote}
                          />
                          <WidgetsLayer
                            widgets={rt.widgets}
                            feeds={rt.feeds}
                            tool={tool}
                            selectedId={selectedWidgetId}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectWidget}
                            onMove={moveWidget}
                            onResize={resizeWidget}
                            onSetup={setupWidget}
                            onComment={commentOnNote}
                          />
                          <ShapesLayer
                            shapes={rt.shapes}
                            tool={tool}
                            selectedId={selectedShapeId}
                            editingId={editingShapeId}
                            pointsId={reshaping?.id ?? null}
                            contents={contents}
                            onMoveFrame={moveFrame}
                            onEdit={editShape}
                            preview={shapePreview}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectShape}
                            onChange={changeShape}
                            onComment={commentOnNote}
                          />
                          <ImagesLayer
                            images={rt.images}
                            tool={tool}
                            selectedId={selectedImageId}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectImage}
                            onMove={moveImage}
                            onResize={resizeImage}
                            onComment={commentOnNote}
                          />
                          <VideosLayer
                            videos={rt.videos}
                            tool={tool}
                            selectedId={selectedVideoId}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectVideo}
                            onMove={moveVideo}
                            onResize={resizeVideo}
                            onComment={commentOnNote}
                          />
                          <DiagramsLayer
                            diagrams={rt.diagrams}
                            tool={tool}
                            selectedId={selectedDiagramId}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectDiagram}
                            onEdit={editDiagram}
                            onMove={moveDiagram}
                            onComment={commentOnNote}
                          />
                          <ChecklistsLayer
                            checklists={rt.checklists}
                            tool={tool}
                            selectedId={selectedChecklistId}
                            editing={editingChecklist}
                            layers={layers}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectChecklist}
                            onEdit={editChecklist}
                            onStopEdit={stopEditingChecklist}
                            onMove={moveChecklist}
                            onWrite={writeChecklist}
                            onTick={tickChecklistTask}
                            onComment={commentOnNote}
                          />
                          <NotesLayer
                            notes={rt.notes}
                            tool={tool}
                            selectedId={selectedNoteId}
                            layers={layers}
                            editing={editing}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectNote}
                            onEdit={editNote}
                            onStopEdit={stopEditingNote}
                            onMove={moveNote}
                            onText={writeNote}
                            onComment={commentOnNote}
                          />
                          <StrokesLayer
                            strokes={rt.strokes}
                            tool={tool}
                            selectedId={selectedStrokeId}
                            layers={layers}
                            erasing={erasing ?? undefined}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectStroke}
                            onMove={moveStroke}
                            onComment={commentOnNote}
                          />
                          <StrokePreview ref={strokePreview} />
                        </>
                      }
                      draw={
                        notesReadOnly || playback || moving
                          ? null
                          : tool === "highlighter"
                            ? draw
                            : tool === "eraser"
                              ? eraser
                              : tool === "pen"
                                ? drawPen
                                : null
                      }
                      select={selectHandler}
                      crosshair={!readOnly && (tool !== "select" || moving !== null)}
                      canComment={!readOnly}
                      onCanvasClick={onCanvasClick}
                      onCursor={rt.moveCursor}
                      markers={markers}
                      anchor={popover?.anchor ?? null}
                      anchored={
                        popover && (
                          <ThreadPopover
                            key={popover.id}
                            thread={popover}
                            threads={rt.threads}
                            selected={popover}
                            filter={filter}
                            onFilter={setFilter}
                            onSelect={selectFromList}
                            onShow={showOnCanvas}
                            me={author}
                            disabled={!connected || readOnly}
                            lockedBy={readOnly ? rt.canvas!.createdBy : null}
                            owner={rt.canvas!.createdBy}
                            onStartMove={startMove}
                            send={changes.send}
                            highlightId={current?.comment.id ?? null}
                            notify={rt.notify}
                            typing={typing}
                            focusOnOpen={!playback}
                          />
                        )
                      }
                    >
                      {grouped && groupBounds && (
                        <SelectionGroup
                          ids={liveGroup}
                          boxes={groupBoxes}
                          carries={groupCarries}
                          bounds={groupBounds}
                          readOnly={!connected}
                          onMove={moveGroup}
                          onPick={pickFromGroup}
                        />
                      )}
                      {tool === "pen" && !notesReadOnly && !playback && <PenPreview ref={penPreview} drawn={penPath} />}
                      {reshaping && tool === "select" && !playback && (
                        <PointEditor
                          key={reshaping.id}
                          shape={reshaping}
                          picked={picked.index}
                          onPick={(index) => setPointEdit({ id: reshaping.id, index })}
                          onPreview={setShapePreview}
                          onChange={updateShape}
                        />
                      )}
                      <CommentPins
                        threads={pinned}
                        selectedId={selectedId}
                        typing={typing}
                        onSelect={selectPin}
                        draft={draft}
                        onDraftSubmit={createThread}
                        onDraftCancel={() => setDraft(null)}
                        disabled={!connected}
                        onReveal={(rect) => canvas.current?.revealRect(rect)}
                        me={author}
                        owner={rt.canvas.createdBy}
                        readOnly={readOnly}
                        onMove={moveThread}
                      />
                      {!playback && <ClaimOutlines claims={rt.claims} boxes={boxes} />}
                      <RemoteCursors store={rt.cursors} />
                    </InfiniteCanvas>
                  ) : (
                    // The canvas waits for the server, so it opens with the right content and view.
                    <p className="grid h-full place-items-center text-muted">
                      {rt.status === "offline"
                        ? "Offline. Waiting for the connection…"
                        : rt.status === "closed"
                          ? "Can't reach the server. Retrying…"
                          : "Loading canvas…"}
                    </p>
                  )}

                  {/* The tools and, under them, undo and redo: down the left of the canvas, above the zoom controls. On short screens (phones in
                    landscape) the tools are in three columns with undo beside them; it scrolls only if even that doesn't fit. */}
                  <div className="pointer-events-none absolute top-0 bottom-14 left-0 z-10 flex flex-col items-start gap-2 overflow-y-auto p-4 [scrollbar-width:none] short:flex-row">
                    {rt.canvas && !readOnly && !playback && (
                      <div className="pointer-events-auto">
                        <CanvasToolbar
                          tool={tool}
                          onTool={(t) => {
                            chooseTool(t);
                            if (t === "highlighter" || t === "eraser" || t === "pen") deselectAll();
                          }}
                          color={noteColor}
                          modelAssetId={modelAssetId}
                          onPlace={placeFromToolbar}
                          disabled={!connected}
                        />
                      </div>
                    )}
                    {wide && assistantToggle && <div className="pointer-events-auto">{assistantToggle}</div>}
                    <div className="pointer-events-auto">
                      <UndoButtons
                        undoLabel={tool === "pen" && penPath.points.length > 0 ? "last point" : changes.undoLabel}
                        redoLabel={changes.redoLabel}
                        onUndo={undo}
                        onRedo={changes.redo}
                        disabled={!connected || readOnly}
                      />
                    </div>
                  </div>
                  <UndoNoticeBar notice={changes.notice} />
                  {rt.canvas && (
                    <AssistantPanel
                      open={showAssistant && !playback}
                      assistants={rt.assistants}
                      readOnly={notesReadOnly}
                      asking={asking}
                      onProvider={setAssistantProvider}
                      onAsk={askAssistant}
                      onClear={clearAssistant}
                      onOpenKeys={setKeysFor}
                      onClose={closeAssistant}
                    />
                  )}
                  {/* On phones the tools already fill the left: above the comments' button instead. */}
                  {!wide && !showAssistant && assistantToggle && <div className="absolute right-4 bottom-16 z-10">{assistantToggle}</div>}
                  {!pinnedView && !showComments && rt.canvas && (
                    // Narrow screens: the comments panel's button, at the bottom right where a thumb reaches it.
                    <button
                      className="absolute right-4 bottom-4 z-10 flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent pr-4 pl-3.5 text-sm font-medium text-white shadow-lg hover:brightness-110 md:hidden"
                      onClick={() => setShowComments(true)}
                      aria-expanded={false}
                      aria-controls="comments-panel"
                    >
                      <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                        />
                      </svg>
                      Comments <span className="tabular-nums opacity-85">{openCount}</span>
                      <span className="sr-only">open</span>
                    </button>
                  )}
                  {moving && (
                    // Moving a thread with Move: a fixed-width bar, so it doesn't shift as it appears.
                    <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-4">
                      <div
                        role="status"
                        className="pointer-events-auto flex w-[min(28rem,100%)] items-center justify-between gap-3 rounded-full border border-accent bg-card py-1.5 pr-2 pl-4 text-sm shadow-lg"
                      >
                        <span>Click where the thread should go.</span>
                        <CloseButton label="Cancel moving the thread" tip="Cancel moving" onClick={() => setMoving(null)} />
                      </div>
                    </div>
                  )}
                  {rt.canvas && !readOnly && !playback && !moving && (
                    // What the tool or selection can change: at the bottom where there's room, centred in the space right of the zoom
                    // controls so a long bar (a shape's) doesn't cover them; at the top on narrow canvases, clear of the tools at the left.
                    // Hidden while moving a thread, whose bar is there.
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-4 z-10 flex justify-center pr-4 pl-[4.5rem] small-phone:pl-[6.5rem] short:pl-[15rem] @min-[57rem]:top-auto @min-[57rem]:bottom-4 @min-[57rem]:pl-[15rem] ${
                        showAssistant ? "@min-[57rem]:pr-[25.5rem]" : ""
                      } ${showLayers ? "short:pr-[19.5rem]" : ""}`}
                    >
                      {/* At most as wide as the room: a long bar (a shape's options on a phone) wraps instead of covering the tools. */}
                      <div className="pointer-events-auto max-w-full">
                        {selectedLocked ? (
                          <LockedBar disabled={!connected} onUnlock={() => changes.setFlags([{ id: selectedItemId!, locked: false }])}>
                            {selectedShape?.type === "frame" && <DownloadFrameButton onDownload={() => void downloadFrame()} busy={downloadingFrame} />}
                          </LockedBar>
                        ) : grouped ? (
                          <GroupToolbar
                            count={liveGroup.length}
                            onAlign={(to) => void shiftItems(alignBoxes(groupBoxes, to))}
                            onDistribute={(axis) => void shiftItems(distributeBoxes(groupBoxes, axis))}
                            onArrange={arrangeGroup}
                            onFrame={frameGroup}
                            onDelete={removeGroup}
                            disabled={!connected}
                          />
                        ) : (
                          <ContextToolbar
                            tool={tool}
                            color={noteColor}
                            onColor={pickNoteColor}
                            selectedNote={selectedNote}
                            selectedDiagram={selectedDiagram}
                            selectedWidget={selectedWidget}
                            selectedModel={selectedModel}
                            selectedChecklist={selectedChecklist}
                            selectedStroke={selectedStroke}
                            selectedVideo={selectedVideo}
                            selectedImage={selectedImage}
                            selectedShape={selectedShape}
                            onShapeChange={(fields) => selectedShape && void updateShape(selectedShape.id, fields)}
                            onEditShape={() => selectedShape && editShape(selectedShape.id)}
                            editingPoints={reshaping !== null}
                            canDeletePoint={picked.canGo}
                            onDeletePoint={deletePoint}
                            pickedPoint={picked.index}
                            onCurveShape={curveShape}
                            penPoints={penPath.points.length / 2}
                            onPenBack={undoPenPoint}
                            onPenFinish={(closed) => finishPen(closed, true)}
                            onEditShapeLook={() => selectedShape && setShapeLookId((was) => (was === selectedShape.id ? null : selectedShape.id))}
                            editingShapeLook={selectedShape !== null && shapeLookId === selectedShape.id}
                            onChangeVideo={() => setVideoDialog({ place: null })}
                            highlighterColor={highlighterColor}
                            onHighlighterColor={pickHighlighterColor}
                            highlighterSize={highlighterSize}
                            onHighlighterSize={pickHighlighterSize}
                            eraserSize={eraserSize}
                            onEraserSize={pickEraserSize}
                            onEditChecklist={editChecklist}
                            modelAssetId={modelAssetId}
                            onBrowseModels={() => setBrowsing({ place: null })}
                            onEditModel={() => selectedModel && setEditingModel((v) => !v)}
                            editingModel={editingModel}
                            widgetFeed={widgetFeed}
                            onWidgetFeed={pickWidgetFeed}
                            onDelete={removeSelected}
                            arrange={arrangeable}
                            onArrange={arrangeSelected}
                            onEditDiagram={editDiagram}
                            onDownloadDiagram={downloadDiagram}
                            onDownloadFrame={() => void downloadFrame()}
                            downloadingFrame={downloadingFrame}
                            onFrameLayout={(layout) => selectedShape && changes.setLayout(selectedShape.id, layout, contents.get(selectedShape.id) ?? NO_IDS)}
                            disabled={!connected}
                          />
                        )}
                      </div>
                    </div>
                  )}
                  {/* On phones, above the assistant's button. */}
                  {!wide && !showLayers && !showAssistant && rt.canvas && !playback && (
                    <div className="absolute right-4 bottom-28 z-10">
                      <LayersButton round open={false} onClick={toggleLayers} />
                    </div>
                  )}
                  {showLayers && !playback && rt.canvas && !editingLook && (
                    // Beside the tools, clear of the map and zoom controls; a sheet at the bottom on phones. An item's editor takes its place.
                    <div className="pointer-events-none absolute top-3 bottom-44 left-[4.5rem] z-20 flex flex-col items-start @max-[57rem]:top-20 max-sm:inset-x-2 max-sm:top-auto! max-sm:bottom-2 short:top-3! short:right-3 short:bottom-3 short:left-auto">
                      <LayersPanel
                        items={treeItems}
                        frames={frameOf}
                        contents={contents}
                        orders={orders}
                        hidden={hidden}
                        locked={lockedIds}
                        selected={selectedIds()}
                        readOnly={notesReadOnly}
                        onSelect={pickLayer}
                        onHide={(ids, hide) => changes.setFlags(ids.filter((id) => hidden.has(id) !== hide).map((id) => ({ id, hidden: hide })))}
                        onLock={(ids, lock) => changes.setFlags(ids.filter((id) => lockedIds.has(id) !== lock).map((id) => ({ id, locked: lock })))}
                        onPlace={placeLayer}
                        onClose={() => setShowLayers(false)}
                      />
                    </div>
                  )}
                  {editingLook === "model" && selectedModel && (
                    // At the top left of the canvas, beside the tools and below the tool options when those are at the top, clear of the comments; at the bottom on phones.
                    <div className="pointer-events-none absolute top-3 bottom-3 left-[4.5rem] z-20 flex flex-col items-start @max-[57rem]:top-20 max-sm:inset-x-2 max-sm:top-auto! max-sm:bottom-2 max-sm:items-center">
                      <ModelEditor
                        key={selectedModel.id}
                        model={selectedModel}
                        onPreview={setModelPreview}
                        onChange={updateModel}
                        onChangeModel={() => setBrowsing({ place: null })}
                        onExtract={extractParts}
                        onClose={() => setEditingModel(false)}
                      />
                    </div>
                  )}
                  {editingLook === "shape" && selectedShape && (
                    // Where the model editor goes.
                    <div className="pointer-events-none absolute top-3 bottom-3 left-[4.5rem] z-20 flex flex-col items-start @max-[57rem]:top-20 max-sm:inset-x-2 max-sm:top-auto! max-sm:bottom-2 max-sm:items-center">
                      <ShapeEditor
                        key={selectedShape.id}
                        shape={selectedShape}
                        onPreview={setShapePreview}
                        onChange={updateShape}
                        onClose={() => setShapeLookId(null)}
                      />
                    </div>
                  )}
                  <ConfirmDialog
                    open={deletable(deletingFrame).length > 0}
                    title={`Delete “${rt.shapes.find((s) => s.id === deletingFrame)?.text || "Frame"}”?`}
                    confirmLabel={`Delete all ${deletable(deletingFrame).length + 1}`}
                    other={{
                      label: "Frame only",
                      onClick: () => {
                        deleteShape(deletingFrame!);
                        setDeletingFrame(null);
                        deselectAll();
                      },
                    }}
                    onCancel={() => setDeletingFrame(null)}
                    onConfirm={() => {
                      deleteItems([deletingFrame!, ...deletable(deletingFrame)]);
                      setDeletingFrame(null);
                      deselectAll();
                    }}
                  >
                    <p>
                      It has {countItems(contents.get(deletingFrame ?? "") ?? NO_IDS)} in it
                      {frameNote(
                        deletable(deletingFrame).filter((id) => hidden.has(id)).length,
                        (contents.get(deletingFrame ?? "")?.length ?? 0) - deletable(deletingFrame).length,
                      )}
                      . You can delete them too, or only the frame and leave them on the canvas. <b>Undo</b> brings back what you delete.
                    </p>
                  </ConfirmDialog>
                  {playback && (
                    // While playing, the playback controls take the toolbar's place at the bottom centre.
                    <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4 max-sm:bottom-16">
                      <div className="pointer-events-auto">
                        <PlaybackBar
                          step={current}
                          position={Math.min(steps.length, (at?.index ?? 0) + (at?.exact ? 1 : 0))}
                          total={steps.length}
                          playing={playback.playing}
                          ended={ended}
                          run={playback.run}
                          onToggle={playbackToggle}
                          onPrev={playbackPrev}
                          onNext={playbackNext}
                          onClose={() => setPlayback(null)}
                          onElapsed={playbackNext}
                        />
                      </div>
                    </div>
                  )}
                  {pinnedView && (
                    <section
                      id="comments-panel"
                      aria-label="Comments"
                      className="absolute top-3 right-3 z-10 flex max-h-[calc(100%-1.5rem)] w-[400px] max-w-[calc(100%-1.5rem)] flex-col rounded-xl border border-line bg-bg shadow-lg"
                    >
                      {/* The heading gives way (truncates) before the buttons can be pushed out of the panel. */}
                      <div className="flex items-center gap-1.5 py-2 pr-2 pl-3.5 [&>*]:shrink-0">
                        <h2 className="min-w-0 !shrink truncate text-sm font-semibold">Comments</h2>
                        <span className="ml-auto" />
                        <FilterTabs threads={rt.threads} filter={filter} onFilter={setFilter} />
                        <PlayButton onPlay={steps.length > 0 ? playbackToggle : null} />
                        <Tooltip side="bottom" label={listOpen ? "Roll up the list" : "Show the list"} keys={listOpen ? ["Esc"] : undefined}>
                          <button
                            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-card hover:text-fg"
                            onClick={() => {
                              if (!listOpen) setShowAssistant(false); // the list needs the room
                              setListOpen(!listOpen);
                            }}
                            aria-expanded={listOpen}
                            aria-controls="comments-list"
                            aria-label={listOpen ? "Roll up the list" : "Show the list"}
                          >
                            <svg className={`size-4 transition-transform ${listOpen ? "rotate-180" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                        </Tooltip>
                      </div>
                      {rt.error && <div className="px-3 pb-3">{errorBanner}</div>}
                      {listOpen && (
                        <div id="comments-list" className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain border-t border-line p-3">
                          <CommentsPanel {...panelProps} headerless />
                        </div>
                      )}
                    </section>
                  )}
                </main>

                {!pinnedView && showComments && (
                  <aside
                    id="comments-panel"
                    aria-label="Comments"
                    // Over the canvas on narrow screens: above its controls, which would otherwise cover the panel's top.
                    className="flex w-[380px] shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain border-l border-line bg-bg p-4 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:w-full max-md:max-w-[380px] max-md:shadow-xl"
                  >
                    {errorBanner}
                    <CommentsPanel {...panelProps} />
                  </aside>
                )}
              </div>
              <ConnectionBanner
                status={rt.status}
                disconnectedAt={rt.disconnectedAt}
                resynced={rt.resynced}
                needsReload={rt.needsReload}
                reconnect={rt.reconnect}
              />
              <ShortcutsDialog open={showShortcuts} onClose={() => setShowShortcuts(false)} />
              <ModelBrowser
                open={browsing !== null}
                title={selectedModel && !browsing?.place ? "Change the model" : "Add a 3D model"}
                current={selectedModel && !browsing?.place ? selectedModel.assetId : modelAssetId}
                onPick={pickModel}
                onUpload={uploadModels}
                several={!selectedModel || !!browsing?.place}
                onClose={() => setBrowsing(null)}
              />
              <ApiKeysDialog open={keysFor !== null} provider={keysFor ?? undefined} onClose={() => setKeysFor(null)} />
              <VideoLinkDialog
                open={videoDialog !== null && (videoDialog.place !== null || selectedVideo !== null)}
                title={videoDialog?.place ? "Add a video" : "Change the video's link"}
                initial={videoDialog?.place ? "" : (selectedVideo?.url ?? "")}
                onSubmit={submitVideoLink}
                onClose={() => setVideoDialog(null)}
              />
              {openDiagram && editingDiagram && (
                <DiagramEditor
                  key={editingDiagram.session}
                  diagram={openDiagram}
                  session={editingDiagram.session}
                  readOnly={notesReadOnly}
                  onSave={saveDiagram}
                  onDelete={removeDiagram}
                  onClose={() => setEditingDiagram(null)}
                />
              )}
              <HistoryPanel
                open={showHistory}
                resyncedAt={rt.resynced?.at ?? null}
                onClose={() => setShowHistory(false)}
                getHistory={rt.getHistory}
                added={rt.historyAdded}
                threadIds={threadIds}
                onShowThread={(id) => {
                  setShowHistory(false);
                  const thread = rt.threads.find((t) => t.id === id);
                  if (thread && filter !== "all" && thread.resolved !== (filter === "resolved")) setFilter("all"); // so it's in the list
                  selectFromList(id);
                }}
              />
              <PersonPanel
                name={person}
                me={author}
                onClose={() => setPerson(null)}
                getPerson={rt.getPerson}
                resyncedAt={rt.resynced?.at ?? null}
                onUndoAgent={rt.undoAgent}
                here={{
                  canvasId,
                  added: rt.historyAdded,
                  threadIds,
                  onShowThread: (id) => {
                    setPerson(null);
                    setShowHistory(false);
                    const thread = rt.threads.find((t) => t.id === id);
                    if (thread && filter !== "all" && thread.resolved !== (filter === "resolved")) setFilter("all");
                    selectFromList(id);
                  },
                }}
              />
            </div>
          </MentionsContext>
        </PersonContext>
      </AccountsContext>
    </AvatarContext>
  );
}

const countItems = (ids: readonly string[]) => (ids.length === 1 ? "1 item" : `${ids.length} items`);
/** What else to know about a frame's items before deleting them. */
const frameNote = (hidden: number, locked: number) => {
  const notes = [hidden > 0 && `${hidden} hidden`, locked > 0 && `${locked} locked, which ${locked === 1 ? "stays" : "stay"}`].filter(Boolean);
  return notes.length ? ` (${notes.join("; ")})` : "";
};

/** Shown for a selected item that's locked, where its options would be. */
function LockedBar({ disabled, onUnlock, children }: { disabled: boolean; onUnlock: () => void; children?: React.ReactNode }) {
  return (
    <div role="toolbar" aria-label="Locked item" className="flex items-center gap-3 rounded-full border border-line bg-card py-1 pr-1 pl-4 text-sm shadow-lg">
      <span className="text-muted">Locked</span>
      {children}
      <button
        className="h-8 cursor-pointer rounded-full bg-accent px-3.5 font-medium text-white hover:brightness-110 disabled:opacity-50"
        onClick={onUnlock}
        disabled={disabled}
      >
        Unlock
      </button>
    </div>
  );
}

/** Replaces the address with `to` (for `/`, which the server also redirects). */
/**
 * On a canvas page the canvas does all zooming, so the browser mustn't zoom the page: iOS Safari
 * zooms in to any text box under 16 px when it's focused (a sticky note, the diagram editor), which
 * leaves the page zoomed and the canvas's controls off screen. Other pages can still be zoomed.
 * Returns the effect's cleanup, which puts the page's own setting back.
 */
function fixPageZoom() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) return;
  const before = meta.content;
  meta.content = `${before}, maximum-scale=1`;
  return () => {
    meta.content = before;
  };
}

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, true), [to]);
  return null;
}
