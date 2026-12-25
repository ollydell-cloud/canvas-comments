import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { canvasFileName } from "../shared/canvasFile.js";
import type { Canvas } from "../shared/protocol.js";
import { fetchCanvasFile, sendCanvasFile } from "./canvasFile.js";
import { CloseButton } from "./CloseButton.js";
import { btnSecondary } from "./ui.js";

/** What's happening with a file: `part` is how much is done, from 0 to 1. */
type FileWork = { doing: string; part: number } | { problem: string };

const reason = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

/**
 * How a file is getting on, in one place at the bottom of the page, over whatever is there: nothing moves for it. A problem
 * stays until it's closed.
 */
function FileNotice({ work, onClose }: { work: FileWork | null; onClose: () => void }) {
  const problem = work && "problem" in work;
  useEffect(() => {
    if (!problem) return;
    const escape = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [problem, onClose]);
  if (!work) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      {"problem" in work ? (
        <div
          role="alert"
          className="pointer-events-auto flex max-w-md items-start gap-2 rounded-md border border-danger bg-card py-2 pr-2 pl-3.5 text-[13px] shadow-lg"
        >
          <p className="min-w-0 self-center text-danger wrap-anywhere">{work.problem}</p>
          <CloseButton label="Close message" onClick={onClose} />
        </div>
      ) : (
        <p role="status" className="flex max-w-md min-w-64 flex-col gap-1.5 rounded-md border border-line bg-card px-3.5 py-2.5 text-[13px] shadow-lg">
          <span className="truncate">{work.doing}</span>
          <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-fg/10">
            <span className="block h-full origin-left bg-accent transition-transform" style={{ transform: `scaleX(${Math.max(0.03, work.part)})` }} />
          </span>
        </p>
      )}
    </div>,
    document.body,
  );
}

/** One piece of work with a file at a time, and its notice. */
export function useFileWork() {
  const [work, setWork] = useState<FileWork | null>(null);
  const busy = useRef(false);
  const close = useCallback(() => setWork(null), []);
  /** Does it, unless something is being done already. */
  const run = async (doing: string, task: (onPart: (part: number) => void) => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setWork({ doing, part: 0 });
    try {
      await task((part) => setWork({ doing, part }));
      setWork(null);
    } catch (err) {
      setWork({ problem: reason(err) });
    } finally {
      busy.current = false;
    }
  };
  return { run, notice: <FileNotice work={work} onClose={close} /> };
}

/** **Download as a file** in a canvas's ⋯ menu: what to call when it's chosen, and its notice. */
export function useCanvasDownload(canvas: Pick<Canvas, "id" | "name">) {
  const { run, notice } = useFileWork();
  const download = () =>
    void run(`Downloading “${canvas.name}”…`, async (onPart) => {
      const url = URL.createObjectURL(await fetchCanvasFile(canvas.id, onPart));
      const a = document.createElement("a");
      a.href = url;
      a.download = canvasFileName(canvas.name);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000); // a phone may ask first whether to save it
    });
  return { download, notice };
}

/** **Open a file…** on the dashboard: a canvas made from a file, opened once it's there. */
export function OpenFileButton({
  disabled,
  openCanvas,
  onOpened,
}: {
  disabled: boolean;
  openCanvas: (openId: string) => Promise<Canvas> | null;
  onOpened: (canvas: Canvas) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const { run, notice } = useFileWork();
  const open = (file: File) =>
    void run(`Opening ${file.name}…`, async (onPart) => {
      const made = openCanvas(await sendCanvasFile(file, onPart));
      if (!made) throw new Error("Not connected. Try again in a moment.");
      onOpened(await made);
    });
  return (
    <>
      <button className={btnSecondary} disabled={disabled} onClick={() => picker.current?.click()}>
        Open a file…
      </button>
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        aria-label="Canvas file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // the same file can be chosen again
          if (file) open(file);
        }}
      />
      {notice}
    </>
  );
}
