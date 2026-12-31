/**
 * A frame resized together with what's in it, as a drawing from an SVG file is: everything in proportion, its lines, corners
 * and words too. What can't be resized (notes, checklists, highlighter strokes, linked copies) goes along, by its middle.
 * Pure. See DECISIONS.md (185).
 */
import { checklistHeight } from "./checklist.js";
import { type AddedItem, LIMITS, NOTE_SIZE, type ScaledItem, type Shape } from "./protocol.js";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const tenth = (n: number) => Math.round(n * 10) / 10;
/** The least a frame that resizes what's in it can be, each way. */
const FRAME_MIN = 8;

/** The smallest and largest each kind of item can be, each way; those left out keep their size. */
const SIZES: Partial<Record<AddedItem["kind"], readonly [min: number, max: number]>> = {
  diagram: [LIMITS.diagramSizeMin, LIMITS.diagramSizeMax],
  widget: [LIMITS.widgetSizeMin, LIMITS.widgetSizeMax],
  model: [LIMITS.modelSizeMin, LIMITS.modelSizeMax],
  video: [LIMITS.videoSizeMin, LIMITS.videoSizeMax],
  image: [LIMITS.imageSizeMin, LIMITS.imageSizeMax],
};

/** Whether it's resized with its frame. `linked`: the items of linked copies, whose size is their component's. */
const resizes = ({ kind, item }: AddedItem, linked: Linked): boolean => (kind === "shape" ? !linked.has(item.id) : kind in SIZES && !linked.has(item.id));

/** The linked copy each of a copy's items is in, by their ids, its frame too. */
export type Linked = ReadonlyMap<string, Pick<Shape, "id">>;

/** How many times larger a frame can be made with what's in it, from the least to the most: until something in it can't. */
export function scaleLimits(frame: Shape, inside: readonly AddedItem[], linked: Linked): { min: number; max: number } {
  let [min, max] = [FRAME_MIN / Math.min(frame.w, frame.h), LIMITS.shapeSizeMax / Math.max(frame.w, frame.h)];
  const within = (size: number, [least, most]: readonly [number, number]) => {
    min = Math.max(min, least / size);
    max = Math.min(max, most / size);
  };
  for (const added of inside) {
    if (!resizes(added, linked)) continue;
    const { kind, item } = added;
    if (kind === "shape") {
      // Words can only be so small. A small part of a drawing may stop getting smaller before the rest does.
      if (item.text && item.type !== "path" && item.type !== "frame") within(item.fontSize, [LIMITS.shapeFontMin, LIMITS.shapeFontMax]);
      within(Math.max(Math.abs(item.w), Math.abs(item.h), 1), [0, LIMITS.shapeSizeMax]);
    } else {
      const { w, h } = item as unknown as Box;
      within(Math.min(w, h), [SIZES[kind]![0], Infinity]);
      within(Math.max(w, h), [0, SIZES[kind]![1]]);
    }
  }
  // As it is now is always allowed.
  return { min: Math.min(min, 1), max: Math.max(max, 1) };
}

/** A shape's own measures, `by` times as large: only those that change. */
function scaledLook(s: Shape, by: number): Omit<ScaledItem, "id" | "x" | "y"> {
  const line = s.type === "line";
  const size = (n: number) => (line ? tenth(n * by) : Math.max(s.type === "path" ? 0.1 : 1, tenth(n * by)));
  const words = s.type !== "path" && s.type !== "frame";
  return {
    w: size(s.w),
    h: size(s.h),
    ...(s.strokeWidth > 0 && { strokeWidth: Math.min(LIMITS.shapeStrokeMax, Math.max(0.1, tenth(s.strokeWidth * by))) }),
    ...(s.radius > 0 && { radius: Math.min(LIMITS.shapeRadiusMax, tenth(s.radius * by)) }),
    ...(words && { fontSize: Math.min(LIMITS.shapeFontMax, Math.max(LIMITS.shapeFontMin, tenth(s.fontSize * by))) }),
    ...(s.layout && {
      layout: {
        ...s.layout,
        gap: Math.min(LIMITS.layoutSpaceMax, tenth(s.layout.gap * by)),
        padding: Math.min(LIMITS.layoutSpaceMax, tenth(s.layout.padding * by)),
      },
    }),
  };
}

/** The box of an item that keeps its size. */
function boxOf({ kind, item }: AddedItem): Box {
  if (kind === "note") return { x: item.x, y: item.y, w: NOTE_SIZE, h: NOTE_SIZE };
  if (kind === "checklist") return { x: item.x, y: item.y, w: item.w, h: checklistHeight(item) };
  return item as unknown as Box;
}

/** A frame and all that's in it, `by` times as large, with the frame's top left at (x, y): the frame first. */
export function scaledFrame(frame: Shape, inside: readonly AddedItem[], linked: Linked, by: number, x: number, y: number): ScaledItem[] {
  const all = new Map(inside.map((added) => [added.item.id, added]));
  const placed = (at: number, axis: "x" | "y") => (axis === "x" ? x : y) + (at - frame[axis]) * by;
  /** How far something that keeps its size goes: as its middle does. */
  const along = (box: Box) => ({ dx: placed(box.x + box.w / 2, "x") - box.x - box.w / 2, dy: placed(box.y + box.h / 2, "y") - box.y - box.h / 2 });
  const items = inside.map((added): ScaledItem => {
    const { id } = added.item;
    if (added.kind === "shape" && resizes(added, linked)) {
      return { id, x: tenth(placed(added.item.x, "x")), y: tenth(placed(added.item.y, "y")), ...scaledLook(added.item, by) };
    }
    const box = boxOf(added);
    if (resizes(added, linked)) return { id, x: tenth(placed(box.x, "x")), y: tenth(placed(box.y, "y")), w: tenth(box.w * by), h: tenth(box.h * by) };
    // What's in a linked copy goes as far as the copy does.
    const copy = linked.get(id);
    const { dx, dy } = along(copy && all.has(copy.id) ? boxOf(all.get(copy.id)!) : box);
    return { id, x: tenth(box.x + dx), y: tenth(box.y + dy) };
  });
  return [{ id: frame.id, x: tenth(x), y: tenth(y), ...scaledLook(frame, by) }, ...items];
}
