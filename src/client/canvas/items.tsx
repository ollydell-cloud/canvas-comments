import { lazy, memo, Suspense, useState } from "react";
import { ITEM_PLACEMENTS as at } from "../../shared/canvasItems.js";
import type { CanvasTemplate } from "../../shared/protocol.js";
import type { Rect } from "./camera.js";
import type { Finish, ModelKind } from "./Model3D.js";
import landscapeUrl from "./assets/landscape.svg";

const Model3D = lazy(() => import("./Model3D.js"));

export type CanvasItem = Rect & { id: string; label: string } & (
    | { kind: "model"; model: ModelKind; color: string; finish?: Finish }
    | { kind: "note"; text: string }
    | { kind: "image"; src: string; alt: string }
    | { kind: "checklist"; title: string; tasks: { text: string; done: boolean }[] }
  );

const model = (id: string, model: ModelKind, label: string, color: string, x: number, y: number, size: number, finish?: Finish): CanvasItem => ({
  id,
  kind: "model",
  model,
  color,
  finish,
  label: `3D model · ${label}`,
  x,
  y,
  w: size,
  h: size,
});

/** The original demo: positions and sizes are in src/shared/canvasItems.ts, which the test content generator uses too. */
const DEMO: CanvasItem[] = [
  { ...at.knot, kind: "model", model: "knot", color: "#5b7cfa", label: "3D model · Torus knot" },
  {
    ...at.note,
    kind: "note",
    label: "Sticky note",
    text: "Welcome to the canvas.\n\nClick anywhere to comment. Drag to pan. Pinch, or hold ⌘/Ctrl and scroll, to zoom.",
  },
  { ...at.image, kind: "image", label: "Image", src: landscapeUrl, alt: "Illustrated mountains at sunset" },
  {
    ...at.checklist,
    kind: "checklist",
    label: "Component · Checklist",
    title: "Canvas milestone",
    tasks: [
      { text: "Pan and zoom", done: true },
      { text: "Placeholder items", done: true },
      { text: "Zoom indicator", done: true },
      { text: "Pin comments to items", done: false },
    ],
  },
  { ...at.crystal, kind: "model", model: "crystal", color: "#f0708a", label: "3D model · Crystal" },
];

/** Six primitives in a grid, in different colours and finishes. */
const SHAPES: CanvasItem[] = [
  {
    id: "brief",
    kind: "note",
    label: "Sticky note",
    text: "Shape study\n\nWhich colour and finish work best together? Pin a comment on a shape.",
    x: -560,
    y: -230,
    w: 220,
    h: 220,
  },
  model("sphere", "sphere", "Sphere", "#5b7cfa", -300, -240, 200, "glossy"),
  model("cube", "cube", "Cube", "#f59f00", -60, -240, 200, "matte"),
  model("torus", "torus", "Torus", "#12b886", 180, -240, 200, "glossy"),
  model("cone", "cone", "Cone", "#f0708a", -300, 20, 200, "matte"),
  model("cylinder", "cylinder", "Cylinder", "#845ef7", -60, 20, 200, "glossy"),
  model("octahedron", "octahedron", "Octahedron", "#ff922b", 180, 20, 200, "faceted"),
];

/** A sun, two rocky planets and a ringed giant: not to scale. */
const PLANETS: CanvasItem[] = [
  model("sun", "sphere", "Sun", "#ffb02e", -640, -200, 340, "glow"),
  model("earth", "sphere", "Earth", "#3b82f6", -240, -60, 160, "glossy"),
  model("mars", "sphere", "Mars", "#d9603b", -40, -20, 120, "matte"),
  model("saturn", "ringed", "Saturn", "#d8b47a", 130, -150, 300, "matte"),
  {
    id: "note",
    kind: "note",
    label: "Sticky note",
    text: "The solar system, not to scale.\n\nPin questions and facts to each planet.",
    x: -240,
    y: -340,
    w: 320,
    h: 190,
  },
  {
    id: "facts",
    kind: "checklist",
    label: "Component · Checklist",
    title: "Facts to check",
    tasks: [
      { text: "Distances from the Sun", done: true },
      { text: "Number of moons", done: false },
      { text: "Length of a day", done: false },
      { text: "What the rings are made of", done: false },
    ],
    x: 470,
    y: -150,
    w: 280,
    h: 250,
  },
];

