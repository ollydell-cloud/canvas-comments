import { useEffect, useState } from "react";
import { Tooltip } from "./Tooltip.js";
import type { UndoNotice } from "./useUndo.js";

export const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
/** The keys, as this computer shows them. */
const UNDO_KEYS = MAC ? ["⌘", "Z"] : ["Ctrl", "Z"];
const REDO_KEYS = MAC ? ["⇧", "⌘", "Z"] : ["Ctrl", "Y"];

interface Props {
  /** What the next undo or redo would take back or do again ("reply"), or null when there's none. */
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
  disabled: boolean;
}

/** Undo and redo, under the canvas's tools at its left (App.tsx places them): one above the other, or side by side on upright phones, to leave the tools room. */
export function UndoButtons({ undoLabel, redoLabel, onUndo, onRedo, disabled }: Props) {
  const button =
    "grid size-9 compact:size-8 low:size-7 cursor-pointer place-items-center rounded-full text-fg hover:bg-bg disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div
      role="group"
      aria-label="Undo and redo"
      className="flex flex-col compact:flex-row short:flex-col overflow-hidden rounded-full border border-line bg-card p-1 shadow-lg"
    >
      <Tooltip side="right" label={undoLabel ? `Undo ${undoLabel}` : "Nothing to undo"} keys={UNDO_KEYS}>
        <button className={button} onClick={onUndo} disabled={disabled || !undoLabel} aria-label={undoLabel ? `Undo ${undoLabel}` : "Undo"}>
          <ArrowIcon />
        </button>
      </Tooltip>
      <span className="mx-2 h-px bg-line compact:mx-0 compact:my-2 compact:h-auto compact:w-px short:mx-2 short:my-0 short:h-px short:w-auto" />
      <Tooltip side="right" label={redoLabel ? `Redo ${redoLabel}` : "Nothing to redo"} keys={REDO_KEYS}>
        <button className={button} onClick={onRedo} disabled={disabled || !redoLabel} aria-label={redoLabel ? `Redo ${redoLabel}` : "Redo"}>
          <ArrowIcon flip />
        </button>
      </Tooltip>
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
