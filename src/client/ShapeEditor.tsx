import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { type ColourField, NAME_FIELD, type NameField, nameOf } from "../shared/colours.js";
import type { FillPart } from "../shared/fade.js";
import { LIMITS, type NamedColour, type Shape } from "../shared/protocol.js";
import { SHAPE_FILLS, SHAPE_LINE_COLORS } from "./CanvasToolbar.js";
import { CloseButton } from "./CloseButton.js";
import { ColourChoice } from "./ColourChoice.js";
import { SliderRow } from "./ModelEditor.js";
import { shapeName, type ShapePreview } from "./canvas/Shapes.js";
import { wrapDegrees } from "./canvas/orientation.js";
import { btnLink } from "./ui.js";
import type { ShapeFields } from "./undo.js";
import type { ColourUse } from "./useUndo.js";

/** How long a change rests before it's sent, as in the model editor: dragging a slider sends once, when it stops. */
const SEND_AFTER_MS = 300;

type Fields = Pick<ShapeFields, ColourField | NameField | FillPart | "strokeWidth" | "radius" | "rotation" | "scales" | "clips">;

interface Props {
  shape: Shape;
  /** Shows a change on the canvas before it's sent; null when there's none. */
  onPreview: (preview: ShapePreview | null) => void;
  /** Sends a change; changes with the same merge key are undone together. */
  onChange: (id: string, fields: ShapeFields, merge?: string) => Promise<unknown> | null;
  /** The canvas's named colours. */
  colours: readonly NamedColour[];
  /** How many shapes have a colour like this that comes from no name. */
  lookLike: (colour: string) => number;
  /** Names a colour, for those that take it at once. */
  onName: (name: string, colour: string, use: ColourUse) => Promise<unknown> | null;
  /** Goes to where a named colour is changed, by its id. */
  onEditColours: (id: string) => void;
  /** It's in a linked copy: only its colours can be changed here. */
  onlyColours: boolean;
  onClose: () => void;
}

let sessions = 0;

/**
 * The selected shape's look: its fill, outline, corners and text colour, in any colour, and which
 * way it's turned; a line's colour and thickness. Changes show at once and are sent when they rest;
 * a run of changes to the same thing is one undo step. A frame has a fill, an outline and corners.
 */
export function ShapeEditor({ shape, colours, lookLike, onName, onEditColours, onlyColours, onPreview, onChange, onClose }: Props) {
  const titleId = useId();
  const [draft, setDraft] = useState<Fields>({});
  const pending = useRef<{ fields: Fields; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [merge] = useState(() => `shape-edit-${++sessions}`);
  const shown = { ...shape, ...draft };
  const isPath = shape.type === "path";
  const isFrame = shape.type === "frame";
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
  const setStroke = (stroke: string | null, strokeName: string | null) =>
    change({ stroke, strokeName, ...(stroke && shown.strokeWidth === 0 && { strokeWidth: 2 }) });
  const setWidth = (strokeWidth: number) =>
    change(!isLine && strokeWidth > 0 && shown.stroke === null ? { strokeWidth, stroke: "#3b82f6", strokeName: null } : { strokeWidth });

  /** How see-through its fill is, or a line's colour, in percent. */
  const clear = (
    <div className={sliders}>
      <SliderRow
        label="See-through"
        value={Math.round((1 - shown.fillOpacity) * 100)}
        step={1}
        format={(v) => `${v}%`}
        limits={{ min: 0, max: shape.type === "frame" ? 100 : Math.round((1 - LIMITS.shapeOpacityMin) * 100) }}
        onChange={(v) => change({ fillOpacity: (100 - v) / 100 })}
      />
    </div>
  );

  /** What the choice for one of its colours needs. */
  const choice = (field: ColourField) => ({
    labelClass: label,
    named: colours,
    now: nameOf(shown, field, colours),
    lookLike,
    onEditColours: () => onEditColours(shown[NAME_FIELD[field]]!),
    onName(name: string, colour: string, everywhere: boolean) {
      send(); // the shape has to have it first
      onName(name, colour, everywhere ? "everywhere" : { shapeId: shape.id, field })?.catch(() => {});
    },
  });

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

      {!isLine && (
        <ColourChoice
          heading="Fill"
          {...choice("fill")}
          colours={SHAPE_FILLS}
          none={isFrame ? "Default fill" : "No fill"}
          value={shown.fill}
          onChange={(fill, fillName) => change({ fill, fillName })}
        />
      )}
      {!isLine && shown.fill !== null && clear}
      {!isLine && shown.fill !== null && (
        <div role="group" aria-label="Fade">
          <ColourChoice
            heading="Fade to"
            {...choice("fade")}
            colours={SHAPE_FILLS}
            none="No fade"
            value={shown.fade}
            onChange={(fade, fadeName) => change({ fade, fadeName })}
          />
          {shown.fade !== null && (
            <div className={sliders}>
              <SliderRow
                label="See-through"
                value={Math.round((1 - shown.fadeOpacity) * 100)}
                step={1}
                format={(v) => `${v}%`}
                limits={{ min: 0, max: 100 }}
                onChange={(v) => change({ fadeOpacity: (100 - v) / 100 })}
              />
              <SliderRow
                label="Direction"
                value={Math.round(shown.fadeAngle) % 360}
                step={5}
                format={(v) => `${v}°`}
                limits={{ min: 0, max: 355 }}
                onChange={(fadeAngle) => change({ fadeAngle })}
              />
            </div>
          )}
        </div>
      )}

      {/* An outline without a thickness would need one. */}
      {(!onlyColours || shape.strokeWidth > 0) && (
        <ColourChoice
          heading={isLine ? "Colour" : "Outline"}
          {...choice("stroke")}
          colours={SHAPE_LINE_COLORS}
          none={isLine ? "Default colour" : "No outline"}
          value={!isLine && shown.strokeWidth === 0 ? null : shown.stroke}
          onChange={setStroke}
        />
      )}
      {isLine && clear}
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
          {(shape.type === "rect" || isFrame) && (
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

      {isFrame && !onlyColours && (
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" className="mt-px accent-accent" checked={shown.clips} onChange={(e) => change({ clips: e.target.checked })} />
            Cut off what sticks out
          </label>
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" className="mt-px accent-accent" checked={shown.scales} onChange={(e) => change({ scales: e.target.checked })} />
            Resize what's in it too
          </label>
        </div>
      )}

      {(!isLine || isPath) && !isFrame && (
        <>
          {!isPath && (
            <ColourChoice
              heading="Text colour"
              {...choice("textColor")}
              colours={[...SHAPE_LINE_COLORS, "#ffffff"]}
              none="Default colour"
              value={shown.textColor}
              onChange={(textColor, textColorName) => change({ textColor, textColorName })}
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
