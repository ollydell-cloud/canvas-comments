import { filterPixels, readFilter } from "../shared/colourFilter.js";
import type { PageColour } from "../shared/pageColours.js";
import { type PageItem, pageItems, type PictureCut } from "../shared/pageItems.js";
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

  // Each picture once, however often it's shown the same.
  const pictures = new Map(items.flatMap((i) => (i.kind === "picture" ? [[keyOf(i), i] as const] : [])));
  const used = [...pictures.keys()];
  if (used.length > LIMITS.imagesMax) throw new Error(`That page has ${used.length} pictures, and a canvas holds at most ${LIMITS.imagesMax}.`);
  const files = new Map<string, Kept>();
  const waiting = [...used];
  let done = 0;
  const next = async (): Promise<void> => {
    for (let i = waiting.shift(); i !== undefined; i = waiting.shift()) {
      const file = await keep(sources[pictures.get(i)!.picture]!, pictures.get(i)!).catch(() => null); // one that fails isn't worth losing the page for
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

type PagePictureItem = Extract<PageItem, { kind: "picture" }>;
/** A picture's file on the server, and whether it's cut as the page cuts it: a drawing can't be. */
interface Kept {
  file: string;
  isCut: boolean;
}
/** The same for two that are the same picture, cut alike. */
const keyOf = ({ picture, cut, x, y, w, h }: PagePictureItem) =>
  JSON.stringify([picture, cut && [cut.whole.x - x, cut.whole.y - y, cut.whole.w, cut.whole.h, w, h, ...cut.corners].map(Math.round)]);

function message(item: PageItem, dx: number, dy: number, files: ReadonlyMap<string, Kept>): NewItemMessage {
  const place = { x: item.x + dx, y: item.y + dy, w: item.w, h: item.h };
  if (item.kind === "shape") {
    const { type, ...fields } = item.fields;
    return { ...fields, type: "shape.create", shapeType: type, ...place };
  }
  const kept = files.get(keyOf(item));
  if (!kept) return { type: "shape.create", shapeType: "rect", ...place, fill: MISSING, stroke: null };
  if (item.cut && !kept.isCut) Object.assign(place, item.cut.whole, { x: item.cut.whole.x + dx, y: item.cut.whole.y + dy });
  return { type: "image.create", ...place, file: kept.file, name: item.name.slice(0, LIMITS.imageNameMax) };
}

/** Has the server keep a picture, cut to what shows of it, in the colours the page gives it. */
async function keep(source: PageSource, item: PagePictureItem): Promise<Kept> {
  // One that's turned is cut after that.
  const { file, blob, isCut } = await found(source, source.turn ? { ...item, cut: undefined } : item);
  if (!source.filter && !source.ink && !source.turn) return { file: file ?? (await send(blob!)), isCut };
  const made = await painted(blob ?? (await (await fetch(`/api/images/${file}`)).blob()), source);
  if (!source.turn) return { file: await send(made), isCut };
  const cut = await cropped(await turnedAbout(made, source.turn), undefined, partOf(item));
  return { file: await send(cut.blob), isCut: cut.isCut };
}

/** What shows of a cut picture, in the box it's in. */
const partOf = ({ x, y, w, h, cut }: PagePictureItem) => cut && { ...cut, x: x - cut.whole.x, y: y - cut.whole.y, w, h };

/** A picture turned about its middle, in a box it just fits in. */
async function turnedAbout(blob: Blob, { degrees, w, h, corners }: NonNullable<PageSource["turn"]>): Promise<Blob> {
  const img = await createImageBitmap(blob);
  const angle = (degrees * Math.PI) / 180;
  const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [across, down] = [w * c + h * s, w * s + h * c];
  const scale = Math.min(Math.max(img.width / w, img.height / h), LIMITS.imageEdgeMax / Math.max(across, down));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(across * scale)), Math.max(1, Math.round(down * scale)));
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  if (corners) {
    ctx.roundRect(-w / 2, -h / 2, w, h, [...corners]);
    ctx.clip();
  }
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
}

