import { useEffect, useEffectEvent, useRef, useState } from "react";
import { byName, sameName } from "../shared/colours.js";
import { LIMITS, type NamedColour } from "../shared/protocol.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { Tooltip } from "./Tooltip.js";

/** How long a colour being tried out rests before it's sent, as in the shape editor. */
const SEND_AFTER_MS = 300;

export interface ColourListProps {
  /** The canvas's named colours, and how many shapes use each, by its id. */
  colours: readonly NamedColour[];
  colourUses: ReadonlyMap<string, number>;
  /** Changes one; changes with the same merge key are undone together. */
  onColour: (colour: NamedColour, use?: undefined, merge?: string) => Promise<unknown> | null;
  onDeleteColour: (id: string) => void;
  readOnly: boolean;
}

/** The canvas's named colours above the layers: change one here, and everything that uses it changes. */
export function ColourList({ colours, colourUses, onColour, onDeleteColour, readOnly }: ColourListProps) {
  const [deleting, setDeleting] = useState<NamedColour | null>(null);
  const uses = deleting ? (colourUses.get(deleting.id) ?? 0) : 0;
  return (
    <section aria-label="Colours" className="shrink-0 border-b border-line p-1">
      <h3 className="px-2 pt-1 pb-0.5 text-xs font-semibold text-muted">Colours</h3>
      <ul className="max-h-34 overflow-y-auto overscroll-contain [@media(hover:none)]:max-h-30">
        {byName(colours).map((colour) => (
          <ColourRow
            key={colour.id}
            colour={colour}
            uses={colourUses.get(colour.id) ?? 0}
            isTaken={(name) => colours.some((c) => c.id !== colour.id && sameName(c.name, name))}
            readOnly={readOnly}
            onChange={onColour}
            onDelete={() => (colourUses.get(colour.id) ? setDeleting(colour) : onDeleteColour(colour.id))}
          />
        ))}
      </ul>
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete “${deleting?.name ?? ""}”?`}
        confirmLabel="Delete"
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          onDeleteColour(deleting!.id);
          setDeleting(null);
        }}
      >
        {uses === 1 ? "1 shape uses it, and keeps" : `${uses} shapes use it, and keep`} the colour as it is now.
      </ConfirmDialog>
    </section>
  );
}

let sessions = 0;

function ColourRow({
  colour,
  uses,
  isTaken,
  readOnly,
  onChange,
  onDelete,
}: {
  colour: NamedColour;
  uses: number;
  isTaken: (name: string) => boolean;
  readOnly: boolean;
  onChange: ColourListProps["onColour"];
  onDelete: () => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const pending = useRef<{ value: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [merge] = useState(() => `colour-${++sessions}`);

  const send = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    // It shows what was picked until the server has it, unless something newer is on its way.
    const done = () => pending.current ?? setValue(null);
    const sent = onChange({ ...colour, value: p.value }, undefined, merge);
    if (!sent) done();
    else void sent.catch(() => {}).finally(done);
  };
  const pick = (picked: string) => {
    setValue(picked);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { value: picked, timer: setTimeout(send, SEND_AFTER_MS) };
  };
  // Closing sends what's waiting.
  const flush = useEffectEvent(send);
  useEffect(() => () => flush(), []);

  /** Renames it, or puts the old name back in the box if it can't be that. */
  const rename = (box: HTMLInputElement) => {
    const name = box.value.replace(/\s+/g, " ").trim();
    if (name === "" || name === colour.name || isTaken(name)) box.value = colour.name;
    else onChange({ ...colour, name })?.catch(() => (box.value = colour.name));
  };

  return (
    <li className="group flex h-8 items-center gap-2 rounded-md pl-2 hover:bg-bg [@media(hover:none)]:h-10">
      <Tooltip side="bottom" label={readOnly ? (value ?? colour.value) : "Change it everywhere"}>
        <label
          className={`relative size-5 shrink-0 rounded-md border border-line focus-within:ring-2 focus-within:ring-accent ${readOnly ? "" : "cursor-pointer"}`}
          style={{ backgroundColor: value ?? colour.value }}
        >
          <input
            type="color"
            aria-label={`Change ${colour.name} everywhere`}
            disabled={readOnly}
            className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
            value={value ?? colour.value}
            onChange={(e) => pick(e.target.value.toLowerCase())}
          />
        </label>
      </Tooltip>
      {readOnly ? (
        <span className="min-w-0 flex-1 truncate">{colour.name}</span>
      ) : (
        <input
          key={colour.name}
          aria-label={`Name of ${colour.name}`}
          defaultValue={colour.name}
          maxLength={LIMITS.colourNameMax}
          className="h-6 min-w-0 flex-1 truncate rounded border border-transparent bg-transparent px-1 hover:border-line focus:border-accent focus:outline-none [@media(hover:none)]:text-base"
          onBlur={(e) => rename(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault(); // Escape isn't for the panel
            if (e.key === "Escape") e.currentTarget.value = colour.name;
            e.currentTarget.blur();
          }}
        />
      )}
      <span className="shrink-0 pr-2 text-xs text-muted">{uses === 1 ? "1 use" : `${uses} uses`}</span>
      {!readOnly && (
        <Tooltip side="bottom" label="Delete" detail="What uses it keeps its colour">
          <button
            className="-ml-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:text-fg [@media(hover:none)]:size-9"
            onClick={onDelete}
            aria-label={`Delete ${colour.name}`}
          >
            <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </Tooltip>
      )}
    </li>
  );
}
