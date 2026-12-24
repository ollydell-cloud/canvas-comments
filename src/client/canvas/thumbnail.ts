import { LIMITS } from "../../shared/protocol.js";
import { type Rect, boundsOf } from "./camera.js";
import { imageScale } from "./frameImage.js";
import type { CanvasItem } from "./items.js";

/**
 * Bump when the thumbnail's look changes (size, framing, how items are drawn), so every canvas
 * gets a new one on its next visit.
 */
const THUMBNAIL_VERSION = 3; // 2: JPEGs (every iPhone) had black where items were left of or above the origin; 3: selection rings and handles were captured
/** Width of the image, in pixels. The list shows it at about a third of this, so it stays sharp on high-density screens. */
const WIDTH = 480;
/** Image qualities to try, best first, until one fits in LIMITS.thumbnailBytesMax. */
const WEBP_QUALITIES = [0.8, 0.6, 0.4];
const JPEG_QUALITIES = [0.75, 0.5];
/** Room around the items, in world pixels, above for their labels. */
const PADDING = { top: 32, side: 24 };

/** A short hash of a string (FNV-1a, 32 bits), in base 36. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * Fingerprint of the items a thumbnail would show, or null when there are none (nothing to
 * capture). When it differs from the one the stored thumbnail was made from, a new one is
 * captured. Item sets are fixed for now; when items can be changed, this changes with them.
 */
export function itemsKey(items: CanvasItem[]): string | null {
  return items.length ? `v${THUMBNAIL_VERSION}-${hash(JSON.stringify(items))}` : null;
}

/** The items' bounds, with room for their labels. */
function frameOf(items: CanvasItem[]): Rect {
  const b = boundsOf(items);
  return { x: b.x - PADDING.side, y: b.y - PADDING.top, w: b.w + PADDING.side * 2, h: b.h + PADDING.top + PADDING.side };
}

// ---------- Snapshots of WebGL canvases ----------

/**
 * A WebGL canvas keeps its picture only until the frame is shown, and the capture reads canvases
 * later, so each 3D model registers a function that draws a frame and reads it straight away. `scale` asks for at
 * least that many pixels to a world unit, for a picture larger than what's on screen.
 */
type Snapshot = (scale?: number) => string;
const snapshots = new WeakMap<HTMLCanvasElement, Snapshot>();

export function registerSnapshot(canvas: HTMLCanvasElement, snapshot: Snapshot): () => void {
  snapshots.set(canvas, snapshot);
  return () => snapshots.delete(canvas);
}

// ---------- Capture ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every element under these that matches. */
const allIn = <T extends Element>(roots: readonly Element[], selector: string) => roots.flatMap((r) => [...r.querySelectorAll<T>(selector)]);

/** True once every image under `roots` has loaded and every 3D model has started (no loading placeholders). */
function ready(roots: readonly Element[]): boolean {
  if (roots.some((r) => r.querySelector("[data-loading]"))) return false;
  if (allIn<HTMLImageElement>(roots, "img").some((img) => !img.complete)) return false;
  return allIn<HTMLCanvasElement>(roots, "canvas").every((c) => snapshots.has(c));
}

/** Waits until ready(), at most 10 seconds; whether it is. */
async function untilReady(roots: readonly Element[]): Promise<boolean> {
  for (let waited = 0; !ready(roots); waited += 250) {
    if (waited > 10_000) return false;
    await sleep(250);
  }
  return true;
}

/** What a copy leaves out or changes. */
interface CopyOptions {
  /** The only items copied, for drawing just their 3D models and maps, at the picture's own scale. */
  elements?: readonly HTMLElement[];
  filter?: (node: Node) => boolean;
  onCloneEachNode?: (node: Node) => void;
}

