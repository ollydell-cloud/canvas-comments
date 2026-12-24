/** Downloading a frame as a picture or a web page: how large the picture is, the file's name, and saving it. captureFrame() in thumbnail.ts draws the picture; frameHtml() in shared/frameHtml.ts writes the page. */

/** Pixels per world unit, so text is sharp on high-density screens. */
const SCALE = 2;
/** The most pixels, and the longest side, a picture has: iPhones refuse a canvas over 4096 × 4096. */
const PIXELS_MAX = 4096 * 4096;
const SIDE_MAX = 8192;

/** How much larger than the frame its picture is: twice, or less for a frame too large for that. */
export function imageScale(w: number, h: number): number {
  return Math.min(SCALE, Math.sqrt(PIXELS_MAX / (w * h)), SIDE_MAX / Math.max(w, h));
}

/** The file's name: the frame's name, in any language, without what file systems refuse. */
export function frameFileName(name: string, type: "png" | "html"): string {
  const base = [
    ...name
      .normalize("NFC")
      .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, " ")
      .replace(/^[\s.]+/, "")
      .trim(),
  ]
    .slice(0, 80)
    .join("")
    .replace(/[\s.]+$/, "");
  return `${base || "Frame"}.${type}`;
}

/**
 * Saves a file. On phones and tablets through the share sheet, which can put a picture with the photos; elsewhere, or
 * if there's no sheet for it, as a download.
 */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia("(pointer: coarse)").matches && typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return; // closed the sheet
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A file's contents as a `data:` address, to put it in a page. */
export const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(new Error("A picture couldn't be read."));
    reader.readAsDataURL(blob);
  });
