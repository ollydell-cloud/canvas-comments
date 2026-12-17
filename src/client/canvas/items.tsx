import { lazy, memo, Suspense, useState } from "react";
import { ITEM_PLACEMENTS as at, type ItemPlacement, TEMPLATE_PLACEMENTS, WORKSHOP } from "../../shared/canvasItems.js";
import type { CanvasTemplate } from "../../shared/protocol.js";
import type { Rect } from "./camera.js";
import type { Finish, ModelKind } from "./Model3D.js";
import type { Finish as LibraryFinish, ModelOrientation, ModelShape } from "../../shared/modelLibrary.js";
import landscapeUrl from "./assets/landscape.svg";

const Model3D = lazy(() => import("./Model3D.js"));

export type CanvasItem = Rect & { id: string; label: string } & (
    | { kind: "model"; model: ModelKind; color: string; finish?: Finish }
    | { kind: "note"; text: string; color?: string }
    | { kind: "image"; src: string; alt: string }
    | { kind: "checklist"; title: string; tasks: { text: string; done: boolean }[] }
    | { kind: "diagram"; source: string }
    | { kind: "widget"; feedId: string; view: string }
    /** A model from the 3D library (Models.tsx); "model" is a template's own. */
    | { kind: "asset"; assetId: string; color: string; finish: LibraryFinish; shape: ModelShape; orientation: ModelOrientation }
  );

/**
 * An item at a placement, with its fields between the id and the position: the order the items
 * were first written in, which their thumbnail fingerprint (`itemsKey()`, a hash of their JSON) depends on.
 */
type ItemFields = DistributiveOmit<CanvasItem, "id" | "x" | "y" | "w" | "h">;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
const placed = ({ id, x, y, w, h }: ItemPlacement, fields: ItemFields): CanvasItem => ({ id, ...fields, x, y, w, h }) as CanvasItem;

const model = (place: ItemPlacement, model: ModelKind, label: string, color: string, finish?: Finish): CanvasItem =>
  placed(place, { kind: "model", model, color, finish, label: `3D model · ${label}` });

