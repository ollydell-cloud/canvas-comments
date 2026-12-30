import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Tooltip } from "./Tooltip.js";

/** How long a colour being tried out rests before it's sent, as in the shape editor. */
const SEND_AFTER_MS = 300;

let sessions = 0;

interface Props {
  value: string;
  /** What the colour picker is called. */
  name: string;
  /** What pressing it does. */
  label: string;
  detail?: string;
  disabled: boolean;
  /** Sends a colour once it rests; those with the same merge key are undone together. */
  onPick: (value: string, merge: string) => Promise<unknown> | null;
}

/** A named colour as a square, with the browser's colour picker behind it. */
export function ColourSquare({ value, name, label, detail, disabled, onPick }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const pending = useRef<{ value: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [merge] = useState(() => `colour-${++sessions}`);

  const send = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    // It shows what was picked until the server has it, unless something newer is on its way.
    const done = () => pending.current ?? setPicked(null);
    const sent = onPick(p.value, merge);
    if (!sent) done();
    else void sent.catch(() => {}).finally(done);
  };
  const pick = (next: string) => {
    setPicked(next);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { value: next, timer: setTimeout(send, SEND_AFTER_MS) };
  };
  // Closing sends what's waiting.
  const flush = useEffectEvent(send);
  useEffect(() => () => flush(), []);

  const shown = picked ?? value;
  return (
    <Tooltip side="bottom" label={disabled ? shown : label} detail={disabled ? undefined : detail}>
      <label
        className={`relative size-5 shrink-0 rounded-md border border-line focus-within:ring-2 focus-within:ring-accent ${disabled ? "" : "cursor-pointer"}`}
        style={{ backgroundColor: shown }}
      >
        <input
          type="color"
          aria-label={name}
          disabled={disabled}
          className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
          value={shown}
          onChange={(e) => pick(e.target.value.toLowerCase())}
        />
      </label>
    </Tooltip>
  );
}
