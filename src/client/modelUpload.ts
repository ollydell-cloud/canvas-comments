import { LIMITS } from "../shared/protocol.js";
import { uploadedAssetId } from "../shared/modelLibrary.js";
import type { ModelFormat } from "./canvas/modelConvert.js";

const FORMAT = /\.(glb|gltf|stl|obj)$/i;

/** What the file picker offers. Not on touch screens: phones don't know these types, and would grey the files out. */
export const MODEL_ACCEPT = ".glb,.gltf,.stl,.obj";

/** Whether a chosen or dropped file is a 3D model, by its name: browsers don't know these types. */
export const isModelFile = (file: { name: string }): boolean => FORMAT.test(file.name);

/** The biggest file opened at all: an STL or OBJ file shrinks a lot when it's made into glTF, but opening a huge one would freeze the page. */
const SOURCE_BYTES_MAX = 6 * LIMITS.modelBytesMax;

const tooBig = () => new Error(`That 3D model is too big: 3D models can be at most ${LIMITS.modelBytesMax / 1024 / 1024} MB.`);

/** Makes a 3D model file ready for the canvas (modelConvert.ts) and uploads it; resolves with the `assetId` for model.create. */
export async function uploadModel(file: File): Promise<string> {
  const format = FORMAT.exec(file.name)?.[1]?.toLowerCase() as ModelFormat | undefined;
  if (!format) throw new Error("Use a .glb, .gltf, .stl or .obj file.");
  if (file.size > (format === "glb" ? LIMITS.modelBytesMax : SOURCE_BYTES_MAX)) throw tooBig();
  const { toGlb } = await import("./canvas/modelConvert.js");
  const { glb, plain } = await toGlb(await file.arrayBuffer(), format);
  if (glb.length > LIMITS.modelBytesMax) throw tooBig();
  let res: Response;
  try {
    res = await fetch("/api/models", { method: "POST", body: glb, headers: { "content-type": "model/gltf-binary" } });
  } catch {
    throw new Error("The 3D model couldn't be uploaded: check your connection and try again.");
  }
  const body = (await res.json().catch(() => ({}))) as { file?: string; error?: string };
  if (!res.ok || typeof body.file !== "string") throw new Error(body.error ?? "The 3D model couldn't be uploaded. Try again.");
  return uploadedAssetId(body.file, plain);
}

/** An uploaded model's name from its file's: without the extension. */
export const modelFileName = (file: { name: string }): string => file.name.replace(FORMAT, "").trim().slice(0, LIMITS.modelNameMax).trim() || "Uploaded model";
