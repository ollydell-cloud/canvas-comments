import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { LIMITS, type Shape } from "../shared/protocol.js";
import { SHAPE_FILLS, SHAPE_LINE_COLORS } from "./CanvasToolbar.js";
import { CloseButton } from "./CloseButton.js";
import { SliderRow } from "./ModelEditor.js";
import { shapeName, type ShapePreview } from "./canvas/Shapes.js";
import { wrapDegrees } from "./canvas/orientation.js";
import { Tooltip } from "./Tooltip.js";
import { btnLink } from "./ui.js";
import type { ShapeFields } from "./undo.js";

/** How long a change rests before it's sent, as in the model editor: dragging a slider sends once, when it stops. */
const SEND_AFTER_MS = 300;

type Fields = Pick<ShapeFields, "fill" | "stroke" | "strokeWidth" | "radius" | "textColor" | "rotation">;

interface Props {
  shape: Shape;
  /** Shows a change on the canvas before it's sent; null when there's none. */
  onPreview: (preview: ShapePreview | null) => void;
  /** Sends a change; changes with the same merge key are undone together. */
  onChange: (id: string, fields: ShapeFields, merge?: string) => Promise<unknown> | null;
  /** It's in a linked copy: only its colours can be changed here. */
  onlyColours: boolean;
  onClose: () => void;
}

let sessions = 0;

/**
 * The selected shape's look: its fill, outline, corners and text colour, in any colour, and which
 * way it's turned; a line's colour and thickness. Changes show at once and are sent when they rest;
 * a run of changes to the same thing is one undo step.
 */
