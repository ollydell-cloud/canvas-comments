import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import {
  DEFAULT_ORIENTATION,
  DEFAULT_SHAPE,
  EXPLODE_LIMITS,
  FINISHES,
  FINISH_NAMES,
  type Finish,
  MATERIAL_GROUPS,
  MODEL_MATERIALS,
  type ModelMaterial,
  type ModelPart,
  type ModelOrientation,
  type ModelShape,
  ORIENTATION_LIMITS,
  SHAPE_LIMITS,
  isDefaultOrientation,
  isDefaultShape,
  hasOwnLook,
  isUploaded,
  modelAsset,
  modelMaterial,
  modelName,
  modelUrl,
  modelPart,
} from "../shared/modelLibrary.js";
import type { CanvasModel } from "../shared/protocol.js";
import { CloseButton } from "./CloseButton.js";
import type { ModelPreview } from "./canvas/Models.js";
import { Tooltip } from "./Tooltip.js";
import { btnLink, btnSecondary } from "./ui.js";
import { axesOf, dragged, wrapDegrees } from "./canvas/orientation.js";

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

type Fields = Partial<Pick<CanvasModel, "color" | "finish" | "materials" | "wireframe" | "explode" | "shape" | "orientation">>;

/** Explosion is shown as a percentage of the furthest. */
const formatExplode = (v: number) => `${Math.round(v * 100)}%`;

/** Each axis's colour, as in most 3D apps: x red, y green, z blue. */
const AXIS_COLORS = { x: "#e03131", y: "#2b8a3e", z: "#1c7ed6" } as const;
/** How far an arrow key turns the model on the turning pad, in degrees. */
const KEY_TURN = 15;

interface Props {
  model: CanvasModel;
  /** Shows a change on the canvas before it's sent; null when there's none. */
  onPreview: (preview: ModelPreview | null) => void;
  /** Sends a change; changes with the same merge key are undone together. */
  onChange: (id: string, fields: Fields, merge: string) => Promise<unknown> | null;
  /** Opens the library, to change the model's shape for another. */
  onChangeModel: () => void;
  /**
   * Takes a whole model with parts apart, into a model for each part, as it looks in the editor
   * (changes not yet sent included). Resolves once it's done; rejects if it couldn't be.
   */
  onExtract: (model: CanvasModel) => Promise<void>;
  onClose: () => void;
}

let sessions = 0;

/**
 * The selected model's colour and finish (or, for furniture, each part's material), wireframe, explosion, orientation and shape: stretched along each axis, pinched, bulged and
 * twisted. Changes show at once and are sent when they rest; a run of changes to the same thing
 * is one undo step.
 */