/** Draws what `layer` shows of the world rectangle `b` on a new, transparent canvas, `scale` pixels to a world unit. */
async function copyLayer(layer: HTMLElement, b: Rect, scale: number, { elements, ...copy }: CopyOptions = {}): Promise<HTMLCanvasElement> {
  const { domToCanvas } = await import("modern-screenshot");
  // Point each 3D model's toDataURL at a fresh frame while the copy is made.
  const canvases = allIn<HTMLCanvasElement>(elements ?? [layer], "canvas");
  for (const canvas of canvases) {
    const url = snapshots.get(canvas)?.(elements && scale);
    if (url) Object.defineProperty(canvas, "toDataURL", { value: () => url, configurable: true });
  }
  // Hover styles (a model's ring and label under the pointer) are off while it's copied (`not-in-data-capturing:`).
  layer.dataset.capturing = "";
  try {
    // Transparent. A background colour can't be asked of the copy: it would fill only the layer's own box, which starts
    // at the world's origin, so items left of or above it would be on transparent pixels, which JPEG makes black.
    return await domToCanvas(layer, {
      ...copy,
      width: b.w,
      height: b.h,
      scale,
      // The layer sits at the world's origin; move the rectangle's corner to the image's.
      style: { transform: `translate(${-b.x}px, ${-b.y}px)`, position: "static" } as Partial<CSSStyleDeclaration>,
      backgroundColor: null,
    });
  } finally {
    delete layer.dataset.capturing;
    for (const canvas of canvases) delete (canvas as { toDataURL?: unknown }).toDataURL;
  }
}

const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);

/**
 * A picture of the items in `layer` (the items only, in world space), as a data URL: WebP, or
 * JPEG on browsers that can't make WebP. Null if it isn't ready in time or is too large to send.
 */
export async function captureItems(layer: HTMLElement, items: CanvasItem[]): Promise<string | null> {
  if (items.length === 0) return null;
  if (!(await untilReady([layer]))) return null;
  const b = frameOf(items);
  // Drawn once, then encoded.
  const picture = await copyLayer(layer, b, WIDTH / b.w);
  // Busy canvases (hundreds of items) don't fit at the first quality: try lower ones first.
  for (const quality of WEBP_QUALITIES) {
    const image = picture.toDataURL("image/webp", quality);
    if (!image.startsWith("data:image/webp")) break; // Safari (every iPhone) makes PNG when asked for WebP
    if (bytesOf(image) <= LIMITS.thumbnailBytesMax) return image;
  }
  // JPEG has no transparency: the picture goes on the page's background, filling the whole image.
  const flat = document.createElement("canvas");
  flat.width = picture.width;
  flat.height = picture.height;
  const ctx = flat.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#ffffff";
  ctx.fillRect(0, 0, flat.width, flat.height);
  ctx.drawImage(picture, 0, 0);
  for (const quality of JPEG_QUALITIES) {
    const image = flat.toDataURL("image/jpeg", quality);
    if (bytesOf(image) <= LIMITS.thumbnailBytesMax) return image;
  }
  return null;
}

/**
 * A frame and what's in it, as a PNG: cut off at the frame's edges, without its name, the thin line round
 * it when it has no outline of its own, the ring and handles of a selected one, or
 * a widget's search box. Items that only lie over
 * it aren't in it. `elements` are those of the frame and its items.
 */
export async function captureFrame(layer: HTMLElement, frame: Rect & { id: string; outlined: boolean }, elements: readonly HTMLElement[]): Promise<Blob> {
  if (!(await untilReady(elements))) throw new Error("Some of what's in the frame hasn't loaded yet. Try again in a moment.");
  const kept = new Set<Node>(elements);
  /** What the items are in, up to the layer: copied for what's kept in it, without the rest. */
  const around = new Set<Node | null>([layer]);
  for (const el of elements) for (let at = el.parentNode; at && at !== layer; at = at.parentNode) around.add(at);
  const picture = await copyLayer(layer, frame, imageScale(frame.w, frame.h), {
    elements,
    filter: (node) => {
      if (around.has(node.parentNode)) return kept.has(node) || around.has(node);
      return !(node instanceof Element && node.matches("[data-frame-name], [data-ring], [data-handle], [data-control]"));
    },
    onCloneEachNode: (node) => {
      if (!frame.outlined && node instanceof HTMLElement && node.dataset.frameBox === frame.id) node.style.borderColor = "transparent";
    },
  });
  const blob = await new Promise<Blob | null>((done) => picture.toBlob(done, "image/png"));
  if (!blob) throw new Error("The browser couldn't make the picture. Try a smaller frame.");
  return blob;
}