export function ShapeEditor({ shape, onlyColours, onPreview, onChange, onClose }: Props) {
  const titleId = useId();
  const [draft, setDraft] = useState<Fields>({});
  const pending = useRef<{ fields: Fields; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [merge] = useState(() => `shape-edit-${++sessions}`);
  const shown = { ...shape, ...draft };
  const isPath = shape.type === "path";
  const isLine = shape.type === "line" || (isPath && !shape.closed);

  const send = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    const sent = onChange(shape.id, p.fields, `${merge}-${Object.keys(p.fields).sort().join("+")}`);
    const done = () => {
      // Keep showing the draft until the server has it, unless something newer is on its way.
      if (pending.current) return;
      setDraft({});
      onPreview(null);
    };
    if (!sent) done();
    else void sent.catch(() => {}).finally(done);
  };

  const change = (fields: Fields) => {
    const next = { ...draft, ...fields };
    setDraft(next);
    onPreview({ id: shape.id, ...next });
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { fields: { ...pending.current?.fields, ...fields }, timer: setTimeout(send, SEND_AFTER_MS) };
  };

  // Closing sends what's waiting.
  const flush = useEffectEvent(send);
  useEffect(() => () => flush(), []);

  const label = "text-xs font-semibold tracking-wide text-muted uppercase";
  const sliders = "mt-1 grid grid-cols-[4.5rem_1fr_2.75rem] items-center gap-x-2 gap-y-0.5";
  // Corners rounder than half the shorter side look the same.
  const roundest = Math.min(LIMITS.shapeRadiusMax, Math.max(1, Math.round(Math.min(shape.w, shape.h) / 2)));
  const turn = wrapDegrees(shown.rotation);
  // An outline chosen for a shape without a thickness gets one, and a thickness for one without a colour does too.
  const setStroke = (stroke: string | null) => change(stroke && shown.strokeWidth === 0 ? { stroke, strokeWidth: 2 } : { stroke });
  const setWidth = (strokeWidth: number) => change(!isLine && strokeWidth > 0 && shown.stroke === null ? { strokeWidth, stroke: "#3b82f6" } : { strokeWidth });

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
          Edit {shapeName(shape).toLowerCase()}
        </h2>
        <CloseButton label="Close the shape editor" onClick={onClose} className="-mr-1" />
      </div>

      {!isLine && <Colours heading="Fill" labelClass={label} colours={SHAPE_FILLS} none="No fill" value={shown.fill} onChange={(fill) => change({ fill })} />}

      {/* An outline without a thickness would need one. */}
      {(!onlyColours || shape.strokeWidth > 0) && (
        <Colours
          heading={isLine ? "Colour" : "Outline"}
          labelClass={label}
          colours={SHAPE_LINE_COLORS}
          none={isLine ? "Default colour" : "No outline"}
          value={!isLine && shown.strokeWidth === 0 ? null : shown.stroke}
          onChange={setStroke}
        />
      )}
      {!onlyColours && (
        <div className={sliders}>
          <SliderRow
            label="Thickness"
            value={!isLine && shown.stroke === null ? 0 : shown.strokeWidth}
            step={0.5}
            format={String}
            limits={{ min: isLine ? 0.5 : 0, max: LIMITS.shapeStrokeMax }}
            onChange={setWidth}
          />
          {shape.type === "rect" && (
            <SliderRow
              label="Corners"
              value={Math.min(shown.radius, roundest)}
              step={1}
              format={String}
              limits={{ min: 0, max: roundest }}
              onChange={(radius) => change({ radius })}
            />
          )}
        </div>
      )}

      {(!isLine || isPath) && (
        <>
          {!isPath && (
            <Colours
              heading="Text colour"
              labelClass={label}
              colours={[...SHAPE_LINE_COLORS, "#ffffff"]}
              none="Default colour"
              value={shown.textColor}
              onChange={(textColor) => change({ textColor })}
            />
          )}
          {!onlyColours && (
            <>
              <div className="mt-3 flex items-baseline justify-between">
                <h3 className={label}>Turn</h3>
                <button className={`${btnLink} text-xs`} disabled={turn === 0} onClick={() => change({ rotation: 0 })}>
                  Reset
                </button>
              </div>
              <div className={sliders}>
                <SliderRow
                  label="Angle"
                  value={turn}
                  step={1}
                  format={(v) => `${v}°`}
                  limits={{ min: -180, max: 179 }}
                  onChange={(v) => change({ rotation: (v + 360) % 360 })}
                />
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** A choice of colours: none, a few to pick with one click, and any other with the colour picker. */
function Colours({
  heading,
  labelClass,
  colours,
  none,
  value,
  onChange,
}: {
  heading: string;
  labelClass: string;
  colours: readonly string[];
  /** What having no colour of its own is called: "No fill". */
  none: string;
  value: string | null;
  onChange: (colour: string | null) => void;
}) {
  const ring = "ring-2 ring-accent ring-offset-2 ring-offset-card";
  const other = value !== null && !colours.includes(value);
  return (
    <>
      <h3 className={`${labelClass} mt-3`}>{heading}</h3>
      <div role="radiogroup" aria-label={heading} className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {[null, ...colours].map((c) => (
          <Tooltip key={c ?? "none"} label={c ?? none}>
            <button
              role="radio"
              aria-checked={value === c}
              aria-label={c ?? none}
              onClick={() => onChange(c)}
              className={`size-6 cursor-pointer rounded-full border border-line ${value === c ? ring : ""} ${c === null ? "bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]" : ""}`}
              style={c ? { backgroundColor: c } : undefined}
            />
          </Tooltip>
        ))}
        <Tooltip label="Any colour">
          <label
            className={`relative grid size-6 cursor-pointer place-items-center rounded-full border border-line text-xs hover:border-accent ${other ? ring : "text-muted"}`}
            style={other ? { backgroundColor: value } : undefined}
          >
            {!other && <span aria-hidden="true">+</span>}
            <input
              type="color"
              aria-label={`${heading}: any colour`}
              className="absolute inset-0 cursor-pointer opacity-0"
              value={value ?? "#3b82f6"}
              onChange={(e) => onChange(e.target.value.toLowerCase())}
            />
          </label>
        </Tooltip>
      </div>
    </>
  );
}
