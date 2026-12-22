import { KEY_PROVIDER_INFO } from "../shared/ai.js";
import { LIMITS } from "../shared/protocol.js";

/**
 * Making a new 3D model from a description, with an AI service that does so: Tripo (its v3 API),
 * called with the asking person's own key (apiKeys.ts, provider `tripo`). Making one takes a minute or
 * more, so it's a task: `startModel()` begins it and answers its id, `checkModel()` asks how it's
 * coming along, and `fetchModel()` gets the finished file, a binary glTF, checked before it's kept.
 * modelJobs.ts runs the three. Nothing here logs or returns a key.
 *
 * `TRIPO_API_URL` and `TRIPO_MODEL` change the address (Tripo has another for mainland China) and
 * which of its models makes them. See DECISIONS.md (144) and docs-site/docs/technical/ai-assistant.md.
 */

const DEFAULT_URL = "https://openapi.tripo3d.ai/v3";
const DEFAULT_MODEL = "v3.5-20261108";
/** Enough triangles for a detailed object, few enough that a canvas with many still draws and loads fast. */
const FACE_LIMIT = 30_000;
/** The biggest file kept: a textured model of FACE_LIMIT triangles is a fraction of it. */
export const GLB_BYTES_MAX = 40 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;

const NAME = KEY_PROVIDER_INFO.tripo.company;

type Fetch = typeof fetch;

/** A problem making a model, in words for the people on the canvas. `temporary`: asking again may work. */
export class MakerError extends Error {
  constructor(
    message: string,
    readonly temporary = false,
  ) {
    super(message);
  }
}

export type MakerProgress = { status: "working"; progress: number } | { status: "ready"; url: string } | { status: "failed"; error: string };

const baseUrl = () => (process.env.TRIPO_API_URL?.trim() || DEFAULT_URL).replace(/\/+$/, "");

/** What an answer that isn't a success means for the person whose key it is. `code` is Tripo's own. */
function problemFor(status: number | undefined, code?: unknown): MakerError {
  if (status === undefined) return new MakerError(`Couldn't reach ${NAME}. Try again in a moment.`, true);
  if (status === 401) return new MakerError(`${NAME} refused the API key. Replace it under API keys on the dashboard.`);
  if (code === 2008) return new MakerError(`${NAME} doesn't make models like that one. Try describing something else.`);
  if (code === 2010 || status === 402) return new MakerError(`Your ${NAME} account is out of credits. Top it up at ${NAME}, then ask again.`);
  if (status === 403) return new MakerError(`${NAME} refused the request: check the key and the credits in your ${NAME} account.`);
  if (status === 429) return new MakerError(`${NAME} is busy with your other requests. Try again in a moment.`, true);
  if (status === 404) return new MakerError(`${NAME} no longer has this model.`);
  if (status >= 500) return new MakerError(`${NAME} isn't answering properly just now (it said ${status}). Try again in a moment.`, true);
  return new MakerError(`${NAME} couldn't take that description (it said ${status}). Try describing the model another way.`);
}