export function ModelEditor({ model, onPreview, onChange, onChangeModel, onExtract, onClose }: Props) {
  const titleId = useId();
  const [draft, setDraft] = useState<Fields>({});
  const pending = useRef<{ fields: Fields; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [merge] = useState(() => `model-edit-${++sessions}`);
  const color = draft.color ?? model.color;
  const finish = draft.finish ?? model.finish;
  const materials = draft.materials ?? model.materials;
  const wireframe = draft.wireframe ?? model.wireframe;
  const explode = draft.explode ?? model.explode;
  const pieces = usePieceCount(model.assetId, model.part, model.piece);
  const [extracting, setExtracting] = useState(false);
  const shape = draft.shape ?? model.shape;
  const orientation = draft.orientation ?? model.orientation;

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
  const asset = modelAsset(model.assetId);
  const name = asset ? modelName(model) : "Model";
  // A part taken out of a model has only its own material to choose.
  const parts = asset?.parts?.filter((p) => model.part === null || p.id === model.part);
  // A whole model comes apart into its parts; a part made of several pieces (a stool's legs) into its pieces.
  const shownPart = model.part !== null && model.piece === null ? modelPart(model.assetId, model.part) : undefined;
  const extraction =
    model.part === null && asset?.parts && asset.parts.length > 1
      ? {
          heading: "Parts",
          button: "Extract parts",
          text: `Split it into a separate model for each part: ${listOf(asset.parts.map((p) => p.name.toLowerCase()))}.`,
        }
      : shownPart && shownPart.pieces > 1
        ? { heading: "Pieces", button: "Extract pieces", text: `Split it into a separate model for each of its ${shownPart.pieces} pieces.` }
        : null;
  const label = "text-xs font-semibold tracking-wide text-muted uppercase";

  const extract = () => {
    // What's shown, sent first: the server has the changes before it takes the model apart.
    const look = { ...model, ...draft };
    send();
    setExtracting(true);
    // Done, the model's gone and the editor with it.
    onExtract(look).catch(() => setExtracting(false));
  };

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

      {hasOwnLook(model.assetId) ? (
        <OwnLook model={model} labelClass={label} />
      ) : parts ? (
        <PartMaterials
          parts={parts}
          materials={materials}
          labelClass={label}
          // The whole set, so undo brings back every part as it was.
          onChange={(part, material) => change({ materials: { ...materials, [part]: material } })}
        />
      ) : (
        <>
          <ColourAndFinish color={color} finish={finish} labelClass={label} onChange={change} />
          {isUploaded(model.assetId) && (
            <p className="mt-2 text-xs text-muted">
              <DownloadFile model={model} />
            </p>
          )}
        </>
      )}

      {extraction && (
        <>
          <h3 className={`${label} mt-3`}>{extraction.heading}</h3>
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="text-xs text-muted">{extraction.text}</p>
            <button className={`${btnSecondary} h-8 shrink-0 py-0 text-xs`} disabled={extracting} onClick={extract}>
              {extracting ? "Extracting…" : extraction.button}
            </button>
          </div>
        </>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        <div>
          <label htmlFor={`${titleId}-wireframe`} className={label}>
            Wireframe
          </label>
          <p className="text-xs text-muted">Show only the edges of its triangles.</p>
        </div>
        <button
          id={`${titleId}-wireframe`}
          type="button"
          role="switch"
          aria-checked={wireframe}
          onClick={() => change({ wireframe: !wireframe })}
          className={`relative h-6 w-10 shrink-0 cursor-pointer rounded-full transition-colors ${wireframe ? "bg-accent" : "bg-fg/20"}`}
        >
          <span
            aria-hidden="true"
            className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${wireframe ? "translate-x-4" : ""}`}
          />
        </button>
      </div>

      <div className="mt-3 flex items-baseline justify-between">
        <h3 className={label}>Explode</h3>
        {pieces !== null && pieces.count > 1 && (
          <span className="text-xs text-muted">
            {pieces.count} {pieces.faces ? "faces" : "pieces"}
          </span>
        )}
      </div>
      <div className="mt-1 grid grid-cols-[4rem_1fr_2.75rem] items-center gap-x-2 gap-y-0.5">
        <SliderRow
          label="Distance"
          value={explode}
          step={0.01}
          format={formatExplode}
          limits={EXPLODE_LIMITS}
          disabled={pieces?.count === 1}
          onChange={(v) => change({ explode: v })}
        />
      </div>
      <p className="text-xs text-muted">
        {pieces?.count === 1
          ? "It's one flat face, so there's nothing to pull apart."
          : pieces?.faces
            ? "It's made in one piece: pull its faces apart from the centre."
            : "Pull its parts and pieces apart from the centre."}
      </p>

      <div className="mt-3 flex items-baseline justify-between">
        <h3 className={label}>Orientation</h3>
        <button className={`${btnLink} text-xs`} disabled={isDefaultOrientation(orientation)} onClick={() => change({ orientation: DEFAULT_ORIENTATION })}>
          Reset
        </button>
      </div>
      <OrientationControl value={orientation} onChange={(o) => change({ orientation: o })} />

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

/** The link to a made or uploaded model's file. */
const DownloadFile = ({ model }: { model: CanvasModel }) => (
  <a href={modelUrl(model.assetId)} download={`${modelName(model)}.glb`} className="underline hover:text-accent">
    Download the .glb file
  </a>
);

/** A model made to order by AI (with what it was made from) or uploaded, and its file. It keeps its own colours and textures. */
function OwnLook({ model, labelClass: label }: { model: CanvasModel; labelClass: string }) {
  const uploaded = isUploaded(model.assetId);
  return (
    <>
      <h3 className={`${label} mt-2`}>{uploaded ? "Uploaded" : "Made by AI"}</h3>
      {!uploaded && model.generation && <p className="mt-1 max-h-24 overflow-y-auto text-xs break-words text-muted">{model.generation.prompt}</p>}
      <p className="mt-1 text-xs text-muted">
        It has its own colours and materials. {!uploaded && "For a different one, ask the AI assistant again. "}
        <DownloadFile model={model} />
      </p>
    </>
  );
}

/** Words as a list: "seat, legs and footrest". */
const listOf = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** A model's colour and finish: for library models without parts. */
function ColourAndFinish({
  color,
  finish,
  labelClass: label,
  onChange: change,
}: {
  color: string;
  finish: Finish;
  labelClass: string;
  onChange: (fields: Fields) => void;
}) {
  return (
    <>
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
    </>
  );
}

/** A material's swatch: its colour, with a highlight as it takes the light (bright on metal, faint on fabric). */
function swatchStyle(m: ModelMaterial): React.CSSProperties {
  const shine = m.metalness > 0.5 ? 0.75 : m.roughness < 0.4 || (m.clearcoat ?? 0) > 0.5 ? 0.45 : 0.15;
  const spread = m.metalness > 0.5 ? 45 : 65;
  return {
    backgroundColor: m.color,
    backgroundImage: `radial-gradient(circle at 32% 28%, rgb(255 255 255 / ${shine}), transparent ${spread}%)`,
  };
}

/**
 * What each part of a piece of furniture is made of: a row for each part, with its material; a row
 * opens a choice of every material, by group (wood, metal, fabric…). One part is open at a time.
 */
function PartMaterials({
  parts,
  materials,
  labelClass: label,
  onChange,
}: {
  parts: readonly ModelPart[];
  materials: Readonly<Record<string, string>>;
  labelClass: string;
  onChange: (part: string, material: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();
  return (
    <>
      <h3 className={`${label} mt-2`}>Materials</h3>
      <ul className="mt-1.5 flex flex-col gap-1">
        {parts.map((part) => {
          const current = modelMaterial(materials[part.id] ?? part.material) ?? modelMaterial(part.material)!;
          const expanded = open === part.id;
          const panel = `${id}-${part.id}`;
          return (
            <li key={part.id} className="rounded-lg border border-line">
              <button
                aria-expanded={expanded}
                aria-controls={panel}
                onClick={() => setOpen(expanded ? null : part.id)}
                className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left hover:bg-bg"
              >
                <span className="size-5 shrink-0 rounded-full border border-black/15" style={swatchStyle(current)} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{part.name}</span>
                  <span className="text-muted"> · {current.name}</span>
                </span>
                <svg viewBox="0 0 16 16" className={`size-3.5 shrink-0 text-muted transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true">
                  <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {expanded && (
                <div id={panel} role="radiogroup" aria-label={`${part.name} material`} className="flex flex-col gap-1.5 px-2 pt-1 pb-2">
                  {MATERIAL_GROUPS.map((group) => (
                    <div key={group} className="flex items-center gap-2">
                      <span className="w-[4.25rem] shrink-0 text-[11px] leading-tight text-muted">{group}</span>
                      <div className="flex flex-wrap gap-1">
                        {MODEL_MATERIALS.filter((m) => m.group === group).map((m) => (
                          <Tooltip key={m.id} label={m.name}>
                            <button
                              role="radio"
                              aria-checked={current.id === m.id}
                              aria-label={m.name}
                              onClick={() => onChange(part.id, m.id)}
                              className={`size-6 cursor-pointer rounded-full border border-black/15 ${current.id === m.id ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
                              style={swatchStyle(m)}
                            />
                          </Tooltip>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** How many pieces what a model shows (a library model, one part of it, or one piece) comes apart into, and whether they're its faces, once its file has loaded (it has, if it's on the canvas); null until then, or if it can't load. */
function usePieceCount(assetId: string, part: string | null, piece: number | null): { count: number; faces: boolean } | null {
  const key = `${assetId}#${part ?? ""}#${piece ?? ""}`;
  const [found, setFound] = useState<{ key: string; pieces: { count: number; faces: boolean } } | null>(null);
  useEffect(() => {
    let live = true;
    // Loaded lazily, as the canvas's models are: three.js stays out of the main bundle.
    import("./canvas/modelScene.js")
      .then((scene) => scene.pieceCount({ assetId, part, piece }))
      .then(
        (pieces) => live && setFound({ key: `${assetId}#${part ?? ""}#${piece ?? ""}`, pieces }),
        () => {},
      );
    return () => {
      live = false;
    };
  }, [assetId, part, piece]);
  return found?.key === key ? found.pieces : null;
}

/** A labelled slider with its value, in the model and shape editors: three cells of a grid. */
export function SliderRow({
  label,
  value,
  step,
  format,
  limits,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  format: (v: number) => string;
  limits: { min: number; max: number };
  disabled?: boolean;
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
        disabled={disabled}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-accent disabled:cursor-default disabled:opacity-40"
      />
      <output htmlFor={id} className="text-right text-xs text-muted tabular-nums">
        {format(value)}
      </output>
    </>
  );
}

/**
 * Which way the model faces: a pad to drag it round (across turns it about its upright axis, down
 * and up tips it), showing where its x, y and z axes point, beside a slider for each axis.
 */
function OrientationControl({ value, onChange }: { value: ModelOrientation; onChange: (o: ModelOrientation) => void }) {
  const press = useRef<{ x: number; y: number; from: ModelOrientation } | null>(null);
  const axes = axesOf(value);
  const R = 34;
  // Farthest first, so the nearer axes are drawn over them.
  const order = (["x", "y", "z"] as const).slice().sort((a, b) => axes[a][2] - axes[b][2]);
  return (
    <div className="mt-1.5 flex items-center gap-3">
      <div
        role="application"
        aria-label="Turning pad: drag to turn the model, or use the arrow keys"
        tabIndex={0}
        className="size-[5.5rem] shrink-0 cursor-grab touch-none rounded-lg border border-line bg-bg outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = { x: e.clientX, y: e.clientY, from: value };
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p) onChange(dragged(p.from, e.clientX - p.x, e.clientY - p.y));
        }}
        onPointerUp={() => (press.current = null)}
        onPointerCancel={() => (press.current = null)}
        onKeyDown={(e) => {
          const turn = { ArrowLeft: [-KEY_TURN, 0], ArrowRight: [KEY_TURN, 0], ArrowUp: [0, -KEY_TURN], ArrowDown: [0, KEY_TURN] }[e.key];
          if (!turn) return;
          e.preventDefault();
          onChange(dragged(value, turn[0]!, turn[1]!));
        }}
      >
        <svg viewBox="-44 -44 88 88" className="size-full" aria-hidden="true">
          <circle r={R} fill="none" className="stroke-line" strokeDasharray="2 3" />
          {order.map((axis) => {
            const [x, y, z] = axes[axis];
            const away = z < -0.05;
            return (
              <g key={axis} opacity={away ? 0.45 : 1}>
                <line x2={x * R} y2={-y * R} stroke={AXIS_COLORS[axis]} strokeWidth={2.5} strokeLinecap="round" strokeDasharray={away ? "3 3" : undefined} />
                <circle cx={x * R} cy={-y * R} r={6.5} fill={AXIS_COLORS[axis]} />
                <text x={x * R} y={-y * R} dy="0.35em" textAnchor="middle" fontSize="8" fontWeight="700" fill="#fff">
                  {axis.toUpperCase()}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-[1rem_1fr_2.5rem] items-center gap-x-2 gap-y-0.5">
        {(["x", "y", "z"] as const).map((axis) => (
          <AxisRow key={axis} axis={axis} value={value[axis]} onChange={(v) => onChange({ ...value, [axis]: wrapDegrees(v) })} />
        ))}
      </div>
    </div>
  );
}

function AxisRow({ axis, value, onChange }: { axis: "x" | "y" | "z"; value: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="text-xs font-bold" style={{ color: AXIS_COLORS[axis] }}>
        {axis.toUpperCase()}
        <span className="sr-only"> turn</span>
      </label>
      <input
        id={id}
        type="range"
        min={ORIENTATION_LIMITS.min}
        max={ORIENTATION_LIMITS.max}
        step={1}
        value={value}
        aria-valuetext={`${value} degrees`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer"
        style={{ accentColor: AXIS_COLORS[axis] }}
      />
      <output htmlFor={id} className="text-right text-xs text-muted tabular-nums">
        {value}°
      </output>
    </>
  );
}
