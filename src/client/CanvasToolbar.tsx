import { useRef, useState } from "react";
import { type Diagram, NOTE_COLORS, type Note, type NoteColor } from "../shared/protocol.js";
import { NOTE_HEX, NOTE_NAMES, type Tool } from "./canvas/Notes.js";
import { useDragCursor } from "./dragCursor.js";
import { Tooltip } from "./Tooltip.js";

interface Props {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** The colour new notes get, shown when no note is selected. */
  color: NoteColor;
  /** Sets the colour of the selected note, or of new notes when none is. */
  onColor: (color: NoteColor) => void;
  selectedNote: Note | null;
  selectedDiagram: Diagram | null;
  /** Deletes the selected note or diagram. */
  onDelete: () => void;
  onEditDiagram: (id: string) => void;
  onDownloadDiagram: (source: string) => void;
  disabled: boolean;
  /**
   * Adds a note or comment: where a tool was dragged to and dropped (client coordinates), or in
   * the centre of the view when its button is used from the keyboard.
   */
  onPlace: (tool: Placeable, where: { x: number; y: number } | "centre") => void;
}

/** Tools that can be dragged onto the canvas. */
export type Placeable = "note" | "diagram" | "comment";
const placeable = (tool: Tool): tool is Placeable => tool !== "select";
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
    title: "Select and move notes and diagrams. Drag the canvas to pan",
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
    tool: "comment",
    label: "Comment",
    key: "C",
    title: "Click where it goes, or drag it onto the canvas",
    icon: <path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  },
];

/**
 * The canvas's tools, at the bottom centre: select, sticky note and comment, the note colours and
 * deleting the selected note. Always the same width, so nothing moves as a note is selected.
 */
export function CanvasToolbar({
  tool,
  onTool,
  color,
  onColor,
  selectedNote,
  selectedDiagram,
  onDelete,
  onEditDiagram,
  onDownloadDiagram,
  disabled,
  onPlace,
}: Props) {
  const shown = selectedNote?.color ?? color;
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
  const button =
    "grid size-9 cursor-pointer place-items-center rounded-full text-fg hover:bg-bg aria-pressed:bg-accent aria-pressed:text-white disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div role="toolbar" aria-label="Canvas tools" className="flex items-center gap-1 rounded-full border border-line bg-card p-1 shadow-lg">
      {TOOLS.map((t) => (
        <Tooltip key={t.tool} label={t.label} keys={[t.key]} detail={t.title}>
          <button
            className={`${button} ${placeable(t.tool) ? "touch-none" : ""}`}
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
      <span className="mx-1 h-6 w-px bg-line" />
      {/* The colours, or a selected diagram's actions: the same width, so the bar doesn't move. */}
      <div className="flex w-[11.75rem] items-center justify-center gap-1">
        {selectedDiagram ? (
          <>
            <Tooltip label="Edit diagram" keys={["Enter"]} detail="Or double-click it">
              <button className={button} onClick={() => onEditDiagram(selectedDiagram.id)} aria-label="Edit diagram">
                <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 20h4L19 9l-4-4L4 16z M13 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                </svg>
              </button>
            </Tooltip>
            <Tooltip label="Download .mmd" detail="The diagram's Mermaid text, as a file">
              <button className={button} onClick={() => onDownloadDiagram(selectedDiagram.source)} aria-label="Download diagram as .mmd">
                <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </Tooltip>
          </>
        ) : (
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
        )}
      </div>
      <span className="mx-1 h-6 w-px bg-line" />
      <Tooltip
        label={selectedDiagram ? "Delete diagram" : "Delete note"}
        keys={["Delete"]}
        detail={selectedNote || selectedDiagram ? undefined : "Select a note or diagram first"}
      >
        <button
          className={button}
          onClick={onDelete}
          disabled={disabled || !(selectedNote || selectedDiagram)}
          aria-label={selectedDiagram ? "Delete diagram" : "Delete note"}
        >
          <svg className="size-[18px]" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </Tooltip>
      {ghost && (
        // What will be added, under the pointer while dragging. Not hit by the pointer, so the drop finds the canvas.
        <div
          className={`pointer-events-none fixed top-0 left-0 z-50 transition-opacity ${ghost.ok ? "" : "opacity-40"}`}
          style={{ transform: `translate(${ghost.x}px, ${ghost.y}px)` }}
          aria-hidden="true"
        >
          {ghost.tool === "diagram" ? (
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

/**
 * Whether a tool dropped at this point (client coordinates) lands on the canvas itself: not the
 * comments panel, a thread card, the map, the controls or the toolbar.
 */
export function overCanvas(x: number, y: number): boolean {
  const el = document.elementFromPoint(x, y);
  return (
    !!el?.closest('[role="region"][aria-label="Canvas"]') && !el.closest('[role="toolbar"], [role="group"][aria-label="Canvas controls"], canvas[role="img"]')
  );
}
