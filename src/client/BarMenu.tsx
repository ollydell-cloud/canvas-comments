import { createContext, type ReactNode, use, useEffect, useId, useRef, useState } from "react";
import { Tooltip } from "./Tooltip.js";

/** The look of a round button in the tools and the bar of options. */
export const BUTTON =
  "grid size-9 cursor-pointer place-items-center rounded-full text-fg hover:bg-bg aria-pressed:bg-accent aria-pressed:text-white disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";

/** Whether this is in a `BarPanel`, where there's room for names. */
const Named = createContext(false);
export const useNamed = () => use(Named);

/** The look of a named line in a menu or panel, tall enough for a finger. */
export const ROW =
  "flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-[13px] enabled:hover:bg-fg/5 aria-pressed:text-accent disabled:cursor-default disabled:opacity-40 pointer-coarse:py-2.5";

/** A button in the bar: its picture, with its name in a tooltip; or in a `BarPanel`, a line with both, which closes it. */
export function BarButton({
  label,
  detail,
  keys,
  icon,
  onClick,
  disabled,
  pressed,
  opens,
}: {
  label: string;
  detail?: string;
  keys?: string[];
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  /** It opens a dialog. */
  opens?: boolean;
}) {
  const named = useNamed();
  const button = (
    <button
      className={named ? ROW : BUTTON}
      data-row={named || undefined}
      aria-label={named ? undefined : label}
      aria-pressed={pressed}
      aria-haspopup={opens ? "dialog" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      {named && label}
    </button>
  );
  if (named) return button;
  return (
    <Tooltip label={label} detail={detail} keys={keys}>
      {button}
    </Tooltip>
  );
}

/**
 * On phones: a button in the bar that opens a panel under it, for what the bar has no room for. It
 * takes the bar's own controls: a `BarButton` in it shows its name too. A press outside or Escape
 * closes it, as does one of its lines (`data-row`); with `picks`, any button in it.
 */
export function BarPanel({
  label,
  icon,
  disabled = false,
  picks = false,
  children,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  picks?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = open && !disabled;

  useEffect(() => {
    if (!shown) return;
    panel.current?.focus({ preventScroll: true }); // so keys are for the panel, not for what's selected (onToolKey)
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [shown]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !shown) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        className={BUTTON}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {icon}
      </button>
      {shown && (
        // Placed in the bar's area (App.tsx), not by the button, so it's never over the tools or past the edge.
        <div
          ref={panel}
          tabIndex={-1}
          id={id}
          role="dialog"
          aria-label={label}
          className={`absolute top-full right-(--bar-right) left-(--bar-left) mx-auto mt-2 max-h-[calc(100dvh-8.5rem)] overflow-y-auto rounded-xl border border-line bg-card shadow-lg outline-none ${picks ? "flex w-fit justify-center p-2" : "w-[min(18rem,calc(100%-var(--bar-left)-var(--bar-right)))] py-1"}`}
          onClick={(e) => (e.target as Element).closest(picks ? "button" : "[data-row]") && close()}
        >
          <Named value={!picks}>{children}</Named>
        </div>
      )}
    </div>
  );
}

/** Controls that belong together: as they are in the bar; in a `BarPanel`, a line with their name before them, or `above` them for many. */
export function BarSection({ label, above = false, children }: { label: string; above?: boolean; children: ReactNode }) {
  if (!useNamed()) return children;
  return (
    <div className={`flex border-b border-line px-3 py-1.5 last:border-b-0 ${above ? "flex-col gap-1" : "items-center gap-3"}`}>
      <span className="w-10 shrink-0 text-xs text-muted">{label}</span>
      <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-1 ${above ? "-ml-2" : "justify-end"}`}>
        <Named value={false}>{children}</Named>
      </div>
    </div>
  );
}

/** ⋯, for a panel or menu with the rest. */
export const MORE_ICON = (
  <svg className="size-[18px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

/**
 * A button in the bar that opens a menu of `menuitem`s. The arrow keys move between them, and opening
 * focuses the first item that can be used; Escape closes it (and is stopped there, so the
 * selection stays), as does a press outside.
 */
export function BarMenu({
  label,
  detail,
  icon,
  button,
  disabled,
  busy = false,
  beside = false,
  children,
}: {
  label: string;
  detail?: string;
  icon: ReactNode;
  button: string;
  disabled: boolean;
  busy?: boolean;
  /** To the right of the whole bar it's in, in two columns: for the tools, on phones. */
  beside?: boolean;
  /** What a choice does. It also closes the menu, unless it has `data-stays`. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const shown = open && !disabled;

  useEffect(() => {
    if (!shown) return;
    root.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus();
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [shown]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div ref={root} className={beside ? "" : "relative"}>
      <Tooltip label={label} detail={detail}>
        <button
          ref={trigger}
          className={button}
          disabled={disabled}
          aria-busy={busy || undefined}
          aria-haspopup="menu"
          aria-expanded={shown}
          aria-controls={shown ? menuId : undefined}
          aria-label={label}
          onClick={() => setOpen(!open)}
        >
          {icon}
        </button>
      </Tooltip>
      {shown && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          // Upwards from the bar at the bottom of the canvas; downwards when it's at the top (narrower canvases, see App.tsx), as it always is on phones.
          className={`absolute rounded-md border border-line bg-card py-1 text-[13px] shadow-lg ${
            beside
              ? "bottom-0 left-full ml-2 grid short:top-0 short:bottom-auto w-[min(17rem,calc(100vw-5.5rem))] grid-cols-2"
              : "bottom-full left-1/2 mb-2 w-56 -translate-x-1/2 @max-[57rem]:top-full @max-[57rem]:bottom-auto @max-[57rem]:mt-2 @max-[57rem]:mb-0 compact:top-full! compact:bottom-auto! compact:mt-2! compact:mb-0!"
          }`}
          onClick={(e) => (e.target as Element).closest("[role=menuitem]:not([data-stays])") && close()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)")];
              const i = items.indexOf(document.activeElement as HTMLButtonElement);
              items.at((i + (e.key === "ArrowDown" ? 1 : -1)) % items.length)?.focus();
            }
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
