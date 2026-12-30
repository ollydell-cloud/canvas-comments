import type { PageColour } from "../shared/pageColours.js";
import { type PageItem, pageItems } from "../shared/pageItems.js";
import { IMAGE_FILE, LIMITS, type NewItemMessage } from "../shared/protocol.js";
import { answerOf } from "./canvasFile.js";
import { prepareImage, uploadImage } from "./imageUpload.js";
import { type PageSource, readPage } from "./pageReader.js";

/** How wide a page is read: as on a computer, or on a phone. */
export const PAGE_WIDTHS = { computer: 1280, phone: 390 } as const;
/** The most code a page can have, its pictures in it included, in characters. */
export const PAGE_CODE_MAX = 60_000_000;
const UPLOADS_AT_ONCE = 4;
/** A page to add: its code, and where it was on the web, if that's known. */
export interface PageFrom {
  code: string;
  address?: string;
}
/** In place of a picture that couldn't be fetched. */
const MISSING = "#e3e3e0";

/** Whether copied text is a web page's code. */
export const looksLikePage = (text: string): boolean => /^\s*(?:<!--[^]*?-->\s*)*<(?:!doctype\s+html|html)[\s>]/i.test(text);
/** Whether a dropped file is a web page. */
export const isPageFile = (file: File): boolean => file.type === "text/html" || /\.html?$/i.test(file.name);

export interface NewPage {
  w: number;
  h: number;
  /** The items at a place on the canvas, its frame first. */
  at: (x: number, y: number) => NewItemMessage[];
  /** The names the page has for its colours. */
  colours: PageColour[];
  /** How many of its pictures couldn't be fetched. */
  missing: number;
}

/** Reads a page, and sends its pictures to the server. `onPart`: how far it is, from 0 to 1. */
export async function newPage({ code, address }: PageFrom, width: number, onPart: (part: number) => void): Promise<NewPage> {
  if (code.length > PAGE_CODE_MAX) throw new Error("That page is too large.");
  const { page, name, sources, colours } = await readPage(code, width, address);
  const items = pageItems(page, name);
  if (items.length < 2) throw new Error("Nothing to show was found on that page. It may be made by scripts, which don't run here.");
  if (items.length > LIMITS.batchMax)
    throw new Error(`That page would be ${items.length} items, and at most ${LIMITS.batchMax} can be added at once. Try a part of it.`);
  if (page.h > LIMITS.shapeSizeMax) throw new Error("That page is too long. Try a part of it.");
  onPart(0.1);

  const used = [...new Set(items.flatMap((i) => (i.kind === "picture" ? [i.picture] : [])))];
  if (used.length > LIMITS.imagesMax) throw new Error(`That page has ${used.length} pictures, and a canvas holds at most ${LIMITS.imagesMax}.`);
  const files = new Map<number, string>();
  const waiting = [...used];
  let done = 0;
  const next = async (): Promise<void> => {
    for (let i = waiting.shift(); i !== undefined; i = waiting.shift()) {
      const file = await keep(sources[i]!).catch(() => null); // one that fails isn't worth losing the page for
      if (file) files.set(i, file);
      onPart(0.1 + (0.9 * ++done) / used.length);
    }
  };
  await Promise.all(Array.from({ length: UPLOADS_AT_ONCE }, next));

  const [root] = items as [PageItem];
  return {
    w: root.w,
    h: root.h,
    colours,
    missing: used.length - files.size,
    at: (x, y) => items.map((item) => message(item, x - root.x, y - root.y, files)),
  };
}

function message(item: PageItem, dx: number, dy: number, files: ReadonlyMap<number, string>): NewItemMessage {
  const place = { x: item.x + dx, y: item.y + dy, w: item.w, h: item.h };
  if (item.kind === "shape") {
    const { type, ...fields } = item.fields;
    return { ...fields, type: "shape.create", shapeType: type, ...place };
  }
  const file = files.get(item.picture);
  if (!file) return { type: "shape.create", shapeType: "rect", ...place, fill: MISSING, stroke: null };
  return { type: "image.create", ...place, file, name: item.name.slice(0, LIMITS.imageNameMax) };
}

/** Has the server keep a picture, and answers its file. */
async function keep(source: PageSource): Promise<string> {
  if ("svg" in source) return send(new Blob([source.svg], { type: "image/svg+xml" }));
  const { url, crop } = source;
  if (url.startsWith("data:")) return send(await cropped(await (await fetch(url)).blob(), crop));
  // One of this app's own, as in a page an assistant was given.
  const own = new URL(url);
  const known = own.origin === location.origin ? /^\/api\/images\/([^/]+)$/.exec(own.pathname)?.[1] : undefined;
  const file = known && IMAGE_FILE.test(known) ? known : await fetched(url);
  if (!crop) return file;
  const blob = await (await fetch(`/api/images/${file}`)).blob();
  const cut = await cropped(blob, crop);
  return cut === blob ? file : send(cut);
}

const send = async (blob: Blob) => uploadImage((await prepareImage(blob)).blob, "canvas-file");

/** Has the server fetch a page, which a browser can't from another website. Its address is where it was in the end. */
export async function pageAt(link: string): Promise<PageFrom> {
  const request = () => fetch("/api/pages/fetch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }) });
  const { html, url } = await answerOf<{ html: string; url: string }>(request, "The page couldn't be fetched.");
  return { code: html, address: url };
}

/** Has the server fetch a picture from another website: a browser may show it, but not read it. */
async function fetched(url: string): Promise<string> {
  const res = await fetch("/api/images/fetch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
  const { file } = (await res.json()) as { file?: string };
  if (!res.ok || !file) throw new Error("The picture couldn't be fetched.");
  return file;
}

/** The middle of a picture, in the shape of the box it fills. The picture itself if that's its shape already. */
async function cropped(blob: Blob, crop: { w: number; h: number } | undefined): Promise<Blob> {
  if (!crop || crop.w < 1 || crop.h < 1) return blob;
  const img = await createImageBitmap(blob).catch(() => null); // not a drawing (SVG), which is shown whole
  if (!img) return blob;
  const scale = Math.min(img.width / crop.w, img.height / crop.h);
  const [w, h] = [Math.max(1, Math.round(crop.w * scale)), Math.max(1, Math.round(crop.h * scale))];
  if (Math.abs(w - img.width) <= 1 && Math.abs(h - img.height) <= 1) return blob;
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d")!.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, w, h);
  return canvas.convertToBlob({ type: blob.type === "image/jpeg" ? "image/jpeg" : "image/webp", quality: 0.9 });
}