/** A picture in other colours: only its outline in one (`ink`), then the page's filters. */
async function painted(blob: Blob, { ink, filter }: Pick<PageSource, "ink" | "filter">): Promise<Blob> {
  // Drawn by way of prepareImage() first, which can open a drawing (SVG), and makes a large one smaller.
  const img = await createImageBitmap((await prepareImage(blob)).blob);
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  if (ink) {
    const [r, g, b, a] = ink;
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = `rgb(${r} ${g} ${b} / ${a})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const steps = readFilter(filter ?? "");
  if (steps.length > 0) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    filterPixels(pixels.data, steps);
    ctx.putImageData(pixels, 0, 0);
  }
  return canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
}

/** A picture, cut to what shows of it: on the server already (`file`), or still to be sent. */
async function found(source: PageSource, item: PagePictureItem): Promise<{ file?: string; blob?: Blob; isCut: boolean }> {
  const part = partOf(item);
  const shown = source.turn ?? item.cut?.whole ?? item;
  /** A drawing's code, as a picture of the size it's shown at. */
  const keepDrawing = async (svg: string, how?: "slice" | "meet") => {
    const { blob } = await prepareImage(new Blob([how ? sized(svg, shown, how) : svg], { type: "image/svg+xml" }));
    return cropped(blob, undefined, part);
  };
  if ("svg" in source) return keepDrawing(source.svg);
  const { url, crop, fits } = source;
  const how = crop && !fits ? "slice" : "meet";
  if (url.startsWith("data:")) {
    const whole = await (await fetch(url)).blob();
    if (whole.type.startsWith("image/svg+xml")) return keepDrawing(await whole.text(), how);
    return cropped(whole, crop, part);
  }
  // One of this app's own, as in a page an assistant was given.
  const own = new URL(url);
  const known = own.origin === location.origin ? /^\/api\/images\/([^/]+)$/.exec(own.pathname)?.[1] : undefined;
  const got = known && IMAGE_FILE.test(known) ? { file: known } : await fetched(url);
  if ("svg" in got) return keepDrawing(got.svg, how);
  const { file } = got;
  if (!crop && !part) return { file, isCut: false };
  const whole = await (await fetch(`/api/images/${file}`)).blob();
  const { blob, isCut } = await cropped(whole, crop, part);
  return blob === whole ? { file, isCut } : { blob, isCut };
}

const send = async (blob: Blob) => uploadImage((await prepareImage(blob)).blob, "canvas-file");

/** Has the server fetch a page, which a browser can't from another website. Its address is where it was in the end. */
export async function pageAt(link: string): Promise<PageFrom> {
  const request = () => fetch("/api/pages/fetch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }) });
  const { html, url } = await answerOf<{ html: string; url: string }>(request, "The page couldn't be fetched.");
  return { code: html, address: url };
}

/** Has the server fetch a picture from another website: a browser may show it, but not read it. */
async function fetched(url: string): Promise<{ file: string } | { svg: string }> {
  const res = await fetch("/api/images/fetch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
  const { file, svg } = (await res.json()) as { file?: string; svg?: string };
  if (res.ok && svg) return { svg };
  if (!res.ok || !file) throw new Error("The picture couldn't be fetched.");
  return { file };
}

/** A drawing's code, made to fill a box of this size as the page does, twice as sharp. It's only read here: it's shown by an `<img>`, where no scripts run. */
function sized(code: string, { w, h }: { w: number; h: number }, how: "slice" | "meet"): string {
  const doc = new DOMParser().parseFromString(code, "image/svg+xml");
  const svg = doc.documentElement;
  if (svg.localName !== "svg") throw new Error("The picture couldn't be read.");
  const [ownW, ownH] = ["width", "height"].map((k) => (/^[\d.]+(px)?$/.test(svg.getAttribute(k) ?? "") ? parseFloat(svg.getAttribute(k)!) : 0)) as [
    number,
    number,
  ];
  if (!svg.hasAttribute("viewBox") && ownW > 0 && ownH > 0) svg.setAttribute("viewBox", `0 0 ${ownW} ${ownH}`);
  svg.setAttribute("width", `${w * 2}`);
  svg.setAttribute("height", `${h * 2}`);
  if (svg.getAttribute("preserveAspectRatio") !== "none") svg.setAttribute("preserveAspectRatio", `xMidYMid ${how}`);
  return new XMLSerializer().serializeToString(doc);
}

/**
 * What shows of a picture: its middle, in the shape of the box it fills (`crop`), and of that only a part, with round corners
 * (`part`, its place in the box the picture is in). The picture itself if that's all of it.
 */
async function cropped(
  blob: Blob,
  crop: { w: number; h: number } | undefined,
  part: (PictureCut & { x: number; y: number; w: number; h: number }) | undefined,
): Promise<{ blob: Blob; isCut: boolean }> {
  const fills = crop && crop.w >= 1 && crop.h >= 1 ? crop : undefined;
  if (!fills && !part) return { blob, isCut: false };
  const img = await createImageBitmap(blob).catch(() => null); // not a drawing (SVG), which is shown whole
  if (!img) return { blob, isCut: false };
  const scale = fills ? Math.min(img.width / fills.w, img.height / fills.h) : 1;
  let [w, h] = fills ? [fills.w * scale, fills.h * scale] : [img.width, img.height];
  let [x, y] = [(img.width - w) / 2, (img.height - h) / 2];
  if (!part) {
    [w, h] = [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
    if (Math.abs(w - img.width) <= 1 && Math.abs(h - img.height) <= 1) return { blob, isCut: false };
  }
  // Pixels to a unit of the page.
  const [across, down] = part ? [w / part.whole.w, h / part.whole.h] : [1, 1];
  if (part) [x, y, w, h] = [x + part.x * across, y + part.y * down, part.w * across, part.h * down];
  // A small picture's round corners are drawn sharper than its own pixels.
  const larger = part ? Math.max(1, 2 / across) : 1;
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * larger)), Math.max(1, Math.round(part ? part.h * across * larger : h)));
  const ctx = canvas.getContext("2d")!;
  const isRound = part?.corners.some((r) => r > 0) ?? false;
  if (part && isRound) {
    ctx.roundRect(
      0,
      0,
      canvas.width,
      canvas.height,
      part.corners.map((r) => r * across * larger),
    );
    ctx.clip();
  }
  ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  // A JPEG can't have see-through corners.
  return {
    blob: await canvas.convertToBlob({ type: blob.type === "image/jpeg" && !isRound ? "image/jpeg" : "image/webp", quality: 0.9 }),
    isCut: part !== undefined,
  };
}
