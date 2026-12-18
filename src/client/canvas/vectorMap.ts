import type { Map as MapLibreMap } from "maplibre-gl";
import { mapLibreZoom, withKey } from "./basemap.js";
import type { MapView } from "./widgetDraw.js";

/**
 * One MapLibre GL JS map, off screen, draws every basemap in turn, and each picture is copied into
 * its own map's canvas (MapTiles): a canvas can have many maps, and a browser allows only about 16
 * WebGL contexts at once, as with the 3D models (modelScene.ts). MapLibre (about 450 KB compressed, with its worker)
 * is loaded only when the first map asks.
 *
 * Requests are queued, one map at a time, and only the latest for each map is kept, so a map that
 * moves while it waits is drawn once, where it ended up.
 */

export interface MapJob {
  /** The style's address (styleUrl()), with the key. */
  style: string;
  /** For CARTO's other requests (tiles, sprites, glyphs). */
  key: string;
  view: MapView;
  w: number;
  h: number;
  /** Device pixels per CSS pixel. */
  ratio: number;
  /** Given MapLibre's canvas, once everything in view has loaded and been drawn. */
  draw: (picture: HTMLCanvasElement) => void;
}

/** How long a map waits for its tiles, ms, before it's drawn with what it has. */
const IDLE_TIMEOUT_MS = 8000;

const queue = new Map<object, MapJob>();
let running = false;
let renderer: Promise<{ map: MapLibreMap; box: HTMLDivElement; key: { current: string } }> | null = null;
let style: string | null = null;

/** Draws `job` for `target` (any object standing for the map, such as its canvas), replacing any request still waiting. */
export function renderMap(target: object, job: MapJob): void {
  queue.set(target, job);
  void pump();
}

/** Forgets `target`'s waiting request: the map has gone. */
export function cancelMap(target: object): void {
  queue.delete(target);
}

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (queue.size > 0) {
      const [target, job] = queue.entries().next().value!;
      queue.delete(target);
      try {
        await draw(job);
      } catch (error) {
        console.warn("Couldn't draw the map", error);
      }
    }
  } finally {
    running = false;
  }
}

function start(key: string) {
  renderer ??= (async () => {
    const [maplibre, worker] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl-worker.mjs?url")]);
    maplibre.setWorkerUrl(worker.default);
    // In the page, so it has a size, but out of sight and out of the way: moved left by its own
    // width (plus a margin), not the screen's, as a 3D view's ground picture (up to 2048 px) is
    // wider than a phone's screen several times over and would otherwise cover the page.
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;left:0;top:0;width:256px;height:256px;transform:translateX(calc(-100% - 100px));pointer-events:none;";
    document.body.append(box);
    const current = { current: key };
    const map = new maplibre.Map({
      container: box,
      style: { version: 8, sources: {}, layers: [] },
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      // MapLibre's zoom −2 is the app's −1: a whole world smaller than its widget.
      minZoom: -2,
      renderWorldCopies: true,
      // Its picture is copied after it's drawn.
      canvasContextAttributes: { preserveDrawingBuffer: true },
      transformRequest: (url) => ({ url: withKey(url, current.current) }),
    });
    // Its first, empty style's events are done before any map is drawn.
    await new Promise((resolve) => map.once("load", resolve));
    return { map, box, key: current };
  })();
  return renderer;
}

/**
 * Resolves once the map has drawn everything in view (its style, tiles, sprites and glyphs loaded),
 * or after IDLE_TIMEOUT_MS.
 */
function idle(map: MapLibreMap): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, IDLE_TIMEOUT_MS);
    function finish() {
      clearTimeout(timer);
      map.off("idle", check);
      resolve();
    }
    function check() {
      if (map.loaded()) finish();
    }
    map.on("idle", check);
    map.triggerRepaint();
  });
}

async function draw(job: MapJob): Promise<void> {
  const { map, box, key } = await start(job.key);
  key.current = job.key;
  if (style !== job.style) {
    style = job.style;
    // Replaced, not diffed, so the map counts as loading until the new style has (idle()).
    map.setStyle(job.style, { diff: false });
  }
  box.style.width = `${job.w}px`;
  box.style.height = `${job.h}px`;
  if (map.getPixelRatio() !== job.ratio) map.setPixelRatio(job.ratio);
  map.resize();
  map.jumpTo({ center: [job.view.lon, job.view.lat], zoom: mapLibreZoom(job.view.zoom) });
  await idle(map);
  job.draw(map.getCanvas());
}