/** A product review: three turned vases, with a brief and a sign-off list. */
const CERAMICS: CanvasItem[] = [
  model("tall-vase", "tall-vase", "Tall vase", "#c96f4a", -400, -230, 220, "glossy"),
  model("round-vase", "round-vase", "Round vase", "#8fae8b", -140, -230, 220, "matte"),
  model("bowl", "bowl", "Bowl", "#5c6f82", 120, -230, 220, "glossy"),
  {
    id: "brief",
    kind: "note",
    label: "Sticky note",
    text: "Spring ceramics range.\n\nThree shapes, three glazes. Which pairs should we make?",
    x: -400,
    y: 40,
    w: 300,
    h: 180,
  },
  {
    id: "sign-off",
    kind: "checklist",
    label: "Component · Checklist",
    title: "Before sign-off",
    tasks: [
      { text: "Proportions", done: true },
      { text: "Glaze colours", done: false },
      { text: "Stands steady", done: false },
      { text: "Fits the packaging", done: false },
    ],
    x: -60,
    y: 40,
    w: 400,
    h: 250,
  },
];

/** The items each kind of canvas starts with. The arrays are fixed, so they can be compared and used as keys. */
export const TEMPLATE_ITEMS: Record<CanvasTemplate, CanvasItem[]> = {
  blank: [],
  demo: DEMO,
  shapes: SHAPES,
  planets: PLANETS,
  ceramics: CERAMICS,
};

/** The item at a world point, if any; the topmost one wins. */
export function itemAt(items: CanvasItem[], x: number, y: number): CanvasItem | undefined {
  return [...items].reverse().find((i) => x >= i.x && x <= i.x + i.w && y >= i.y && y <= i.y + i.h);
}

/** All items, positioned in world space. Re-renders only when the settled zoom changes. */
export const ItemsLayer = memo(function ItemsLayer({ items, zoom }: { items: CanvasItem[]; zoom: number }) {
  return (
    <>
      {items.map((item) => (
        <div
          key={item.id}
          className="absolute"
          style={{ left: item.x, top: item.y, width: item.w, height: item.h }}
        >
          <div className="absolute -top-6 left-0 truncate text-xs font-medium whitespace-nowrap text-muted">
            {item.label}
          </div>
          <ItemBody item={item} zoom={zoom} />
        </div>
      ))}
    </>
  );
});

const frame = "size-full overflow-hidden rounded-xl border border-line shadow-sm";

function ItemBody({ item, zoom }: { item: CanvasItem; zoom: number }) {
  switch (item.kind) {
    case "model":
      return (
        <div className={`${frame} bg-card`}>
          <Suspense fallback={<div data-loading className="grid size-full place-items-center text-sm text-muted">Loading 3D…</div>}>
            <Model3D kind={item.model} color={item.color} finish={item.finish} size={item.w} zoom={zoom} />
          </Suspense>
        </div>
      );
    case "note":
      return (
        <div className="size-full -rotate-1 rounded-md bg-[#ffe58a] p-5 text-[15px] leading-snug whitespace-pre-line text-[#4a3b00] shadow-md">
          {item.text}
        </div>
      );
    case "image":
      return <img className={`${frame} object-cover`} src={item.src} alt={item.alt} draggable={false} />;
    case "checklist":
      return <Checklist title={item.title} tasks={item.tasks} />;
  }
}

/** Ticks are kept in the page only: they reset on reload and aren't shared. */
function Checklist({ title, tasks }: { title: string; tasks: { text: string; done: boolean }[] }) {
  const [done, setDone] = useState<boolean[]>(() => tasks.map((t) => t.done));
  const count = done.filter(Boolean).length;
  const TASKS = tasks.map((t) => t.text);

  return (
    <div className={`${frame} flex flex-col gap-3 bg-card p-4`}>
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold">{title}</h3>
        <span className="text-xs text-muted" aria-hidden="true">
          {count}/{TASKS.length}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${title} progress`}
        aria-valuemin={0}
        aria-valuemax={TASKS.length}
        aria-valuenow={count}
        aria-valuetext={`${count} of ${TASKS.length} done`}
        className="h-1.5 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(count / TASKS.length) * 100}%` }} />
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {TASKS.map((task, i) => (
          <li key={task}>
            <label className="flex cursor-pointer items-center gap-2" data-no-pan>
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={done[i]}
                onChange={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))}
              />
              <span className={done[i] ? "text-muted line-through" : ""}>{task}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
