import { type ReactElement, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Props {
  /** What the control does, in a few words ("Sticky note"). */
  label: ReactNode;
  /** Its shortcut, one entry per key ("⌘", "Z"). */
  keys?: readonly string[];
  /** A second, quieter line: how to use it. */
  detail?: ReactNode;
  /** Which side of the control it opens on. */
  side?: "top" | "bottom" | "right";
  /** One control: an element. Its accessible name stays on the control (`aria-label`). */
  children: ReactElement;
}

/** How long the pointer rests on a control before its tooltip shows. Keyboard focus shows it at once. */
const DELAY = 400;
const MARGIN = 8;

/**
 * A formatted tooltip for a control: its name, shortcut keys and an optional hint. Shown after the
 * mouse rests on the control, or at once when it's reached with the keyboard; never on touch.
 * Hidden from screen readers, which read the control's `aria-label` instead, so put the same
 * words there. Rendered in `document.body` (fixed), or in the open modal dialog it's in, so it isn't clipped by the control's container.
 */
export function Tooltip({ label, keys, detail, side = "top", children }: Props) {
  const host = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Where it shows, and the element it's rendered in: an open modal dialog sits above the page, so a tooltip in one goes in it. */
  const [at, setAt] = useState<{ x: number; y: number; layer: Element } | null>(null);

  const open = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = host.current?.firstElementChild;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const layer = el.closest("dialog[open]") ?? document.body;
      if (side === "right") setAt({ x: r.right + MARGIN, y: r.top + r.height / 2, layer });
      else setAt({ x: r.left + r.width / 2, y: side === "top" ? r.top - MARGIN : r.bottom + MARGIN, layer });
    }, delay);
  };
  const close = () => {
    clearTimeout(timer.current);
    setAt(null);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // Escape hides it, as for native tooltips.
  useEffect(() => {
    if (!at) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAt(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at]);

  // Centred on the control, but kept inside the window. On its right, it starts beside the control.
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el || !at || side === "right") return;
    const w = el.offsetWidth;
    const left = Math.min(Math.max(at.x - w / 2, MARGIN), window.innerWidth - w - MARGIN);
    el.style.left = `${left}px`;
  }, [at, side]);

  return (
    <span
      ref={host}
      className="contents"
      onPointerEnter={(e) => e.pointerType === "mouse" && open(DELAY)}
      onPointerLeave={close}
      onPointerDown={close}
      onFocus={(e) => e.target.matches(":focus-visible") && open(0)}
      onBlur={close}
    >
      {children}
      {at &&
        createPortal(
          <div
            ref={tip}
            aria-hidden="true"
            className={`pointer-events-none fixed z-[60] w-max max-w-64 rounded-md bg-fg px-2.5 py-1.5 text-xs text-bg shadow-lg ${side === "top" ? "-translate-y-full" : side === "right" ? "-translate-y-1/2" : ""}`}
            style={{ top: at.y, left: at.x }}
          >
            <span className="flex items-center gap-2">
              <span className="font-medium">{label}</span>
              {keys && keys.length > 0 && (
                <span className="ml-auto flex gap-0.5">
                  {keys.map((k) => (
                    <kbd key={k} className="min-w-5 rounded border border-bg/25 px-1 text-center font-sans text-[11px] leading-[18px] text-bg/80">
                      {k}
                    </kbd>
                  ))}
                </span>
              )}
            </span>
            {detail && <span className="mt-0.5 block text-bg/70">{detail}</span>}
          </div>,
          at.layer,
        )}
    </span>
  );
}
