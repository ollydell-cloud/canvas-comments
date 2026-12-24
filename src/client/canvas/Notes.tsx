import { memo, use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LIMITS, NOTE_COLORS, NOTE_SIZE, type Note, type NoteColor } from "../../shared/protocol.js";
import type { CanvasItem } from "./items.js";
import { WorldContext } from "./world.js";
import { useDragCursor } from "../dragCursor.js";

/** Each note colour, as drawn. Light in both themes: the text on them is always dark. */
export const NOTE_HEX: Record<NoteColor, string> = {
  yellow: "#ffe58a",
  orange: "#ffc38a",
  pink: "#ffb8cc",
  purple: "#dcc8ff",
  blue: "#b9dcff",
  green: "#c3ebb3",
};
export const NOTE_NAMES: Record<NoteColor, string> = { yellow: "Yellow", orange: "Orange", pink: "Pink", purple: "Purple", blue: "Blue", green: "Green" };
export { NOTE_COLORS };

/** The tool a click on the canvas uses. */
export type Tool =
  | "comment"
  | "select"
  | "note"
  | "diagram"
  | "widget"
  | "model"
  | "checklist"
  | "video"
  | "image"
  | "shape"
  | "text"
  | "frame"
  | "pen"
  | "highlighter"
  | "eraser";

/** Notes as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function noteItems(notes: readonly Note[]): CanvasItem[] {
  return notes.map((n) => ({
    id: n.id,
    kind: "note",
    label: "Sticky note",
    text: n.text,
    color: NOTE_HEX[n.color],
    x: n.x,
    y: n.y,
    w: NOTE_SIZE,
    h: NOTE_SIZE,
  }));
}

/** Smaller text the more there is, so the most a note can hold still fits in it. */
const fontSize = (text: string) => (text.length <= 140 ? 15 : text.length <= 260 ? 13 : 11.5);

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** Typing is saved this long after the last key, and when the note is left. */
const SAVE_AFTER_MS = 700;

export interface NoteHandlers {
  /** Selects a note (null: none). */
  onSelect: (id: string | null) => void;
  onEdit: (id: string) => void;
  onStopEdit: (id: string) => void;
  /** Moves a note; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  /** Saves typing; `session` makes one editing session one undo step. */
  onText: (id: string, text: string, session: string) => void;
  /** A click on a note with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends NoteHandlers {
  notes: readonly Note[];
  tool: Tool;
  selectedId: string | null;
  editing: { noteId: string; session: string } | null;
  /** Locked by someone else, or not connected: notes can't be changed. */
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here, and clicks go through them. */
  lockedIds: ReadonlySet<string>;
  /** Each note's and diagram's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's sticky notes, in world space, above the template's items and below the pins; stacked with the diagrams by `layers`. */
export function NotesLayer({ notes, selectedId, editing, layers, lockedIds, ...rest }: LayerProps) {
  return (
    <>
      {notes.map((note) => (
        <NoteView
          key={note.id}
          note={note}
          selected={note.id === selectedId}
          session={editing?.noteId === note.id ? editing.session : null}
          layer={layers.get(note.id) ?? 0}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(note.id)}
          locked={lockedIds.has(note.id)}
        />
      ))}
    </>
  );
}

interface ViewProps extends NoteHandlers {
  note: Note;
  layer: number;
  selected: boolean;
  /** Set while the note is being edited. */
  session: string | null;
  tool: Tool;
  readOnly: boolean;
  locked: boolean;
}

const NoteView = memo(function NoteView({
  note,
  layer,
  selected,
  session,
  tool,
  readOnly,
  locked,
  onSelect,
  onEdit,
  onStopEdit,
  onMove,
  onText,
  onComment,
}: ViewProps) {
  const world = use(WorldContext);
  /** Where the note is shown while it's dragged, and until the server has the move. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const editing = session !== null;
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? note.x;
  const y = dragAt?.y ?? note.y;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editing || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - note.x, y: grab.y - note.y }, at: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly) return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = world.place(at.x - p.grab.x, at.y - p.grab.y);
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.at) {
      const sent = onMove(note.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null)); // by then the note has its new place (or kept its old one)
      onSelect(note.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") {
      const at = world.toWorld(e.clientX, e.clientY);
      onComment({ ...at, zoom: world.zoom() });
    } else {
      onSelect(note.id);
    }
  };

  const text = note.text;
  return (
    <div
      data-no-pan
      data-note={note.id}
      data-locked={locked || undefined}
      role="group"
      aria-label={`Sticky note${text ? `: ${text}` : ", empty"}`}
      tabIndex={editing ? -1 : 0}
      className={`absolute top-0 left-0 flex touch-none flex-col rounded-md p-4 text-[#2b2b2b] shadow-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected || editing ? "ring-2 ring-accent" : ""
      } ${dragAt ? "shadow-xl" : ""} ${editing || readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{
        width: NOTE_SIZE,
        height: NOTE_SIZE,
        backgroundColor: NOTE_HEX[note.color],
        transform: `translate(${x}px, ${y}px) rotate(-1deg)`,
        zIndex: layer,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => !readOnly && onEdit(note.id)}
      // Keyboard: Tab selects a note (Enter then edits it, Delete deletes it).
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(note.id)}
    >
      {editing ? (
        <NoteEditor key={session} note={note} session={session} onText={onText} onStopEdit={onStopEdit} />
      ) : (
        <p className="min-h-0 flex-1 overflow-hidden leading-snug break-words whitespace-pre-wrap" style={{ fontSize: fontSize(text) }}>
          {text || (!readOnly && <span className="text-[#2b2b2b]/45">Double-click to write</span>)}
        </p>
      )}
    </div>
  );
});

/** The note's text box while editing: typing is saved as you go, and when you leave it. */
function NoteEditor({ note, session, onText, onStopEdit }: { note: Note; session: string } & Pick<NoteHandlers, "onText" | "onStopEdit">) {
  const [text, setText] = useState(note.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; text: string } | null>(null);
  const saved = useRef(note.text);

  const flush = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    if (p.text !== saved.current) {
      saved.current = p.text;
      onText(note.id, p.text, session);
    }
  };
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });

  // Before it's drawn: a letter typed sooner would be a shortcut, and N adds another note.
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, []);
  useEffect(() => () => flushRef.current(), []); // leaving with unsaved typing: save it

  const change = (value: string) => {
    setText(value);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { text: value, timer: setTimeout(() => flushRef.current(), SAVE_AFTER_MS) };
  };

  return (
    <textarea
      ref={ref}
      aria-label="Sticky note text"
      value={text}
      maxLength={LIMITS.noteTextMax}
      onChange={(e) => change(e.target.value)}
      onBlur={() => {
        flush();
        onStopEdit(note.id);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className="min-h-0 flex-1 resize-none bg-transparent leading-snug break-words outline-none placeholder:text-[#2b2b2b]/45"
      style={{ fontSize: fontSize(text) }}
      placeholder="Write something…"
    />
  );
}
