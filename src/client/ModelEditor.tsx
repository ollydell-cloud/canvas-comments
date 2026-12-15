import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { DEFAULT_SHAPE, FINISHES, FINISH_NAMES, type Finish, type ModelShape, SHAPE_LIMITS, isDefaultShape, modelAsset } from "../shared/modelLibrary.js";
import type { CanvasModel } from "../shared/protocol.js";
import { CloseButton } from "./CloseButton.js";
import type { ModelPreview } from "./canvas/Models.js";
import { btnSecondary } from "./ui.js";

/** Colours to pick with one click; any other with the colour picker. */
export const MODEL_COLORS = [
  "#5b7cfa",
  "#4dabf7",
  "#12b886",
  "#74b816",
  "#fab005",
  "#f59f00",
  "#ff6b6b",
  "#f0708a",
  "#845ef7",
  "#868e96",
  "#f8f9fa",
  "#343a40",
];

/** How long a change rests before it's sent: dragging a slider sends once, when it stops. */
const SEND_AFTER_MS = 300;

/** The sliders, top to bottom. Stretch is shown as a percentage. */
const SLIDERS: { key: keyof ModelShape; label: string; step: number; format: (v: number) => string }[] = [
  { key: "stretchX", label: "Width", step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { key: "stretchY", label: "Height", step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { key: "stretchZ", label: "Depth", step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { key: "pinch", label: "Pinch", step: 0.05, format: (v) => `${Math.round(v * 100)}` },
  { key: "bulge", label: "Bulge", step: 0.05, format: (v) => `${Math.round(v * 100)}` },
  { key: "twist", label: "Twist", step: 5, format: (v) => `${Math.round(v)}°` },
];

type Fields = Partial<Pick<CanvasModel, "color" | "finish" | "shape">>;

interface Props {
  model: CanvasModel;
  /** Shows a change on the canvas before it's sent; null when there's none. */
  onPreview: (preview: ModelPreview | null) => void;
  /** Sends a change; changes with the same merge key are undone together. */
  onChange: (id: string, fields: Fields, merge: string) => Promise<unknown> | null;
  /** Opens the library, to change the model's shape for another. */
  onChangeModel: () => void;
  onClose: () => void;
}

let sessions = 0;

/**
 * The selected model's colour, finish and shape: stretched along each axis, pinched, bulged and
 * twisted. Changes show at once and are sent when they rest; a run of changes to the same thing
 * is one undo step.
 */
export function ModelEditor({ model, onPreview, onChange, onChangeModel, onClose }: Props) {
  const titleId = useId();
  const [draft, setDraft] = useState<Fields>({});
  const pending = useRef<{ fields: Fields; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [merge] = useState(() => `model-edit-${++sessions}`);
  const color = draft.color ?? model.color;
  const finish = draft.finish ?? model.finish;
  const shape = draft.shape ?? model.shape;

  const send = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    // One undo step for each run of changes to the same fields (a slider dragged and let go, then again).
    const sent = onChange(model.id, p.fields, `${merge}-${Object.keys(p.fields).sort().join("+")}`);
    const done = () => {
      // Keep showing the draft until the server has it, unless something newer is on its way.
      if (pending.current) return;
      setDraft({});
      onPreview(null);
    };
    if (!sent) done();
    else void sent.finally(done);
  };

  const change = (fields: Fields) => {
    const next = { ...draft, ...fields };
    setDraft(next);
    onPreview({ id: model.id, ...next });
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { fields: { ...pending.current?.fields, ...fields }, timer: setTimeout(send, SEND_AFTER_MS) };
  };

  // Closing sends what's waiting.
  const flush = useEffectEvent(send);
  useEffect(() => () => flush(), []);

  const setShape = (key: keyof ModelShape, value: number) => change({ shape: { ...shape, [key]: value } });
  const name = modelAsset(model.assetId)?.name ?? "Model";
  const label = "text-xs font-semibold tracking-wide text-muted uppercase";

  return (
    <section
      role="dialog"
      aria-labelledby={titleId}
      data-no-pan
      className="pointer-events-auto max-h-full w-[min(20rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-xl border border-line bg-card p-3 text-sm shadow-xl max-sm:max-h-[45dvh]"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="truncate font-semibold">
          Edit {name.toLowerCase()}
        </h2>
        <CloseButton label="Close the model editor" onClick={onClose} className="-mr-1" />
      </div>

      <h3 className={`${label} mt-2`}>Colour</h3>
      <div role="radiogroup" aria-label="Colour" className="mt-1.5 flex flex-wrap items-center gap-1">
        {MODEL_COLORS.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={color === c}
            aria-label={c}
            onClick={() => change({ color: c })}
            className={`size-6 cursor-pointer rounded-full border border-black/15 ${color === c ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
            style={{ backgroundColor: c }}
          />
        ))}
        <label
          className="relative grid size-6 cursor-pointer place-items-center rounded-full border border-line text-xs text-muted hover:border-accent"
          title="Any colour"
        >
          <span aria-hidden="true">+</span>
          <input
            type="color"
            aria-label="Any colour"
            className="absolute inset-0 cursor-pointer opacity-0"
            value={color}
            onChange={(e) => change({ color: e.target.value.toLowerCase() })}
          />
        </label>
      </div>

      <h3 className={`${label} mt-3`}>Finish</h3>
      <div role="radiogroup" aria-label="Finish" className="mt-1.5 flex flex-wrap gap-1">
        {FINISHES.map((f: Finish) => (
          <button
            key={f}
            role="radio"
            aria-checked={finish === f}
            onClick={() => change({ finish: f })}
            className={`h-7 cursor-pointer rounded-full border px-2.5 text-xs ${finish === f ? "border-accent bg-accent text-white" : "border-line hover:border-accent"}`}
          >
            {FINISH_NAMES[f]}
          </button>
        ))}
      </div>

      <h3 className={`${label} mt-3`}>Shape</h3>
      <div className="mt-1 grid grid-cols-[4rem_1fr_2.75rem] items-center gap-x-2 gap-y-0.5">
        {SLIDERS.map(({ key, label, step, format }) => (
          <SliderRow key={key} label={label} value={shape[key]} step={step} format={format} limits={SHAPE_LIMITS[key]} onChange={(v) => setShape(key, v)} />
        ))}
      </div>
      <div className="mt-3 flex justify-between gap-2">
        <button className={`${btnSecondary} h-8 py-0 text-xs`} onClick={onChangeModel}>
          Change model…
        </button>
        <button className={`${btnSecondary} h-8 py-0 text-xs`} disabled={isDefaultShape(shape)} onClick={() => change({ shape: DEFAULT_SHAPE })}>
          Reset shape
        </button>
      </div>
    </section>
  );
}

function SliderRow({
  label,
  value,
  step,
  format,
  limits,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  format: (v: number) => string;
  limits: { min: number; max: number };
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="text-xs">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={limits.min}
        max={limits.max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-accent"
      />
      <output htmlFor={id} className="text-right text-xs text-muted tabular-nums">
        {format(value)}
      </output>
    </>
  );
}
