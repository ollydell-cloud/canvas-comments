// The page's one glTF loader, for the files of 3D models on canvases and ones about to be uploaded,
// with the decoders compressed files need. Loaded lazily, with three.js. The decoders are three.js's
// own, served with the app; their WebAssembly is fetched, and their workers started, only by the
// first file that needs them.
import * as THREE from "three";
import { DRACO_GLTF_CONFIG, DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { LIMITS } from "../../shared/protocol.js";
import { sharedRenderer } from "./glRenderer.js";

let loader: GLTFLoader | null = null;

/** The loader, made the first time it's needed: Draco and Meshopt for shapes, KTX2 for textures, which are kept in a form this device's graphics chip reads. */
export function gltfLoader(): GLTFLoader {
  return (loader ??= new GLTFLoader()
    .setDRACOLoader(new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG).setWorkerLimit(2))
    .setKTX2Loader(new KTX2Loader().setWorkerLimit(2).detectSupport(sharedRenderer()))
    .setMeshoptDecoder(MeshoptDecoder));
}

/** An opened file's meshes. */
export function meshesOf(scene: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  return meshes;
}

/** How many triangles meshes really have, once opened: a compressed file can hold more than it says (triangleCount()). */
export const trianglesIn = (meshes: readonly THREE.Mesh[]): number =>
  meshes.reduce((n, { geometry: g }) => n + Math.floor((g.index?.count ?? g.getAttribute("position")?.count ?? 0) / 3), 0);

/** Whether meshes are more than a canvas should draw. */
export const tooDetailed = (meshes: readonly THREE.Mesh[]): boolean => trianglesIn(meshes) > LIMITS.modelTrianglesMax;
