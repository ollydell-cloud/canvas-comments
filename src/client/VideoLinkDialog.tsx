import { useEffect, useId, useRef, useState } from "react";
import { LIMITS } from "../shared/protocol.js";
import { parseVideoLink, videoName } from "../shared/video.js";
import { CloseButton } from "./CloseButton.js";
import { btn, btnSecondary, field, hint } from "./ui.js";

interface Props {
  open: boolean;
  /** "Add a video", or "Change the video's link" for the selected one. */
  title: string;
  /** The link to start with: the selected video's, or empty. */
  initial: string;
  onSubmit: (url: string) => void;
  onClose: () => void;
}

/**
 * Asks for a video's link, in a modal on the native <dialog>: says which site it is as it's typed,
 * and refuses links that aren't to a video the canvas can play (the server checks again).
 */
export function VideoLinkDialog({ open, title, initial, onSubmit, onClose }: Props) {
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
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      // Keep keys and pastes inside the dialog from reaching the canvas and its shortcuts.
      onKeyDown={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Only while open, so each opening starts afresh from `initial`. */}
      {open && <LinkForm titleId={titleId} title={title} initial={initial} onSubmit={onSubmit} onClose={onClose} />}
    </dialog>
  );
}

function LinkForm({ titleId, title, initial, onSubmit, onClose }: Omit<Props, "open"> & { titleId: string }) {
  const hintId = useId();
  const [text, setText] = useState(initial);
  const [tried, setTried] = useState(false);
  const source = parseVideoLink(text, LIMITS.videoUrlMax);
  const problem = text.trim() === "" ? "Paste a link to a video." : source ? null : "That isn't a link to a video this canvas can play.";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (source) onSubmit(source.url);
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <CloseButton label="Close" onClick={onClose} className="-mr-2" />
      </div>
      <label className="mt-3 block text-sm font-medium" htmlFor={`${titleId}-url`}>
        Link
      </label>
      <input
        id={`${titleId}-url`}
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        className={`${field} mt-1`}
        placeholder="https://www.youtube.com/watch?v=…"
        value={text}
        maxLength={LIMITS.videoUrlMax}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={hintId}
        aria-invalid={tried && !!problem}
      />
      <p id={hintId} className={`mt-1.5 min-h-[1rem] ${tried && problem ? "text-xs text-danger" : hint}`} aria-live="polite">
        {source ? `${videoName(source)} ✓` : tried && problem ? problem : "YouTube, Vimeo, Loom or Google Drive, or a link to a video file (.mp4, .webm)."}
      </p>
      <p className={`${hint} mt-3`}>
        Only the link is saved: the video plays from its site, for each person on their own. A Google Drive video plays only for people the file is shared with.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btnSecondary} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={btn}>
          {initial ? "Change" : "Add video"}
        </button>
      </div>
    </form>
  );
}
