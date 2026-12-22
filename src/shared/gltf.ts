import { LIMITS } from "./protocol.js";

/**
 * Checks on binary glTF files (.glb), the one format the canvas keeps and draws 3D models in: on the
 * server before one is kept, and in the browser before one is uploaded.
 */

/** glTF extensions a file may need that the canvas's loader can't do without extra decoders. */
const UNREADABLE = ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_texture_basisu"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map((x) => (isRecord(x) ? x : {})) : []);
const word = (data: Uint8Array, at: number) => new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(at, true);

/** How many triangles a glTF file draws, by what it says of itself: a mesh used by several nodes counts each time. */
export function triangleCount(gltf: Record<string, unknown>): number {
  const accessors = list(gltf.accessors);
  const countOf = (index: unknown) => {
    const count = typeof index === "number" ? accessors[index]?.count : undefined;
    return typeof count === "number" && count > 0 ? count : 0;
  };
  const uses = new Map<unknown, number>();
  for (const node of list(gltf.nodes)) if (node.mesh !== undefined) uses.set(node.mesh, (uses.get(node.mesh) ?? 0) + 1);
  return list(gltf.meshes).reduce((sum, mesh, i) => {
    const own = list(mesh.primitives).reduce((n, p) => {
      const corners = countOf(p.indices) || countOf(isRecord(p.attributes) ? p.attributes.POSITION : undefined);
      const mode = p.mode ?? 4;
      // Triangles, or a strip or fan of them; points and lines aren't drawn.
      return n + (mode === 4 ? Math.floor(corners / 3) : mode === 5 || mode === 6 ? Math.max(0, corners - 2) : 0);
    }, 0);
    return sum + own * (uses.get(i) ?? 0);
  }, 0);
}

/** What's wrong with a glTF file's description (its JSON), or null if the canvas can draw it: it must have a mesh, need no decoder the canvas lacks, hold everything it needs, and not be too detailed. */
export function gltfProblem(gltf: unknown): string | null {
  if (!isRecord(gltf) || !Array.isArray(gltf.meshes) || gltf.meshes.length === 0) return "there's nothing in it";
  const files = [...list(gltf.buffers), ...list(gltf.images)];
  if (files.some((f) => f.uri !== undefined && !(typeof f.uri === "string" && f.uri.startsWith("data:")))) return "parts of it are kept elsewhere";
  if (Array.isArray(gltf.extensionsRequired) && gltf.extensionsRequired.some((e) => UNREADABLE.includes(e as string)))
    return "it's compressed in a way the canvas can't read";
  if (triangleCount(gltf) > LIMITS.modelTrianglesMax) return `it has more than ${LIMITS.modelTrianglesMax.toLocaleString("en")} triangles`;
  return null;
}

/** What's wrong with a binary glTF file, or null if it can be kept: version 2, whole, and one the canvas can draw (gltfProblem()), so opening it never fetches from elsewhere. */
export function glbProblem(data: Uint8Array): string | null {
  const text = (from: number, to: number) => new TextDecoder().decode(data.subarray(from, to));
  if (data.length < 20 || text(0, 4) !== "glTF" || word(data, 4) !== 2) return "it isn't a glTF 2.0 file";
  const length = word(data, 12);
  if (word(data, 8) !== data.length || text(16, 20) !== "JSON" || 20 + length > data.length) return "it's incomplete";
  let gltf: unknown;
  try {
    gltf = JSON.parse(text(20, 20 + length));
  } catch {
    return "it's damaged";
  }
  return gltfProblem(gltf);
}

/** A glTF file that holds everything it needs (a .gltf with its data inside) as a binary one: the same description, in a .glb's wrapping. */
export function wrapGltf(gltf: unknown): Uint8Array<ArrayBuffer> {
  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const length = Math.ceil(json.length / 4) * 4;
  const out = new Uint8Array(20 + length).fill(0x20); // padded with spaces, as the format asks
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode("glTF"), 0);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, length, true);
  out.set(new TextEncoder().encode("JSON"), 16);
  out.set(json, 20);
  return out;
}
