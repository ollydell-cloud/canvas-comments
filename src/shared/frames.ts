/**
 * What's in a frame. A frame is a shape (type `frame`) that holds the items inside it: they move
 * with it. Nothing is stored for that: an item is in a frame when it's drawn inside it, and frames are
 * drawn under everything else (layers.ts), so what you see in one is what it holds. Shared by the client
 * and the item tools (index.ts, mcp.ts). See DECISIONS.md (146).
 */

/** An item's box, and whether it's a frame. */
export interface Framed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  frame: boolean;
  /** The frame a linked copy's item is in, whatever it lies on (withLinks() in components.ts). Left out for others. */
  holder?: string;
}

/** How far an item moves. */
export interface Shift {
  dx: number;
  dy: number;
}

/**
 * Whether `item` can be in `frame`: its middle is inside, and it's no bigger either way, so a picture a small
 * frame lies on isn't in it. A frame is only in a larger one, so two are never in each other.
 */
export function holds(frame: Framed, item: Framed): boolean {
  if (frame.id === item.id || item.w > frame.w || item.h > frame.h) return false;
  if (item.frame && item.w * item.h >= frame.w * frame.h) return false;
  const [x, y] = [item.x + item.w / 2, item.y + item.h / 2];
  return x >= frame.x && x < frame.x + frame.w && y >= frame.y && y < frame.y + frame.h;
}

/**
 * Each item's frame: the smallest it's in, so one inside two belongs to the inner. Items in none are left out. `held`: an item
 * as it's told what it's in, if that isn't as it's drawn (auto-layout's stretched items).
 */
export function framesOf<T extends Framed>(items: readonly T[], held: (item: T) => Framed = (item) => item): Map<string, string> {
  const frames = items.filter((i) => i.frame).sort((a, b) => a.w * a.h - b.w * b.h || (a.id < b.id ? -1 : 1));
  const owner = new Map<string, string>();
  if (frames.length === 0) return owner;
  for (const item of items) {
    if (item.holder !== undefined) {
      owner.set(item.id, item.holder);
      continue;
    }
    const box = held(item);
    const frame = frames.find((f) => holds(f, box));
    if (frame) owner.set(item.id, frame.id);
  }
  return owner;
}

/** Everything in each frame, what's in the frames inside it included. Every frame is there, empty ones too. */
export function frameContents(items: readonly Framed[]): Map<string, string[]> {
  const contents = new Map(items.filter((i) => i.frame).map((f) => [f.id, [] as string[]]));
  const owner = framesOf(items);
  for (const item of items) for (let f = owner.get(item.id); f !== undefined; f = owner.get(f)) contents.get(f)!.push(item.id);
  return contents;
}

/**
 * `shifts` with what the moved frames carry: everything in one moves as far as it does, unless it's given a move
 * of its own (or is in an inner frame that is).
 */
export function carried(items: readonly Framed[], shifts: ReadonlyMap<string, Shift>): Map<string, Shift> {
  const all = new Map(shifts);
  if (!items.some((i) => i.frame && shifts.has(i.id))) return all;
  const owner = framesOf(items);
  for (const item of items) {
    if (shifts.has(item.id)) continue;
    let f = owner.get(item.id);
    while (f !== undefined && !shifts.has(f)) f = owner.get(f);
    if (f !== undefined) all.set(item.id, shifts.get(f)!);
  }
  return all;
}
