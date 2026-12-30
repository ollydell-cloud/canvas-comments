import { useId, useState } from "react";
import { byName, sameName } from "../shared/colours.js";
import { LIMITS, type NamedColour } from "../shared/protocol.js";
import { Tooltip } from "./Tooltip.js";
import { btn, btnLink } from "./ui.js";

interface Props {
  heading: string;
  labelClass: string;
  /** The canvas's named colours. */
  named: readonly NamedColour[];
  /** A few ordinary colours to pick with one click. */
  colours: readonly string[];
  /** What having no colour of its own is called: "No fill". */
  none: string;
  value: string | null;
  /** The named colour it comes from now, if any. */
  now: NamedColour | undefined;
  onChange: (colour: string | null, name: string | null) => void;
  /** How many shapes a new name for this colour could go on. */
  lookLike: (colour: string) => number;
  /** Names the colour; `everywhere`: for all that looks like it, too. */
  onName: (name: string, colour: string, everywhere: boolean) => void;
  /** Goes to where named colours are changed. */
  onEditColours: () => void;
}

/** A choice of colours: the canvas's named ones, none, a few to pick with one click, and any other with the colour picker. */
export function ColourChoice({ heading, labelClass, named, colours, none, value, now, onChange, lookLike, onName, onEditColours }: Props) {
  /** The colour being named: another one picked meanwhile isn't. */
  const [naming, setNaming] = useState<string | null>(null);
  const ring = "ring-2 ring-accent ring-offset-2 ring-offset-card";
  const plain = now ? undefined : value;
  const other = typeof plain === "string" && !colours.includes(plain);
  return (
    <>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <h3 className={labelClass}>{heading}</h3>
        {now ? (
          <button className={`${btnLink} text-xs`} onClick={onEditColours}>
            Change {now.name}…
          </button>
        ) : (
          value !== null &&
          named.length < LIMITS.coloursMax && (
            <button className={`${btnLink} text-xs`} aria-expanded={naming === value} onClick={() => setNaming(naming === value ? null : value)}>
              Name this colour
            </button>
          )
        )}
      </div>
      {!now && value !== null && naming === value && (
        <NameColour
          uses={lookLike(value)}
          named={named}
          onName={(name, everywhere) => {
            onName(name, value, everywhere);
            setNaming(null);
          }}
          onCancel={() => setNaming(null)}
        />
      )}
      <div role="radiogroup" aria-label={heading} className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {byName(named).map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={now?.id === c.id}
            onClick={() => onChange(c.value, c.id)}
            className={`flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-md border border-line pr-2 pl-1 text-xs hover:border-accent ${now?.id === c.id ? ring : ""}`}
          >
            <span className="size-4 shrink-0 rounded border border-line" style={{ backgroundColor: c.value }} />
            <span className="truncate">{c.name}</span>
          </button>
        ))}
        {named.length > 0 && <span className="h-0 basis-full" />}
        {[null, ...colours].map((c) => (
          <Tooltip key={c ?? "none"} label={c ?? none}>
            <button
              role="radio"
              aria-checked={plain === c}
              aria-label={c ?? none}
              onClick={() => onChange(c, null)}
              className={`size-6 cursor-pointer rounded-full border border-line ${plain === c ? ring : ""} ${c === null ? "bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]" : ""}`}
              style={c ? { backgroundColor: c } : undefined}
            />
          </Tooltip>
        ))}
        <Tooltip label="Any colour">
          <label
            className={`relative grid size-6 cursor-pointer place-items-center rounded-full border border-line text-xs hover:border-accent ${other ? ring : "text-muted"}`}
            style={other ? { backgroundColor: plain } : undefined}
          >
            {!other && <span aria-hidden="true">+</span>}
            <input
              type="color"
              aria-label={`${heading}: any colour`}
              className="absolute inset-0 cursor-pointer opacity-0"
              value={value ?? "#3b82f6"}
              onChange={(e) => onChange(e.target.value.toLowerCase(), null)}
            />
          </label>
        </Tooltip>
      </div>
    </>
  );
}

/** A name for a colour, and whether everything that looks like it takes it. */
function NameColour({
  uses,
  named,
  onName,
  onCancel,
}: {
  uses: number;
  named: readonly NamedColour[];
  onName: (name: string, everywhere: boolean) => void;
  onCancel: () => void;
}) {
  const problemId = useId();
  const [name, setName] = useState("");
  const [everywhere, setEverywhere] = useState(true);
  const words = name.replace(/\s+/g, " ").trim();
  const taken = named.find((c) => sameName(c.name, words));
  return (
    <form
      className="mt-1.5 rounded-lg border border-line bg-bg p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (words && !taken) onName(words, everywhere && uses > 1);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // only this, not the editor
        onCancel();
      }}
    >
      <div className="flex gap-2">
        <input
          ref={(box) => box?.focus({ preventScroll: true })}
          aria-label="Name of the colour"
          aria-invalid={taken !== undefined}
          aria-describedby={taken && problemId}
          placeholder="Brand"
          maxLength={LIMITS.colourNameMax}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-card px-2 focus:border-accent focus:outline-none [@media(hover:none)]:text-base"
        />
        <button className={btn} disabled={!words || taken !== undefined}>
          Name
        </button>
      </div>
      {taken && (
        <p id={problemId} role="alert" className="mt-1.5 text-xs text-danger">
          There's a colour called {taken.name} already.
        </p>
      )}
      {uses > 1 && (
        <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs">
          <input type="checkbox" className="mt-px accent-accent" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
          Use it for all {uses} shapes in this colour
        </label>
      )}
    </form>
  );
}