/** Calls Tripo and answers its `data`; throws MakerError. */
async function call(path: string, key: string, fetchFn: Fetch, body?: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  let answer: { code?: unknown; data?: unknown } | null;
  try {
    res = await fetchFn(`${baseUrl()}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${key}`, ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw problemFor(undefined);
  }
  try {
    answer = (await res.json()) as typeof answer;
  } catch {
    answer = null;
  }
  if (!res.ok || !answer || answer.code !== 0 || typeof answer.data !== "object" || answer.data === null) {
    throw problemFor(res.ok ? 502 : res.status, answer?.code);
  }
  return answer.data as Record<string, unknown>;
}

/** Asks Tripo whether a key works, without spending anything (it reads the account's balance): null if it does, or what's wrong. */
export async function checkMakerKey(key: string, fetchFn: Fetch = fetch): Promise<string | null> {
  try {
    await call("/account/balance", key, fetchFn);
    return null;
  } catch (err) {
    return err instanceof MakerError
      ? err.message.replace(" Replace it under API keys on the dashboard.", " Check you copied all of it.")
      : "Couldn't check the key.";
  }
}

/** Begins making a model from `prompt`, and answers the task's id. The service charges for it, so it's never asked twice by itself. */
export async function startModel(key: string, prompt: string, fetchFn: Fetch = fetch): Promise<string> {
  const data = await call("/generation/text-to-model", key, fetchFn, {
    prompt: prompt.slice(0, LIMITS.modelPromptMax),
    model: process.env.TRIPO_MODEL?.trim() || DEFAULT_MODEL,
    face_limit: FACE_LIMIT,
    texture: true,
    pbr: true,
  });
  if (typeof data.task_id !== "string" || !/^[\w-]{1,100}$/.test(data.task_id)) throw problemFor(502);
  return data.task_id;
}

/** How a task is coming along. */
export async function checkModel(key: string, taskId: string, fetchFn: Fetch = fetch): Promise<MakerProgress> {
  const data = await call(`/tasks/${encodeURIComponent(taskId)}`, key, fetchFn);
  if (data.status === "success") {
    const url = (data.output as { model_url?: unknown } | undefined)?.model_url;
    return typeof url === "string" ? { status: "ready", url } : { status: "failed", error: `${NAME} made the model but no longer has its file.` };
  }
  // "banned" and "expired" are older words for "failed" that may still come. Anything else ("unknown" too) is still waited for, up to GIVE_UP_MS.
  if (typeof data.status === "string" && ["failed", "cancelled", "banned", "expired"].includes(data.status)) {
    return { status: "failed", error: `${NAME} couldn't make this one. Try describing it another way.` };
  }
  const progress = typeof data.progress === "number" && Number.isFinite(data.progress) ? Math.round(Math.min(100, Math.max(0, data.progress))) : 0;
  return { status: "working", progress };
}

/** Whether a finished file's address is one of the service's own: the server fetches nothing else. */
export function isMakerUrl(value: string): boolean {
  try {
    const { protocol, hostname, username, port } = new URL(value);
    return protocol === "https:" && !username && !port && /(^|\.)tripo3d\.(ai|com)$/.test(hostname);
  } catch {
    return false;
  }
}

/** Gets a finished model's file, and checks it's one the canvas can draw. Its address is signed: the key isn't sent. */
export async function fetchModel(url: string, fetchFn: Fetch = fetch): Promise<Buffer> {
  if (!isMakerUrl(url)) throw new MakerError(`${NAME} gave an address for the model that isn't its own.`);
  const tooBig = new MakerError("The model's file is too big to keep on the canvas.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const res = await fetchFn(url, { redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok || !res.body) {
      void res.body?.cancel();
      throw new MakerError(`Couldn't download the finished model from ${NAME}.`, true);
    }
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > GLB_BYTES_MAX) throw tooBig; // leaving the loop cancels the download
      chunks.push(chunk);
    }
  } catch (err) {
    throw err instanceof MakerError ? err : new MakerError(`Couldn't download the finished model from ${NAME}.`, true);
  }
  const data = Buffer.concat(chunks);
  const problem = glbProblem(data);
  if (problem) throw new MakerError(`${NAME} sent a file the canvas can't show: ${problem}.`);
  return data;
}

/** glTF extensions a file may need that the canvas's loader can't do without extra decoders. */
const UNREADABLE = ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_texture_basisu"];

/**
 * What's wrong with a binary glTF file, or null if it can be kept: version 2, whole, with a mesh, needing
 * no decoder the canvas lacks, and with everything inside it, so opening it never fetches from elsewhere.
 */
export function glbProblem(data: Buffer): string | null {
  if (data.length < 20 || data.toString("latin1", 0, 4) !== "glTF" || data.readUInt32LE(4) !== 2) return "it isn't a glTF 2.0 file";
  const length = data.readUInt32LE(12);
  if (data.readUInt32LE(8) !== data.length || data.toString("latin1", 16, 20) !== "JSON" || 20 + length > data.length) return "it's incomplete";
  let gltf: { meshes?: unknown; buffers?: unknown; images?: unknown; extensionsRequired?: unknown } | null;
  try {
    gltf = JSON.parse(data.toString("utf8", 20, 20 + length)) as typeof gltf;
  } catch {
    return "it's damaged";
  }
  if (!Array.isArray(gltf?.meshes) || gltf.meshes.length === 0) return "there's nothing in it";
  const files = [gltf.buffers, gltf.images].flatMap((list) => (Array.isArray(list) ? (list as ({ uri?: unknown } | null)[]) : []));
  if (files.some((f) => f?.uri !== undefined && !(typeof f.uri === "string" && f.uri.startsWith("data:")))) return "parts of it are kept elsewhere";
  if (Array.isArray(gltf.extensionsRequired) && gltf.extensionsRequired.some((e) => UNREADABLE.includes(e as string)))
    return "it's compressed in a way it can't read";
  return null;
}
