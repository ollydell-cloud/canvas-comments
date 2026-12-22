// Makes a binary glTF file, the one format the canvas keeps and draws 3D models in, of a file
// someone uploads. Loaded lazily, with three.js, by src/client/modelUpload.ts.
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glbProblem, gltfProblem, wrapGltf } from "../../shared/gltf.js";

export type ModelFormat = "glb" | "gltf" | "stl" | "obj";

const UNREADABLE = "That file couldn't be opened as a 3D model.";
/** What to do about a problem people can put right in their 3D app. */
const refusal = (problem: string) =>
  new Error(
    problem.includes("elsewhere")
      ? "This .gltf file keeps parts of the model in other files. Save it as a .glb file, which has everything in one, and add that."
      : problem.includes("compressed")
        ? "This file is compressed in a way the canvas can't read. Save it again without compression (Draco or Meshopt)."
        : `That 3D model can't be shown: ${problem}.`,
  );

/** What a file without colours of its own is drawn in: a matte grey, which the canvas's bright lights show lighter. */
const plain = (vertexColors: boolean) =>
  new THREE.MeshStandardMaterial({ color: vertexColors ? "#ffffff" : "#85878d", roughness: 0.6, metalness: 0, vertexColors });

/**
 * An STL file's triangles. 3D printing's upright axis is z; glTF's is y. Its normals are left out:
 * they're only which way each triangle faces, which is how a file without any is drawn, and without
 * them triangles share their corners, so the file is much smaller than the STL, not bigger.
 */
function fromStl(data: ArrayBuffer): THREE.Object3D {
  const triangles = new STLLoader().parse(data);
  triangles.deleteAttribute("normal");
  const geometry = mergeVertices(triangles);
  const mesh = new THREE.Mesh(geometry, plain(geometry.hasAttribute("color")));
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** An OBJ file's objects. Its colours and textures are in other files (.mtl, pictures), so it's plain, or in its vertices' own colours. */
function fromObj(data: ArrayBuffer): THREE.Object3D {
  const model = new OBJLoader().parse(new TextDecoder().decode(data));
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  // Meshes only (no lines or points), and one material each: the file's own only have names here.
  const group = new THREE.Group();
  for (const mesh of meshes) {
    const geometry = mergeVertices(mesh.geometry);
    geometry.clearGroups();
    group.add(new THREE.Mesh(geometry, plain(geometry.hasAttribute("color"))));
  }
  return group;
}

/** Whether there's a triangle in it to draw. */
function hasTriangles(scene: THREE.Object3D): boolean {
  let found = false;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position")?.count ?? 0) >= 3) found = true;
  });
  return found;
}

/** A 3D model file's bytes as a binary glTF file the server takes (glbProblem()), opened once to be sure it can be drawn. Throws an Error in words for the person. */
export async function toGlb(data: ArrayBuffer, format: ModelFormat): Promise<Uint8Array<ArrayBuffer>> {
  let glb: Uint8Array<ArrayBuffer>;
  if (format === "glb") glb = new Uint8Array(data);
  else if (format === "gltf") {
    let gltf: unknown;
    try {
      gltf = JSON.parse(new TextDecoder().decode(data));
    } catch {
      throw new Error(UNREADABLE);
    }
    const problem = gltfProblem(gltf);
    if (problem) throw refusal(problem);
    glb = wrapGltf(gltf);
  } else {
    try {
      const model = format === "stl" ? fromStl(data) : fromObj(data);
      if (!hasTriangles(model)) throw new Error("empty");
      glb = new Uint8Array((await new GLTFExporter().parseAsync(model, { binary: true })) as ArrayBuffer);
    } catch {
      throw new Error(UNREADABLE);
    }
  }
  const problem = glbProblem(glb);
  if (problem) throw refusal(problem);
  let drawable: boolean;
  try {
    drawable = hasTriangles((await new GLTFLoader().parseAsync(glb.buffer, "")).scene);
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!drawable) throw refusal("there's nothing in it");
  return glb;
}
