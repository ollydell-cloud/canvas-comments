import { type ReactNode, useEffect, useId, useRef } from "react";
import { btn, btnDanger, btnSecondary } from "./ui.js";

interface Props {
  open: boolean;
  title: string;
  /** What will happen, in plain words. */
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** The confirm button in red, for actions that can't be undone (default). */
  danger?: boolean;
  /** Another way to do it, beside the confirm button. */
  other?: { label: string; onClick: () => void };
}

/**
 * A modal confirmation, built on the native <dialog>: the browser traps focus inside it,
 * dims the page, and closes it with Escape. Cancel has focus first, so Enter doesn't
 * delete by accident.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, onConfirm, onCancel, danger = true, other }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      // Escape: let the dialog handle it (cancel event below), and don't let it reach the
      // window listeners that close the thread or drive the canvas.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      // A click on the backdrop lands on the <dialog> itself.
      onClick={(e) => e.target === e.currentTarget && onCancel()}
    >
      {open && (
        <>
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          <div id={bodyId} className="mt-2 flex flex-col gap-3 text-sm text-muted">
            {children}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={onCancel} autoFocus>
              Cancel
            </button>
            {other && (
              <button type="button" className={btnSecondary} onClick={other.onClick}>
                {other.label}
              </button>
            )}
            <button type="button" className={danger ? btnDanger : btn} onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
