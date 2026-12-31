import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Arrange } from "../shared/layers.js";
import { ALIGNS, type Align, DISTRIBUTES, type Distribute } from "../shared/arrange.js";
import { MAC } from "./UndoButtons.js";
import {
  type CanvasModel,
  type Checklist,
  type Diagram,
  type FrameLayout,
  LAYOUT_ALIGNS,
  LAYOUT_JUSTIFIES,
  ERASER_SIZES,
  feedInfo,
  HIGHLIGHTER_SIZES,
  type HighlighterColor,
  type NamedColour,
  NOTE_COLORS,
  type Note,
  type NoteColor,
  type Stroke,
  type Video,
  type CanvasImage,
  type Shape,
  type Widget,
} from "../shared/protocol.js";
import type { ShapeFields } from "./undo.js";
import { SHAPE_NAMES, shapeName } from "./canvas/Shapes.js";
import { LAYOUT_DEFAULTS } from "../shared/autoLayout.js";
import { retypedFields, closedFields } from "../shared/shapeLook.js";
import { closedOutline, fewestPoints } from "../shared/path.js";
import { curvingOf } from "./canvas/pen.js";
import { PENDING_ASSET, isGenerated, isUploaded, modelAsset, modelName } from "../shared/modelLibrary.js";
import { SparkIcon } from "./SparkIcon.js";
import { previewUrl } from "./ModelBrowser.js";
import { NOTE_HEX, NOTE_NAMES, type Tool } from "./canvas/Notes.js";
import { ERASER_SIZE_NAMES, HIGHLIGHTER_COLORS, HIGHLIGHTER_HEX, HIGHLIGHTER_NAMES, HIGHLIGHTER_SIZE_NAMES } from "./canvas/Strokes.js";
import { useDragCursor } from "./dragCursor.js";
import { BarButton, BarMenu, BarPanel, BarSection, BUTTON, MORE_ICON, ROW, useNamed } from "./BarMenu.js";
import { usePhone } from "./media.js";
import { ComponentButtons, type ComponentOptions } from "./ComponentButtons.js";
import { Tooltip } from "./Tooltip.js";
import { byName, NAME_FIELD, nameOf } from "../shared/colours.js";
import { useFeeds } from "./config.js";
import { imageUrl } from "./canvas/Images.js";

interface Props {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** The colour new notes get: the note dragged from the toolbar has it. */
  color: NoteColor;
  /** The library model new 3D models are: the model dragged from the toolbar shows it. */
  modelAssetId: string;
  disabled: boolean;
  /**
   * Adds a note or comment: where a tool was dragged to and dropped (client coordinates), or in
   * the centre of the view when its button is used from the keyboard.
   */
  onPlace: (tool: Placeable, where: { x: number; y: number } | "centre") => void;
}

interface ContextProps {
  tool: Tool;
  /** The colour new notes get, shown when no note is selected. */
  color: NoteColor;
  /** Sets the colour of the selected note, or of new notes when none is. */
  onColor: (color: NoteColor) => void;
  selectedNote: Note | null;
  selectedDiagram: Diagram | null;
  selectedWidget: Widget | null;
  selectedModel: CanvasModel | null;
  selectedChecklist: Checklist | null;
  selectedStroke: Stroke | null;
  selectedVideo: Video | null;
  selectedImage: CanvasImage | null;
  selectedShape: Shape | null;
  /** Changes the selected shape: its type, colours or text style. */
  onShapeChange: (fields: ShapeFields) => void;
  /** Starts writing in the selected shape, or changing a freeform one's points. */
  onEditShape: () => void;
  /** The selected freeform shape's points are being changed; whether one is picked that can go. */
  editingPoints: boolean;
  canDeletePoint: boolean;
  onDeletePoint: () => void;
  /** The point picked in it, by its place in the list; and curves it, or the whole shape when none is, or makes it straight. */
  pickedPoint: number | null;
  onCurveShape: () => void;
  /** How many points the shape being drawn with the Pen tool has, and what its buttons do. */
  penPoints: number;
  onPenBack: () => void;
  onPenFinish: (closed: boolean) => void;
  /** Opens or closes the shape editor for the selected shape. */
  onEditShapeLook: () => void;
  editingShapeLook: boolean;
  /** Opens or closes the selected frame's own colours (FrameColours.tsx). */
  onEditFrameColours: () => void;
  editingFrameColours: boolean;
  /** The selected frame has named colours in it, which it can have values of its own for: the editor is for those. */
  frameHasColours: boolean;
  /** Opens the link dialog for the selected video. */
  onChangeVideo: () => void;
  /** The highlighter's colour, shown when no stroke is selected. */
  highlighterColor: HighlighterColor;
  /** Sets the colour of the selected stroke, or of the highlighter when none is. */
  onHighlighterColor: (color: HighlighterColor) => void;
  /** The highlighter's size: an index into HIGHLIGHTER_SIZES. */
  highlighterSize: number;
  onHighlighterSize: (size: number) => void;
  /** The eraser's size: an index into ERASER_SIZES. */
  eraserSize: number;
  onEraserSize: (size: number) => void;
  /** Opens the selected checklist for writing in. */
  onEditChecklist: (id: string) => void;
  /** The library model new 3D models are, shown when no model is selected. */
  modelAssetId: string;
  /** Opens the model library: for new models, or to change the selected one. */
  onBrowseModels: () => void;
  /** Opens the selected model's editor: colour, finish and shape. */
  onEditModel: () => void;
  /** Whether the model editor is open. */
  editingModel: boolean;
  /** The feed new widgets show, shown when no widget is selected. */
  widgetFeed: string;
  /** Sets the feed of the selected widget, or of new widgets when none is. */
  onWidgetFeed: (feedId: string) => void;
  /** Deletes the selected note, diagram, widget, model, checklist or highlight. */
  onDelete: () => void;
  onEditDiagram: (id: string) => void;
  onDownloadDiagram: (source: string) => void;
  /** What the selected frame can be saved as. */
  /** The canvas's named colours. */
  colours: readonly NamedColour[];
  frameDownloads: FrameDownloads;
  /** Opens the dialog for adding a web page as a frame: offered with the Frame tool. */
  onAddWebPage: () => void;
  /** Changes the selected frame's auto-layout. */
  onFrameLayout: (layout: FrameLayout | null) => void;
  /** What the options offer for components, for the selected item; null for nothing. */
  component: ComponentOptions | null;
  /** Which ways the selected note or diagram can move in the stack; null when nothing is selected. */
  arrange: Record<Arrange, boolean> | null;
  onArrange: (to: Arrange) => void;
  disabled: boolean;
}

/** Tools that can be dragged onto the canvas. */
export type Placeable = "note" | "diagram" | "widget" | "model" | "checklist" | "video" | "image" | "shape" | "text" | "frame" | "comment";
const placeable = (tool: Tool): tool is Placeable => tool !== "select" && tool !== "pen" && tool !== "highlighter" && tool !== "eraser";
/** A press that moves less than this many pixels is a click, not a drag. */
const DRAG_SLOP = 4;

