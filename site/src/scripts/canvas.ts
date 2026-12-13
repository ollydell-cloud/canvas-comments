/**
 * The landing canvas: pan and zoom like the app (the same camera maths, src/client/canvas/camera.ts),
 * comment threads that open beside their pins, a tour that flies from stop to stop, the map, the
 * pretend pointers, and the switch to page view. Plain DOM, no framework: the page is static HTML
 * and this only moves it.
 */
import { type Camera, type Rect, boundsOf, fitBounds, interpolate, zoomAt } from "../../../src/client/canvas/camera";

const root = document.documentElement;
const viewport = document.getElementById("cc-viewport")!;
const world = document.getElementById("cc-world")!;
const zoomLabel = document.getElementById("cc-zoom")!;
const mapItems = document.getElementById("cc-map-items")!;
const mapView = document.getElementById("cc-map-view")!;
const map = document.getElementById("cc-map")!;
const video = document.getElementById("demo-video") as HTMLVideoElement | null;
const stops = JSON.parse(document.getElementById("cc-tour-stops")!.textContent!) as { title: string; items: string[]; thread?: string }[];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const GRID = 24;
const MAP = { w: 180, h: 116 };
/** Room the bars take at the bottom, kept clear when fitting things on screen. */
const BOTTOM_BARS = 72;

let cam: Camera = { x: 0, y: 0, zoom: 1 };
let frame = 0;
let flight = 0;
const isCanvas = () => root.dataset.view === "canvas";
const viewSize = () => ({ w: viewport.clientWidth, h: viewport.clientHeight });

// ---------- Camera: one write per frame ----------

function apply(next: Camera) {
  cam = next;
  if (!frame) frame = requestAnimationFrame(render);
}

