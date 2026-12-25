import { type CanvasFile, canvasFileProblem } from "../shared/canvasFile.js";
import { GLB_FILE, IMAGE_FILE, LIMITS } from "../shared/protocol.js";

/** Canvases as files (shared/canvasFile.ts), in the browser: downloading one, and sending one to be opened. What it shows is in CanvasFiles.tsx. */

const MB = 1024 * 1024;
/** Pictures and 3D models sent at once. */
const AT_ONCE = 3;

const DAMAGED = "That isn't a canvas file, or it's damaged.";

/** The server's answer as JSON, or an Error with its reason; `failed` is said when it gives none. */
export async function answerOf<T>(request: () => Promise<Response>, failed: string): Promise<T> {
  let res: Response;
  try {
    res = await request();
  } catch {
    throw new Error(`${failed} Check your connection and try again.`);
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? `${failed} Try again.`);
  return body;
}

/** A canvas as a file, from the server. `onPart`: how much of it has come, from 0 to 1, if that's known. */
export async function fetchCanvasFile(canvasId: string, onPart: (part: number) => void): Promise<Blob> {
  const failed = "The canvas couldn't be downloaded.";
  let res: Response;
  try {
    res = await fetch(`/api/canvases/${encodeURIComponent(canvasId)}/file`);
  } catch {
    throw new Error(`${failed} Check your connection and try again.`);
  }
  if (!res.ok || !res.body) await answerOf(() => Promise.resolve(res), failed);
  const total = Number(res.headers.get("content-length"));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let had = 0;
  try {
    const reader = res.body!.getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value);
      had += next.value.length;
      if (total > 0) onPart(Math.min(1, had / total));
    }
  } catch {
    throw new Error(`${failed} Check your connection and try again.`); // cut off: half a file is worse than none
  }
  return new Blob(chunks, { type: "application/json" });
}

/** A chosen file's contents, checked no further than that it's a canvas file: the server checks the rest. */
export async function readFile(file: Blob): Promise<CanvasFile> {
  if (file.size > LIMITS.canvasFileBytesMax) throw new Error(`That file is too big: a canvas's can be at most ${LIMITS.canvasFileBytesMax / MB} MB.`);
  let value: unknown;
  try {
    value = JSON.parse(await file.text());
  } catch {
    throw new Error(DAMAGED);
  }
  const problem = canvasFileProblem(value);
  if (problem) throw new Error(problem);
  return value as CanvasFile;
}

/** The file taken apart: the document to send, and the pictures and 3D models that it shows, which go before it. */
export function takeApart(file: CanvasFile): { document: string; uploads: { name: string; data: string }[] } {
  const { files = {}, ...rest } = file;
  if (typeof files !== "object" || files === null || Array.isArray(files)) throw new Error(DAMAGED);
  const document = JSON.stringify(rest);
  const uploads = Object.entries(files).flatMap(([name, data]) => {
    if (!(IMAGE_FILE.test(name) || GLB_FILE.test(name)) || typeof data !== "string") throw new Error(DAMAGED);
    // A model names its file without the ending. What nothing shows would only use up what the person can add in a day.
    return document.includes(name.slice(0, name.indexOf("."))) ? [{ name, data }] : [];
  });
  return { document, uploads };
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  let text: string;
  try {
    text = atob(base64);
  } catch {
    throw new Error(DAMAGED);
  }
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** Sends a picture or 3D model, unless the server has it already: its name says what's in it. */
async function sendUpload({ name, data }: { name: string; data: string }): Promise<void> {
  const [one, address] = GLB_FILE.test(name) ? ["3D models", "/api/models"] : ["pictures", "/api/images"];
  const here = await fetch(`${address}/${name}`, { method: "HEAD" }).catch(() => null);
  if (here?.ok) return;
  const bytes = bytesOf(data);
  const { file } = await answerOf<{ file: string }>(
    () => fetch(`${address}?for=canvas-file`, { method: "POST", body: bytes, headers: { "content-type": "application/octet-stream" } }),
    `One of the file's ${one} couldn't be uploaded.`,
  );
  if (file !== name) throw new Error(DAMAGED);
}

/** Sends a file to the server and gives the id to open it with (canvas.open). `onPart`: how much has been sent, from 0 to 1. */
export async function sendCanvasFile(file: Blob, onPart: (part: number) => void): Promise<string> {
  const { document, uploads } = takeApart(await readFile(file));
  const total = uploads.reduce((sum, u) => sum + u.data.length, document.length);
  const waiting = [...uploads];
  let sent = 0;
  const sendNext = async (): Promise<void> => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      try {
        await sendUpload(next);
      } catch (err) {
        waiting.length = 0; // the others needn't go
        throw err;
      }
      sent += next.data.length;
      onPart(sent / total);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, sendNext));
  const { openId } = await answerOf<{ openId: string }>(
    () => fetch("/api/canvas-files", { method: "POST", body: document, headers: { "content-type": "application/json" } }),
    "The file couldn't be sent.",
  );
  return openId;
}
