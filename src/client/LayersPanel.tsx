import { type ReactNode, useMemo, useRef, useState } from "react";
import { ComponentMark } from "./ComponentButtons.js";
import { CloseButton } from "./CloseButton.js";
import { ColourList, type ColourListProps } from "./ColourList.js";
import { dropPlace, flagTargets, type LayerRow, layerRows, type TreeItem } from "./layerTree.js";
import { Tooltip } from "./Tooltip.js";
import type { ComponentEntry } from "./useComponents.js";

interface Props extends ColourListProps {
  /** Every item on the canvas, hidden ones too, bottom first. */
  items: readonly TreeItem[];
  frames: ReadonlyMap<string, string>;
  contents: ReadonlyMap<string, readonly string[]>;
  orders: ReadonlyMap<string, readonly string[]>;
  hidden: ReadonlySet<string>;
  locked: ReadonlySet<string>;
  /** What's selected on the canvas. */
  selected: readonly string[];
  /** Only looking: a canvas locked by someone else, or no connection. */
  readOnly: boolean;
  /** Selects an item and brings it into view; `add`: adds it to the selection, or takes it out. */
  onSelect: (id: string, add: boolean) => void;
  onHide: (ids: string[], hidden: boolean) => void;
  onLock: (ids: string[], locked: boolean) => void;
  /** Puts an item right over or right under another; in a frame with a layout, right before or after it. */
  onPlace: (id: string, where: "over" | "under", other: string) => void;
  /** The canvas's components, to add linked copies from. */
  components: readonly ComponentEntry[];
  onAddCopy: (id: string) => void;
  onClose: () => void;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Everything on the canvas as a list, front first, with what's in each frame under it: click to select, drag
 * the grip to change the order, and hide or lock with the eye and the padlock, for everyone. See layerTree.ts.
 */
export function LayersPanel({
  items,
  frames,
  contents,
  orders,
  hidden,
  locked,
  selected,
  readOnly,
  onSelect,
  onHide,
  onLock,
  onPlace,
  components,
  onAddCopy,
  colours,
  colourUses,
  coloursInFrames,
  onColour,
  onDeleteColour,
  onClose,
}: Props) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(NONE);
  const rows = useMemo(() => layerRows({ items, frames, contents, orders, folded, hidden, locked }), [items, frames, contents, orders, folded, hidden, locked]);
  /** The row being dragged, and where it would go. */
  const [drag, setDrag] = useState<{ id: string; to: ReturnType<typeof dropPlace> } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const fold = (id: string) =>
    setFolded((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const dragTo = (id: string, y: number) => {
    const box = list.current!.getBoundingClientRect();
    // Near the top or bottom of the list, it scrolls.
    if (y < box.top + 24) list.current!.scrollTop -= 12;
    else if (y > box.bottom - 24) list.current!.scrollTop += 12;
    const over = [...list.current!.children].find((el) => {
      const r = el.getBoundingClientRect();
      return y >= r.top && y < r.bottom;
    }) as HTMLElement | undefined;
    if (!over) return setDrag({ id, to: null });
    const r = over.getBoundingClientRect();
    setDrag({ id, to: dropPlace(rows, id, over.dataset.layer!, y < r.top + r.height / 2 ? "upper" : "lower") });
  };
  /** From the keyboard: past the next row in the same frame. */
  const nudge = (row: LayerRow, by: 1 | -1) => {
    const peers = rows.filter((r) => r.frame === row.frame && r.ordered === row.ordered && (r.ordered || !r.isFrame));
    const other = peers[peers.indexOf(row) + by];
    if (other && !row.fixed) onPlace(row.id, by < 0 ? "over" : "under", other.id);
  };

  return (
    <section
      id="layers-panel"
      aria-label="Layers"
      data-no-pan
      className="pointer-events-auto flex max-h-full w-72 max-w-full flex-col overflow-hidden rounded-xl border border-line bg-card text-sm text-fg shadow-lg max-sm:max-h-[45dvh] max-sm:w-full"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }}
    >
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pr-1 pl-3">
        <h2 className="font-semibold">Layers</h2>
        <CloseButton label="Close layers" onClick={onClose} />
      </div>
      {components.length > 0 && <ComponentList components={components} readOnly={readOnly} onSelect={onSelect} onAddCopy={onAddCopy} />}
      {colours.length > 0 && <ColourList {...{ colours, colourUses, coloursInFrames, onColour, onDeleteColour, readOnly }} />}
      {rows.length === 0 ? (
        <p className="px-3 py-4 text-muted">Nothing here yet. What you add to the canvas is listed here, front first.</p>
      ) : (
        <ul ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
          {rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              selected={selected.includes(row.id)}
              readOnly={readOnly}
              dragging={drag?.id === row.id}
              line={drag?.to?.other === row.id ? drag.to.where : null}
              onFold={() => fold(row.id)}
              onSelect={(add) => onSelect(row.id, add)}
              onHide={() => onHide(flagTargets(row, rows, selected), !row.hidden)}
              onLock={() => onLock(flagTargets(row, rows, selected), !row.locked)}
              onNudge={(by) => nudge(row, by)}
              onDrag={(y) => dragTo(row.id, y)}
              onDrop={(cancel) => {
                if (drag?.to && !cancel) onPlace(row.id, drag.to.where, drag.to.other);
                setDrag(null);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The canvas's components above the layers: click one to go to it, or its button to add a linked copy where you are. */
function ComponentList({ components, readOnly, onSelect, onAddCopy }: Pick<Props, "components" | "readOnly" | "onSelect" | "onAddCopy">) {
  return (
    <section aria-label="Components" className="shrink-0 border-b border-line p-1">
      <h3 className="px-2 pt-1 pb-0.5 text-xs font-semibold text-muted">Components</h3>
      <ul className="max-h-34 overflow-y-auto overscroll-contain [@media(hover:none)]:max-h-30">
        {components.map(({ id, name, copies }) => (
          <li key={id} className="flex h-8 items-center rounded-md hover:bg-bg [@media(hover:none)]:h-10">
            <button
              className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 pl-2 text-left"
              onClick={() => onSelect(id, false)}
              aria-label={`Go to ${name}`}
            >
              <ComponentMark of="component" className="size-4 shrink-0 text-accent" />
              <span className="truncate">{name}</span>
              <span className="shrink-0 pr-2 text-xs text-muted">{copies === 1 ? "1 copy" : `${copies} copies`}</span>
            </button>
            {!readOnly && (
              <Tooltip side="bottom" label="Add a linked copy" detail="Where you are on the canvas">
                <button className={SMALL} onClick={() => onAddCopy(id)} aria-label={`Add a linked copy of ${name}`}>
                  <Icon>
                    <path d="M12 5v14M5 12h14" />
                  </Icon>
                </button>
              </Tooltip>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface RowProps {
  row: LayerRow;
  selected: boolean;
  readOnly: boolean;
  dragging: boolean;
  /** Where the dragged row would go, beside this one. */
  line: "over" | "under" | null;
  onFold: () => void;
  onSelect: (add: boolean) => void;
  onHide: () => void;
  onLock: () => void;
  onNudge: (by: 1 | -1) => void;
  onDrag: (y: number) => void;
  onDrop: (cancel: boolean) => void;
}

/** Shown when the row is pointed at or in use, and always, but faint, where there's no pointer to do that with. */
const QUIET = "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-40";
const SMALL = "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:text-fg disabled:cursor-default [@media(hover:none)]:size-9";

function Row({ row, selected, readOnly, dragging, line, onFold, onSelect, onHide, onLock, onNudge, onDrag, onDrop }: RowProps) {
  const pressed = useRef(false);
  return (
    <li
      data-layer={row.id}
      className={`group relative flex h-8 items-center rounded-md [@media(hover:none)]:h-10 ${selected ? "bg-accent/15" : "hover:bg-bg"} ${dragging ? "opacity-50" : ""}`}
      style={{ paddingLeft: Math.min(row.depth, 8) * 14 }}
    >
      {line && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded bg-accent ${line === "over" ? "-top-px" : "-bottom-px"}`}
        />
      )}
      {row.isFrame && row.holds.length > 0 ? (
        <button
          className="grid h-full w-5 shrink-0 cursor-pointer place-items-center text-muted hover:text-fg"
          onClick={onFold}
          aria-expanded={!row.folded}
          aria-label={row.folded ? `Show what's in ${row.label}` : `Fold ${row.label}`}
        >
          <svg className={`size-3 transition-transform ${row.folded ? "" : "rotate-90"}`} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5l8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        <span className="w-5 shrink-0" />
      )}
      <button
        className={`flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left disabled:cursor-default ${row.hidden ? "text-muted opacity-60" : ""} ${row.isFrame ? "font-medium" : ""}`}
        onClick={(e) => onSelect(e.shiftKey || e.metaKey || e.ctrlKey)}
        disabled={row.hidden}
        aria-pressed={selected}
        aria-label={`${row.label}${row.mark ? `, ${row.mark === "copy" ? "linked copy" : "component"}` : ""}${row.hidden ? ", hidden" : ""}${row.locked ? ", locked" : ""}`}
      >
        {row.mark ? (
          <ComponentMark of={row.mark} className="size-4 shrink-0 text-accent" />
        ) : (
          <KindIcon kind={row.type === "frame" || row.type === "text" ? row.type : row.kind} />
        )}
        <span className="truncate">{row.label}</span>
      </button>
      {(!readOnly || row.locked) && (
        <Tooltip side="bottom" label={row.locked ? "Unlock" : "Lock"} detail={row.locked ? undefined : "Nobody can move, change or delete it"}>
          <button
            className={`${SMALL} ${row.locked ? "text-fg" : QUIET}`}
            onClick={onLock}
            disabled={readOnly}
            aria-pressed={row.locked}
            aria-label={`Lock ${row.label}`}
          >
            <Icon>
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d={row.locked ? "M8 11V8a4 4 0 0 1 8 0v3" : "M8 11V7a4 4 0 0 1 7.5-2"} />
            </Icon>
          </button>
        </Tooltip>
      )}
      {(!readOnly || row.hidden) && (
        <Tooltip side="bottom" label={row.hidden ? "Show" : "Hide"} detail="For everyone on this canvas">
          <button
            className={`${SMALL} ${row.hidden ? "text-fg" : QUIET}`}
            onClick={onHide}
            disabled={readOnly}
            aria-pressed={row.hidden}
            aria-label={`Hide ${row.label}`}
          >
            <Icon>
              <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
              <circle cx="12" cy="12" r="2.8" />
              {row.hidden && <path d="M4 4l16 16" />}
            </Icon>
          </button>
        </Tooltip>
      )}
      {!readOnly &&
        (row.fixed || (row.ordered ? row.locked : row.isFrame) ? (
          <span className="w-6 shrink-0" />
        ) : (
          <button
            className={`grid h-full w-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted hover:text-fg active:cursor-grabbing ${dragging ? "" : QUIET}`}
            aria-label={`Move ${row.label}: drag, or press the up and down arrows`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              pressed.current = true;
            }}
            onPointerMove={(e) => pressed.current && onDrag(e.clientY)}
            onPointerUp={() => {
              pressed.current = false;
              onDrop(false);
            }}
            onPointerCancel={() => {
              pressed.current = false;
              onDrop(true);
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              e.stopPropagation();
              onNudge(e.key === "ArrowUp" ? -1 : 1);
            }}
          >
            <svg className="size-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {[5, 12, 19].flatMap((y) => [8, 16].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.9" />))}
            </svg>
          </button>
        ))}
    </li>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="size-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ICONS: Record<string, ReactNode> = {
  frame: <path d="M7 3v18M17 3v18M3 7h18M3 17h18" />,
  text: <path d="M5 6V5h14v1M12 5v14M9 19h6" />,
  note: <path d="M5 5h14v9l-5 5H5zM14 19v-5h5" />,
  picture: <path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4" />,
  diagram: <path d="M4 4h6v5H4zM14 15h6v5h-6zM7 9v8.5h7" />,
  checklist: <path d="M4 7l1.5 1.5L8 6M4 16l1.5 1.5L8 15M12 7h8M12 16h8" />,
  widget: <path d="M4 5h16v14H4zM7 15l3.5-4 3 2.5L17 9" />,
  video: <path d="M4 6h16v12H4zM10 9.5v5l4.5-2.5z" />,
  asset: <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />,
  stroke: <path d="M4 18c4-8 6 2 9-5s4-6 7-7" />,
  shape: <path d="M4 9h11v11H4zM9 9a6 6 0 1 1 6 6" />,
};

const KindIcon = ({ kind }: { kind: string }) => <Icon>{ICONS[kind] ?? ICONS.shape}</Icon>;

/** Opens and closes the layers panel: at the end of the zoom controls, or a round button on phones. */
export function LayersButton({ open, round = false, onClick }: { open: boolean; round?: boolean; onClick: () => void }) {
  return (
    <Tooltip side="top" label={open ? "Hide layers" : "Layers"} keys={["P"]} detail="Everything on the canvas: reorder, hide and lock">
      <button
        className={
          round
            ? "grid size-10.5 cursor-pointer place-items-center rounded-full border border-line bg-card shadow-lg aria-pressed:text-accent"
            : "grid h-8 cursor-pointer place-items-center border-l border-line px-2.5 hover:bg-bg aria-pressed:text-accent"
        }
        onClick={onClick}
        aria-pressed={open}
        aria-expanded={open}
        aria-controls="layers-panel"
        aria-label="Layers"
      >
        <Icon>
          <path d="M12 4l9 5-9 5-9-5zM4 13.5l8 4.5 8-4.5" />
        </Icon>
      </button>
    </Tooltip>
  );
}
