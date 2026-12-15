import { useEffect, useId, useRef, useState } from "react";
import { MODEL_ASSETS, MODEL_CATEGORIES, type ModelAsset, type ModelCategory, modelUrl } from "../shared/modelLibrary.js";
import { CloseButton } from "./CloseButton.js";
import { field } from "./ui.js";
import { TOUCH } from "./media.js";

/** A library model's picture, made by scripts/model-previews.mjs. */
export const previewUrl = (id: string) => `/models/${encodeURIComponent(id)}.webp`;

/** Library models matching a search: by name, category, description or tags. */
export function searchModels(query: string, category: ModelCategory | null = null): ModelAsset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return MODEL_ASSETS.filter(
    (a) =>
      (!category || a.category === category) && words.every((w) => [a.name, a.category, a.about, ...a.tags].some((text) => text.toLowerCase().includes(w))),
  );
}

interface Props {
  open: boolean;
  /** "Add a 3D model", or "Change the model" for a selected one. */
  title: string;
  /** The model shown as chosen. */
  current: string | null;
  onPick: (assetId: string) => void;
  onClose: () => void;
}

/** The 3D model library: every model by category, searchable, with a picture of each. A modal on the native <dialog>. */
export function ModelBrowser({ open, title, current, onPick, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ModelCategory | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // Not on touch screens, where it would open the keyboard over the models.
      if (!window.matchMedia(TOUCH).matches) search.current?.focus({ preventScroll: true });
    } else if (!open && el.open) el.close();
  }, [open]);

  const found = searchModels(query, category);
  const pill = "h-7 shrink-0 cursor-pointer rounded-full border px-3 text-xs";
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto flex h-[min(40rem,calc(100dvh-2rem))] w-[min(46rem,calc(100vw-2rem))] flex-col rounded-xl border border-line bg-card p-0 text-fg shadow-2xl backdrop:bg-black/40 [&:not([open])]:hidden"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <>
          <div className="flex flex-col gap-3 border-b border-line p-4 pb-3">
            <div className="flex items-center justify-between gap-3">
              <h2 id={titleId} className="text-base font-semibold">
                {title}
              </h2>
              <CloseButton label="Close the model library" onClick={onClose} className="-mr-2" />
            </div>
            <input
              ref={search}
              type="search"
              className={field}
              placeholder="Find a model: cube, knot, vase…"
              aria-label="Find a model"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div role="radiogroup" aria-label="Category" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
              {[null, ...MODEL_CATEGORIES].map((c) => (
                <button
                  key={c ?? "all"}
                  role="radio"
                  aria-checked={category === c}
                  onClick={() => setCategory(c)}
                  className={`${pill} ${category === c ? "border-accent bg-accent text-white" : "border-line text-fg hover:border-accent"}`}
                >
                  {c ?? "All"}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pt-3">
            {found.length === 0 && <p className="py-10 text-center text-sm text-muted">No models match “{query}”.</p>}
            {(category ? [category] : MODEL_CATEGORIES).map((c) => {
              const models = found.filter((a) => a.category === c);
              if (!models.length) return null;
              return (
                <section key={c} className="mb-4" aria-label={c}>
                  <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{c}</h3>
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2">
                    {models.map((a) => (
                      <li key={a.id}>
                        <button
                          onClick={() => onPick(a.id)}
                          aria-current={a.id === current ? "true" : undefined}
                          aria-description={a.about}
                          className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-lg border border-line bg-bg p-2 text-center hover:border-accent aria-[current]:border-accent aria-[current]:ring-1 aria-[current]:ring-accent"
                        >
                          <img src={previewUrl(a.id)} alt="" className="aspect-square w-full max-w-24" loading="lazy" draggable={false} />
                          <span className="w-full truncate text-xs font-medium">{a.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
          <p className="border-t border-line px-4 py-2.5 text-xs text-muted">
            {MODEL_ASSETS.length} models, as glTF 2.0 files you can download and open in other 3D apps:{" "}
            <a className="hover:text-accent" href={modelUrl(current ?? "cube")} download>
              {current ?? "cube"}.glb
            </a>
          </p>
        </>
      )}
    </dialog>
  );
}
