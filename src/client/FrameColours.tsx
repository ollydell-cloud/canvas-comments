import { useId } from "react";
import { byName, NAME_FIELDS } from "../shared/colours.js";
import type { NamedColour, Shape } from "../shared/protocol.js";
import { CloseButton } from "./CloseButton.js";
import { ColourSquare } from "./ColourSquare.js";
import { btnLink } from "./ui.js";
import type { ShapeFields } from "./undo.js";

/** The named colours a frame can have values of its own for: those used by it and what's in it, and those it has already. By name. */
export function coloursInFrame(frame: Shape, inside: readonly string[], shapes: readonly Shape[], colours: readonly NamedColour[]): NamedColour[] {
  if (colours.length === 0) return [];
  const here = new Set([frame.id, ...inside]);
  const used = new Set(Object.keys(frame.ownColours ?? {}));
  for (const shape of shapes) if (here.has(shape.id)) for (const field of NAME_FIELDS) if (shape[field]) used.add(shape[field]);
  return byName(colours.filter((c) => used.has(c.id)));
}

interface Props {
  frame: Shape;
  /** The named colours to show, with the values they have in the frame. */
  colours: readonly NamedColour[];
  /** Sends a change; changes with the same merge key are undone together. */
  onChange: (id: string, fields: ShapeFields, merge?: string) => Promise<unknown> | null;
  onClose: () => void;
}

/** A frame's own values for the named colours in it: changed here, a colour changes in this frame only. */
export function FrameColours({ frame, colours, onChange, onClose }: Props) {
  const titleId = useId();
  return (
    <section
      role="dialog"
      aria-labelledby={titleId}
      data-no-pan
      className="pointer-events-auto max-h-full w-[min(20rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-xl border border-line bg-card p-3 text-sm shadow-xl max-sm:max-h-[45dvh]"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="truncate font-semibold">
          Colours in {frame.text.trim() || "this frame"}
        </h2>
        <CloseButton label="Close the frame's colours" onClick={onClose} className="-mr-1" />
      </div>
      <p className="mt-1 text-xs text-muted">Changes here are for this frame only.</p>
      <ul className="mt-2">
        {colours.map((c) => (
          <li key={c.id} className="flex h-8 items-center gap-2 [@media(hover:none)]:h-10">
            <ColourSquare
              value={c.value}
              name={`Change ${c.name} in this frame`}
              label="Change it in this frame"
              disabled={false}
              onPick={(value, merge) => onChange(frame.id, { ownColours: { [c.id]: value } }, merge)}
            />
            <span className="min-w-0 flex-1 truncate">{c.name}</span>
            {frame.ownColours?.[c.id] !== undefined && (
              <button
                className={`${btnLink} shrink-0 text-xs`}
                aria-label={`Reset ${c.name}`}
                onClick={() => void onChange(frame.id, { ownColours: { [c.id]: null } })?.catch(() => {})}
              >
                Reset
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
