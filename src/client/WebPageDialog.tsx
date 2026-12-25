import { useEffect, useId, useRef, useState } from "react";
import { CloseButton } from "./CloseButton.js";
import { btn, btnSecondary, field, hint } from "./ui.js";
import { PAGE_WIDTHS, pageAt, type PageFrom } from "./webPage.js";

interface Props {
  open: boolean;
  onSubmit: (from: PageFrom, width: number) => void;
  onClose: () => void;
}

/** Asks for a web page to add to the canvas: its address, a file or its code, and how wide to read it. */
export function WebPageDialog({ open, onSubmit, onClose }: Props) {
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
      // Keep keys and pastes inside the dialog from reaching the canvas and its shortcuts.
      onKeyDown={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && <PageForm titleId={titleId} onSubmit={onSubmit} onClose={onClose} />}
    </dialog>
  );
}

function PageForm({ titleId, onSubmit, onClose }: Omit<Props, "open"> & { titleId: string }) {
  // One of the three: giving another takes the last away.
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [size, setSize] = useState<keyof typeof PAGE_WIDTHS>("computer");
  const picker = useRef<HTMLInputElement>(null);
  /** Fetching the page at an address, or why that failed: shown here, so the address can be corrected. */
  const [fetching, setFetching] = useState(false);
  const [problem, setProblem] = useState("");
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const ready = !fetching && (file !== null || (address || code).trim() !== "");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    const width = PAGE_WIDTHS[size];
    if (!address.trim()) return onSubmit({ code: file ? await file.text() : code }, width);
    setFetching(true);
    setProblem("");
    try {
      const page = await pageAt(address);
      if (!gone.current) onSubmit(page, width);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "The page couldn't be fetched. Try again.");
    }
    setFetching(false);
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold">
          Add a web page
        </h2>
        <CloseButton label="Close" onClick={onClose} className="-mr-2" />
      </div>
      <p className={`${hint} mt-1`}>Its texts, boxes and pictures become items that everyone here can comment on and change.</p>
      <label className="mt-4 block text-sm font-medium" htmlFor={`${titleId}-address`}>
        Its address
      </label>
      <input
        id={`${titleId}-address`}
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        className={`${field} mt-1`}
        placeholder="https://example.com"
        aria-invalid={problem !== ""}
        aria-describedby={`${titleId}-problem`}
        readOnly={fetching}
        value={address}
        onChange={(e) => {
          setAddress(e.target.value);
          setProblem("");
          setCode("");
          setFile(null);
        }}
      />
      <p id={`${titleId}-problem`} role="alert" className="mt-1.5 text-sm text-danger empty:hidden">
        {problem}
      </p>
      <p className="mt-4 text-sm font-medium">Or its file</p>
      <div className="mt-1.5 flex min-w-0 items-center gap-3">
        <button type="button" className={`${btnSecondary} shrink-0`} onClick={() => picker.current?.click()}>
          Choose a file…
        </button>
        <span className="min-w-0 truncate text-sm text-muted">{file ? file.name : "An .html file"}</span>
        <input
          ref={picker}
          type="file"
          accept=".html,.htm,text/html"
          aria-label="Web page file"
          hidden
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setCode("");
            setAddress("");
            setProblem("");
            e.target.value = ""; // the same file can be chosen again
          }}
        />
      </div>
      <label className="mt-4 block text-sm font-medium" htmlFor={`${titleId}-code`}>
        Or paste its HTML
      </label>
      <textarea
        id={`${titleId}-code`}
        rows={3}
        spellCheck={false}
        autoComplete="off"
        className={`${field} mt-1 resize-none font-mono text-xs`}
        placeholder="<!doctype html>…"
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
          setAddress("");
          setProblem("");
          setFile(null);
        }}
      />
      <fieldset className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <legend className="mb-1.5 font-medium">As it looks on</legend>
        {(["computer", "phone"] as const).map((of) => (
          <label key={of} className="flex cursor-pointer items-center gap-1.5">
            <input type="radio" name={`${titleId}-size`} className="accent-accent" checked={size === of} onChange={() => setSize(of)} />
            {of === "computer" ? "A computer" : "A phone"}
          </label>
        ))}
      </fieldset>
      <p className={`${hint} mt-3`}>
        Fonts, shadows and videos aren't kept, and what a page's scripts make isn't shown. Everyone who can open this app can see it, so don't add a page with
        anything private.
      </p>
      <div className="mt-4 flex justify-end">
        <button type="submit" className={btn} disabled={!ready}>
          {fetching ? "Fetching…" : "Add page"}
        </button>
      </div>
    </form>
  );
}
