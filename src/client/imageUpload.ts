import { LIMITS } from "../shared/protocol.js";

/** An image file ready to upload: what's sent, and its size in pixels. */
export interface PreparedImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Types the server keeps as they are (IMAGE_FILE_TYPES); anything else is converted first. */
const KEPT = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** Whether a dropped or pasted file looks like a picture (its type, or else its name). */
export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif|ico)$/i.test(file.name);
}

/** Opens a picture in the browser, by way of an <img> (which also opens SVG, unlike createImageBitmap()). */
async function decode(file: Blob): Promise<HTMLImageElement> {
  // A drawing as text in its address: Chrome doesn't let one with HTML in it (foreignObject) be drawn again when it's opened as a file.
  const url = file.type === "image/svg+xml" ? `data:image/svg+xml,${encodeURIComponent(await file.text())}` : URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  return img.decode().then(
    () => (URL.revokeObjectURL(url), img),
    () => {
      URL.revokeObjectURL(url);
      throw new Error("That file couldn't be opened as a picture.");
    },
  );
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * A picture as it's uploaded: a PNG, JPEG, GIF or WebP that's small enough is sent as it is (a GIF
 * keeps its animation); a bigger one, or any other kind the browser can open (SVG, AVIF, HEIC in
 * Safari…), is drawn again at most LIMITS.imageEdgeMax pixels on its longest side, as WebP (JPEG
 * where the browser can't write WebP and the PNG it gives instead is too big).
 */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const img = await decode(file);
  // An SVG with no size of its own opens at 0 × 0 in some browsers, or 300 × 150 in others.
  const width = img.naturalWidth || 1024;
  const height = img.naturalHeight || 768;
  const edge = Math.max(width, height);
  const gifFits = file.type === "image/gif" && file.size <= LIMITS.imageBytesMax;
  if (KEPT.has(file.type) && file.size <= LIMITS.imageBytesMax && (edge <= LIMITS.imageEdgeMax || gifFits)) return { blob: file, width, height };

  const scale = Math.min(1, LIMITS.imageEdgeMax / edge);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  let blob = await toBlob(canvas, "image/webp", 0.85);
  // Browsers that can't write WebP give a PNG; a photo as PNG may be too big, so then JPEG.
  if (!blob || (blob.type !== "image/webp" && blob.size > LIMITS.imageBytesMax)) blob = await toBlob(canvas, "image/jpeg", 0.85);
  if (!blob || blob.size > LIMITS.imageBytesMax) throw new Error(`That picture is too big: pictures can be at most ${LIMITS.imageBytesMax / 1024 / 1024} MB.`);
  return { blob, width: canvas.width, height: canvas.height };
}

/** Uploads a prepared picture; resolves with the name the server keeps it under, for image.create. `of`: one of all a file has, which may be many. */
export async function uploadImage(blob: Blob, of?: "canvas-file"): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`/api/images${of ? `?for=${of}` : ""}`, {
      method: "POST",
      body: blob,
      headers: { "content-type": blob.type || "application/octet-stream" },
    });
  } catch {
    throw new Error("The picture couldn't be uploaded: check your connection and try again.");
  }
  const body = (await res.json().catch(() => ({}))) as { file?: string; error?: string };
  if (!res.ok || typeof body.file !== "string") throw new Error(body.error ?? "The picture couldn't be uploaded. Try again.");
  return body.file;
}

/** A picture's name from its file's: without the extension; pasted ones, which browsers call "image.png", are "Pasted picture". */
export function imageName(file: { name?: string }, pasted = false): string {
  const name = (file.name ?? "").replace(/\.[a-z0-9]{2,5}$/i, "").trim();
  if (!name || (pasted && /^image$/i.test(name))) return "Pasted picture";
  return name.slice(0, LIMITS.imageNameMax);
}
