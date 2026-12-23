import { Tooltip } from "./Tooltip.js";

/** What the selected shape's options offer for components: by what it is, and what each button does (useComponents.ts). */
export type ComponentOptions =
  | { is: "frame"; onMake: () => void }
  | { is: "component"; copies: number; onAddCopy: () => void }
  /** A linked copy's frame, or an item in one. */
  | { is: "copy" | "part"; hasOwn: boolean; onReset: () => void; onGoTo: () => void; onDetach: () => void }
  /** A linked copy whose component has been deleted. */
  | { is: "left"; onDetach: () => void };

/** The mark of a component, four diamonds, or of a linked copy, one: on frames' names, in the layers panel and on the buttons. */
export function ComponentMark({ of, className }: { of: "component" | "copy"; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path
        d={
          of === "component"
            ? "M12 2.5l3.6 3.6L12 9.7 8.4 6.1zM12 14.3l3.6 3.6-3.6 3.6-3.6-3.6zM6.1 8.4L9.7 12l-3.6 3.6L2.5 12zM17.9 8.4l3.6 3.6-3.6 3.6-3.6-3.6z"
            : "M12 4l8 8-8 8-8-8z"
        }
      />
    </svg>
  );
}

interface Props {
  options: ComponentOptions;
  /** The bar's look for a button. */
  button: string;
  disabled: boolean;
}

/** The options bar's buttons for making a component and using its linked copies. */
export function ComponentButtons({ options, button, disabled }: Props) {
  const make = (label: string, detail: string, onClick: () => void, picture: React.ReactNode, off = false) => (
    <Tooltip label={label} detail={detail}>
      <button className={button} aria-label={label} disabled={disabled || off} onClick={onClick}>
        {picture}
      </button>
    </Tooltip>
  );
  const line = (d: string) => (
    <svg
      className="size-[18px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
  const detach = (onDetach: () => void, detail: string) => make("Detach", detail, onDetach, line("M12 4l8 8-8 8-8-8zM5 5l14 14"));
  switch (options.is) {
    case "frame":
      return make(
        "Make component",
        "Then add linked copies of it, which change when it does",
        options.onMake,
        <ComponentMark of="component" className="size-[18px]" />,
      );
    case "component":
      return (
        <>
          {make("Add a linked copy", "It changes when this does", options.onAddCopy, line("M9.5 5.5l6.5 6.5-6.5 6.5L3 12zM19 4v6M16 7h6"))}
          <span className="px-1.5 text-xs whitespace-nowrap text-muted">
            {options.copies === 0 ? "No linked copies yet" : `${options.copies} linked ${options.copies === 1 ? "copy" : "copies"}`}
          </span>
        </>
      );
    case "copy":
    case "part":
      return (
        <>
          {make(
            "Go to component",
            options.is === "copy" ? "What this copy follows" : "What this follows, in the component",
            options.onGoTo,
            <ComponentMark of="component" className="size-[18px]" />,
          )}
          {make(
            "Reset",
            options.is === "copy" ? "Gives all of it the component's words, colours and width again" : "Gives it the component's words and colours again",
            options.onReset,
            line("M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4"),
            !options.hasOwn,
          )}
          {options.is === "copy" && detach(options.onDetach, "Makes it an ordinary frame, as it looks now")}
        </>
      );
    case "left":
      return detach(options.onDetach, "Its component was deleted. This makes it an ordinary frame");
  }
}
