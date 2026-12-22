/**
 * The layers panel's list (LayersPanel.tsx), worked out from the canvas's items: front first, as they're
 * stacked, with what's in a frame under it. Frames are under everything else (shared/layers.ts), so they come last.
 */

export interface TreeItem {
  id: string;
  /** Its kind, as in the thumbnail and map ("note", "shape"…), and a shape's type. */
  kind: string;
  type?: string;
  label?: string;
}

export interface LayerRow {
  id: string;
  kind: string;
  type?: string;
  label: string;
  /** How many frames it's in. */
  depth: number;
  /** The frame it's in, or null. Only rows in the same one can change places. */
  frame: string | null;
  isFrame: boolean;
  /** A frame's items, those in frames inside it included; none for other items. */
  holds: readonly string[];
  /** A frame whose items aren't listed. */
  folded: boolean;
  hidden: boolean;
  locked: boolean;
}

interface Tree {
  /** Every item, hidden ones too, bottom first. */
  items: readonly TreeItem[];
  /** Each item's frame (framesOf()), and what each frame holds (frameContents()). */
  frames: ReadonlyMap<string, string>;
  contents: ReadonlyMap<string, readonly string[]>;
  folded: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  locked: ReadonlySet<string>;
}

const NONE: readonly string[] = [];

const KIND_NAMES: Record<string, string> = {
  note: "Sticky note",
  shape: "Shape",
  text: "Text",
  frame: "Frame",
  picture: "Picture",
  diagram: "Diagram",
  checklist: "Checklist",
  widget: "Widget",
  video: "Video",
  asset: "3D model",
  stroke: "Highlight",
};

/** An item's first words, on one line, or else what it is. */
const nameOf = (item: TreeItem): string =>
  (item.label ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || KIND_NAMES[item.type ?? ""] || KIND_NAMES[item.kind] || "Item";

export function layerRows({ items, frames, contents, folded, hidden, locked }: Tree): LayerRow[] {
  const inside = new Map<string | null, TreeItem[]>();
  for (const item of items) {
    const frame = frames.get(item.id) ?? null;
    const list = inside.get(frame);
    if (list) list.push(item);
    else inside.set(frame, [item]);
  }
  const rows: LayerRow[] = [];
  const add = (frame: string | null, depth: number) => {
    for (const item of [...(inside.get(frame) ?? [])].reverse()) {
      const isFrame = item.type === "frame";
      const row: LayerRow = {
        id: item.id,
        kind: item.kind,
        ...(item.type !== undefined && { type: item.type }),
        label: nameOf(item),
        depth,
        frame,
        isFrame,
        holds: (isFrame && contents.get(item.id)) || NONE,
        folded: isFrame && folded.has(item.id),
        hidden: hidden.has(item.id),
        locked: locked.has(item.id),
      };
      rows.push(row);
      if (isFrame && !row.folded) add(item.id, depth + 1);
    }
  };
  add(null, 0);
  return rows;
}

/** Where a row dragged over another goes: over it (listed before) or under it. Null when it can't go there. */
export function dropPlace(rows: readonly LayerRow[], id: string, on: string, half: "upper" | "lower"): { where: "over" | "under"; other: string } | null {
  const dragged = rows.find((r) => r.id === id);
  const target = rows.find((r) => r.id === on);
  if (!dragged || !target || dragged.isFrame || target.isFrame || dragged.id === target.id || dragged.frame !== target.frame) return null;
  return { where: half === "upper" ? "over" : "under", other: on };
}

/** The items a click on a row's eye or lock changes: the whole selection when the row is part of it, and what's in each frame. */
export function flagTargets(row: LayerRow, rows: readonly LayerRow[], selected: readonly string[]): string[] {
  const chosen = selected.length > 1 && selected.includes(row.id) ? rows.filter((r) => selected.includes(r.id)) : [row];
  return [...new Set(chosen.flatMap((r) => [r.id, ...r.holds]))];
}
