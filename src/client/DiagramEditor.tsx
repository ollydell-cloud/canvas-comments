import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { type Diagram, LIMITS } from "../shared/protocol.js";
import { diagramTitle } from "../shared/diagramTitle.js";
import { DrawnDiagram, useDrawn } from "./canvas/Diagrams.js";
import { drawDiagram, fileNameFor, frameSize } from "./canvas/mermaid.js";
import { CloseButton } from "./CloseButton.js";
import { useTheme } from "./theme.js";
import { Tooltip } from "./Tooltip.js";
import { btnLinkDanger, btnSecondary, field, hint } from "./ui.js";

/** Typing is saved this long after the last key, and when the editor closes. */
const SAVE_AFTER_MS = 700;
/** The preview is redrawn this long after the last key. */
const PREVIEW_AFTER_MS = 250;
const SIZE_LIMITS = { min: LIMITS.diagramSizeMin, max: 1600 };

interface Props {
  diagram: Diagram;
  /** One editing session is one undo step. */
  session: string;
  readOnly: boolean;
  /** Saves the text, and the frame's size for its drawing when it can be drawn. */
  onSave: (id: string, fields: { source: string; w?: number; h?: number }, session: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/** Saves a diagram's text as a .mmd file. */
export function downloadDiagram(source: string): void {
  const url = URL.createObjectURL(new Blob([source], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileNameFor(diagramTitle(source));
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The sample diagrams in samples/mermaid/, to start from: each is its own small file, fetched
 * when chosen. The invalid one is for testing, so it isn't offered.
 */
const SAMPLE_FILES = import.meta.glob<string>(["../../samples/mermaid/*.mmd", "!**/*invalid*"], { query: "?raw", import: "default" });
/** Names that don't come out of the file name well. */
const SAMPLE_NAMES: Record<string, string> = { er: "Entity relationship", mindmap: "Mind map" };
/** "../../samples/mermaid/03-decisions.mmd" → "Decisions". */
const sampleName = (file: string) => {
  const key = file.replace(/^.*\/(\d+-)?|\.mmd$/g, "");
  if (SAMPLE_NAMES[key]) return SAMPLE_NAMES[key];
  const words = key.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
export const SAMPLES = Object.keys(SAMPLE_FILES)
  .sort()
  .map((file) => ({ file, name: sampleName(file) }));

/** The dashboard's select style: the browser's own arrow sits against the edge, so draw one with room around it. */
function SelectArrow() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="pointer-events-none absolute top-1/2 right-3 size-3 -translate-y-1/2 text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 4.5l3 3 3-3" />
    </svg>
  );
}

/** A sample's thumbnail, made by `npm run sample-previews` into public/samples/mermaid/. */
const thumbnailOf = (file: string) => `/samples/mermaid/${file.replace(/^.*\//, "").replace(/\.mmd$/, ".webp")}`;

/**
 * Start from a sample: a menu of the samples, each with its thumbnail. Choosing one replaces the
 * text (undo takes it back with the rest of the session). A menu, not a <select>: options can't
 * hold pictures.
 */
function SamplePicker({ onPick }: { onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  };
  // Opening focuses the first sample; a press outside closes the menu.
  const focusFirst = useEffectEvent(() => menu.current?.querySelector("button")?.focus({ preventScroll: true }));
  const onPressOutside = useEffectEvent((e: PointerEvent) => {
    const target = e.target as Node;
    if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
  });
  useEffect(() => {
    if (!open) return;
    focusFirst();
    const outside = (e: PointerEvent) => onPressOutside(e);
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const pick = (file: string) => {
    close(true);
    const load = SAMPLE_FILES[file];
    if (load) void load().then(onPick);
  };

  return (
    <div className="relative">
      <Tooltip label="Start from a sample" detail="Replaces the text. Undo brings it back">
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((o) => !o)}
          className={`${field} relative w-auto cursor-pointer py-1 pr-9 text-left text-sm whitespace-nowrap`}
        >
          Start from a sample…
          <SelectArrow />
        </button>
      </Tooltip>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="group"
          aria-label="Samples"
          className="absolute top-full right-0 z-10 mt-1 grid max-h-[min(30rem,calc(100dvh-8rem))] w-[22rem] grid-cols-2 gap-2 overflow-y-auto rounded-lg border border-line bg-card p-2 shadow-xl"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // Close the menu, not the editor.
            e.preventDefault();
            e.stopPropagation();
            close(true);
          }}
        >
          {SAMPLES.map((s) => (
            <button
              key={s.file}
              type="button"
              onClick={() => pick(s.file)}
              className="flex cursor-pointer flex-col gap-1 rounded-md p-1.5 text-left text-xs hover:bg-bg focus-visible:outline-2 focus-visible:outline-accent"
            >
              <img src={thumbnailOf(s.file)} alt="" width={160} height={100} className="aspect-[8/5] w-full rounded border border-line bg-white object-cover" />
              <span className="font-medium">{s.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** How long "Copied" shows after copying. */
const COPIED_MS = 1500;

/**
 * Copies the text, at the top right of the text panel. Shown while the pointer is over the panel
 * or anything in it has the focus (so the keyboard reaches it too), and while it says "Copied".
 */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () => {
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      },
      () => {}, // no clipboard access: nothing to show
    );
  };
  return (
    <div className={`absolute top-2 right-3 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${copied ? "opacity-100" : "opacity-0"}`}>
      <Tooltip label={copied ? "Copied" : "Copy to clipboard"} detail={copied ? undefined : "The diagram's Mermaid text"}>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Copied" : "Copy Mermaid text to clipboard"}
          className="grid size-8 cursor-pointer place-items-center rounded-md border border-line bg-card text-muted shadow-sm hover:text-fg"
        >
          <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
            {copied ? (
              <path d="M5 12l5 5L19 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <>
                <rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </>
            )}
          </svg>
        </button>
      </Tooltip>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </div>
  );
}

/**
 * A diagram's Mermaid text beside a live preview, in a modal on the native <dialog>. Typing is
 * saved as it goes; the frame on the canvas takes the drawing's size.
 */
export function DiagramEditor({ diagram, session, readOnly, onSave, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const helpId = useId();
  const theme = useTheme();
  const [text, setText] = useState(diagram.source);
  const [previewText, setPreviewText] = useState(diagram.source);
  const drawn = useDrawn(previewText, theme);
  const timers = useRef<{ save?: ReturnType<typeof setTimeout>; preview?: ReturnType<typeof setTimeout> }>({});
  const pending = useRef<string | null>(null);
  const saved = useRef(diagram.source);

  const flush = () => {
    clearTimeout(timers.current.save);
    const source = pending.current;
    pending.current = null;
    if (source === null || source === saved.current || readOnly) return;
    saved.current = source;
    // The frame takes the drawing's size; text Mermaid can't draw keeps the old size.
    void drawDiagram(source, theme).then((result) => {
      const size = "error" in result ? {} : frameSize(result, SIZE_LIMITS);
      onSave(diagram.id, { source, ...size }, session);
    });
  };
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    box.current?.focus({ preventScroll: true });
    const t = timers.current;
    return () => {
      clearTimeout(t.preview);
      flushRef.current(); // closing with unsaved typing: save it
    };
  }, []);

  const change = (value: string) => {
    setText(value);
    pending.current = value;
    clearTimeout(timers.current.save);
    clearTimeout(timers.current.preview);
    timers.current.save = setTimeout(() => flushRef.current(), SAVE_AFTER_MS);
    timers.current.preview = setTimeout(() => setPreviewText(value), PREVIEW_AFTER_MS);
  };

  const title = diagramTitle(text);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto flex h-[min(40rem,calc(100dvh-2rem))] w-[min(64rem,calc(100vw-2rem))] flex-col rounded-xl border border-line bg-card p-0 text-fg shadow-2xl backdrop:bg-black/40"
      // Keep keys inside the dialog from reaching the canvas and playback listeners.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Browsers may also close it themselves (a second Escape skips "cancel"): close it here too.
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 id={titleId} className="min-w-0 truncate text-base font-semibold">
          {title ? `Diagram · ${title}` : "Diagram"}
          {readOnly && <span className="ml-2 text-sm font-normal text-muted">(read only)</span>}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {!readOnly && (
            <SamplePicker
              onPick={(sample) => {
                change(sample);
                setPreviewText(sample); // draw it straight away
              }}
            />
          )}
          <CloseButton label="Close diagram" onClick={onClose} className="-mr-2" />
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1">
        <div className="group relative flex min-h-0 flex-col border-b border-line md:border-r md:border-b-0">
          <label htmlFor={`${titleId}-text`} className="sr-only">
            Mermaid text
          </label>
          <textarea
            id={`${titleId}-text`}
            ref={box}
            value={text}
            readOnly={readOnly}
            maxLength={LIMITS.diagramSourceMax}
            spellCheck={false}
            wrap="off"
            aria-describedby={helpId}
            onChange={(e) => change(e.target.value)}
            className="min-h-0 flex-1 resize-none bg-bg p-4 pr-12 font-mono text-[13px] leading-relaxed outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          />
          <CopyButton text={text} />
        </div>
        <div className="min-h-0 overflow-auto p-4" aria-label="Preview" role="region">
          <DrawnDiagram drawn={drawn} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
        <p id={helpId} className={hint}>
          Write in{" "}
          <a className="underline hover:text-accent" href="https://mermaid.js.org/intro/syntax-reference.html" target="_blank" rel="noopener">
            Mermaid<span className="sr-only"> (opens in a new tab)</span>
          </a>
          . Saved as you type.
        </p>
        <div className="flex items-center gap-3">
          {!readOnly && (
            <button type="button" className={btnLinkDanger} onClick={() => onDelete(diagram.id)}>
              Delete diagram
            </button>
          )}
          <Tooltip label="Download .mmd" detail="The diagram's Mermaid text, as a file">
            <button type="button" className={btnSecondary} onClick={() => downloadDiagram(text)}>
              Download .mmd
            </button>
          </Tooltip>
        </div>
      </div>
    </dialog>
  );
}
