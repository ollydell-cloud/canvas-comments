import { LIMITS } from "../../shared/protocol.js";
import { type Rect, boundsOf } from "./camera.js";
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
 * later, so each 3D model registers a function that draws a frame and reads it straight away.
 */
const snapshots = new WeakMap<HTMLCanvasElement, () => string>();

export function registerSnapshot(canvas: HTMLCanvasElement, snapshot: () => string): () => void {
  snapshots.set(canvas, snapshot);
  return () => snapshots.delete(canvas);
}

// ---------- Capture ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True once every image has loaded and every 3D model has started (no loading placeholders). */
function ready(layer: HTMLElement): boolean {
  if (layer.querySelector("[data-loading]")) return false;
  if ([...layer.querySelectorAll("img")].some((img) => !img.complete)) return false;
  return [...layer.querySelectorAll("canvas")].every((c) => snapshots.has(c));
}

const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);

/**
 * A picture of the items in `layer` (the items only, in world space), as a data URL: WebP, or
 * JPEG on browsers that can't make WebP. Null if it isn't ready in time or is too large to send.
 */
export async function captureItems(layer: HTMLElement, items: CanvasItem[]): Promise<string | null> {
  if (items.length === 0) return null;
  for (let waited = 0; !ready(layer); waited += 250) {
    if (waited > 10_000) return null;
    await sleep(250);
  }
  const { domToCanvas } = await import("modern-screenshot");
  const b = frameOf(items);
  const options = {
    width: b.w,
    height: b.h,
    scale: WIDTH / b.w,
    // The layer sits at the world's origin; move the items' corner to the image's.
    style: { transform: `translate(${-b.x}px, ${-b.y}px)`, position: "static" } as Partial<CSSStyleDeclaration>,
  };

  // Point each 3D model's toDataURL at a fresh frame while the copy is made.
  const canvases = [...layer.querySelectorAll("canvas")];
  for (const canvas of canvases) {
    const url = snapshots.get(canvas)?.();
    if (url) Object.defineProperty(canvas, "toDataURL", { value: () => url, configurable: true });
  }
  // Hover styles (a model's ring and label under the pointer) are off while it's copied (`not-in-data-capturing:`).
  layer.dataset.capturing = "";
  try {
    // Drawn once, transparent, then encoded. A background colour can't be asked of the copy: it
    // would fill only the layer's own box, which starts at the world's origin, so items left of or
    // above it would be on transparent pixels, which JPEG makes black.
    const picture = await domToCanvas(layer, { ...options, backgroundColor: null });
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
  } finally {
    delete layer.dataset.capturing;
    for (const canvas of canvases) delete (canvas as { toDataURL?: unknown }).toDataURL;
  }
}
