import { useEffect, useId, useRef, useState } from "react";
import { CANVAS_BACKGROUNDS, CANVAS_GRID_NAMES, CANVAS_WALLPAPERS, type CanvasGrid, type CanvasOptions, isWallpaperFile } from "../shared/protocol.js";
import { wallpaperUrl } from "./canvas/wallpaper.js";
import { isImageFile, prepareImage, uploadImage } from "./imageUpload.js";
import { CloseButton } from "./CloseButton.js";
import { Tooltip } from "./Tooltip.js";

/** The grid choices, in the order they're offered. */
const GRIDS: CanvasGrid[] = ["none", "lines", "dots"];

interface Props {
  open: boolean;
  options: CanvasOptions;
  /** Sends one change; it shows on the canvas (everyone's) as soon as the server has it. */
  onChange: (options: Partial<CanvasOptions>) => unknown;
  onClose: () => void;
}

/**
 * **Background and grid…** from the ⋯ menu on a canvas's page: its background colour, a picture
 * over it (CANVAS_WALLPAPERS, or **Your own**: a file chosen here, made small and uploaded as for
 * pictures on the canvas, imageUpload.ts), its grid
 * (none, lines or dots) and **Snap to grid**. Each choice applies at once, for everyone, so the
 * backdrop is clear: the canvas shows behind it as it changes.
 */
export function CanvasOptionsDialog({ open, options, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const snapId = useId();
  const picker = useRef<HTMLInputElement>(null);
  /** The canvas's own picture: the one it shows, or the last one chosen here, to switch back to. */
  const [own, setOwn] = useState<string | null>(null);
  const shownOwn = options.wallpaper && isWallpaperFile(options.wallpaper) ? options.wallpaper : own;
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chooseOwn = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!isImageFile(file)) return setError("That isn't a picture: choose a PNG, JPEG, GIF, WebP or another image file.");
    setUploading(true);
    try {
      const uploaded = await uploadImage((await prepareImage(file)).blob);
      setOwn(uploaded);
      onChange({ wallpaper: uploaded });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const label = "text-xs font-medium text-muted";
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-transparent"
      // Keep keys away from the canvas's shortcuts; the dialog handles Escape itself.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="text-base font-semibold">
              Background and grid
            </h2>
            <CloseButton label="Close background and grid" onClick={onClose} autoFocus className="-mr-2" />
          </div>

          <div>
            <h3 className={label}>Background</h3>
            <div role="radiogroup" aria-label="Background" className="mt-2 grid grid-cols-7 gap-2">
              {CANVAS_BACKGROUNDS.map((b) => (
                <Tooltip key={b.id} label={b.name} detail={b.hex === null ? "Follows the light or dark theme" : undefined}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={options.background === b.id}
                    aria-label={b.name}
                    onClick={() => onChange({ background: b.id })}
                    className={`relative size-8 cursor-pointer overflow-hidden rounded-full border border-fg/20 ${
                      options.background === b.id ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : "hover:border-accent"
                    }`}
                    style={{ backgroundColor: b.hex ?? "var(--bg)" }}
                  >
                    {/* The default is the theme's own background: half light, half dark, to say it follows the theme. */}
                    {b.hex === null && (
                      <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(135deg,transparent_50%,var(--fg)_50%)] opacity-15" />
                    )}
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>

          <div>
            <h3 className={label}>Picture</h3>
            <div role="radiogroup" aria-label="Picture" className="mt-2 grid grid-cols-3 gap-2">
              {[null, ...CANVAS_WALLPAPERS].map((w) => {
                const checked = options.wallpaper === (w?.id ?? null);
                return (
                  <Tooltip key={w?.id ?? "none"} label={w?.name ?? "No picture"} detail={w ? "Stays put while you pan and zoom" : "Just the colour"}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      aria-label={w?.name ?? "No picture"}
                      onClick={() => onChange({ wallpaper: w?.id ?? null })}
                      className={`relative aspect-[16/10] cursor-pointer overflow-hidden rounded-md border border-fg/20 bg-cover bg-center ${
                        checked ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : "hover:border-accent"
                      }`}
                      style={w ? { backgroundImage: `url(${wallpaperUrl(w.id)})` } : { backgroundColor: "var(--bg)" }}
                    >
                      {!w && (
                        <span aria-hidden="true" className="absolute inset-0 grid place-items-center text-xs text-muted">
                          None
                        </span>
                      )}
                    </button>
                  </Tooltip>
                );
              })}
              {shownOwn ? (
                <Tooltip label="Your own picture" detail="Stays put while you pan and zoom">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={options.wallpaper === shownOwn}
                    aria-label="Your own picture"
                    onClick={() => onChange({ wallpaper: shownOwn })}
                    className={`relative aspect-[16/10] cursor-pointer overflow-hidden rounded-md border border-fg/20 bg-cover bg-center ${
                      options.wallpaper === shownOwn ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : "hover:border-accent"
                    }`}
                    style={{ backgroundImage: `url(${wallpaperUrl(shownOwn)})` }}
                  />
                </Tooltip>
              ) : null}
            </div>
            <input
              ref={picker}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void chooseOwn(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => picker.current?.click()}
                disabled={uploading}
                className="h-7 cursor-pointer rounded-md border border-line px-2.5 text-[13px] hover:border-accent disabled:cursor-default disabled:opacity-60"
              >
                {uploading ? "Uploading…" : shownOwn ? "Choose another picture…" : "Use your own picture…"}
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-1.5 text-xs text-danger">
                {error}
              </p>
            )}
          </div>

          <div>
            <h3 className={label}>Grid</h3>
            <div role="radiogroup" aria-label="Grid" className="mt-2 flex rounded-md border border-line p-0.5">
              {GRIDS.map((g) => (
                <button
                  key={g}
                  type="button"
                  role="radio"
                  aria-checked={options.grid === g}
                  onClick={() => onChange({ grid: g })}
                  className={`h-7 flex-1 cursor-pointer rounded text-[13px] ${options.grid === g ? "bg-accent text-white" : "hover:bg-fg/5"}`}
                >
                  {CANVAS_GRID_NAMES[g]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <label htmlFor={snapId} className="text-[13px] font-medium">
                Snap to grid
              </label>
              <p className="text-xs text-muted">Items you move or add line up on the grid.</p>
            </div>
            <button
              id={snapId}
              type="button"
              role="switch"
              aria-checked={options.snap}
              onClick={() => onChange({ snap: !options.snap })}
              className={`relative h-6 w-10 shrink-0 cursor-pointer rounded-full transition-colors ${options.snap ? "bg-accent" : "bg-fg/20"}`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${options.snap ? "translate-x-4" : ""}`}
              />
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
