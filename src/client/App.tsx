import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ThemeButton } from "./theme.js";
import {
  type Anchor,
  CHECKLIST_DEFAULT_WIDTH,
  DIAGRAM_DEFAULT_SIZE,
  FEEDS,
  HIGHLIGHTER_COLORS,
  type HighlighterColor,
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
} from "../shared/protocol.js";
import { CommentsPanel, type Filter, FilterTabs, PlayButton, ThreadPopover } from "./CommentsPanel.js";
import { PlaybackBar } from "./PlaybackBar.js";
import { HistoryPanel } from "./HistoryPanel.js";
import { PersonButton, PersonContext, PersonPanel } from "./PersonPanel.js";
import { ShortcutsDialog } from "./ShortcutsDialog.js";
import { CanvasIndex, CanvasName, PageMenuItems, ChangeName, HelpLink, NotFound, StatusLabel, openCopy } from "./CanvasIndex.js";
import { UsernameGate } from "./UsernameGate.js";
import { AccountsContext, Avatar, AvatarContext, fallbackColor } from "./avatar.js";
import { COLOR_KEY, NAME_KEY, useAuth } from "./auth.js";
import { CommentPins, type Draft } from "./canvas/CommentPins.js";
import { ClaimOutlines } from "./canvas/ClaimOutlines.js";
import { RemoteCursors } from "./canvas/RemoteCursors.js";
import { type CanvasHandle, InfiniteCanvas, type SelectHandler } from "./canvas/InfiniteCanvas.js";
import { elementsOf, SelectionGroup } from "./canvas/Selection.js";
import { alignBoxes, distributeBoxes, encloses, groupZ, touches } from "../shared/arrange.js";
import { boundsOf } from "./canvas/camera.js";
import { Cuts } from "./canvas/Cuts.js";
import { cutsOf } from "./canvas/cuts.js";
import { snapPoint } from "./canvas/world.js";
import { type CanvasItem, TEMPLATE_ITEMS, itemAt } from "./canvas/items.js";
import { itemsKey as fingerprint, Pace } from "./canvas/thumbnail.js";
import { btnLink, btnSecondary } from "./ui.js";
import { Tooltip } from "./Tooltip.js";
import { CloseButton } from "./CloseButton.js";
import { undoesTyping } from "./keys.js";
import { PHONE, READING, WIDE, useMediaQuery, usePhone } from "./media.js";
import { WidgetPage } from "./WidgetPage.js";
import { WidgetsIndex } from "./WidgetsIndex.js";
import { type PlaybackState, type PlaybackStep, playbackSteps, positionOf } from "./playback.js";
import { DASHBOARD, Link, navigate, setBeforeLeave, useRoute, widgetPath } from "./route.js";
import { ConnectionBanner } from "./ConnectionBanner.js";
import { useRealtime } from "./useRealtime.js";
import { NewDot } from "./NewDot.js";
import { namesOn } from "../shared/newForYou.js";
import { titleWith, useNews } from "./useNews.js";
import { useClipboard } from "./useClipboard.js";
import { useEraser } from "./useEraser.js";
import { useHighlighter } from "./useHighlighter.js";
import { usePen } from "./usePen.js";
import { useSelection } from "./useSelection.js";
import { useUndo } from "./useUndo.js";
import { keepText } from "./keptText.js";
import { UndoButtons, UndoNoticeBar } from "./UndoButtons.js";
import {
  AssistantButton,
  CanvasToolbar,
  ContextToolbar,
  DownloadFrameMenu,
  type FrameDownload,
  GroupToolbar,
  type Placeable,
  overCanvas,
} from "./CanvasToolbar.js";
import { NotesLayer, type Tool, noteItems as asItems } from "./canvas/Notes.js";
import { DiagramsLayer, diagramItems as diagramsAsItems } from "./canvas/Diagrams.js";
import { ChecklistsLayer, checklistItems as checklistsAsItems } from "./canvas/Checklists.js";
import { VideosLayer, videoItems as videosAsItems } from "./canvas/Videos.js";
import { imageUrl, ImagesLayer, imageItems as imagesAsItems } from "./canvas/Images.js";
import { type ScaleFrame, type ShapePreview, ShapesLayer, isFrameItem, shapeBox, shapeItems as shapesAsItems } from "./canvas/Shapes.js";
import { allIn, foundIn, type ShapeFields } from "./undo.js";
import { initialSize } from "../shared/pictures.js";
import { useFileWork } from "./CanvasFiles.js";
import { newPage, PAGE_WIDTHS, type PageFrom } from "./webPage.js";
import { WebPageDialog } from "./WebPageDialog.js";
import { imageName, isImageFile, prepareImage, uploadImage } from "./imageUpload.js";
import { isSvgFile, readDrawing } from "./svgReader.js";
import { scaledFrame, scaleLimits } from "../shared/scaleFrame.js";
import { AssistantPanel } from "./AssistantPanel.js";
import { dataUrl, frameFileName, saveFile } from "./canvas/frameImage.js";
import { LayersButton, LayersPanel } from "./LayersPanel.js";
import { withPageNames } from "../shared/pageColours.js";
import { coloursInFrame, FrameColours } from "./FrameColours.js";
import { coloursAt, settingFrame, unnamed, usesOf } from "../shared/colours.js";
import type { NamedColour } from "../shared/protocol.js";
import type { TreeItem } from "./layerTree.js";
import { ApiKeysDialog } from "./ApiKeys.js";
import { useApiKeys } from "./useApiKeys.js";
import { MentionsProvider, useMyAgents, whoIAsk } from "./mentionsContext.js";
import { isAssistantName } from "../shared/mentions.js";
import { useConfig } from "./config.js";
import { type AiProvider, type KeyedAi } from "../shared/ai.js";
import { VideoLinkDialog } from "./VideoLinkDialog.js";
import { CopyDrag } from "./canvas/CopyDrag.js";
import { StrokePreview, StrokesLayer, strokeItems as strokesAsItems } from "./canvas/Strokes.js";
import { PENDING_ASSET, materialsFor } from "../shared/modelLibrary.js";
import type { ChecklistFields } from "./undo.js";
import { WidgetsLayer, viewFor, widgetItems as widgetsAsItems } from "./canvas/Widgets.js";
import { type ModelPreview, ModelsLayer, modelItems as modelsAsItems } from "./canvas/Models.js";
import { modelFileName, uploadModel } from "./modelUpload.js";
import { ModelBrowser } from "./ModelBrowser.js";
import { ModelEditor } from "./ModelEditor.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { ShapeEditor } from "./ShapeEditor.js";
import { STARTER_DIAGRAM } from "./canvas/mermaid.js";
import { DiagramEditor, downloadDiagram } from "./DiagramEditor.js";
import { canStretch, flowOrders, type LaidItem, shiftToIndex } from "../shared/autoLayout.js";
import { curved, pickedIn, type PointEdit, withoutPoint } from "./canvas/pen.js";
import { PenPreview, PointEditor } from "./canvas/Pen.js";
import { carried, frameContents, framesOf } from "../shared/frames.js";
import { withLinks } from "../shared/components.js";
import { followedText, useComponents, useLinks } from "./useComponents.js";
import { FRAME_DEFAULT_SIZE } from "../shared/shapeLook.js";
import { frameHtml, leftOut, picturesIn } from "../shared/frameHtml.js";
import { type Arrange, arrangeOptions, arrangedZ, layerRanks, placedZ } from "../shared/layers.js";
import { besideOf, type Copied, itemsFor } from "./canvas/clipboard.js";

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
/** On a phone, which has no tools: starts a comment, at the next tap on the canvas. */
const NewCommentButton = ({ placing, disabled, onClick }: { placing: boolean; disabled: boolean; onClick: () => void }) => (
  <button
    className="grid size-10.5 cursor-pointer place-items-center rounded-full border border-line bg-card shadow-lg disabled:opacity-50 aria-pressed:text-accent"
    onClick={onClick}
    disabled={disabled}
    aria-pressed={placing}
    aria-label="New comment"
  >
    <svg
      className="size-5"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM12 8v6M9 11h6" />
    </svg>
  </button>
);
/** Everyone a mention here can mean. The same list until that changes. */
function useNames(threads: readonly Thread[], online: readonly string[], me: string): readonly string[] {
  const key = useMemo(() => JSON.stringify(namesOn(threads, online, me)), [threads, online, me]);
  return useMemo(() => JSON.parse(key) as string[], [key]);
}
const NO_COLOURS: readonly NamedColour[] = [];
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
  const namedColours = live.canvas?.colours ?? NO_COLOURS;
  const colourUses = useMemo(() => usesOf(live.shapes, namedColours), [live.shapes, namedColours]);
  useEffect(fixPageZoom, []);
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
  /** The items' boxes, to tell what's in the frames. */
  const framed = useMemo((): LaidItem[] => {
    const shapes = new Map(live.shapes.map((s) => [s.id, s]));
    const boxes = everyItem.map((i): LaidItem => {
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
        clips: shape?.clips,
        loose: i.kind === "stroke",
      };
    });
    return withLinks(boxes, live.shapes);
  }, [everyItem, live.shapes]);
  const shownItems = useShown(everyItem, hidden);
  /** Those shown, each with the part of the canvas it shows in, when a frame cuts it off. */
  const noteItems = useMemo(() => {
    const cuts = cutsOf(framed, new Map(live.shapes.map((s) => [s.id, s])), hidden);
    return cuts.size === 0 ? shownItems : shownItems.map((i) => (cuts.has(i.id) ? { ...i, within: cuts.get(i.id)! } : i));
  }, [framed, live.shapes, hidden, shownItems]);
  const allItems = useMemo(() => (noteItems.length ? [...items, ...noteItems] : items), [items, noteItems]);
  /** Locked by someone else: read and play back, but no changes or comments (the server refuses them too). */
  const isLocked = !!rt.canvas?.locked && rt.canvas.createdBy !== author;
  /** On a phone: the items can't be changed, but comments and the assistant work as anywhere. */
  const reading = useMediaQuery(READING);
  const readOnly = isLocked || reading;

  // My own colour applies straight away, before the server echoes it back.
  const avatars = useMemo(() => ({ ...rt.avatars, [author]: color }), [rt.avatars, author, color]);
  const connected = rt.status === "open";
  const [showComments, setShowComments] = useState(() => window.matchMedia(WIDE).matches && !window.matchMedia(PHONE).matches);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === "pinned" ? "pinned" : "panel"));
  // Narrower screens always use the panel, over the canvas: a card beside a pin would cover most of a phone.
  const wide = useMediaQuery(WIDE);
  const phone = usePhone();
  /** Room for the assistant's and the layers' buttons at the left; else they're round ones at the right. */
  const roomy = wide && !phone;
  /** Pinned view: the panel is rolled up to its filters; this unrolls the list under them. */
  const [listOpen, setListOpen] = useState(false);
  const chooseView = (next: View) => {
    localStorage.setItem(VIEW_KEY, next);
    setView(next);
  };
  const [filter, setFilter] = useState<Filter>("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftCancelled = useRef(false);
  const cancelDraft = () => {
    draftCancelled.current = true;
    setDraft(null);
  };
  // The canvas may have moved to show the box: back to where it was when that's cancelled.
  const drafting = draft !== null;
  useEffect(() => {
    if (!drafting) canvas.current?.endReveal(draftCancelled.current);
    draftCancelled.current = false;
  }, [drafting]);
  const canvas = useRef<CanvasHandle>(null);
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  /** Whose panel is open (PersonPanel); a name anywhere on the page opens it. */
  const [person, setPerson] = useState<string | null>(null);
  /** The thread being moved with Move: the next click on the canvas places its pin. */
  const [moving, setMoving] = useState<string | null>(null);

  // ---------- Selection ----------
  const notesReadOnly = readOnly || !connected;
  const {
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
    kinds,
    boxes,
    group,
    grouped,
    groupBoxes,
    groupBounds,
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
    selectIds,
    deselectAll,
    setWriting,
    modelEditor,
    setModelEditor,
    ...selecting
  } = useSelection({ items: rt, onCanvas: noteItems, locked: lockedIds, readOnly: notesReadOnly });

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
  const snap = rt.canvas?.snap ?? false;
  const pen = usePen({ snap, createShape: changes.createShape, chooseTool, onAdded: selectShape });
  const { leave } = pen;
  useEffect(() => {
    leavePen.current = leave;
  }, [leave]);
  /** Undo takes back the last point while drawing with the Pen tool. */
  const undo = () => (tool === "pen" && pen.points > 0 ? pen.back() : changes.undo());
  const [noteColor, setNoteColor] = useState<NoteColor>("yellow");
  /** The note being written in, and its editing session: one session is one undo step. */
  const [editing, setEditing] = useState<{ noteId: string; session: string } | null>(null);
  const sessions = useRef(0);
  /** The diagram open in the editor (with its editing session: one undo step). */
  const [editingDiagram, setEditingDiagram] = useState<{ diagramId: string; session: string } | null>(null);
  const openDiagram = editingDiagram ? (rt.diagrams.find((d) => d.id === editingDiagram.diagramId) ?? null) : null;
  /** The feed new widgets show. */
  const [widgetFeed, setWidgetFeed] = useState<string>(FEEDS[0]!.id);
  /** The library model new 3D models are; whether the library is open; a change being tried out. */
  const [modelAssetId, setModelAssetId] = useState("cube");
  const [browsing, setBrowsing] = useState<{ place: { x: number; y: number } | null } | null>(null);
  const [modelPreview, setModelPreview] = useState<ModelPreview | null>(null);
  /** The checklist being edited in place (with its editing session: one undo step). */
  const [editingChecklist, setEditingChecklist] = useState<{ checklistId: string; session: string } | null>(null);
  /** The video link dialog: for a new one at `place`, or (place null) to change the selected one's link. */
  const [videoDialog, setVideoDialog] = useState<{ place: { x: number; y: number } | null } | null>(null);
  /** Pictures and 3D models being uploaded, how many; and where the next ones chosen in the file picker go. */
  const [uploading, setUploading] = useState(0);
  const [uploadingModels, setUploadingModels] = useState(0);
  const imagePicker = useRef<HTMLInputElement>(null);
  const imagePlace = useRef<{ x: number; y: number } | null>(null);
  /** The shape whose look is open in the editor: shown while it's the selected one. And its change not yet sent. */
  const [shapeLookId, setShapeLookId] = useState<string | null>(null);
  /** The frame whose own colours are open, instead of its look. */
  const [frameColoursId, setFrameColoursId] = useState<string | null>(null);
  const [shapePreview, setShapePreview] = useState<ShapePreview | null>(null);
  /** The AI assistant's panel, each person's own to open; and the API keys dialog opened from it (on its provider). */
  const [showAssistant, setShowAssistant] = useState(false);
  /** The layers panel, each person's own to open. */
  const [showLayers, setShowLayers] = useState(false);
  const toggleLayers = useCallback(() => setShowLayers((v) => !v), []);
  const [keysFor, setKeysFor] = useState<KeyedAi | null>(null);

  const selected = rt.threads.find((t) => t.id === selectedId) ?? null;
  // In Pinned view, the open thread is a card beside its pin; threads without a pin stay in the panel.
  const pinnedView = view === "pinned" && wide;
  const popover = pinnedView ? selected : null;
  const names = useNames(rt.threads, rt.online, author);
  const { news, markAllRead } = useNews({
    me: author,
    signedIn,
    onServer: rt.reads,
    threads: rt.threads,
    owner: rt.canvas?.createdBy ?? null,
    names,
    open: popover ?? (showComments ? selected : null),
    notify: rt.notify,
  });
  const newHere = [...news.values()].reduce((n, count) => n + count, 0);
  useEffect(() => {
    document.title = titleWith(newHere, canvasName ? `${canvasName} · Canvas Comments` : "Canvas Comments");
  }, [newHere, canvasName]);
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
      else if (draft) cancelDraft();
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
          selectNote(note.id);
          setEditing({ noteId: note.id, session });
        },
        () => {},
      );
    },
    [createNote, noteColor, chooseTool, snap, place, selectNote],
  );

  const editNote = useCallback(
    (id: string) => {
      if (notesReadOnly) return;
      selectNote(id);
      setEditing({ noteId: id, session: `n${++sessions.current}` });
    },
    [notesReadOnly, selectNote],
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
    selectNote(null);
    setEditing(null);
  };

  // ---------- Diagrams ----------
  const { createDiagram, updateDiagram, deleteDiagram } = changes;

  // The list's thumbnail: when this canvas's items differ from the ones its thumbnail shows (or it
  // has none), capture them once they've stayed the same for a while, and send the picture. Leaving
  // the canvas in the app, or hiding its tab, doesn't wait: the items are captured at once.
  const itemsKey = fingerprint(allItems);
  const thumbnailKey = rt.canvas?.thumbnail?.key ?? null;
  const thumbnailDue = !!itemsKey && itemsKey !== thumbnailKey && rt.status === "open" && !isLocked;
  const anySelected = selecting.anySelected || !!editing || !!editingChecklist;
  /** Makes the picture and sends it. Answers whether there was one. */
  const captureAndSend = async (key: string, pace: Pace): Promise<boolean> => {
    // Nothing selected or focused in the picture: no selection rings, resize handles or a widget's
    // edit controls. The selection comes back afterwards, unless another was made meanwhile.
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused.closest("[data-note], [data-diagram], [data-widget], [data-model], [data-checklist], [data-video], [data-image], [data-shape]")
    )
      focused.blur();
    const putBack = selecting.setAside();
    const image = await canvas.current?.captureItems(pace).catch(() => null);
    putBack();
    if (image) rt.notify({ type: "canvas.thumbnail", canvasId, key, image });
    return !!image;
  };
  /** The fingerprint being captured or sent, so a timer and leaving don't both send it, with its capture. */
  const sending = useRef<{ key: string; pace: Pace; done: Promise<void> } | null>(null);
  const isStill = useEffectEvent((key: string) => canvas.current !== null && key === itemsKey && !anySelected);
  /** `leaving`: at once. Otherwise bit by bit, while the person goes on, and not at all if they change or select something meanwhile. */
  const sendThumbnail = useEffectEvent((key: string, leaving: boolean): Promise<void> | undefined => {
    if (key !== itemsKey || !thumbnailDue) return;
    const pace = sending.current?.key === key ? sending.current.pace : new Pace(() => isStill(key));
    if (leaving) pace.hurry();
    if (sending.current?.key === key) return sending.current.done;
    const now = { key, pace, done: captureAndSend(key, pace).then((sent) => void (!sent && sending.current === now && (sending.current = null))) };
    sending.current = now;
    return now.done;
  });
  // Captured on a timer only when nothing is selected or being written in; leaving the canvas or
  // hiding its tab captures at once, deselecting first.
  useEffect(() => {
    if (!thumbnailDue || !itemsKey) return;
    const timer = anySelected ? undefined : setTimeout(() => void sendThumbnail(itemsKey, false), THUMBNAIL_DELAY_MS);
    const onHide = () => document.visibilityState === "hidden" && void sendThumbnail(itemsKey, true);
    document.addEventListener("visibilitychange", onHide);
    const removeBeforeLeave = setBeforeLeave(() => sendThumbnail(itemsKey, true) ?? null);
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
      selectDiagram(null);
      setEditingDiagram(null);
    },
    [deleteDiagram, selectDiagram],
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
    selectWidget(null);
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
      setModelEditor(true);
    },
    [selectModel, setModelEditor],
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
    selectModel(null);
    setModelEditor(false);
  };
  /** Takes a model apart (into its parts, or a part into its pieces), as it looks in the editor: each where it was drawn, side by side; selects the first, and brings them all into view. */
  const extractParts = async (model: CanvasModel) => {
    const [{ partPlaces }, { layoutParts }] = await Promise.all([import("./canvas/modelScene.js"), import("./canvas/extractLayout.js")]);
    const others = rt.models.filter((m) => m.id !== model.id);
    const sent = extractModel(model.id, layoutParts(model, await partPlaces(model), others));
    if (!sent) throw new Error("Not connected"); // shown as an error
    const change = await sent;
    setModelEditor(false);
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
    selectChecklist(null);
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
    selectVideo(null);
  };

  // ---------- Pictures ----------
  const { createImage, updateImage, deleteImage, createItems, tell } = changes;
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
            // A drawing is shapes, if they can show it as it is, and else a picture.
            const drawing = isSvgFile(file) ? await readDrawing(await file.text(), imageName(file)) : null;
            if (drawing && "at" in drawing) return drawing;
            if (drawing) tell(`“${imageName(file)}” is added as a picture: it has ${drawing.has}, which shapes can't show.`);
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
      let last: Promise<() => void> | null = null;
      for (const a of ready) {
        const spot = place(x, at.y - a.h / 2);
        if ("at" in a)
          last =
            createItems(a.at(spot.x, spot.y))?.then(
              ([first]) =>
                () =>
                  first && selectShape(first.item.id),
            ) ?? last;
        else last = createImage({ ...spot, w: a.w, h: a.h, file: a.file, name: a.name })?.then((image) => () => selectImage(image.id)) ?? last;
        x += a.w + gap;
      }
      last?.then(
        (select) => select(),
        () => {},
      );
    },
    [chooseTool, createImage, createItems, place, selectImage, selectShape, showError, tell],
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
    selectImage(null);
  };

  // ---------- Shapes and text ----------
  const { createShape, updateShape, deleteShape, updateItems, deleteItems, scaleFrame: sendScaled } = changes;
  /** What each frame holds, which moves with it. */
  const contents = useMemo(() => frameContents(framed), [framed]);
  const links = useLinks(live.shapes);
  /** The named colours that some frame has a value of its own for; and with the values they have for an item, by its id. */
  const coloursInFrames = useMemo(() => new Set(live.shapes.flatMap((s) => Object.keys(s.ownColours ?? {}))), [live.shapes]);
  const holders = useMemo(() => (coloursInFrames.size > 0 ? framesOf(framed) : new Map<string, string>()), [coloursInFrames, framed]);
  const valuesAt = useMemo(() => coloursAt(namedColours, live.shapes, holders), [namedColours, live.shapes, holders]);
  /** A frame being deleted that has something in it, or linked copies: asks what to do with that. */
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
          selectShape(shape.id);
          if (kind === "text") setWriting(shape.id);
        },
        () => {},
      );
    },
    [createShape, chooseTool, place, selectShape, setWriting],
  );
  const changeShape = useCallback((id: string, fields: ShapeFields, merge?: string) => updateShape(id, fields, merge), [updateShape]);
  const stored = useMemo(() => new Map(everyStacked.map((i) => [i.id, i])), [everyStacked]);
  /** What's deleted with a frame: not what's locked. */
  const deletable = (frameId: string | null) => (frameId ? (contents.get(frameId) ?? []).filter((id) => !lockedIds.has(id)) : []);
  /** Moves each of these items by its own shift, and what the frames among them hold: one change, one undo step. */
  const shiftItems = useCallback(
    (shifts: ReadonlyMap<string, { dx: number; dy: number }>) => {
      const changes = [...carried(framed, links.whole(shifts))].flatMap(([id, { dx, dy }]) => {
        const item = stored.get(id);
        return item ? [{ id, x: Math.round((item.x + dx) * 10) / 10, y: Math.round((item.y + dy) * 10) / 10 }] : [];
      });
      return changes.length ? updateItems(changes) : null;
    },
    [framed, links, stored, updateItems],
  );
  /** A frame that's dragged takes what's in it along. */
  const moveFrame = useCallback(
    (id: string, x: number, y: number) => {
      const frame = stored.get(id);
      return frame ? shiftItems(new Map([[id, { dx: x - frame.x, dy: y - frame.y }]])) : null;
    },
    [stored, shiftItems],
  );
  const { now } = live;
  /** A frame that resizes what's in it, by a corner. */
  const scaleFrame = useCallback<ScaleFrame>(
    (id) => {
      const all = allIn(now());
      const found = all.get(id);
      if (found?.kind !== "shape") return null;
      const frame = found.item;
      const inside = (contents.get(id) ?? NO_IDS).flatMap((i) => all.get(i) ?? []);
      return {
        limits: scaleLimits(frame, inside, links.parts),
        at(by, x, y) {
          const items = scaledFrame(frame, inside, links.parts, by, x, y);
          const moves = items.flatMap((i) =>
            i.w === undefined ? [[i.id, { dx: i.x - all.get(i.id)!.item.x, dy: i.y - all.get(i.id)!.item.y }] as const] : [],
          );
          return { items, moves: new Map(moves) };
        },
        send: (items) => sendScaled(id, items),
      };
    },
    [now, contents, links, sendScaled],
  );
  /** A picture or page of a frame is being made. */
  const [downloadingFrame, setDownloadingFrame] = useState(false);
  /** A frame as a web page, its pictures in it. */
  const framePage = async (id: string): Promise<string> => {
    const on = { boxes: framed, shapes: live.shapes, images: live.images, hidden, layers, colours: namedColours };
    const pictures = await Promise.all(
      picturesIn(id, on).map(async (file) => {
        const res = await fetch(imageUrl(file));
        if (!res.ok) throw new Error("A picture in it couldn't be loaded.");
        return [file, await dataUrl(await res.blob())] as const;
      }),
    );
    const addresses = new Map(pictures);
    return frameHtml(id, on, (file) => addresses.get(file)!)!;
  };
  /** Saves the selected frame, with what's in it and shown, or copies its page; whether it worked. */
  const downloadFrame = async (as: FrameDownload): Promise<boolean> => {
    if (selectedShape?.type !== "frame" || !canvas.current || downloadingFrame) return false;
    const { id, x, y, w, h, text, stroke } = selectedShape;
    if (as !== "copy") setDownloadingFrame(true);
    try {
      if (as === "copy") {
        // Promised to the clipboard at once: Safari takes it only in the press itself, before the pictures have loaded.
        const page = framePage(id).then((code) => new Blob([code], { type: "text/plain" }));
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": page })]);
      } else if (as === "html") {
        await saveFile(new Blob([await framePage(id)], { type: "text/html" }), frameFileName(text, "html"));
      } else {
        const picture = await canvas.current.captureFrame({ id, x, y, w, h, outlined: stroke !== null }, elementsOf([id, ...(contents.get(id) ?? [])]));
        await saveFile(picture, frameFileName(text, "png"));
      }
      return true;
    } catch (err) {
      const why = as === "copy" ? "Try Download as HTML instead." : err instanceof Error ? err.message : "";
      showError(`Couldn't ${as === "copy" ? "copy the HTML" : as === "html" ? "make the page" : "make the picture"}. ${why}`.trim());
      return false;
    } finally {
      if (as !== "copy") setDownloadingFrame(false);
    }
  };
  /** What a page of the selected frame would leave out. */
  const pageLeavesOut =
    selectedShape?.type === "frame" ? leftOut(noteItems.filter((i) => contents.get(selectedShape.id)?.includes(i.id)).map((i) => i.kind)) : null;
  /** The freeform shape whose points are being changed, and the point picked, by its place in the list. */
  const [pointEdit, setPointEdit] = useState<PointEdit | null>(null);
  const editShape = useCallback(
    (id: string | null) => {
      if (id && notesReadOnly) return;
      if (id) selectShape(id);
      if (id && now().shapes.get(id)?.type === "path") {
        if (links.parts.has(id)) return; // its points come from the component
        setPointEdit((was) => (was?.id === id ? null : { id, index: null }));
        return;
      }
      setWriting(id);
    },
    [notesReadOnly, now, selectShape, setWriting, links],
  );
  /** The selected freeform shape, while its points are being changed. */
  const reshaping =
    rt.shapes.find((s) => s.type === "path" && s.id === pointEdit?.id && s.id === selectedShape?.id && !notesReadOnly && !lockedIds.has(s.id)) ?? null;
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
    const copy = links.parts.get(id);
    if (copy && copy.id !== id) return void deleteShape(id); // refused, saying why; it stays selected
    const inside = deletable(id);
    if (copy && inside.every((i) => links.parts.has(i)))
      deleteItems([id, ...inside]); // a linked copy goes as a whole
    else if (inside.length || links.copies.get(id)) return setDeletingFrame(id);
    else deleteShape(id);
    selectShape(null);
    setWriting(null);
  };

  // ---------- AI assistants ----------
  const config = useConfig();
  const apiKeys = useApiKeys(signedIn && config.apiKeys);
  // Null until my keys are known.
  const answering = useMemo(
    () => (signedIn && config.apiKeys && !apiKeys ? null : whoIAsk(apiKeys ?? [], config.ollama, signedIn)),
    [apiKeys, config.apiKeys, config.ollama, signedIn],
  );
  const asking = useMemo(
    () => ({ available: config.apiKeys, ollama: config.ollama !== null, signedIn, providers: answering }),
    [config.apiKeys, config.ollama, signedIn, answering],
  );
  const sendRequest = rt.request;
  const myAgents = useMyAgents(signedIn);
  // What a comment box offers after "@": my assistants (the providers I have a key for, and Ollama) and who's here; and Stop for my mentions.
  const mentionables = useMemo(
    () => ({
      assistants: answering ?? [],
      agents: myAgents,
      people: rt.online.filter((name) => name !== author && !isAssistantName(name)),
      away: names.filter((name) => name !== author && !rt.online.includes(name)),
      me: author,
      waiting: rt.turnsWaiting,
      stop: (threadId: string) => void sendRequest({ type: "mention.stop", threadId })?.catch(() => {}),
      undoable: rt.undoable,
      undoAnswer: rt.undoAnswer,
    }),
    [answering, myAgents, names, rt.online, rt.turnsWaiting, rt.undoable, rt.undoAnswer, author, sendRequest],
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

  // ---------- Highlighter strokes ----------
  const { updateStroke, deleteStroke } = changes;
  const highlighter = useHighlighter({ createStroke: changes.createStroke, onStart: deselectAll });
  const eraser = useEraser({
    strokes: rt.strokes,
    isKept: (id) => lockedIds.has(id) || links.parts.has(id),
    eraseStrokes: changes.eraseStrokes,
    onStart: deselectAll,
  });
  const moveStroke = useCallback((id: string, x: number, y: number) => updateStroke(id, { x, y }), [updateStroke]);
  const pickHighlighterColor = (color: HighlighterColor) => {
    if (selectedStroke) {
      if (selectedStroke.color !== color) void updateStroke(selectedStroke.id, { color });
    } else highlighter.setColor(color);
  };
  const removeStroke = (id: string) => {
    deleteStroke(id);
    selectStroke(null);
  };

  // ---------- Layer order ----------
  const selectedItemId = selectedItem?.id;
  /** The one selected item is locked: it can only be unlocked, or change layer. */
  const selectedLocked = !!selectedItemId && lockedIds.has(selectedItemId);
  const arrangeable = useMemo(
    () => (selectedItemId && !notesReadOnly && !links.parts.has(selectedItemId) ? arrangeOptions(stacked, selectedItemId) : null),
    [selectedItemId, notesReadOnly, stacked, links],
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
  const selectHandler: SelectHandler | null =
    tool === "select" && !notesReadOnly && !playback && !moving
      ? {
          toggle: selecting.toggle,
          marquee: selecting.addWithin,
        }
      : null;
  const moveGroup = (dx: number, dy: number) => shiftItems(new Map(group.map((id) => [id, { dx, dy }])));
  const arrangeGroup = (to: Arrange) => {
    const z = groupZ(stacked, group, to === "front" || to === "forward" ? "front" : "back");
    if (z.size) void updateItems([...z].map(([id, value]) => ({ id, z: value })));
  };
  /** What moves with the selection without being in it: the contents of its frames. */
  const groupCarries = useMemo(() => [...new Set(group.flatMap((id) => contents.get(id) ?? []))].filter((id) => !group.includes(id)), [group, contents]);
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
  const linkedFrames = useMemo(() => new Set(live.shapes.flatMap((s) => (s.copyOf === null ? [] : [s.id]))), [live.shapes]);
  /** The panel's items: a note by its words, which its label leaves to its text. */
  const treeItems = useMemo((): TreeItem[] => {
    if (!showLayers) return [];
    return everyItem.map((i) => ({
      id: i.id,
      kind: i.kind,
      label: i.kind === "note" ? i.text : i.label,
      ...(i.kind === "shape" && { type: i.type }),
      ...(links.copies.has(i.id) ? { mark: "component" as const } : linkedFrames.has(i.id) && { mark: "copy" as const }),
      fixed: links.parts.has(i.id),
    }));
  }, [showLayers, everyItem, links, linkedFrames]);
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
  const selectedColours = valuesAt(selectedShape?.id);
  /** Those the selected frame can have values of its own for: in a linked copy, only its own frame can. */
  const frameColours =
    selectedShape?.type === "frame" && (links.parts.get(selectedShape.id)?.id ?? selectedShape.id) === selectedShape.id
      ? coloursInFrame(selectedShape, contents.get(selectedShape.id) ?? NO_IDS, live.shapes, selectedColours)
      : [];
  /** Goes to where a colour of an item is changed: the frame that has its own value for it, or the layers panel. */
  const editColour = (itemId: string, colourId: string) => {
    const frame = settingFrame(itemId, colourId, live.shapes, holders);
    setShapeLookId(null);
    setFrameColoursId(null);
    if (frame === null) return setShowLayers(true);
    // In a linked copy, one of its component's.
    const copy = links.parts.get(frame);
    const of = copy && copy.id !== frame && Object.entries(copy.parts!).find(([, p]) => p.id === frame)?.[0];
    pickLayer(of || frame, false);
    setFrameColoursId(of || frame);
  };
  /** Whose look is open in an editor, where the layers panel would be. */
  const editingLook =
    notesReadOnly || playback || selectedLocked
      ? null
      : selectedModel && selectedModel.assetId !== PENDING_ASSET && modelEditor
        ? "model"
        : selectedShape && frameColours.length > 0 && frameColoursId === selectedShape.id
          ? "frame"
          : selectedShape && shapeLookId === selectedShape.id
            ? "shape"
            : null;
  /** Linked copies outside a selection that stop following when it's deleted. */
  const leftBehind = (ids: readonly string[]) =>
    live.shapes.filter((s) => s.copyOf !== null && links.parts.has(s.id) && ids.includes(s.copyOf) && !ids.includes(s.id)).length;
  /** Components among several items being deleted have linked copies: asks first. */
  const [deletingGroup, setDeletingGroup] = useState<readonly string[] | null>(null);
  const removeAll = (ids: readonly string[]) => {
    // Linked copies go as a whole.
    deleteItems([...new Set(ids.flatMap((id) => [id, ...(links.parts.get(id)?.id === id ? deletable(id).filter((i) => links.parts.has(i)) : [])]))]);
    deselectAll();
  };
  const removeGroup = () => (leftBehind(group) > 0 ? setDeletingGroup(group) : removeAll(group));

  const onCanvasClick = useCallback(
    ({ x, y, zoom }: { x: number; y: number; zoom: number }) => {
      // Moving a thread: this click is its new place.
      if (moving) {
        setMoving(null);
        void moveThread(moving, { x, y, zoom })?.catch(() => {});
        return;
      }
      deselectAll();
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
      if (isLocked) return popover && setSelectedId(null); // nothing to add here
      if (popover && !draft) return setSelectedId(null);
      setSelectedId(null);
      setDraft({ x, y, zoom, objectId: itemAt(allItems, x, y)?.id ?? null });
      if (reading) chooseTool("select"); // one comment at a time: there are no tools to go back with
    },
    [
      draft,
      popover,
      pausePlayback,
      allItems,
      isLocked,
      readOnly,
      reading,
      chooseTool,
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
      deselectAll,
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
    selectNote(null);
    setSelectedId(null);
    setDraft({ ...at, objectId: itemAt(allItems, at.x, at.y)?.id ?? null });
  };

  // Tool keys: V select, N sticky note (again: add one in the centre), C comment, 1–6 a note colour,
  // Delete, Enter and Escape for the selected note. Before the canvas's own keys (1 fits, C comments).
  const onToolKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as Element;
    if (target.closest?.("input, textarea, select, [contenteditable], dialog, [role=dialog], [role=menu]")) return;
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
    if (toolRef.current === "pen" && pen.points > 0 && /^(Enter|Escape|Backspace|Delete)$/.test(key) && !(key === "Enter" && target.closest?.("button, a"))) {
      if (key === "Backspace" || key === "Delete") pen.back();
      else if (pen.points >= 2) pen.finish(false);
      else if (key === "Escape") pen.clear();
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
      highlighter.setSize(highlighter.size + (key === "]" ? 1 : -1));
    } else if ((key === "[" || key === "]") && toolRef.current === "eraser") {
      eraser.setSize(eraser.size + (key === "]" ? 1 : -1));
    } else if (/^[1-6]$/.test(key) && (toolRef.current === "note" || selectedNote)) {
      pickNoteColor(NOTE_COLORS[Number(key) - 1]!);
    } else if ((key === "Delete" || key === "Backspace") && grouped) {
      removeGroup();
    } else if (key === "Escape" && grouped) {
      deselectAll();
    } else if ((key === "Delete" || key === "Backspace") && selectedItem) {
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
    } else if (key === "Escape" && selectedItem) {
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
    if ((e.target as Element).closest?.("input, textarea, select, [contenteditable], dialog, [role=dialog]")) return;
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
    if ((e.target as Element).closest?.("input, textarea, select, [contenteditable], dialog, [role=dialog]")) return;
    if (!selectHandler) return;
    selectIds(stacked.map((i) => i.id)); // not the locked ones
    e.preventDefault();
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => onSelectAllKey(e);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  // ---------- Components ----------
  /** Whether nothing lies in a box. A frame it's wholly inside doesn't count. */
  const isFree = (box: { x: number; y: number; w: number; h: number }) => !framed.some((i) => touches(i, box) && !(i.frame && encloses(i, box)));
  const components = useComponents({
    links,
    shapes: live.shapes,
    contents,
    framed,
    selectedId: selectedItemId ?? null,
    selected: selectedShape,
    items: () => allIn(now()),
    changes,
    moveFrame,
    beside: (box) => besideOf(box, isFree),
    inView: ({ w, h }) => {
      const centre = canvas.current?.centre() ?? { x: 0, y: 0 };
      const at = { ...place(centre.x - w / 2, centre.y - h / 2), w, h };
      return isFree(at) ? { x: at.x, y: at.y } : besideOf(at, isFree);
    },
    onShow: (id) => {
      const found = foundIn(now(), id);
      const box = found?.kind === "shape" ? shapeBox(found.item) : boxes.get(id);
      if (!found || !box) return;
      selectOne(found.kind, id);
      canvas.current?.reveal(box);
    },
  });
  useEffect(() => {
    if (rt.followed) tell(followedText(rt.followed));
  }, [rt.followed, tell]);

  // ---------- Web pages ----------
  const [addingPage, setAddingPage] = useState(false);
  const pageWork = useFileWork();
  /** Adds a web page from its code, as a frame with what's on it: in the middle of a point, or beside what's there. */
  const addPage = (from: PageFrom, width: number, at: { x: number; y: number }) => {
    setAddingPage(false);
    chooseTool("select");
    void pageWork.run("Adding the web page…", async (onPart) => {
      const page = await newPage(from, width, onPart);
      const box = { x: Math.round(at.x - page.w / 2), y: Math.round(at.y - page.h / 2), w: page.w, h: page.h };
      const spot = isFree(box) ? box : besideOf(box, isFree);
      const { items, colours } = withPageNames(page.at(spot.x, spot.y), page.colours, now().canvas?.colours ?? NO_COLOURS, () => crypto.randomUUID());
      const added = await createItems(items, colours);
      if (!added) throw new Error("Not connected. Try again in a moment.");
      canvas.current?.reveal({ ...spot, w: page.w, h: page.h });
      selectShape(added[0]!.item.id);
      if (page.missing > 0)
        throw new Error(
          page.missing === 1
            ? "The page is added, but a picture on it couldn't be fetched: a grey box is in its place."
            : `The page is added, but ${page.missing} pictures on it couldn't be fetched: grey boxes are in their place.`,
        );
    });
  };

  // ---------- Copy and paste ----------
  /** Adds a copy as one undo step, and selects what was selected in it. */
  const pasteCopy = (copy: Copied) => {
    chooseTool("select");
    // Here, components and linked copies are pasted as linked copies.
    const linked = copy.canvasId === canvasId ? copy.links.filter((l) => links.copies.has(l.componentId) && live.shapes.some((s) => s.id === l.shapeId)) : [];
    if (linked.length > 0) return pasteLinked(copy, linked);
    createItems(copy.canvasId === canvasId ? copy.items : itemsFor(copy, namedColours))?.then(
      (added) => {
        const picked = copy.picked.flatMap((i) => (added[i] ? [added[i]] : []));
        if (copy.beside) canvas.current?.reveal({ x: copy.x, y: copy.y, ...copy.beside }); // it may be out of view
        if (picked.length === 1) return selectOne(picked[0]!.kind, picked[0]!.item.id);
        selecting.selectAdded(picked.map((a) => a.item.id));
      },
      () => {},
    );
  };
  const pasteLinked = (copy: Copied, linked: Copied["links"]) => {
    const covered = new Set(linked.flatMap((l) => l.covers));
    const rest = copy.items.filter((_, i) => !covered.has(i));
    const places = linked
      .map(({ shapeId, at }) => ({ shapeId, ...(copy.items[at] as { x: number; y: number }) }))
      .map(({ shapeId, x, y }) => ({ shapeId, x, y }));
    void Promise.all([rest.length > 0 ? createItems(rest) : [], changes.addLinkedCopies(places)]).then(
      ([others, added]) => {
        if (copy.beside) canvas.current?.reveal({ x: copy.x, y: copy.y, ...copy.beside });
        const frames = (added ?? []).flatMap(({ item }) => ("copyOf" in item && item.copyOf !== null ? [item.id] : []));
        if (frames.length === 1 && !others?.length) return selectOne("shape", frames[0]!);
        selecting.selectAdded([...frames, ...(others ?? []).map((a) => a.item.id)]);
      },
      () => {},
    );
  };
  const canAdd = !readOnly && !playback && connected;
  /** On a phone: **New comment** was chosen, and the next tap on the canvas is its place. */
  const placing = reading && tool === "comment" && !draft;
  useClipboard({
    items: rt,
    selectedIds,
    contents,
    boxes,
    colours: namedColours,
    isFree,
    centre: () => (canAdd && canvas.current?.centre()) || null,
    under: (x, y) => (canAdd && overCanvas(x, y) && canvas.current?.pointAt(x, y)) || null,
    onPaste: pasteCopy,
    onImages: (files, at, pasted) => void addImages(files, at, pasted),
    onModels: (files, at) => void addModelFiles(files, at),
    onVideo: (url, at) => addVideo(at.x, at.y, url),
    onDiagram: (source, at) => addDiagram(at.x, at.y, source, false),
    onPage: (code, at) => addPage({ code }, PAGE_WIDTHS.computer, at),
    onError: showError,
  });

  /** The new comment box's name in keptText.ts: each canvas has its own. */
  const newCommentBox = `new:${canvasId}`;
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
      // Not saved: the words are there when the box is opened again.
      () => keepText(newCommentBox, body),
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
    disabled: !connected || isLocked,
    lockedBy: isLocked ? rt.canvas!.createdBy : null,
    owner: rt.canvas?.createdBy ?? null,
    onStartMove: startMove,
    send: changes.send,
    highlightId: current?.comment.id ?? null,
    notify: rt.notify,
    typing,
    news,
    focusOnOpen: !playback,
    onResolveAll: changes.resolveThreads,
    removedBy: rt.removedBy,
    onPlay: steps.length > 0 ? playbackToggle : null,
  };

  /** Who's here. */
  const people = (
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
  );
  /** On the buttons that show the comments. */
  const newDot = news.size > 0 && (
    <>
      <NewDot className="-top-1 -right-1" />
      <span className="sr-only">, with new ones for you</span>
    </>
  );
  const commentsButton = !pinnedView && (
    <Tooltip
      side="bottom"
      label={showComments ? "Hide the comments panel" : "Show the comments panel"}
      detail={showComments ? "More room for the canvas" : `${openCount} open`}
    >
      {/* Narrow screens have a button on the canvas instead, within reach of a thumb. */}
      <button
        className={`${btnSecondary} relative max-md:hidden`}
        onClick={() => setShowComments((v) => !v)}
        aria-expanded={showComments}
        aria-controls="comments-panel"
      >
        {showComments ? "Hide comments" : `Comments (${openCount})`}
        {!showComments && newDot}
      </button>
    </Tooltip>
  );
  const assistantToggle = rt.canvas && !playback && (
    <AssistantButton ref={assistantButton} open={showAssistant} answering={rt.assistants.some((a) => a.pending)} onClick={toggleAssistant} />
  );

  if (rt.notFound) return <NotFound what="canvas" />;
  if (rt.deletedBy) return <NotFound what="deleted" by={rt.deletedBy === author ? undefined : rt.deletedBy} />;

  return (
    <AvatarContext value={avatars}>
      <AccountsContext value={rt.accounts}>
        <PersonContext value={setPerson}>
          <MentionsProvider value={mentionables} names={names}>
            <div className="flex h-dvh flex-col">
              <header className="z-40 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-card px-4 py-2.5 compact:py-2">
                <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 compact:flex-1">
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
                    onMarkRead={news.size > 0 ? markAllRead : undefined}
                    beforeMenu={
                      phone && (
                        <span className="flex shrink-0 items-center gap-3 text-[13px] text-muted">
                          <StatusLabel status={rt.status} short />
                          {people}
                          {commentsButton}
                        </span>
                      )
                    }
                    pageItems={
                      phone && (
                        <PageMenuItems
                          author={author}
                          signedIn={signedIn}
                          onChange={onChange}
                          onHistory={() => setShowHistory(true)}
                          view={wide ? { pinned: view === "pinned", onToggle: () => chooseView(view === "pinned" ? "panel" : "pinned") } : null}
                        />
                      )
                    }
                  />
                </nav>
                {!phone && (
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted">
                    <StatusLabel status={rt.status} />
                    {people}
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <Avatar name={author} size="sm" titled={false} />
                      <span>{author} · </span>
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
                      <button className="cursor-pointer text-muted hover:text-accent" onClick={() => setShowShortcuts(true)} aria-haspopup="dialog">
                        Shortcuts
                      </button>
                    </Tooltip>
                    <ThemeButton />
                    <HelpLink href="/docs/user-guide/" />
                    {commentsButton}
                  </div>
                )}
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
                  <Cuts framed={framed} items={shownItems} shapes={live.shapes} hidden={hidden} selected={selectedIds.join(" ")} preview={shapePreview} />
                  {rt.canvas ? (
                    <InfiniteCanvas
                      ref={canvas}
                      items={items}
                      background={rt.canvas?.background}
                      wallpaper={rt.canvas?.wallpaper ?? null}
                      grid={rt.canvas?.grid}
                      snap={snap}
                      controls={!playback && roomy && <LayersButton open={showLayers} onClick={toggleLayers} />}
                      noteItems={noteItems}
                      notes={
                        <CopyDrag
                          parts={links.parts}
                          moves={components.moves}
                          active={tool === "select" && !notesReadOnly}
                          lockedIds={lockedIds}
                          writing={selecting.writing ?? editing?.noteId ?? editingChecklist?.checklistId ?? null}
                          fixed={selectedItemId !== undefined && links.parts.has(selectedItemId)}
                          onSelect={selectShape}
                        >
                          <ModelsLayer
                            models={rt.models}
                            tool={tool}
                            selectedId={selectedOf("model")}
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
                            selectedId={selectedOf("widget")}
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
                            selectedId={selectedOf("shape")}
                            editingId={selecting.writing}
                            pointsId={reshaping?.id ?? null}
                            contents={contents}
                            onMoveFrame={moveFrame}
                            onScaleFrame={scaleFrame}
                            parts={links.parts}
                            widths={links.widths}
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
                            selectedId={selectedOf("image")}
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
                            selectedId={selectedOf("video")}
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
                            selectedId={selectedOf("diagram")}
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
                            selectedId={selectedOf("checklist")}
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
                            selectedId={selectedOf("note")}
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
                            selectedId={selectedOf("stroke")}
                            layers={layers}
                            erasing={eraser.erasing ?? undefined}
                            readOnly={notesReadOnly}
                            lockedIds={lockedIds}
                            onSelect={selectStroke}
                            onMove={moveStroke}
                            onComment={commentOnNote}
                          />
                          <StrokePreview ref={highlighter.preview} />
                        </CopyDrag>
                      }
                      draw={
                        notesReadOnly || playback || moving
                          ? null
                          : tool === "highlighter"
                            ? highlighter.handler
                            : tool === "eraser"
                              ? eraser.handler
                              : tool === "pen"
                                ? pen.handler
                                : null
                      }
                      select={selectHandler}
                      crosshair={!isLocked && (tool !== "select" || moving !== null)}
                      canComment={!isLocked}
                      itemsPan={reading}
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
                            disabled={!connected || isLocked}
                            lockedBy={isLocked ? rt.canvas!.createdBy : null}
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
                          ids={group}
                          boxes={groupBoxes}
                          carries={groupCarries}
                          bounds={groupBounds}
                          readOnly={!connected}
                          onMove={moveGroup}
                          onPick={selecting.pickFromGroup}
                        />
                      )}
                      {tool === "pen" && !notesReadOnly && !playback && <PenPreview ref={pen.preview} drawn={pen.drawn} />}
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
                        news={news}
                        onSelect={selectPin}
                        draft={draft}
                        draftKeptAs={newCommentBox}
                        onDraftSubmit={createThread}
                        onDraftCancel={cancelDraft}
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

                  {/* The tools and, under them, undo and redo: down the left of the canvas, above the zoom controls. On phones on their
                    side the tools are in two columns with undo beside them. It scrolls if they don't fit, but on phones, where they do, it must not cut off the
                    menu under More. */}
                  <div className="pointer-events-none absolute top-0 bottom-14 left-0 z-10 flex flex-col items-start gap-2 overflow-y-auto p-4 [scrollbar-width:none] compact:overflow-visible compact:has-aria-expanded:z-30 short:flex-row">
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
                    {roomy && assistantToggle && <div className="pointer-events-auto">{assistantToggle}</div>}
                    {/* When reading there's only something to undo after a comment: then they show. */}
                    <div className={`pointer-events-auto ${reading && !changes.undoLabel && !changes.redoLabel ? "hidden" : ""}`}>
                      <UndoButtons
                        undoLabel={tool === "pen" && pen.points > 0 ? "last point" : changes.undoLabel}
                        redoLabel={changes.redoLabel}
                        onUndo={undo}
                        onRedo={changes.redo}
                        disabled={!connected || isLocked}
                      />
                    </div>
                  </div>
                  <UndoNoticeBar notice={changes.notice} />
                  {rt.canvas && (
                    <AssistantPanel
                      open={showAssistant && !playback}
                      assistants={rt.assistants}
                      readOnly={isLocked || !connected}
                      asking={asking}
                      onProvider={setAssistantProvider}
                      onAsk={askAssistant}
                      onClear={clearAssistant}
                      onOpenKeys={setKeysFor}
                      onClose={closeAssistant}
                    />
                  )}
                  {/* On phones the tools already fill the left: above the comments' button instead. */}
                  {!roomy && !showAssistant && assistantToggle && <div className="absolute right-4 bottom-16 z-10">{assistantToggle}</div>}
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
                      {newDot}
                    </button>
                  )}
                  {(moving || placing) && (
                    // Moving a thread with Move, or a new comment on a phone: a fixed-width bar, so it doesn't shift as it appears.
                    <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-4">
                      <div
                        role="status"
                        className="pointer-events-auto flex w-[min(28rem,100%)] items-center justify-between gap-3 rounded-full border border-accent bg-card py-1.5 pr-2 pl-4 text-sm shadow-lg"
                      >
                        {moving ? (
                          <>
                            <span>Click where the thread should go.</span>
                            <CloseButton label="Cancel moving the thread" tip="Cancel moving" onClick={() => setMoving(null)} />
                          </>
                        ) : (
                          <>
                            <span>Tap where your comment should go.</span>
                            <CloseButton label="Cancel the new comment" tip="Cancel" onClick={() => chooseTool("select")} />
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {rt.canvas && !readOnly && !playback && !moving && (
                    // What the tool or selection can change: at the bottom where there's room, centred in the space right of the zoom
                    // controls so a long bar (a shape's) doesn't cover them; at the top on narrow canvases and phones, clear of the tools at the left.
                    // Hidden while moving a thread, whose bar is there.
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-4 z-10 flex justify-center pr-(--bar-right) pl-(--bar-left) [--bar-left:4.5rem] [--bar-right:1rem] compact:has-aria-expanded:z-20 short:[--bar-left:9.75rem] roomy:@min-[57rem]:top-auto roomy:@min-[57rem]:bottom-4 roomy:@min-[57rem]:[--bar-left:15rem] ${
                        showAssistant ? "roomy:@min-[57rem]:[--bar-right:25.5rem]" : ""
                      } ${showLayers ? "short:[--bar-right:19.5rem]" : ""}`}
                    >
                      {/* At most as wide as the room: a long bar (a shape's options on a phone) wraps instead of covering the tools. */}
                      <div className="pointer-events-auto max-w-full">
                        {selectedLocked ? (
                          <LockedBar disabled={!connected} onUnlock={() => changes.setFlags([{ id: selectedItemId!, locked: false }])}>
                            {selectedShape?.type === "frame" && (
                              <DownloadFrameMenu onDownload={downloadFrame} busy={downloadingFrame} pageLeavesOut={pageLeavesOut} />
                            )}
                          </LockedBar>
                        ) : grouped ? (
                          <GroupToolbar
                            count={group.length}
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
                            penPoints={pen.points}
                            onPenBack={pen.back}
                            onPenFinish={pen.finish}
                            onEditShapeLook={() => {
                              setShapeLookId(editingLook === "shape" ? null : (selectedShape?.id ?? null));
                              setFrameColoursId(null);
                            }}
                            onEditFrameColours={() => {
                              setFrameColoursId(editingLook === "frame" ? null : (selectedShape?.id ?? null));
                              setShapeLookId(null);
                            }}
                            frameHasColours={frameColours.length > 0}
                            editingShapeLook={editingLook === "shape"}
                            editingFrameColours={editingLook === "frame"}
                            onChangeVideo={() => setVideoDialog({ place: null })}
                            highlighterColor={highlighter.color}
                            onHighlighterColor={pickHighlighterColor}
                            highlighterSize={highlighter.size}
                            onHighlighterSize={highlighter.setSize}
                            eraserSize={eraser.size}
                            onEraserSize={eraser.setSize}
                            onEditChecklist={editChecklist}
                            modelAssetId={modelAssetId}
                            onBrowseModels={() => setBrowsing({ place: null })}
                            onEditModel={() => selectedModel && setModelEditor(!modelEditor)}
                            editingModel={modelEditor}
                            widgetFeed={widgetFeed}
                            onWidgetFeed={pickWidgetFeed}
                            onDelete={removeSelected}
                            arrange={arrangeable}
                            onArrange={arrangeSelected}
                            onEditDiagram={editDiagram}
                            onDownloadDiagram={downloadDiagram}
                            colours={selectedColours}
                            frameDownloads={{ onDownload: downloadFrame, busy: downloadingFrame, pageLeavesOut }}
                            onAddWebPage={() => setAddingPage(true)}
                            component={components.options}
                            onFrameLayout={(layout) => selectedShape && changes.setLayout(selectedShape.id, layout, contents.get(selectedShape.id) ?? NO_IDS)}
                            disabled={!connected}
                          />
                        )}
                      </div>
                    </div>
                  )}
                  {/* On phones, above the assistant's button: for reading, a new comment instead of the layers. */}
                  {!roomy && !showLayers && !showAssistant && rt.canvas && !playback && !(reading && isLocked) && (
                    <div className="absolute right-4 bottom-28 z-10">
                      {reading ? (
                        <NewCommentButton placing={placing} disabled={!connected} onClick={() => chooseTool(placing ? "select" : "comment")} />
                      ) : (
                        <LayersButton round open={false} onClick={toggleLayers} />
                      )}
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
                        selected={selectedIds}
                        readOnly={notesReadOnly}
                        components={components.list}
                        onAddCopy={components.addHere}
                        colours={namedColours}
                        colourUses={colourUses}
                        coloursInFrames={coloursInFrames}
                        onColour={changes.putColour}
                        onDeleteColour={changes.deleteColour}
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
                        onClose={() => setModelEditor(false)}
                      />
                    </div>
                  )}
                  {editingLook === "shape" && selectedShape && (
                    // Where the model editor goes.
                    <div className="pointer-events-none absolute top-3 bottom-3 left-[4.5rem] z-20 flex flex-col items-start @max-[57rem]:top-20 max-sm:inset-x-2 max-sm:top-auto! max-sm:bottom-2 max-sm:items-center">
                      <ShapeEditor
                        key={selectedShape.id}
                        shape={selectedShape}
                        onlyColours={links.parts.has(selectedShape.id)}
                        onPreview={setShapePreview}
                        onChange={updateShape}
                        colours={selectedColours}
                        lookLike={(value) => live.shapes.filter((s) => unnamed(s, value, namedColours).length > 0).length}
                        onName={(name, value, use) => changes.putColour({ id: crypto.randomUUID(), name, value }, use)}
                        onEditColours={(id) => editColour(selectedShape.id, id)}
                        onClose={() => setShapeLookId(null)}
                      />
                    </div>
                  )}
                  {editingLook === "frame" && selectedShape && (
                    // Where the shape editor goes.
                    <div className="pointer-events-none absolute top-3 bottom-3 left-[4.5rem] z-20 flex flex-col items-start @max-[57rem]:top-20 max-sm:inset-x-2 max-sm:top-auto! max-sm:bottom-2 max-sm:items-center">
                      <FrameColours
                        key={selectedShape.id}
                        frame={selectedShape}
                        colours={frameColours}
                        onChange={updateShape}
                        onClose={() => setFrameColoursId(null)}
                      />
                    </div>
                  )}
                  <ConfirmDialog
                    open={deletingFrame !== null && (deletable(deletingFrame).length > 0 || (links.copies.get(deletingFrame) ?? 0) > 0)}
                    title={`Delete “${rt.shapes.find((s) => s.id === deletingFrame)?.text || "Frame"}”?`}
                    confirmLabel={deletable(deletingFrame).length > 0 ? `Delete all ${deletable(deletingFrame).length + 1}` : "Delete"}
                    other={
                      deletable(deletingFrame).length === 0
                        ? undefined
                        : {
                            label: "Frame only",
                            onClick: () => {
                              deleteShape(deletingFrame!);
                              setDeletingFrame(null);
                              deselectAll();
                            },
                          }
                    }
                    onCancel={() => setDeletingFrame(null)}
                    onConfirm={() => {
                      deleteItems([deletingFrame!, ...deletable(deletingFrame)]);
                      setDeletingFrame(null);
                      deselectAll();
                    }}
                  >
                    {(links.copies.get(deletingFrame ?? "") ?? 0) > 0 && <p>{copiesNote(links.copies.get(deletingFrame ?? "")!)}</p>}
                    {deletable(deletingFrame).length > 0 && (
                      <p>
                        It has {countItems(contents.get(deletingFrame ?? "") ?? NO_IDS)} in it
                        {frameNote(
                          deletable(deletingFrame).filter((id) => hidden.has(id)).length,
                          (contents.get(deletingFrame ?? "")?.length ?? 0) - deletable(deletingFrame).length,
                        )}
                        . You can delete them too, or only the frame and leave them on the canvas. <b>Undo</b> brings back what you delete.
                      </p>
                    )}
                  </ConfirmDialog>
                  <ConfirmDialog
                    open={deletingGroup !== null}
                    title={`Delete ${deletingGroup?.length ?? 0} items?`}
                    confirmLabel="Delete"
                    onCancel={() => setDeletingGroup(null)}
                    onConfirm={() => {
                      removeAll(deletingGroup!);
                      setDeletingGroup(null);
                    }}
                  >
                    <p>{copiesNote(leftBehind(deletingGroup ?? NO_IDS), "a component among them")}</p>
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
                        <FilterTabs threads={rt.threads} filter={filter} onFilter={setFilter} news={news} />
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
              <WebPageDialog
                open={addingPage}
                onSubmit={(from, width) => canvas.current && addPage(from, width, canvas.current.centre())}
                onClose={() => setAddingPage(false)}
              />
              {pageWork.notice}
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
          </MentionsProvider>
        </PersonContext>
      </AccountsContext>
    </AvatarContext>
  );
}

const countItems = (ids: readonly string[]) => (ids.length === 1 ? "1 item" : `${ids.length} items`);
/** What happens to a component's linked copies when it's deleted. */
const copiesNote = (copies: number, of = "it") =>
  `${copies === 1 ? `A linked copy of ${of} stays as it is, and stops` : `${copies} linked copies of ${of} stay as they are, and stop`} following it. Undo makes ${copies === 1 ? "it" : "them"} follow again.`;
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
