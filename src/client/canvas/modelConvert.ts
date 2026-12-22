// Makes a binary glTF file, the one format the canvas keeps and draws 3D models in, of a file
// someone uploads. Loaded lazily, with three.js, by src/client/modelUpload.ts.
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glbProblem, gltfProblem, wrapGltf } from "../../shared/gltf.js";
import { LIMITS } from "../../shared/protocol.js";
import { gltfLoader, meshesOf, tooDetailed, trianglesIn } from "./gltfLoader.js";

export type ModelFormat = "glb" | "gltf" | "stl" | "obj";

const UNREADABLE = "That file couldn't be opened as a 3D model.";
/** What to do about a problem people can put right in their 3D app. */
const refusal = (problem: string) =>
  new Error(
    problem.includes("elsewhere")
      ? "This .gltf file keeps parts of the model in other files. Save it as a .glb file, which has everything in one, and add that."
      : `That 3D model can't be shown: ${problem}.`,
  );

/** The material written in a file without colours of its own: grey, for other apps, since the canvas draws it in the colour chosen there; or white, under its vertices' colours. */
const material = (vertexColors: boolean) =>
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
  const mesh = new THREE.Mesh(geometry, material(geometry.hasAttribute("color")));
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** An OBJ file's objects. Its colours and textures are in other files (.mtl, pictures), so it has none, or its vertices' own. */
function fromObj(data: ArrayBuffer): THREE.Object3D {
  const model = new OBJLoader().parse(new TextDecoder().decode(data));
  // Meshes only (no lines or points), and one material each: the file's own only have names here.
  const group = new THREE.Group();
  for (const mesh of meshesOf(model)) {
    const geometry = mergeVertices(mesh.geometry);
    geometry.clearGroups();
    group.add(new THREE.Mesh(geometry, material(geometry.hasAttribute("color"))));
  }
  return group;
}

/**
 * A 3D model file's bytes as a binary glTF file the server takes (glbProblem()), opened once to be sure it can be drawn,
 * and whether it's `plain`: an STL or OBJ file without colours, which takes one chosen on the canvas. Throws an Error in words for the person.
 */
export async function toGlb(data: ArrayBuffer, format: ModelFormat): Promise<{ glb: Uint8Array<ArrayBuffer>; plain: boolean }> {
  let plain = false;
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
      if (trianglesIn(meshesOf(model)) === 0) throw new Error("empty");
      plain = !meshesOf(model).some((m) => m.geometry.hasAttribute("color"));
      glb = new Uint8Array((await new GLTFExporter().parseAsync(model, { binary: true })) as ArrayBuffer);
    } catch {
      throw new Error(UNREADABLE);
    }
  }
  const problem = glbProblem(glb);
  if (problem) throw refusal(problem);
  let meshes: THREE.Mesh[];
  try {
    meshes = meshesOf((await gltfLoader().parseAsync(glb.buffer, "")).scene);
  } catch {
    throw new Error(UNREADABLE);
  }
  if (trianglesIn(meshes) === 0) throw refusal("there's nothing in it");
  if (tooDetailed(meshes)) throw refusal(`it has more than ${LIMITS.modelTrianglesMax.toLocaleString("en")} triangles`);
  return { glb, plain };
}