const TOOLS: {
  tool: Tool;
  label: string;
  key: string;
  title: string;
  icon: React.ReactNode;
}[] = [
  {
    tool: "select",
    label: "Select",
    key: "V",
    title: "Select and move notes, diagrams, widgets, 3D models, checklists, videos, pictures, shapes and highlights. Drag the canvas to pan",
    icon: <path d="M5 3l14 8-6 1.5L10 19z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  },
  {
    tool: "note",
    label: "Sticky note",
    key: "N",
    title: "Click where it goes, or drag it onto the canvas",
    icon: (
      <>
        <path d="M4 4h16v11l-5 5H4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M15 20v-5h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </>
    ),
  },
  {
    tool: "diagram",
    label: "Diagram",
    key: "D",
    title: "A Mermaid diagram: click where it goes, or drag it onto the canvas. Paste Mermaid text or drop a .mmd file to import one",
    icon: (
      <>
        <rect x="3" y="3" width="7" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M17 13l4 4-4 4-4-4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M6.5 9v8h6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </>
    ),
  },
  {
    tool: "widget",
    label: "Widget",
    key: "W",
    title: "Live data: click where it goes, or drag it onto the canvas. Choose its feed in the bar that opens",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M6 15l4-4 3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  {
    tool: "model",
    label: "3D model",
    key: "O",
    title: "A shape from the 3D model library: click where it goes, or drag it onto the canvas. Choose which in the bar that opens",
    icon: (
      <>
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M4 7.5l8 4.5 8-4.5M12 12v9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </>
    ),
  },
  {
    tool: "checklist",
    label: "Checklist",
    key: "L",
    title: "A list of tasks to tick: click where it goes, or drag it onto the canvas, then write a task on each line",
    icon: (
      <>
        <path
          d="M4 6.5l1.5 1.5L8 5.5M4 12.5l1.5 1.5L8 11.5M4 18.5l1.5 1.5L8 17.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M11 7h9M11 13h9M11 19h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  {
    tool: "video",
    label: "Video",
    key: "Y",
    title: "A video from YouTube, Vimeo, Loom, Google Drive or a video file: click where it goes, then paste its link. Or paste a link on the canvas",
    icon: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M10 9v6l5-3z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </>
    ),
  },
  {
    tool: "image",
    label: "Image",
    key: "I",
    title: "A picture from your device: click where it goes, then choose one or more. Or paste a picture, or drop image files on the canvas",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="9" cy="9.5" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M3.5 18l5.5-5.5 4 4 3-3 4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      </>
    ),
  },
  {
    tool: "highlighter",
    label: "Highlighter",
    key: "H",
    title: "Draw see-through lines over anything: press and drag. Choose its colour and size below",
    icon: (
      <>
        <path d="M14 4l6 6-8 8H8v-4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M8 18l-2 2H3l3-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M11 21h10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
      </>
    ),
  },
  {
    tool: "eraser",
    label: "Eraser",
    key: "E",
    title: "Rub out part of a highlighter line: press and drag over it. Choose its size below",
    icon: (
      <>
        <path d="M9 20l-5-5L14.5 4.5l5 5L9 20z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M9 10l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M9 20h11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  {
    tool: "shape",
    label: "Shape",
    key: "S",
    title: "A rectangle, ellipse or line: click where it goes, or drag it onto the canvas. Choose which in the bar below",
    icon: (
      <>
        <rect x="3" y="9" width="10" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="16" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </>
    ),
  },
  {
    tool: "pen",
    label: "Pen",
    key: "B",
    title: "Draw a shape or line of any form: click to add points, then the first point to close it, or the last to end the line",
    icon: (
      <>
        <path d="M5 18C5 9 10 6 18 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="5" cy="19" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="19" cy="6" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M14 13v7M10.5 16.5h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  {
    tool: "text",
    label: "Text",
    key: "T",
    title: "A text box: click where it goes, then type",
    icon: <path d="M5 6V4h14v2M12 4v16M9 20h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  },
  {
    tool: "frame",
    label: "Frame",
    key: "F",
    title:
      "A named box that holds what's inside it and moves it along: click where it goes, or drag it onto the canvas. The bar that opens adds a web page as one",
    icon: <path d="M7 3v18M17 3v18M3 7h18M3 17h18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  },
  {
    tool: "comment",
    label: "Comment",
    key: "C",
    title: "Click where it goes, or drag it onto the canvas",
    icon: <path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  },
];

/** The tools a phone shows, in this order; the rest are behind **More**. */
const PHONE_TOOLS: Tool[] = ["select", "comment", "note", "text", "shape", "frame"];
const ON_PHONES = PHONE_TOOLS.map((tool) => TOOLS.find((t) => t.tool === tool)!);
const UNDER_MORE = TOOLS.filter((t) => !PHONE_TOOLS.includes(t.tool));

/**
 * The canvas's tools, a vertical bar at the left of the canvas: select, sticky note, diagram,
 * widget, 3D model, checklist, video, highlighter, eraser and comment, or on phones the six used most and **More**. Each tool but Select, Pen, Highlighter and Eraser can also be dragged onto the canvas. What
 * the chosen tool or the selection can change is in `ContextToolbar`.
 */
export function CanvasToolbar({ tool, onTool, color, modelAssetId, disabled, onPlace }: Props) {
  // Dragging a tool onto the canvas: the press, and a preview that follows the pointer.
  const press = useRef<{
    tool: Placeable;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const [ghost, setGhost] = useState<{
    tool: Placeable;
    x: number;
    y: number;
    ok: boolean;
  } | null>(null);
  const phone = usePhone();
  const dragCursor = useDragCursor();
  /** A drag ends with a click on the button it started from: that click isn't a choice of tool. */
  const dragged = useRef(false);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, t: Tool) => {
    dragged.current = false;
    if (disabled || !placeable(t) || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { tool: t, x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= DRAG_SLOP) return;
    p.moved = true;
    const ok = overCanvas(e.clientX, e.clientY);
    dragCursor(ok ? "grabbing" : "no-drop");
    setGhost({ tool: p.tool, x: e.clientX, y: e.clientY, ok });
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    setGhost(null);
    if (!p?.moved) return;
    dragCursor(null);
    dragged.current = true;
    if (e.type === "pointerup") onPlace(p.tool, { x: e.clientX, y: e.clientY });
  };
  const onClick = (e: React.MouseEvent<HTMLButtonElement>, t: Tool) => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    // From the keyboard (Enter or Space: no pointer), add one in the centre of the view.
    if (e.detail === 0 && placeable(t)) onPlace(t, "centre");
    else onTool(t);
  };
  return (
    <div
      role="toolbar"
      aria-label="Canvas tools"
      aria-orientation="vertical"
      className="relative z-10 flex flex-col items-center gap-1 rounded-full border border-line bg-card p-1 shadow-lg compact:gap-0.5 snug:gap-0 short:grid short:grid-cols-2 short:rounded-3xl"
    >
      {(phone ? ON_PHONES : TOOLS).map((t) => (
        <Tooltip key={t.tool} side="right" label={t.label} keys={[t.key]} detail={t.title}>
          <button
            // A little smaller on phones and short laptop screens, so the tools, the assistant and undo fit above the zoom controls (in two columns on a phone on its side).
            className={`${BUTTON} compact:size-8 snug:size-8 low:size-7 ${placeable(t.tool) ? "touch-none" : ""}`}
            aria-pressed={tool === t.tool}
            onClick={(e) => onClick(e, t.tool)}
            onPointerDown={(e) => onPointerDown(e, t.tool)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            disabled={disabled && t.tool !== "select"}
            aria-label={`${t.label} (${t.key})`}
          >
            <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
              {t.icon}
            </svg>
          </button>
        </Tooltip>
      ))}
      {phone && <MoreTools tool={tool} onClick={onClick} disabled={disabled} />}
      {ghost && (
        // What will be added, under the pointer while dragging. Not hit by the pointer, so the drop finds the canvas.
        <div
          className={`pointer-events-none fixed top-0 left-0 z-50 transition-opacity ${ghost.ok ? "" : "opacity-40"}`}
          style={{ transform: `translate(${ghost.x}px, ${ghost.y}px)` }}
          aria-hidden="true"
        >
          {ghost.tool === "model" ? (
            <img src={previewUrl(modelAssetId)} alt="" className="size-16 -translate-x-1/2 -translate-y-1/2 opacity-90" />
          ) : ghost.tool === "diagram" ||
            ghost.tool === "widget" ||
            ghost.tool === "checklist" ||
            ghost.tool === "video" ||
            ghost.tool === "image" ||
            ghost.tool === "shape" ||
            ghost.tool === "text" ||
            ghost.tool === "frame" ? (
            <div className="h-12 w-[4.5rem] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line bg-card opacity-90 shadow-lg" />
          ) : ghost.tool === "note" ? (
            <div
              className="size-14 -translate-x-1/2 -translate-y-1/2 -rotate-3 rounded-sm border border-black/10 opacity-90 shadow-lg"
              style={{ backgroundColor: NOTE_HEX[color] }}
            />
          ) : (
            <div className="size-8 -translate-y-full rounded-full rounded-bl-none border-2 border-white bg-accent opacity-90 shadow-lg" />
          )}
        </div>
      )}
    </div>
  );
}

/** On phones, the tools used less, by name. Its button shows the one that's chosen. */
function MoreTools({ tool, onClick, disabled }: { tool: Tool; onClick: (e: React.MouseEvent<HTMLButtonElement>, tool: Tool) => void; disabled: boolean }) {
  const chosen = UNDER_MORE.find((t) => t.tool === tool);
  return (
    <BarMenu
      label={chosen ? `More tools: ${chosen.label}` : "More tools"}
      button={`${BUTTON} compact:size-8 ${chosen ? "bg-accent text-white hover:bg-accent" : ""}`}
      disabled={disabled}
      beside
      icon={
        chosen ? (
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            {chosen.icon}
          </svg>
        ) : (
          MORE_ICON
        )
      }
    >
      {UNDER_MORE.map((t) => (
        <button key={t.tool} role="menuitem" className={ROW} aria-current={t.tool === tool || undefined} onClick={(e) => onClick(e, t.tool)}>
          <svg className="size-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            {t.icon}
          </svg>
          {t.label}
        </button>
      ))}
    </BarMenu>
  );
}

/**
 * Opens and closes the AI assistant's panel (AssistantPanel.tsx): under the tools, but not one of
 * them, since it changes nothing on the canvas. Its dot pulses while a question is being answered.
 */
export function AssistantButton({
  open,
  answering,
  onClick,
  ref,
}: {
  open: boolean;
  answering: boolean;
  onClick: () => void;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <div className="rounded-full border border-line bg-card p-1 shadow-lg">
      <Tooltip
        side="right"
        label="AI assistant"
        keys={["A"]}
        detail="Ask Claude, ChatGPT, Gemini or a model through OpenRouter about this canvas, with your own API key"
      >
        <button
          ref={ref}
          className={`${BUTTON} relative compact:size-8 snug:size-8 low:size-7`}
          onClick={onClick}
          aria-pressed={open}
          aria-expanded={open}
          aria-controls="assistant-panel"
          aria-label={answering ? "AI assistant (A), answering" : "AI assistant (A)"}
        >
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            <path d="M18.5 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" />
          </svg>
          {answering && !open && (
            <span className="absolute top-0.5 right-0.5 size-2 animate-pulse rounded-full bg-accent ring-2 ring-card" aria-hidden="true" />
          )}
        </button>
      </Tooltip>
    </div>
  );
}

/**
 * What the chosen tool or the selected item can change, in a bar of its own: the colour of a note
 * (or of new notes with the Sticky note tool), the model of a 3D model, the feed of a widget, a
 * diagram's or checklist's Edit, a video's link, and, for anything selected, Arrange and Delete. Nothing when there's nothing
 * to change: the Select, Diagram, Checklist, Video and Comment tools with nothing selected.
 *
 * On phones a selected item's bar is one line: its colour, edit and delete, and the rest under ⋯.
 */
export function ContextToolbar({
  tool,
  color,
  onColor,
  selectedNote,
  selectedDiagram,
  selectedWidget,
  selectedModel,
  selectedChecklist,
  selectedStroke,
  selectedVideo,
  selectedImage,
  selectedShape,
  onShapeChange,
  onEditShape,
  editingPoints,
  canDeletePoint,
  onDeletePoint,
  pickedPoint,
  onCurveShape,
  penPoints,
  onPenBack,
  onPenFinish,
  onEditShapeLook,
  editingShapeLook,
  onEditFrameColours,
  editingFrameColours,
  frameHasColours,
  onChangeVideo,
  highlighterColor,
  onHighlighterColor,
  highlighterSize,
  onHighlighterSize,
  eraserSize,
  onEraserSize,
  onEditChecklist,
  modelAssetId,
  onBrowseModels,
  onEditModel,
  editingModel,
  widgetFeed,
  onWidgetFeed,
  onDelete,
  onEditDiagram,
  onDownloadDiagram,
  colours,
  frameDownloads,
  onAddWebPage,
  onFrameLayout,
  component,
  arrange,
  onArrange,
  disabled,
}: ContextProps) {
  const onPhone = usePhone();
  const shown = selectedNote?.color ?? color;
  const deleteLabel = selectedShape
    ? `Delete ${shapeName(selectedShape).toLowerCase()}`
    : selectedStroke
      ? "Delete highlight"
      : selectedImage
        ? "Delete picture"
        : selectedVideo
          ? "Delete video"
          : selectedChecklist
            ? "Delete checklist"
            : selectedModel
              ? "Delete model"
              : selectedWidget
                ? "Delete widget"
                : selectedDiagram
                  ? "Delete diagram"
                  : "Delete note";
  const anySelected = !!(
    selectedNote ||
    selectedDiagram ||
    selectedWidget ||
    selectedModel ||
    selectedChecklist ||
    selectedStroke ||
    selectedVideo ||
    selectedImage ||
    selectedShape
  );
  const phone = onPhone && anySelected;
  const shownAsset = selectedModel?.assetId ?? modelAssetId;
  const shownModel = selectedModel?.name ? modelName(selectedModel) : (modelAsset(shownAsset)?.name ?? shownAsset);
  /** Still being made to order (or it couldn't be): there's no model to change or edit yet. */
  const unmade = shownAsset === PENDING_ASSET;
  const feedId = selectedWidget?.feedId ?? widgetFeed;
  // FEEDS lists aircraft near one airport; when another airport or a location is chosen (in the widget's header), list that one instead.
  const airportShown = feedInfo(feedId)?.airport || feedInfo(feedId)?.centre ? feedInfo(feedId)! : null;
  const feeds = useFeeds();
  const listed = feeds.map((f) => (f.airport && airportShown ? airportShown : f));
  // A selected widget's feed stays in the menu even when it isn't listed (its key was removed).
  const own = feedInfo(feedId);
  const feedOptions = own && !listed.some((f) => f.id === feedId) ? [...listed, own] : listed;

  const forModel = selectedModel || (tool === "model" && !anySelected);
  const forWidget = selectedWidget || (tool === "widget" && !anySelected);
  const forNote = selectedNote || (tool === "note" && !anySelected);
  const forHighlighter = selectedStroke || (tool === "highlighter" && !anySelected);
  const shownHighlight = selectedStroke?.color ?? highlighterColor;
  const forEraser = tool === "eraser" && !anySelected;
  const forPen = tool === "pen" && !anySelected;
  const forFrame = tool === "frame" && !anySelected;
  if (
    !forModel &&
    !forWidget &&
    !forNote &&
    !selectedDiagram &&
    !selectedChecklist &&
    !selectedVideo &&
    !selectedImage &&
    !selectedShape &&
    !forHighlighter &&
    !forEraser &&
    !forPen &&
    !forFrame
  )
    return null;

  const remove = (
    <Tooltip label={deleteLabel} keys={["Delete"]}>
      <button className={BUTTON} onClick={onDelete} disabled={disabled} aria-label={deleteLabel}>
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </Tooltip>
  );
  const order = <ArrangeMenu arrange={disabled ? null : arrange} onArrange={onArrange} button={BUTTON} />;
  const download = selectedDiagram && (
    <BarButton
      label="Download .mmd"
      detail="The diagram's Mermaid text, as a file"
      onClick={() => onDownloadDiagram(selectedDiagram.source)}
      icon={
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      }
    />
  );

  return (
    <div
      role="toolbar"
      aria-label={anySelected ? "Selected item" : "Tool options"}
      className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-[20px] border border-line bg-card p-1 shadow-lg pointer-coarse:animate-[bar-in_0.35s]"
    >
      {component?.is === "part" && (selectedModel || selectedWidget || selectedVideo) ? null : forPen ? ( // nothing of theirs can be a linked copy's own
        <PenOptions points={penPoints} onBack={onPenBack} onFinish={onPenFinish} disabled={disabled} />
      ) : forFrame ? (
        <button
          disabled={disabled}
          onClick={onAddWebPage}
          className="h-7 cursor-pointer rounded-full px-3 text-[13px] whitespace-nowrap hover:bg-bg disabled:cursor-default disabled:opacity-40 pointer-coarse:h-9"
        >
          Add a web page…
        </button>
      ) : forEraser ? (
        <div role="radiogroup" aria-label="Eraser size" className="flex items-center gap-1">
          {ERASER_SIZES.map((px, i) => (
            <Tooltip
              key={px}
              label={ERASER_SIZE_NAMES[i]!}
              keys={i === 0 ? ["["] : i === ERASER_SIZES.length - 1 ? ["]"] : undefined}
              detail="Eraser size: [ and ] for smaller and larger"
            >
              <button
                role="radio"
                aria-checked={eraserSize === i}
                aria-label={ERASER_SIZE_NAMES[i]}
                disabled={disabled}
                onClick={() => onEraserSize(i)}
                className="grid size-7 cursor-pointer place-items-center rounded-full hover:bg-bg aria-checked:bg-accent/15 disabled:cursor-default disabled:opacity-40"
              >
                <span className="rounded-full border-[1.5px] border-fg" style={{ width: 6 + i * 6, height: 6 + i * 6 }} />
              </button>
            </Tooltip>
          ))}
        </div>
      ) : forHighlighter ? (
        <>
          <Colours phone={phone} now={HIGHLIGHTER_HEX[shownHighlight]} disabled={disabled}>
            <div
              role="radiogroup"
              aria-label={selectedStroke ? "Colour of the selected highlight" : "Highlighter colour"}
              className="flex items-center gap-1 @max-[30rem]:gap-0"
            >
              {HIGHLIGHTER_COLORS.map((c, i) => (
                <Tooltip
                  key={c}
                  label={HIGHLIGHTER_NAMES[c]}
                  keys={[String(i + 1)]}
                  detail={selectedStroke ? "Colour of the selected highlight" : "Highlighter colour"}
                >
                  <button
                    role="radio"
                    aria-checked={shownHighlight === c}
                    aria-label={HIGHLIGHTER_NAMES[c]}
                    disabled={disabled}
                    onClick={() => onHighlighterColor(c)}
                    className="grid size-7 cursor-pointer place-items-center rounded-full disabled:cursor-default disabled:opacity-40 @max-[30rem]:size-[26px] @max-[23rem]:size-6"
                  >
                    <span
                      className={`size-5 rounded-full border border-black/15 ${shownHighlight === c ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
                      style={{ backgroundColor: HIGHLIGHTER_HEX[c] }}
                    />
                  </button>
                </Tooltip>
              ))}
            </div>
          </Colours>
          {!selectedStroke && (
            <>
              <span className="mx-1 h-6 w-px bg-line @max-[30rem]:mx-0.5" />
              <div role="radiogroup" aria-label="Highlighter size" className="flex items-center gap-1 @max-[30rem]:gap-0">
                {HIGHLIGHTER_SIZES.map((px, i) => (
                  <Tooltip
                    key={px}
                    label={HIGHLIGHTER_SIZE_NAMES[i]!}
                    keys={i === 0 ? ["["] : i === HIGHLIGHTER_SIZES.length - 1 ? ["]"] : undefined}
                    detail="Highlighter size: [ and ] for thinner and thicker"
                  >
                    <button
                      role="radio"
                      aria-checked={highlighterSize === i}
                      aria-label={HIGHLIGHTER_SIZE_NAMES[i]}
                      disabled={disabled}
                      onClick={() => onHighlighterSize(i)}
                      className="grid size-7 cursor-pointer place-items-center rounded-full hover:bg-bg aria-checked:bg-accent/15 disabled:cursor-default disabled:opacity-40 @max-[30rem]:size-[26px] @max-[23rem]:size-6"
                    >
                      <span
                        className="rounded-full"
                        // As thick as it draws, up to the button's size.
                        style={{ width: Math.min(20, px / 2 + 3), height: Math.min(20, px / 2 + 3), backgroundColor: HIGHLIGHTER_HEX[highlighterColor] }}
                      />
                    </button>
                  </Tooltip>
                ))}
              </div>
            </>
          )}
        </>
      ) : selectedShape ? (
        <ShapeOptions
          shape={selectedShape}
          colours={colours}
          downloads={frameDownloads}
          onLayout={onFrameLayout}
          component={component}
          onChange={onShapeChange}
          onEdit={onEditShape}
          editingPoints={editingPoints}
          canDeletePoint={canDeletePoint}
          onDeletePoint={onDeletePoint}
          pickedPoint={pickedPoint}
          onCurve={onCurveShape}
          onEditLook={onEditShapeLook}
          editingLook={editingShapeLook}
          onEditColours={onEditFrameColours}
          editingColours={editingFrameColours}
          frameHasColours={frameHasColours}
          disabled={disabled}
          phone={phone ? { remove, order } : null}
        />
      ) : selectedImage ? (
        <Tooltip label="Open full size" detail="The picture on its own, in a new tab">
          <a
            className={BUTTON}
            href={imageUrl(selectedImage.file)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${selectedImage.name} full size in a new tab`}
          >
            <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
        </Tooltip>
      ) : selectedVideo ? (
        <Tooltip label="Change link" keys={["Enter"]} detail="Another video in its place, the same size">
          <button className={BUTTON} onClick={onChangeVideo} disabled={disabled} aria-label="Change the video's link" aria-haspopup="dialog">
            <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </Tooltip>
      ) : selectedChecklist ? (
        <Tooltip label="Edit checklist" keys={["Enter"]} detail="Its title and tasks: Enter adds a task. Or double-click it">
          <button className={BUTTON} onClick={() => onEditChecklist(selectedChecklist.id)} disabled={disabled} aria-label="Edit checklist">
            <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 20h4L19 9l-4-4L4 16z M13 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            </svg>
          </button>
        </Tooltip>
      ) : forModel ? (
        <>
          <Tooltip
            label={selectedModel ? "Change the model" : "Model of new ones"}
            detail={selectedModel ? "Another from the library, or your own file" : "Choose from the 3D model library, or upload your own"}
          >
            <button
              className="flex h-8 w-[11.75rem] compact:w-32 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card pr-3 pl-1 text-sm text-fg hover:border-accent disabled:cursor-default disabled:opacity-40"
              onClick={onBrowseModels}
              disabled={disabled || unmade}
              aria-haspopup="dialog"
              aria-label={`${selectedModel ? "Change the model" : "Model of new ones"}: ${shownModel}`}
            >
              {unmade || isGenerated(shownAsset) ? (
                <SparkIcon className="size-6 shrink-0 p-0.5 text-accent" />
              ) : isUploaded(shownAsset) ? (
                <svg className="size-6 shrink-0 p-0.5 text-muted" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <img src={previewUrl(shownAsset)} alt="" className="size-6 shrink-0" draggable={false} />
              )}
              <span className="truncate">{shownModel}</span>
            </button>
          </Tooltip>
          {selectedModel && !unmade && (
            <Tooltip label="Edit model" keys={["Enter"]} detail="Colour, finish, stretch, pinch and twist. Or double-click it">
              <button className={BUTTON} onClick={onEditModel} aria-label="Edit model" aria-pressed={editingModel} aria-haspopup="dialog">
                <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h9M17 7h3M4 17h3M11 17h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  <circle cx="9" cy="17" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              </button>
            </Tooltip>
          )}
        </>
      ) : forWidget ? (
        <Tooltip label={selectedWidget ? "Feed of the selected widget" : "Feed of new widgets"} detail={feedInfo(feedId)?.about}>
          <select
            aria-label={selectedWidget ? "Feed of the selected widget" : "Feed of new widgets"}
            disabled={disabled}
            value={feedId}
            onChange={(e) => onWidgetFeed(e.target.value)}
            className="h-8 w-[11.75rem] compact:w-32 cursor-pointer rounded-full border border-line bg-card px-3 text-sm text-fg hover:border-accent disabled:cursor-default disabled:opacity-40"
          >
            {feedOptions.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Tooltip>
      ) : selectedDiagram ? (
        <>
          <Tooltip label="Edit diagram" keys={["Enter"]} detail="Or double-click it">
            <button className={BUTTON} onClick={() => onEditDiagram(selectedDiagram.id)} aria-label="Edit diagram">
              <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 20h4L19 9l-4-4L4 16z M13 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            </button>
          </Tooltip>
          {!phone && download}
        </>
      ) : (
        <Colours phone={phone} now={NOTE_HEX[shown]} disabled={disabled}>
          <div role="radiogroup" aria-label={selectedNote ? "Colour of the selected note" : "Colour of new notes"} className="flex items-center gap-1">
            {NOTE_COLORS.map((c, i) => (
              <Tooltip key={c} label={NOTE_NAMES[c]} keys={[String(i + 1)]} detail={selectedNote ? "Colour of the selected note" : "Colour of new notes"}>
                <button
                  role="radio"
                  aria-checked={shown === c}
                  aria-label={NOTE_NAMES[c]}
                  disabled={disabled}
                  onClick={() => onColor(c)}
                  className="grid size-7 cursor-pointer place-items-center rounded-full disabled:cursor-default disabled:opacity-40"
                >
                  <span
                    className={`size-5 rounded-full border border-black/15 ${shown === c ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
                    style={{ backgroundColor: NOTE_HEX[c] }}
                  />
                </button>
              </Tooltip>
            ))}
          </div>
        </Colours>
      )}
      {phone && !selectedShape ? (
        <>
          {remove}
          <BarPanel label="More" icon={MORE_ICON}>
            {download}
            {component && <ComponentButtons options={component} disabled={disabled} />}
            {order}
          </BarPanel>
        </>
      ) : (
        !phone && (
          <>
            {component && !selectedShape && <ComponentButtons options={component} disabled={disabled} />}
            {anySelected && (
              <>
                <span className="mx-1 h-6 w-px bg-line" />
                {/* A frame is always under the rest. */}
                {selectedShape?.type !== "frame" && order}
                {remove}
              </>
            )}
          </>
        )
      )}
    </div>
  );
}

/** Colours to choose from: as they are, or on phones behind a button that shows the one it has. */
function Colours({ phone, now, disabled, children }: { phone: boolean; now: string | null; disabled: boolean; children: ReactNode }) {
  if (!phone) return children;
  return (
    <BarPanel
      label="Colour"
      picks
      disabled={disabled}
      icon={
        <span
          className={`size-5 rounded-full border border-line ${now === null ? NO_COLOUR : ""}`}
          style={now ? { backgroundColor: now } : undefined}
          aria-hidden="true"
        />
      }
    >
      {children}
    </BarPanel>
  );
}
/** A red line across, for no colour, or the default one. */
const NO_COLOUR = "bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]";

/** Fills offered for a box, and colours for a line: light fills that keep dark text readable, then a dark one and white. */
export const SHAPE_FILLS = ["#dbeafe", "#dcfce7", "#fef9c3", "#fee2e2", "#ede9fe", "#ffffff", "#1d1d1f"] as const;
/** Those in a frame's bar, which has the most in it: all are under **Edit frame**. */
const FRAME_FILLS = SHAPE_FILLS.filter((c) => c !== "#ede9fe" && c !== "#1d1d1f");
export const SHAPE_LINE_COLORS = ["#3b82f6", "#22c55e", "#eab308", "#ef4444", "#8b5cf6", "#1d1d1f"] as const;
const SHAPE_FONT_SIZES = [12, 16, 20, 24, 32, 48, 64, 96] as const;
const ALIGN_NEXT = { left: "center", center: "right", right: "left" } as const;

/** The selected shape's options: its type, fill (or a line's colour), and its text's size, weight and alignment. */
/** What a frame can be saved as: a picture or a web page, as a file, or the page's code copied. */
export type FrameDownload = "image" | "html" | "copy";

export interface FrameDownloads {
  /** Whether it was saved. */
  onDownload: (as: FrameDownload) => Promise<boolean>;
  /** A picture or page is being made. */
  busy: boolean;
  /** What's in the frame that a page leaves out: "2 sticky notes". Null for nothing. */
  pageLeavesOut: string | null;
}

/** Saves a frame and what's in it, as a picture or a web page: a menu. */
export function DownloadFrameMenu({ onDownload, busy, pageLeavesOut }: FrameDownloads) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const named = useNamed();
  const role = named ? undefined : "menuitem";
  const options = (
    <>
      <button role={role} data-row className={ROW} disabled={busy} onClick={() => void onDownload("image")}>
        Download as image
      </button>
      <button role={role} data-row className={ROW} disabled={busy} onClick={() => void onDownload("html")}>
        Download as HTML
      </button>
      <button role={role} data-stays className={ROW} disabled={busy} onClick={() => void onDownload("copy").then(setCopied)}>
        <span aria-live="polite">{copied ? "Copied" : "Copy HTML"}</span>
      </button>
      {pageLeavesOut && <p className="border-t border-line px-3 pt-1.5 pb-1 text-xs text-muted">The HTML leaves out {pageLeavesOut}.</p>}
    </>
  );
  if (named) return <div className="border-t border-line pt-1">{options}</div>;
  return (
    <BarMenu
      label="Download"
      detail="The frame and what's in it, as an image or a web page"
      button={BUTTON}
      disabled={busy}
      busy={busy}
      icon={
        busy ? (
          <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        ) : (
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )
      }
    >
      {options}
    </BarMenu>
  );
}

/** The gaps and paddings offered, in world units. */
const LAYOUT_SPACES = [0, 8, 12, 16, 24, 32, 48, 64, 96];
const LAYOUT_ALIGN_NAMES = {
  row: { start: "Lined up at the top", center: "Lined up in the middle", end: "Lined up at the bottom", stretch: "Stretched to the frame's height" },
  column: { start: "Lined up at the left", center: "Lined up in the centre", end: "Lined up at the right", stretch: "Stretched to the frame's width" },
} as const;
/** The align button's picture: two bars against, or about, a line; or between two. */
const LAYOUT_ALIGN_PATHS = {
  row: { start: "M4 4h16M8 7v11M16 7v7", center: "M4 12h16M8 5v14M16 8v8", end: "M4 20h16M8 6v11M16 10v7", stretch: "M4 4h16M4 20h16M8 7v10M16 7v10" },
  column: { start: "M4 4v16M7 8h11M7 16h7", center: "M12 4v16M5 8h14M8 16h8", end: "M20 4v16M6 8h11M10 16h7", stretch: "M4 4v16M20 4v16M7 8h10M7 16h10" },
} as const;
const LAYOUT_JUSTIFY_NAMES = {
  row: { start: "At the left", center: "In the centre", end: "At the right", between: "Spread from side to side", stretch: "Stretched to fill the row" },
  column: { start: "At the top", center: "In the middle", end: "At the bottom", between: "Spread from top to bottom", stretch: "Stretched to fill the column" },
} as const;
/** The justify button's picture, for a row: the frame's two ends, and what's in it. A column's is turned a quarter. */
const LAYOUT_JUSTIFY_PATHS = {
  start: "M3 5v14M21 5v14M6 9h3v6H6zM11 9h3v6h-3z",
  center: "M3 5v14M21 5v14M8 9h3v6H8zM13 9h3v6h-3z",
  end: "M3 5v14M21 5v14M10 9h3v6h-3zM15 9h3v6h-3z",
  between: "M3 5v14M21 5v14M6 9h3v6H6zM15 9h3v6h-3z",
  stretch: "M3 5v14M21 5v14M6 9h5v6H6zM13 9h5v6h-5z",
} as const;
/** The next of these after `now`, round and round. */
const nextOf = <T,>(list: readonly T[], now: T): T => list[(list.indexOf(now) + 1) % list.length]!;

/** A frame's auto-layout: none, a row or a column, and then its gap, padding, how it lines things up, and its length. */
function LayoutOptions({ layout, onChange, disabled }: { layout: FrameLayout | null; onChange: (layout: FrameLayout | null) => void; disabled: boolean }) {
  const choice = (direction: FrameLayout["direction"] | null, label: string, detail: string, path: string) => (
    <Tooltip label={label} detail={detail}>
      <button
        role="radio"
        aria-checked={(layout?.direction ?? null) === direction}
        aria-pressed={(layout?.direction ?? null) === direction}
        aria-label={label}
        className={BUTTON}
        disabled={disabled}
        onClick={() => onChange(direction && { ...LAYOUT_DEFAULTS, ...layout, direction })}
      >
        <svg className="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path d={path} />
        </svg>
      </button>
    </Tooltip>
  );
  /** A round button: `pressed` for one that's on or off, `turned` for a picture turned a quarter. */
  const button = (label: string, detail: string, path: string, onClick: () => void, pressed?: boolean, turned = false) => (
    <Tooltip label={label} detail={detail}>
      <button className={BUTTON} aria-label={pressed === undefined ? `${label}; change` : label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
        <svg className={`size-[18px] ${turned ? "rotate-90" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
          <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </Tooltip>
  );
  const space = (key: "gap" | "padding", name: string, detail: string) =>
    layout && (
      <Tooltip label={name} detail={detail}>
        <select
          aria-label={name}
          className="h-8 cursor-pointer rounded-full border border-line bg-card px-2 text-sm"
          value={layout[key]}
          disabled={disabled}
          onChange={(e) => onChange({ ...layout, [key]: Number(e.target.value) })}
        >
          {[...new Set([...LAYOUT_SPACES, layout[key]])]
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {name} {n}
              </option>
            ))}
        </select>
      </Tooltip>
    );
  return (
    // In the bar itself, so it wraps with the rest on a phone.
    <>
      <div role="radiogroup" aria-label="Layout" className="flex items-center gap-0.5">
        {choice(null, "No layout", "Items stay where you put them", "M4 5h7v6H4zM14 9h6v5h-6zM7 14h5v5H7z")}
        {choice("row", "Row", "Keeps what's in the frame side by side", "M4 6h4v12H4zM10 6h4v12h-4zM16 6h4v12h-4z")}
        {choice("column", "Column", "Keeps what's in the frame one under the other", "M6 4h12v4H6zM6 10h12v4H6zM6 16h12v4H6z")}
      </div>
      {space("gap", "Gap", "Between the items")}
      {space("padding", "Padding", "Between the items and the frame's edges")}
      {layout &&
        button(LAYOUT_ALIGN_NAMES[layout.direction][layout.align], "Click for the next way", LAYOUT_ALIGN_PATHS[layout.direction][layout.align], () =>
          onChange({ ...layout, align: nextOf(LAYOUT_ALIGNS, layout.align) }),
        )}
      {layout &&
        button(
          layout.direction === "row" ? "Fixed width" : "Fixed height",
          `Keeps the ${layout.direction === "row" ? "width" : "height"} you give the frame, instead of fitting what's in it`,
          layout.direction === "row"
            ? "M4 6v12M20 6v12M8 12h8M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"
            : "M6 4h12M6 20h12M12 8v8M9.5 10L12 7.5l2.5 2.5M9.5 14l2.5 2.5 2.5-2.5",
          () => onChange({ ...layout, ...(layout.length === "fixed" ? { length: "fit", wrap: false } : { length: "fixed" }) }),
          layout.length === "fixed",
        )}
      {layout?.length === "fixed" &&
        button(
          LAYOUT_JUSTIFY_NAMES[layout.direction][layout.justify],
          "Click for the next way",
          LAYOUT_JUSTIFY_PATHS[layout.justify],
          () => onChange({ ...layout, justify: nextOf(LAYOUT_JUSTIFIES, layout.justify) }),
          undefined,
          layout.direction === "column",
        )}
      {layout &&
        button(
          "Wrap",
          `Goes on in a new ${layout.direction === "row" ? "line" : "column"} when there's no more room`,
          layout.direction === "row" ? "M4 6h16M4 12h13a3 3 0 010 6h-5M14 15.5L11.5 18l2.5 2.5" : "M6 4v16M12 4v13a3 3 0 006 0v-5M15.5 14L18 11.5l2.5 2.5",
          () => onChange({ ...layout, wrap: !layout.wrap, length: "fixed" }),
          layout.wrap,
        )}
    </>
  );
}

/** The Pen tool's: what to do, and buttons for what the keys do, which phones don't have. */
function PenOptions({ points, onBack, onFinish, disabled }: { points: number; onBack: () => void; onFinish: (closed: boolean) => void; disabled: boolean }) {
  const button = "h-8 cursor-pointer rounded-full px-3 text-sm hover:bg-bg disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <>
      <span className="px-2 text-sm text-muted compact:hidden">Add points</span>
      <Tooltip label="Remove the last point" keys={["Backspace"]}>
        <button className={BUTTON} aria-label="Remove the last point" disabled={points === 0} onClick={onBack}>
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M9 6h11v12H9l-5-6z M12 9.5l5 5M17 9.5l-5 5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </Tooltip>
      <Tooltip label="Close the shape" detail="Or click its first point">
        <button className={button} disabled={disabled || points < fewestPoints(true)} onClick={() => onFinish(true)}>
          Close shape
        </button>
      </Tooltip>
      <Tooltip label="End the line" keys={["Enter"]} detail="Or click its last point again">
        <button className={button} disabled={disabled || points < fewestPoints(false)} onClick={() => onFinish(false)}>
          End line
        </button>
      </Tooltip>
    </>
  );
}

function ShapeOptions({
  colours,
  onLayout,
  component,
  shape,
  downloads,
  onChange,
  onEdit,
  editingPoints,
  canDeletePoint,
  onDeletePoint,
  pickedPoint,
  onCurve,
  onEditLook,
  editingLook,
  onEditColours,
  editingColours,
  frameHasColours,
  disabled,
  phone,
}: {
  shape: Shape;
  /** The canvas's named colours. */
  colours: readonly NamedColour[];
  onChange: (fields: ShapeFields) => void;
  onEdit: () => void;
  editingPoints: boolean;
  canDeletePoint: boolean;
  onDeletePoint: () => void;
  /** The point picked, by its place in the list, and what the button that curves it, or the whole shape, does. */
  pickedPoint: number | null;
  onCurve: () => void;
  /** Opens or closes the shape editor (ShapeEditor.tsx). */
  onEditLook: () => void;
  editingLook: boolean;
  /** The same for a frame's own colours (FrameColours.tsx). */
  onEditColours: () => void;
  editingColours: boolean;
  frameHasColours: boolean;
  /** A frame's auto-layout, or none. */
  onLayout: (layout: FrameLayout | null) => void;
  component: ComponentOptions | null;
  /** What a frame can be saved as. */
  downloads: FrameDownloads;
  disabled: boolean;
  /** On phones, the bar's Delete and Arrange: this places them, as the last of them is in ⋯. */
  phone: { remove: ReactNode; order: ReactNode } | null;
}) {
  const isPath = shape.type === "path";
  const isLine = shape.type === "line" || (isPath && !shape.closed);
  /** The button that curves it: the picked point's, or the whole shape's. */
  const curving = curvingOf(shape, pickedPoint);
  const [curveLabel, curveDetail] =
    pickedPoint === null
      ? curving.straightens
        ? ["Make straight", "Straight sides between all its points"]
        : ["Make smooth", "Curve it through all its points"]
      : curving.straightens
        ? ["Sharp point", "Take away the curve at this point"]
        : ["Curved point", "Curve the line through this point"];
  const isFrame = shape.type === "frame";
  /** In a linked copy, only words and colours can be changed. */
  const isLinked = component?.is === "copy" || component?.is === "part";
  /** `named`: its id, if it's a named colour, which is a square. */
  const swatch = (c: string | null, current: string | null, label: string, set: () => void, named?: string) => (
    <Tooltip key={named ?? c ?? "none"} label={label}>
      <button
        role="radio"
        aria-checked={current === c}
        aria-label={label}
        disabled={disabled}
        onClick={set}
        className="grid h-7 w-7 min-w-6 cursor-pointer place-items-center rounded-full disabled:cursor-default disabled:opacity-40"
      >
        <span
          className={`size-5 ${named ? "rounded-md" : "rounded-full"} border border-line ${current === c ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""} ${c === null ? NO_COLOUR : ""}`}
          style={c ? { backgroundColor: c } : undefined}
        />
      </button>
    </Tooltip>
  );
  /** The choices for its fill or line: the canvas's named colours first, as many as there's room for. */
  const swatches = (field: "fill" | "stroke", none: string, plain: readonly string[], also: (c: string) => ShapeFields = () => ({})) => {
    const named = byName(colours).slice(0, plain.length);
    const now = nameOf(shape, field, colours)?.id;
    const name = NAME_FIELD[field];
    return [
      swatch(null, shape[field], none, () => onChange({ [field]: null, [name]: null })),
      ...named.map((c) => swatch(c.value, now === c.id ? c.value : null, c.name, () => onChange({ [field]: c.value, [name]: c.id, ...also(c.value) }), c.id)),
      ...plain
        .slice(0, plain.length - named.length)
        .map((c) => swatch(c, now === undefined ? shape[field] : null, c, () => onChange({ [field]: c, [name]: null, ...also(c) }))),
    ];
  };
  const look = (
    <BarButton
      label={isFrame ? "Edit frame" : "Edit shape"}
      detail={
        isLinked
          ? "Any colour"
          : isFrame
            ? "Any colour, outline and corners"
            : isPath
              ? "Any colour, its thickness and turn"
              : isLine
                ? "Any colour, and its thickness"
                : "Any colour, outline, corners, text colour and turn"
      }
      onClick={onEditLook}
      disabled={disabled}
      pressed={editingLook}
      opens
      icon={
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h9M17 7h3M4 17h3M11 17h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="9" cy="17" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      }
    />
  );
  if (isFrame) {
    const fill = (
      <Colours phone={phone !== null} now={shape.fill} disabled={disabled}>
        <div role="radiogroup" aria-label="Fill" className="flex max-w-full items-center">
          {swatches("fill", "Default fill", FRAME_FILLS)}
        </div>
      </Colours>
    );
    const own = frameHasColours && (
      <BarButton
        label="Colours in this frame"
        detail="Its own values for named colours"
        onClick={onEditColours}
        pressed={editingColours}
        opens
        disabled={disabled}
        icon={
          <svg className="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="8.5" r="4.7" />
            <circle cx="8.5" cy="14.8" r="4.7" />
            <circle cx="15.5" cy="14.8" r="4.7" />
          </svg>
        }
      />
    );
    // A linked copy's layout is its component's.
    const layout = !isLinked && (
      <BarSection label="Layout" above>
        <LayoutOptions layout={shape.layout} onChange={onLayout} disabled={disabled} />
      </BarSection>
    );
    const rename = (
      <Tooltip label="Rename" keys={["Enter"]} detail="Or double-click the frame">
        <button className={BUTTON} aria-label="Rename" disabled={disabled} onClick={onEdit}>
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16z M13 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          </svg>
        </button>
      </Tooltip>
    );
    const save = <DownloadFrameMenu {...downloads} />;
    const copies = component && <ComponentButtons options={component} disabled={disabled} />;
    if (phone)
      return (
        <>
          {fill}
          {rename}
          {phone.remove}
          <BarPanel label="More" icon={MORE_ICON}>
            {layout}
            {look}
            {own}
            {copies}
            {save}
          </BarPanel>
        </>
      );
    return (
      <>
        {fill}
        {look}
        {own}
        <span className="mx-1 h-6 w-px bg-line" />
        {layout}
        {layout && <span className="mx-1 h-6 w-px bg-line" />}
        {rename}
        {save}
        {copies && <span className="mx-1 h-6 w-px bg-line" />}
        {copies}
      </>
    );
  }
  // A freeform shape can't become another type.
  const types = !isPath && !isLinked && (
    <div role="group" aria-label="Shape" className="flex items-center gap-0.5">
      {(["rect", "ellipse", "line", "text"] as const).map((t) => (
        <Tooltip
          key={t}
          label={SHAPE_NAMES[t]}
          detail={shape.type === t ? undefined : `Replace it with ${t === "ellipse" ? "an" : "a"} ${t === "text" ? "text box" : SHAPE_NAMES[t].toLowerCase()}`}
        >
          <button
            aria-label={SHAPE_NAMES[t]}
            className={BUTTON}
            aria-pressed={shape.type === t}
            disabled={disabled}
            onClick={() => onChange({ shapeType: t, ...retypedFields(shape, t) })}
          >
            <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
              {t === "rect" ? (
                <rect x="4" y="6" width="16" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
              ) : t === "ellipse" ? (
                <ellipse cx="12" cy="12" rx="8" ry="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
              ) : t === "line" ? (
                <path d="M5 19L19 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              ) : (
                <path d="M6 7V5h12v2M12 5v14M9 19h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </Tooltip>
      ))}
    </div>
  );
  const colour = (
    <Colours phone={phone !== null} now={isLine ? shape.stroke : shape.fill} disabled={disabled}>
      {isLine ? (
        <div role="radiogroup" aria-label="Line colour" className="flex max-w-full items-center">
          {swatches("stroke", "Default colour", SHAPE_LINE_COLORS)}
        </div>
      ) : (
        <div role="radiogroup" aria-label="Fill" className="flex max-w-full items-center">
          {swatches("fill", "No fill", SHAPE_FILLS, (c) => (c === "#1d1d1f" ? { textColor: "#ffffff", textColorName: null } : {}))}
        </div>
      )}
    </Colours>
  );
  const hasText = !isLine && !isPath;
  const textLook = hasText && !isLinked && (
    <>
      <Tooltip label="Text size">
        <select
          aria-label="Text size"
          className="h-8 cursor-pointer rounded-full border border-line bg-card px-2 text-sm"
          value={shape.fontSize}
          disabled={disabled}
          onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
        >
          {[...new Set([...SHAPE_FONT_SIZES, shape.fontSize])]
            .sort((a, b) => a - b)
            .map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
        </select>
      </Tooltip>
      <Tooltip label="Bold">
        <button
          className={BUTTON}
          aria-pressed={shape.fontWeight >= 600}
          aria-label="Bold"
          disabled={disabled}
          onClick={() => onChange({ fontWeight: shape.fontWeight >= 600 ? 400 : 700 })}
        >
          <span className="text-sm font-bold">B</span>
        </button>
      </Tooltip>
      <Tooltip label={`Aligned ${shape.align}`} detail="Click for the next way">
        <button
          className={BUTTON}
          aria-label={`Text aligned ${shape.align}; change`}
          disabled={disabled}
          onClick={() => onChange({ align: ALIGN_NEXT[shape.align] })}
        >
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={
                shape.align === "left"
                  ? "M4 6h16M4 10h10M4 14h16M4 18h10"
                  : shape.align === "center"
                    ? "M4 6h16M7 10h10M4 14h16M7 18h10"
                    : "M4 6h16M10 10h10M4 14h16M10 18h10"
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </Tooltip>
    </>
  );
  const editText = hasText && (
    <Tooltip label="Edit text" keys={["Enter"]} detail="Or double-click it">
      <button className={BUTTON} aria-label="Edit text" disabled={disabled} onClick={onEdit}>
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 20h4L19 9l-4-4L4 16z M13 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      </button>
    </Tooltip>
  );
  const reshapes = isPath && !isLinked;
  const editPoints = reshapes && (
    <Tooltip label="Edit points" keys={["Enter"]} detail="Move, add and delete its points. Or double-click it">
      <button className={BUTTON} aria-label="Edit points" aria-pressed={editingPoints} disabled={disabled} onClick={onEdit}>
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6.5 16.5l4-8M13.5 8.5l4 8" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="12" cy="6" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="5.5" cy="18.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="18.5" cy="18.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </button>
    </Tooltip>
  );
  const removePoint = reshapes && editingPoints && (
    <Tooltip label="Delete point" keys={["Delete"]} detail="Click a point first">
      <button className={BUTTON} aria-label="Delete point" disabled={disabled || !canDeletePoint} onClick={onDeletePoint}>
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="14" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M14.5 6.5h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
    </Tooltip>
  );
  const curve = reshapes && (
    <BarButton
      label={curveLabel}
      detail={curveDetail}
      onClick={onCurve}
      disabled={disabled || !curving.can}
      icon={
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d={curving.straightens ? "M4 18L12 6l8 12" : "M4 18C7 18 7 6 12 6s5 12 8 12"}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx="12" cy="6" r="2.2" fill="currentColor" />
        </svg>
      }
    />
  );
  const close = reshapes && !shape.starts && (
    <BarButton
      label={shape.closed ? "Open shape" : "Close shape"}
      detail={shape.closed ? "Take away the side from the last point to the first" : "Join the last point to the first, for a fill"}
      onClick={() => onChange({ ...closedFields(shape, !shape.closed), ...closedOutline(shape, !shape.closed) })}
      disabled={disabled || (!shape.closed && (shape.points?.length ?? 0) < 6)}
      icon={
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d={shape.closed ? "M5 18L8 6l11 3-2 9" : "M5 18L8 6l11 3-2 9z"}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      }
    />
  );
  const copies = component && <ComponentButtons options={component} disabled={disabled} />;
  if (phone)
    return (
      <>
        {colour}
        {editText || editPoints || look}
        {/* While its points are being changed, what that takes is at hand. */}
        {editingPoints && removePoint}
        {editingPoints && curve}
        {phone.remove}
        <BarPanel label="More" icon={MORE_ICON}>
          {types && <BarSection label="Type">{types}</BarSection>}
          {textLook && <BarSection label="Text">{textLook}</BarSection>}
          {(editText || editPoints) && look}
          {!editingPoints && curve}
          {close}
          {copies}
          {phone.order}
        </BarPanel>
      </>
    );
  return (
    <>
      {types}
      {types && <span className="mx-1 h-6 w-px bg-line" />}
      {colour}
      {(hasText || reshapes) && <span className="mx-1 h-6 w-px bg-line" />}
      {textLook}
      {editText}
      {editPoints}
      {removePoint}
      {curve}
      {close}
      {look}
      {copies && <span className="mx-1 h-6 w-px bg-line" />}
      {copies}
    </>
  );
}

/**
 * Whether a tool dropped at this point (client coordinates) lands on the canvas itself: not the
 * comments panel, a thread card, the map, the controls or the toolbar.
 */
export function overCanvas(x: number, y: number): boolean {
  const el = document.elementFromPoint(x, y);
  return (
    !!el?.closest('[role="region"][aria-label="Canvas"]') &&
    !el.closest('[role="toolbar"], [role="group"][aria-label="Canvas controls"], [role="group"][aria-label="Undo and redo"], canvas[role="img"]')
  );
}

/** The keys for each way to arrange: ⌘/Ctrl with ] or [, and ⌥ (Mac) or Shift for all the way. */
export const ARRANGE_KEYS: Record<Arrange, string[]> = MAC
  ? { front: ["⌥", "⌘", "]"], forward: ["⌘", "]"], backward: ["⌘", "["], back: ["⌥", "⌘", "["] }
  : { front: ["Ctrl", "Shift", "]"], forward: ["Ctrl", "]"], backward: ["Ctrl", "["], back: ["Ctrl", "Shift", "["] };

const ARRANGE_LABELS: Record<Arrange, string> = { front: "Bring to front", forward: "Bring forward", backward: "Send backward", back: "Send to back" };
const ARRANGE_ORDER: Arrange[] = ["front", "forward", "backward", "back"];

/** The four ways to move the selected item in the stack, those that would do nothing greyed out. */
function ArrangeMenu({
  arrange,
  onArrange,
  button,
  both = false,
}: {
  arrange: Record<Arrange, boolean> | null;
  onArrange: (to: Arrange) => void;
  button: string;
  /** Only all the way to the front or back, for several items. */
  both?: boolean;
}) {
  if (useNamed())
    return (
      <div role="group" aria-label="Arrange" className="-mt-px grid grid-cols-2 border-t border-line pt-1 first:mt-0 first:border-t-0 first:pt-0">
        {ARRANGE_ORDER.filter((to) => !both || to === "front" || to === "back").map((to) => (
          <button key={to} data-row className={ROW} disabled={!arrange?.[to]} onClick={() => onArrange(to)}>
            {ARRANGE_LABELS[to]}
          </button>
        ))}
      </div>
    );
  return (
    <BarMenu
      label="Arrange"
      detail={arrange ? "Bring the selected item forward or send it back" : "Select a note, diagram, widget or model first"}
      button={button}
      disabled={arrange === null}
      icon={
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 8l8-4 8 4-8 4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M4 12l8 4 8-4M4 16l8 4 8-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      }
    >
      {ARRANGE_ORDER.map((to) => (
        <button
          key={to}
          role="menuitem"
          disabled={!arrange?.[to]}
          onClick={() => onArrange(to)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-left whitespace-nowrap enabled:hover:bg-fg/5 disabled:cursor-default disabled:opacity-40"
        >
          {ARRANGE_LABELS[to]}
          <kbd className="font-sans text-xs text-muted">{ARRANGE_KEYS[to].join(MAC ? "" : "+")}</kbd>
        </button>
      ))}
    </BarMenu>
  );
}

const ALIGN_LABELS: Record<Align, string> = {
  left: "Align left edges",
  center: "Align centres across",
  right: "Align right edges",
  top: "Align top edges",
  middle: "Align middles down",
  bottom: "Align bottom edges",
};
/** Each alignment's picture: a guide line, and two bars lined up against it. */
const ALIGN_ICONS: Record<Align, string> = {
  left: "M4 3v18M7 7h11M7 14h7",
  center: "M12 3v18M6 7h12M8 14h8",
  right: "M20 3v18M6 7h11M10 14h7",
  top: "M3 4h18M7 7v11M14 7v7",
  middle: "M3 12h18M7 6v12M14 8v8",
  bottom: "M3 20h18M7 6v11M14 10v7",
};
const DISTRIBUTE_LABELS: Record<Distribute, string> = {
  horizontal: "Space out evenly across",
  vertical: "Space out evenly down",
};
const DISTRIBUTE_ICONS: Record<Distribute, string> = {
  horizontal: "M4 4v16M20 4v16M10 8v8M14 8v8",
  vertical: "M4 4h16M4 20h16M8 10h8M8 14h8",
};

/** A selection moves to the front or back together; one step forward or back isn't offered for several. */
const GROUP_ARRANGE: Record<Arrange, boolean> = { front: true, forward: false, backward: false, back: true };

/**
 * The bar for several selected items: how many, align and space them out, bring them to the
 * front or send them to the back together, and delete them. Each is one change, undone in one step.
 */
export function GroupToolbar({
  count,
  onAlign,
  onDistribute,
  onArrange,
  onFrame,
  onDelete,
  disabled,
}: {
  count: number;
  onAlign: (to: Align) => void;
  onDistribute: (axis: Distribute) => void;
  onArrange: (to: Arrange) => void;
  /** Adds a frame round them. */
  onFrame: () => void;
  onDelete: () => void;
  disabled: boolean;
}) {
  const phone = usePhone();
  const icon = (d: string) => (
    <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
  const align = (
    <>
      {ALIGNS.map((to) => (
        <Tooltip key={to} label={ALIGN_LABELS[to]}>
          <button className={BUTTON} onClick={() => onAlign(to)} disabled={disabled} aria-label={ALIGN_LABELS[to]}>
            {icon(ALIGN_ICONS[to])}
          </button>
        </Tooltip>
      ))}
    </>
  );
  const spaceOut = (
    <>
      {DISTRIBUTES.map((axis) => (
        <Tooltip key={axis} label={DISTRIBUTE_LABELS[axis]} detail={count < 3 ? "Select three or more items" : undefined}>
          <button className={BUTTON} onClick={() => onDistribute(axis)} disabled={disabled || count < 3} aria-label={DISTRIBUTE_LABELS[axis]}>
            {icon(DISTRIBUTE_ICONS[axis])}
          </button>
        </Tooltip>
      ))}
    </>
  );
  const arrangeThem = <ArrangeMenu arrange={disabled ? null : GROUP_ARRANGE} onArrange={onArrange} button={BUTTON} both />;
  const frame = (
    <Tooltip label="Frame them" detail="Add a frame round them, to move them together">
      <button className={BUTTON} onClick={onFrame} disabled={disabled} aria-label="Frame them">
        {icon("M7 3v18M17 3v18M3 7h18M3 17h18")}
      </button>
    </Tooltip>
  );
  const remove = (
    <Tooltip label={`Delete ${count} items`} keys={["Delete"]}>
      <button className={BUTTON} onClick={onDelete} disabled={disabled} aria-label={`Delete ${count} items`}>
        <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </Tooltip>
  );
  return (
    <div
      role="toolbar"
      aria-label="Selected items"
      className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-[20px] border border-line bg-card p-1 shadow-lg"
    >
      <span className="px-2 text-sm whitespace-nowrap text-muted" aria-live="polite">
        {count} selected
      </span>
      <span className="mx-1 h-6 w-px bg-line" />
      {phone ? (
        <>
          {frame}
          {remove}
          <BarPanel label="More" icon={MORE_ICON}>
            <BarSection label="Align" above>
              {align}
            </BarSection>
            <BarSection label="Space">{spaceOut}</BarSection>
            {arrangeThem}
          </BarPanel>
        </>
      ) : (
        <>
          {align}
          <span className="mx-1 h-6 w-px bg-line" />
          {spaceOut}
          <span className="mx-1 h-6 w-px bg-line" />
          {arrangeThem}
          {frame}
          {remove}
        </>
      )}
    </div>
  );
}
