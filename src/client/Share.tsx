import { type FocusEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { canvasPath } from "./route.js";
import { btn, btnSecondary, field, hint } from "./ui.js";
import { Tooltip } from "./Tooltip.js";
import { CloseButton } from "./CloseButton.js";

interface Props {
  canvasId: string;
  canvasName: string;
  locked: boolean;
}

/** `&`, `<` and `"` escaped, for an HTML attribute. */
const attr = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** HTML that shows the canvas in another page. */
export function embedCode(url: string, name: string): string {
  return `<iframe src="${attr(url)}" title="${attr(name)} · Canvas Comments" width="960" height="600" style="border:0;max-width:100%" allow="fullscreen; clipboard-write" loading="lazy"></iframe>`;
}

/** Touch-first devices, where the system share sheet is what people expect. */
const prefersNativeShare = () => typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;

/**
 * **Share** in the canvas's header. On phones and tablets it opens the system share sheet
 * straight away. Elsewhere, or if that fails, a dialog: the link to copy (or to share with the
 * system's sheet, where the browser has one), and code to embed the canvas in another page.
 */
export function ShareButton({ canvasId, canvasName, locked }: Props) {
  const [open, setOpen] = useState(false);
  const url = new URL(canvasPath(canvasId), location.origin).href;

  const share = () => {
    if (!prefersNativeShare()) return setOpen(true);
    navigator.share({ title: canvasName, url }).catch((err: unknown) => {
      // Closing the sheet is a choice, not an error; anything else falls back to the dialog.
      if (!(err instanceof DOMException && err.name === "AbortError")) setOpen(true);
    });
  };

  return (
    <>
      <Tooltip side="bottom" label="Share this canvas" detail="Copy its link, share it from your device, or embed it in a page">
        <button className={btn} onClick={share} aria-haspopup="dialog">
          Share
        </button>
      </Tooltip>
      <ShareDialog open={open} url={url} name={canvasName} locked={locked} onClose={() => setOpen(false)} />
    </>
  );
}

function ShareDialog({ open, url, name, locked, onClose }: { open: boolean; url: string; name: string; locked: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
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
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      // Keep Escape and keys away from the canvas's shortcuts; the dialog handles Escape itself.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="truncate text-base font-semibold">
              Share “{name}”
            </h2>
            <CloseButton label="Close sharing" onClick={onClose} autoFocus className="-mr-2" />
          </div>
          <CopyField
            label="Link"
            value={url}
            copyLabel="Copy link"
            note={
              locked
                ? "Anyone with the link can open the canvas and read its comments. It's locked, so only you can change it."
                : "Anyone with the link can open the canvas, read its comments and add their own."
            }
            extra={
              typeof navigator.share === "function" && (
                <button type="button" className={btnSecondary} onClick={() => navigator.share({ title: name, url }).catch(() => {})}>
                  Share via…
                </button>
              )
            }
          />
          <CopyField
            label="Embed"
            value={embedCode(url, name)}
            copyLabel="Copy code"
            multiline
            note="Paste this HTML into a web page to show the canvas there. People viewing it choose a name first, as they do here."
          />
        </div>
      )}
    </dialog>
  );
}

interface CopyFieldProps {
  label: string;
  value: string;
  copyLabel: string;
  note: string;
  multiline?: boolean;
  extra?: ReactNode;
}

/** A read-only box with a copy button that says when it worked. */
function CopyField({ label, value, copyLabel, note, multiline = false, extra }: CopyFieldProps) {
  const id = useId();
  const noteId = useId();
  const box = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (result !== "copied") return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  const copy = () => {
    navigator.clipboard.writeText(value).then(
      () => setResult("copied"),
      () => {
        // No clipboard (an insecure page, or refused): select it, for the person to copy.
        box.current?.focus({ preventScroll: true });
        box.current?.select();
        setResult("failed");
      },
    );
  };

  const shared = {
    id,
    readOnly: true,
    value,
    "aria-describedby": noteId,
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.currentTarget.select(),
  };
  const boxClass = `${field} font-mono text-xs`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {multiline ? <textarea ref={box} {...shared} rows={3} className={`${boxClass} resize-none`} /> : <input ref={box} {...shared} className={boxClass} />}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={copy}>
          {copyLabel}
        </button>
        {extra}
        {/* Reserved line: the result appearing doesn't move anything. */}
        <span role="status" className="min-h-5 text-[13px] text-muted">
          {result === "copied" ? "Copied" : result === "failed" ? "Couldn't copy: it's selected, so press Ctrl+C or ⌘C." : ""}
        </span>
      </div>
      <p id={noteId} className={hint}>
        {note}
      </p>
    </div>
  );
}
