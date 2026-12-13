import type { Ref } from "react";
import { Tooltip } from "./Tooltip.js";

interface Props {
  /** What it closes, for screen readers ("Close history"). */
  label: string;
  /** Its tooltip: "Close" unless it stops something ("Cancel moving"). */
  tip?: string;
  onClick: () => void;
  autoFocus?: boolean;
  ref?: Ref<HTMLButtonElement>;
  className?: string;
}

/**
 * The one way to close a panel, dialog or thread: an × at the top right, with a "Close · Esc"
 * tooltip. Use it instead of a **Close**, **Done** or **Cancel** button that only closes something,
 * such as the notice while moving a thread. Forms keep **Cancel** beside their
 * main action, and confirmations keep their two choices.
 */
export function CloseButton({ label, tip = "Close", onClick, autoFocus, ref, className = "" }: Props) {
  return (
    <Tooltip side="bottom" label={tip} keys={["Esc"]}>
      <button
        ref={ref}
        type="button"
        className={`grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-bg hover:text-fg ${className}`}
        onClick={onClick}
        aria-label={label}
        autoFocus={autoFocus}
      >
        <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </Tooltip>
  );
}