function render() {
  frame = 0;
  world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`;
  world.style.setProperty("--zoom", String(cam.zoom));
  const size = GRID * cam.zoom;
  viewport.style.backgroundSize = `${size}px ${size}px`;
  viewport.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
  zoomLabel.textContent = `${Math.round(cam.zoom * 100)}%`;
  renderMapView();
}

/** Flies to a camera along the app's smooth zoom path; jumps for people who ask for less motion. */
function flyTo(target: Camera, duration = 650) {
  cancelAnimationFrame(flight);
  if (reducedMotion.matches) return apply(target);
  const from = cam;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    apply(interpolate(from, target, t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2));
    if (t < 1) flight = requestAnimationFrame(step);
  };
  flight = requestAnimationFrame(step);
}
const stopFlight = () => cancelAnimationFrame(flight);

// ---------- Items: their places in the world ----------

/** An element's rectangle in world units: offsets aren't affected by the world's transform. */
function worldRect(el: HTMLElement): Rect {
  let x = 0;
  let y = 0;
  for (let node: HTMLElement | null = el; node && node !== world; node = node.offsetParent as HTMLElement | null) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
const items = () => [...world.querySelectorAll<HTMLElement>(".cc-item")];
const itemRect = (id: string) => worldRect(document.getElementById(id)!);

/** The camera showing some items, clear of the bars at the bottom, at no more than 100%. */
function cameraFor(rect: Rect, padding = 56): Camera {
  const { w, h } = viewSize();
  const fit = fitBounds(rect, w, h - BOTTOM_BARS, padding);
  return fit;
}
const fitAll = () => cameraFor(boundsOf(items().map(worldRect)), 48);

// ---------- Map ----------

let mapScale = 1;
let mapOrigin = { x: 0, y: 0 };
function drawMap() {
  const rects = items().map(worldRect);
  const bounds = boundsOf(rects);
  mapScale = Math.min((MAP.w - 12) / bounds.w, (MAP.h - 12) / bounds.h);
  mapOrigin = { x: bounds.x - (MAP.w / mapScale - bounds.w) / 2, y: bounds.y - (MAP.h / mapScale - bounds.h) / 2 };
  mapItems.replaceChildren(
    ...rects.map((r) => {
      const box = document.createElement("div");
      box.className = "cc-map-item";
      Object.assign(box.style, {
        left: `${(r.x - mapOrigin.x) * mapScale}px`,
        top: `${(r.y - mapOrigin.y) * mapScale}px`,
        width: `${Math.max(2, r.w * mapScale)}px`,
        height: `${Math.max(2, r.h * mapScale)}px`,
      });
      return box;
    }),
  );
  renderMapView();
}
function renderMapView() {
  const { w, h } = viewSize();
  Object.assign(mapView.style, {
    left: `${(-cam.x / cam.zoom - mapOrigin.x) * mapScale}px`,
    top: `${(-cam.y / cam.zoom - mapOrigin.y) * mapScale}px`,
    width: `${(w / cam.zoom) * mapScale}px`,
    height: `${(h / cam.zoom) * mapScale}px`,
  });
}
/** Centres the view on the world point under a point of the map. */
function mapTo(e: PointerEvent, smooth: boolean) {
  const box = map.getBoundingClientRect();
  const wx = (e.clientX - box.left) / mapScale + mapOrigin.x;
  const wy = (e.clientY - box.top) / mapScale + mapOrigin.y;
  const { w, h } = viewSize();
  const target = { zoom: cam.zoom, x: w / 2 - wx * cam.zoom, y: h / 2 - wy * cam.zoom };
  if (smooth) flyTo(target, 400);
  else apply(target);
}
map.addEventListener("pointerdown", (e) => {
  stopFlight();
  map.setPointerCapture(e.pointerId);
  mapTo(e, true);
  const move = (m: PointerEvent) => mapTo(m, false);
  map.addEventListener("pointermove", move);
  map.addEventListener("pointerup", () => map.removeEventListener("pointermove", move), { once: true });
});

// ---------- Threads ----------

let open: HTMLElement | null = null;

function openThread(id: string, focus = false) {
  const at = world.querySelector<HTMLElement>(`.cc-pin-at[data-thread="${id}"]`);
  if (!at || open === at) return;
  closeThread();
  open = at;
  at.querySelector(".cc-pin")!.setAttribute("aria-expanded", "true");
  const card = at.querySelector<HTMLElement>(".cc-thread")!;
  card.hidden = false;
  at.closest(".cc-item")!.classList.add("cc-open");
  if (focus) card.querySelector<HTMLElement>(".cc-close")!.focus({ preventScroll: true });
  requestAnimationFrame(() => showOnScreen(card));
}

function closeThread(returnFocus = false) {
  if (!open) return;
  const pin = open.querySelector<HTMLElement>(".cc-pin")!;
  pin.setAttribute("aria-expanded", "false");
  open.querySelector<HTMLElement>(".cc-thread")!.hidden = true;
  open.closest(".cc-item")!.classList.remove("cc-open");
  if (returnFocus) pin.focus({ preventScroll: true });
  open = null;
}

/** Moves the canvas just enough to show an element (a thread card, a focused link), as the app does. */
function showOnScreen(el: HTMLElement, margin = 16) {
  const box = el.getBoundingClientRect();
  const view = viewport.getBoundingClientRect();
  const bottom = view.bottom - BOTTOM_BARS;
  let dx = 0;
  let dy = 0;
  if (box.right > view.right - margin) dx = view.right - margin - box.right;
  if (box.left + dx < view.left + margin) dx = view.left + margin - box.left;
  if (box.bottom > bottom - margin) dy = bottom - margin - box.bottom;
  if (box.top + dy < view.top + margin) dy = view.top + margin - box.top;
  if (dx || dy) flyTo({ ...cam, x: cam.x + dx, y: cam.y + dy }, 300);
}

world.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const pin = target.closest<HTMLElement>(".cc-pin");
  if (pin) {
    const at = pin.closest<HTMLElement>(".cc-pin-at")!;
    if (open === at) closeThread();
    else openThread(at.dataset.thread!, e.detail === 0); // a keyboard press moves focus into the thread
    return;
  }
  if (target.closest(".cc-close")) closeThread(true);
});

// ---------- Panning and zooming ----------

const pointers = new Map<number, { x: number; y: number }>();
let moved = false;
let pinch: { distance: number; mid: { x: number; y: number } } | null = null;

const local = (e: { clientX: number; clientY: number }) => {
  const view = viewport.getBoundingClientRect();
  return { x: e.clientX - view.left, y: e.clientY - view.top };
};
const pinchOf = () => {
  const [a, b] = [...pointers.values()];
  return { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
};

viewport.addEventListener("pointerdown", (e) => {
  if (!isCanvas() || e.button > 1) return;
  const target = e.target as HTMLElement;
  // Links, buttons, the bars and open threads work as they are; everything else pans.
  if (e.button === 0 && target.closest("a, button, input, textarea, select, .cc-thread, [data-no-pan]")) return;
  e.preventDefault(); // dragging pans: it mustn't select text or drag images
  stopFlight();
  pointers.set(e.pointerId, local(e));
  viewport.setPointerCapture(e.pointerId);
  if (pointers.size === 1) moved = false;
  if (pointers.size === 2) pinch = pinchOf();
  viewport.classList.add("cc-panning");
});

viewport.addEventListener("pointermove", (e) => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  const now = local(e);
  if (pointers.size === 1) {
    const dx = now.x - last.x;
    const dy = now.y - last.y;
    if (Math.abs(dx) + Math.abs(dy) > 0) moved = true;
    pointers.set(e.pointerId, now);
    apply({ ...cam, x: cam.x + dx, y: cam.y + dy });
  } else if (pointers.size === 2 && pinch) {
    pointers.set(e.pointerId, now);
    const next = pinchOf();
    const zoomed = zoomAt(cam, next.distance / pinch.distance, pinch.mid.x, pinch.mid.y);
    apply({ ...zoomed, x: zoomed.x + next.mid.x - pinch.mid.x, y: zoomed.y + next.mid.y - pinch.mid.y });
    pinch = next;
    moved = true;
  }
});

function endPointer(e: PointerEvent) {
  if (!pointers.delete(e.pointerId)) return;
  pinch = pointers.size === 2 ? pinchOf() : null;
  if (pointers.size === 0) {
    viewport.classList.remove("cc-panning");
    // A click on an empty part of the canvas closes the open thread, as in the app.
    if (!moved && !(e.target as HTMLElement).closest(".cc-item, .cc-chrome")) closeThread();
  }
}
viewport.addEventListener("pointerup", endPointer);
viewport.addEventListener("dragstart", (e) => isCanvas() && e.preventDefault());
viewport.addEventListener("pointercancel", endPointer);

viewport.addEventListener(
  "wheel",
  (e) => {
    if (!isCanvas()) return;
    // A thread that scrolls keeps its own scrolling.
    const scroller = (e.target as HTMLElement).closest<HTMLElement>(".cc-thread");
    if (scroller && scroller.scrollHeight > scroller.clientHeight && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    stopFlight();
    if (e.ctrlKey || e.metaKey) {
      const at = local(e);
      const delta = Math.max(-30, Math.min(30, e.deltaY));
      apply(zoomAt(cam, Math.exp(-delta * 0.01), at.x, at.y));
    } else {
      const unit = e.deltaMode === 1 ? 16 : 1;
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      apply({ ...cam, x: cam.x - dx, y: cam.y - dy });
    }
  },
  { passive: false },
);

// Safari's trackpad pinch arrives as gesture events, not wheel events with Ctrl.
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
let gestureScale = 1;
viewport.addEventListener("gesturestart", (e) => {
  e.preventDefault();
  gestureScale = 1;
});
viewport.addEventListener("gesturechange", (e) => {
  if (!isCanvas() || pointers.size) return;
  e.preventDefault();
  const g = e as GestureEvent;
  const at = local(g);
  apply(zoomAt(cam, g.scale / gestureScale, at.x, at.y));
  gestureScale = g.scale;
});

/** Zoom by a step about the middle of the view. */
function zoomStep(factor: number) {
  const { w, h } = viewSize();
  flyTo(zoomAt(cam, factor, w / 2, h / 2), 220);
}

document.addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest<HTMLElement>("[data-zoom]");
  if (!button) return;
  const action = button.dataset.zoom;
  if (action === "in") zoomStep(1.25);
  else if (action === "out") zoomStep(0.8);
  else flyTo(fitAll());
});

document.addEventListener("keydown", (e) => {
  if (!isCanvas() || e.metaKey || e.ctrlKey || e.altKey) return;
  const target = e.target as HTMLElement;
  if (target.closest("input, textarea, select, [contenteditable]")) return;
  if (e.key === "Escape" && open) return closeThread(true);
  if (e.key === "Escape" && touring >= 0) return endTour();
  // Arrow keys move the canvas when it, not a link or button, has focus.
  const onCanvas = target === viewport || target === document.body;
  const step = 80;
  const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (onCanvas && moves[e.key]) {
    e.preventDefault();
    const [dx, dy] = moves[e.key]!;
    return flyTo({ ...cam, x: cam.x + dx, y: cam.y + dy }, 150);
  }
  if (target.closest("a, button") && e.key !== "+" && e.key !== "-" && e.key !== "=") return;
  if (e.key === "+" || e.key === "=") zoomStep(1.25);
  else if (e.key === "-") zoomStep(0.8);
  else if (e.key === "0") {
    const { w, h } = viewSize();
    flyTo(zoomAt(cam, 1 / cam.zoom, w / 2, h / 2));
  } else if (e.key === "1") flyTo(fitAll());
});

// Keyboard focus moves the canvas to what's focused. The browser would scroll the viewport
// instead (it can't see the transform), so that scroll is undone.
viewport.addEventListener("scroll", () => {
  viewport.scrollLeft = 0;
  viewport.scrollTop = 0;
});
world.addEventListener("focusin", (e) => {
  const target = e.target as HTMLElement;
  if (!isCanvas() || !target.matches(":focus-visible")) return;
  showOnScreen(target, 48);
});

// ---------- The tour ----------

const tourTitle = document.getElementById("cc-tour-title")!;
const tourStep = document.getElementById("cc-tour-step")!;
const tourButton = (name: string) => document.querySelector<HTMLButtonElement>(`[data-tour="${name}"]`)!;
let touring = -1;

function goTo(i: number) {
  touring = i;
  const stop = stops[i]!;
  closeThread();
  const rect = boundsOf(stop.items.map(itemRect));
  // Leave room on the right for the thread that opens there.
  const room = stop.thread ? { ...rect, w: rect.w + 300 } : rect;
  flyTo(cameraFor(room), 800);
  if (stop.thread) setTimeout(() => touring === i && openThread(stop.thread!), reducedMotion.matches ? 0 : 820);
  tourTitle.textContent = stop.title;
  tourStep.textContent = `${i + 1} of ${stops.length}`;
  tourButton("prev").hidden = false;
  tourButton("end").hidden = false;
  tourButton("prev").disabled = i === 0;
  tourButton("next").textContent = i === stops.length - 1 ? "Done" : "Next →";
}

function endTour() {
  touring = -1;
  closeThread();
  tourTitle.textContent = "Not sure where to start?";
  tourStep.textContent = "";
  tourButton("prev").hidden = true;
  tourButton("end").hidden = true;
  tourButton("next").textContent = "Take the tour";
}

document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest("[data-tour-start]")) return goTo(0);
  const button = target.closest<HTMLElement>("[data-tour]");
  if (!button) return;
  const action = button.dataset.tour;
  if (action === "end") endTour();
  else if (action === "prev") goTo(Math.max(0, touring - 1));
  else if (touring === stops.length - 1) endTour();
  else goTo(touring + 1);
});

// ---------- Pretend pointers ----------

/** Moves each pointer to a spot on the next item on its path, every few seconds. */
function wander() {
  const cursors = [...world.querySelectorAll<HTMLElement>(".cc-cursor")];
  const place = (cursor: HTMLElement, n: number) => {
    const path = cursor.dataset.path!.split(" ");
    const r = itemRect(path[n % path.length]!);
    const x = r.x + r.w * (0.25 + (0.5 * ((n * 37) % 10)) / 10);
    const y = r.y + r.h * (0.3 + (0.4 * ((n * 53) % 10)) / 10);
    cursor.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  };
  cursors.forEach((c, i) => place(c, i));
  if (reducedMotion.matches) return;
  let n = 1;
  setInterval(() => {
    if (document.hidden || !isCanvas()) return;
    cursors.forEach((c, i) => place(c, n + i * 2));
    n++;
  }, 3400);
}

// ---------- Views ----------

function setView(view: "canvas" | "page") {
  root.dataset.view = view;
  try {
    localStorage.setItem("canvas-comments:site-view", view);
  } catch {
    // private mode: the choice lasts until the page closes
  }
  closeThread();
  endTour();
  if (view === "canvas") start();
  else window.scrollTo({ top: 0 });
}
document.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("[data-view-switch]")) setView(isCanvas() ? "page" : "canvas");
});

// Reduced motion: the demo doesn't play by itself; its controls let people play it.
if (video && reducedMotion.matches) {
  video.removeAttribute("autoplay");
  video.pause();
  video.controls = true;
}

/** Shows the welcome and the demo, as the canvas opens. */
function start() {
  drawMap();
  apply(cameraFor(boundsOf(["hero", "demo", "figures"].map(itemRect)), 40));
}

let resizing = 0;
new ResizeObserver(() => {
  if (!isCanvas()) return;
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => {
    drawMap();
    renderMapView();
  });
}).observe(viewport);

if (isCanvas()) start();
wander();
