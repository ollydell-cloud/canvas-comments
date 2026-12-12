import { useEffect, useState } from "react";
import type { UndoNotice } from "./useUndo.js";

export const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
/** The keys, as this computer shows them. */
export const UNDO_KEYS = MAC ? "⌘Z" : "Ctrl+Z";
export const REDO_KEYS = MAC ? "⇧⌘Z" : "Ctrl+Y";

interface Props {
  /** What the next undo or redo would take back or do again ("reply"), or null when there's none. */
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
  disabled: boolean;
  /** Beside the Add comment button at the top left, rather than in its place. */
  beside: boolean;
}

/** Undo and redo, at the top left of the canvas. */
export function UndoButtons({ undoLabel, redoLabel, onUndo, onRedo, disabled, beside }: Props) {
  const button = "grid size-9 cursor-pointer place-items-center text-fg hover:bg-bg disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div
      role="group"
      aria-label="Undo and redo"
      className={`absolute top-4 z-10 flex overflow-hidden rounded-lg border border-line bg-card shadow-sm ${beside ? "left-[3.75rem]" : "left-4"}`}
    >
      <button
        className={button}
        onClick={onUndo}
        disabled={disabled || !undoLabel}
        aria-label={undoLabel ? `Undo ${undoLabel}` : "Undo"}
        title={undoLabel ? `Undo ${undoLabel} (${UNDO_KEYS})` : "Nothing to undo"}
      >
        <ArrowIcon />
      </button>
      <span className="w-px bg-line" />
      <button
        className={button}
        onClick={onRedo}
        disabled={disabled || !redoLabel}
        aria-label={redoLabel ? `Redo ${redoLabel}` : "Redo"}
        title={redoLabel ? `Redo ${redoLabel} (${REDO_KEYS})` : "Nothing to redo"}
      >
        <ArrowIcon flip />
      </button>
    </div>
  );
}

function ArrowIcon({ flip = false }: { flip?: boolean }) {
  return (
    <svg className={`size-4 ${flip ? "-scale-x-100" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 14 4 9l5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * What the last undo or redo did ("Undid “reply”."), for a few seconds at the top of the canvas.
 * The live region is always there, so screen readers announce each new notice.
 */
export function UndoNoticeBar({ notice }: { notice: UndoNotice | null }) {
  const [hiddenId, setHiddenId] = useState(0);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setHiddenId(notice.id), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const shown = notice && notice.id !== hiddenId ? notice : null;
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 top-16 z-30 flex justify-center px-4">
      {shown && <p className="rounded-full border border-line bg-card px-4 py-1.5 text-sm shadow-lg">{shown.text}</p>}
    </div>
  );
}
