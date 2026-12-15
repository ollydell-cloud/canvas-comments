// Pictures of each model in the 3D model library, for the model browser: public/models/<id>.webp.
//
//   npm run model-previews
//
// Loads each glTF file in public/models/ (npm run model-assets writes them) with three.js's
// GLTFLoader in Chrome, lit as the canvas lights models (src/client/canvas/modelScene.ts), in its own
// colour and finish, and saves it as a WebP with a transparent background. Rerun after
// npm run model-assets changes a model.
import { readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";
import { MODEL_ASSETS } from "../src/shared/modelLibrary.ts";

const OUT = "public/models";
/** The picture's side, in pixels: the browser shows it at half this, so it stays sharp on high-density screens. */
const SIZE = 240;
const QUALITY = 0.85;
const ORIGIN = "http://models.local";
const TYPES = { ".js": "text/javascript", ".glb": "model/gltf-binary", ".html": "text/html" };

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error(e.message));
// The page's files, from the repository: three.js from node_modules, the models from public/.
await page.route(`${ORIGIN}/**`, async (route) => {
  const url = new URL(route.request().url());
  if (url.pathname === "/") {
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><body></body>`,
    });
  }
  const file = normalize(join(".", decodeURIComponent(url.pathname)));
  if (!file.startsWith("node_modules/three/") && !file.startsWith("public/models/")) return route.fulfill({ status: 404 });
  return route.fulfill({ contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
});
await page.goto(`${ORIGIN}/`);

for (const asset of MODEL_ASSETS) {
  const dataUrl = await page.evaluate(
    async ({ id, size, quality }) => {
      const THREE = await import("three");
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const gltf = await new GLTFLoader().loadAsync(`/public/models/${id}.glb`);
      const canvas = document.createElement("canvas");
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setSize(size, size, false);
      const { RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js");
      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 1;
      // As modelScene.ts lights the canvas's models.
      const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
      camera.position.set(0, 0, 6);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(3, 4, 5);
      scene.add(key);
      const model = gltf.scene;
      model.rotation.set(0.45, -0.55, 0);
      scene.add(model);
      renderer.render(scene, camera);
      const url = canvas.toDataURL("image/webp", quality);
      renderer.dispose();
      return url;
    },
    { id: asset.id, size: SIZE, quality: QUALITY },
  );
  writeFileSync(join(OUT, `${asset.id}.webp`), Buffer.from(dataUrl.split(",")[1], "base64"));
}
await browser.close();
console.log(`Wrote ${MODEL_ASSETS.length} pictures to ${OUT}/.`);