/** The original demo: positions and sizes are in src/shared/canvasItems.ts, which the test content generator uses too. */
const DEMO: CanvasItem[] = [
  { ...at.knot, kind: "model", model: "knot", color: "#5b7cfa", label: "3D model · Torus knot" },
  {
    ...at.note,
    kind: "note",
    label: "Sticky note",
    text: "Welcome to the canvas.\n\nPress C, or choose Comment in the toolbar, then click to comment. Drag to pan. Pinch, or hold ⌘/Ctrl and scroll, to zoom.",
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

// Positions and sizes of the other kinds are in TEMPLATE_PLACEMENTS (src/shared/canvasItems.ts), which the server's robots use too.
const sh = TEMPLATE_PLACEMENTS.shapes;
const pl = TEMPLATE_PLACEMENTS.planets;
const ce = TEMPLATE_PLACEMENTS.ceramics;

/** Six primitives in a grid, in different colours and finishes. */
const SHAPES: CanvasItem[] = [
  placed(sh.brief, {
    kind: "note",
    label: "Sticky note",
    text: "Shape study\n\nWhich colour and finish work best together? Pin a comment on a shape.",
  }),
  model(sh.sphere, "sphere", "Sphere", "#5b7cfa", "glossy"),
  model(sh.cube, "cube", "Cube", "#f59f00", "matte"),
  model(sh.torus, "torus", "Torus", "#12b886", "glossy"),
  model(sh.cone, "cone", "Cone", "#f0708a", "matte"),
  model(sh.cylinder, "cylinder", "Cylinder", "#845ef7", "glossy"),
  model(sh.octahedron, "octahedron", "Octahedron", "#ff922b", "faceted"),
];

/** A sun, two rocky planets and a ringed giant: not to scale. */
const PLANETS: CanvasItem[] = [
  model(pl.sun, "sphere", "Sun", "#ffb02e", "glow"),
  model(pl.earth, "sphere", "Earth", "#3b82f6", "glossy"),
  model(pl.mars, "sphere", "Mars", "#d9603b", "matte"),
  model(pl.saturn, "ringed", "Saturn", "#d8b47a", "matte"),
  placed(pl.note, {
    kind: "note",
    label: "Sticky note",
    text: "The solar system, not to scale.\n\nPin questions and facts to each planet.",
  }),
  placed(pl.facts, {
    kind: "checklist",
    label: "Component · Checklist",
    title: "Facts to check",
    tasks: [
      { text: "Distances from the Sun", done: true },
      { text: "Number of moons", done: false },
      { text: "Length of a day", done: false },
      { text: "What the rings are made of", done: false },
    ],
  }),
];

/** A product review: three turned vases, with a brief and a sign-off list. */
const CERAMICS: CanvasItem[] = [
  model(ce["tall-vase"], "tall-vase", "Tall vase", "#c96f4a", "glossy"),
  model(ce["round-vase"], "round-vase", "Round vase", "#8fae8b", "matte"),
  model(ce.bowl, "bowl", "Bowl", "#5c6f82", "glossy"),
  placed(ce.brief, {
    kind: "note",
    label: "Sticky note",
    text: "Spring ceramics range.\n\nThree shapes, three glazes. Which pairs should we make?",
  }),
  placed(ce["sign-off"], {
    kind: "checklist",
    label: "Component · Checklist",
    title: "Before sign-off",
    tasks: [
      { text: "Proportions", done: true },
      { text: "Glaze colours", done: false },
      { text: "Stands steady", done: false },
      { text: "Fits the packaging", done: false },
    ],
  }),
];

/** The themes of the ideas workshop: a colour for its notes, what it's about, and six things to work on. */
const THEMES: { name: string; about: string; color: string; subjects: string[] }[] = [
  {
    name: "Onboarding",
    about: "Getting new people to their first comment",
    color: "#ffe58a",
    subjects: ["the sign-up form", "the welcome tour", "the first canvas", "invites", "the empty state", "sample comments"],
  },
  {
    name: "Search",
    about: "Finding a comment, a canvas or a person",
    color: "#ffc2d1",
    subjects: ["search results", "filters", "recent canvases", "people search", "saved searches", "search speed"],
  },
  {
    name: "Sharing",
    about: "Getting a canvas in front of the right people",
    color: "#b9dcff",
    subjects: ["share links", "link previews", "embeds", "permissions", "guest access", "the share dialog"],
  },
  {
    name: "Notifications",
    about: "Knowing when something needs you",
    color: "#c3f0c8",
    subjects: ["mentions", "email digests", "reply alerts", "quiet hours", "the inbox", "push alerts"],
  },
  {
    name: "Mobile",
    about: "Commenting from a phone",
    color: "#ffd3a8",
    subjects: ["pinch zoom", "the comment box", "pin targets", "offline mode", "the home screen icon", "touch dragging"],
  },
  {
    name: "Performance",
    about: "Large canvases that stay smooth",
    color: "#dccbff",
    subjects: ["load time", "panning", "3D models", "big canvases", "thumbnails", "the minimap"],
  },
  {
    name: "Accessibility",
    about: "Usable by keyboard and screen reader",
    color: "#aee8e0",
    subjects: ["keyboard shortcuts", "focus order", "screen reader labels", "colour contrast", "reduced motion", "zoom controls"],
  },
  {
    name: "Pricing",
    about: "What people pay for, and why",
    color: "#f5d0f0",
    subjects: ["the free plan", "team plans", "the upgrade prompt", "trials", "invoices", "usage limits"],
  },
];
const ACTIONS = ["Simplify", "Speed up", "Explain", "Test", "Redesign", "Measure"];

/** A placement of the workshop, by id: they're generated, so the type can't list them. */
function ws(id: string): ItemPlacement {
  const place = TEMPLATE_PLACEMENTS.workshop[id];
  if (!place) throw new Error(`No workshop placement "${id}"`);
  return place;
}
const PROTOTYPES: [ModelKind, string, Finish][] = [
  ["sphere", "#5b7cfa", "glossy"],
  ["cube", "#f59f00", "matte"],
  ["torus", "#12b886", "glossy"],
  ["cone", "#f0708a", "matte"],
  ["tall-vase", "#c96f4a", "glossy"],
  ["crystal", "#845ef7", "faceted"],
];

/** A big wall of hundreds of items, for trying large canvases. Positions are in TEMPLATE_PLACEMENTS.workshop. */
const WORKSHOP_ITEMS: CanvasItem[] = [
  placed(ws("intro"), {
    kind: "note",
    label: "Sticky note",
    text: "Ideas workshop\n\nEight themes, 36 ideas each. Comment on the ideas worth doing, and tick the top picks.",
  }),
  placed(ws("moodboard"), { kind: "image", label: "Image", src: landscapeUrl, alt: "Illustrated mountains at sunset" }),
  ...PROTOTYPES.map(([kind, color, finish], i) => model(ws(`prototype-${i + 1}`), kind, `Prototype ${String.fromCharCode(65 + i)}`, color, finish)),
  ...THEMES.flatMap((theme, t) => [
    placed(ws(`theme-${t + 1}`), { kind: "note", label: `Theme ${t + 1}`, text: `${theme.name}\n${theme.about}`, color: theme.color }),
    ...Array.from({ length: WORKSHOP.cols * WORKSHOP.rows }, (_, i) =>
      placed(ws(`theme-${t + 1}-idea-${i + 1}`), {
        kind: "note",
        label: `${theme.name} · Idea ${i + 1}`,
        text: `${ACTIONS[i % ACTIONS.length]} ${theme.subjects[Math.floor(i / ACTIONS.length)]}`,
        color: theme.color,
      }),
    ),
    placed(ws(`theme-${t + 1}-picks`), {
      kind: "checklist",
      label: "Component · Checklist",
      title: `${theme.name}: top picks`,
      tasks: [0, 7, 14, 21].map((i, k) => ({
        text: `${ACTIONS[i % ACTIONS.length]} ${theme.subjects[Math.floor(i / ACTIONS.length)]}`,
        done: k < t % 4,
      })),
    }),
  ]),
];

/** The items each kind of canvas starts with. The arrays are fixed, so they can be compared and used as keys. */
export const TEMPLATE_ITEMS: Record<CanvasTemplate, CanvasItem[]> = {
  blank: [],
  demo: DEMO,
  shapes: SHAPES,
  planets: PLANETS,
  ceramics: CERAMICS,
  workshop: WORKSHOP_ITEMS,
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
        <div key={item.id} className="absolute" style={{ left: item.x, top: item.y, width: item.w, height: item.h }}>
          <div className="absolute -top-6 left-0 truncate text-xs font-medium whitespace-nowrap text-muted">{item.label}</div>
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
          <Suspense
            fallback={
              <div data-loading className="grid size-full place-items-center text-sm text-muted">
                Loading 3D…
              </div>
            }
          >
            <Model3D kind={item.model} color={item.color} finish={item.finish} size={item.w} zoom={zoom} />
          </Suspense>
        </div>
      );
    case "note":
      return (
        <div
          className="size-full -rotate-1 rounded-md bg-[#ffe58a] p-5 text-[15px] leading-snug whitespace-pre-line text-[#4a3b00] shadow-md"
          style={item.color ? { backgroundColor: item.color, color: "#2b2b2b" } : undefined}
        >
          {item.text}
        </div>
      );
    case "image":
      return <img className={`${frame} object-cover`} src={item.src} alt={item.alt} draggable={false} />;
    case "checklist":
      return <Checklist title={item.title} tasks={item.tasks} />;
    case "diagram":
      return null; // drawn by DiagramsLayer
    case "widget":
      return null; // drawn by WidgetsLayer
    case "asset":
      return null; // drawn by ModelsLayer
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
              <input type="checkbox" className="size-4 accent-accent" checked={done[i]} onChange={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))} />
              <span className={done[i] ? "text-muted line-through" : ""}>{task}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
