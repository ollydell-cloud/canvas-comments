import type { Shape } from "../../shared/protocol.js";
import { onPath } from "../../shared/path.js";
import { lazy, memo, Suspense } from "react";
import { ITEM_PLACEMENTS as at, type ItemPlacement, TEMPLATE_PLACEMENTS, WORKSHOP, WORKSHOP_ACTIONS, WORKSHOP_THEMES } from "../../shared/canvasItems.js";
import type { CanvasTemplate } from "../../shared/protocol.js";
import type { Rect } from "./camera.js";
import type { Region } from "../../shared/region.js";
import { inRegion } from "./cuts.js";
import type { Finish, ModelKind } from "./Model3D.js";
import type { Finish as LibraryFinish, ModelOrientation, ModelShape } from "../../shared/modelLibrary.js";
import landscapeUrl from "./assets/landscape.svg";

const Model3D = lazy(() => import("./Model3D.js"));

/** `within`: the part of the canvas it shows in, when a frame cuts it off (cuts.ts). */
export type CanvasItem = Rect & { id: string; label: string; within?: Region } & (
    | { kind: "model"; model: ModelKind; color: string; finish?: Finish }
    | { kind: "note"; text: string; color?: string }
    | { kind: "image"; src: string; alt: string }
    /** A checklist (Checklists.tsx). */
    | { kind: "checklist"; title: string; tasks: { text: string; done: boolean }[] }
    | { kind: "diagram"; source: string }
    /** A highlighter stroke (Strokes.tsx): its colour, points (relative to x, y; flat) and thickness. */
    | { kind: "stroke"; color: string; points: readonly number[]; width: number }
    | { kind: "widget"; feedId: string; view: string }
    /** A picture someone added, by its uploaded file (Images.tsx). */
    | { kind: "picture"; file: string }
    /** A video, by its link (Videos.tsx). */
    | { kind: "video"; url: string }
    /** A shape or text box (Shapes.tsx): its type and fill, for the map; a freeform one's outline too. */
    | { kind: "shape"; type: string; fill: string | null; path?: DrawnPath }
    /** A model from the 3D library (Models.tsx); "model" is a template's own. */
    | { kind: "asset"; assetId: string; color: string; finish: LibraryFinish; shape: ModelShape; orientation: ModelOrientation }
  );

/** What a freeform shape draws, for the map and for telling whether a point is on it (shared/path.ts). */
export type DrawnPath = Pick<Shape, "points" | "closed" | "stroke" | "strokeWidth" | "rotation"> & { curves?: number[]; starts?: number[] };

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
];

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
  ...WORKSHOP_THEMES.flatMap((theme, t) => [
    placed(ws(`theme-${t + 1}`), { kind: "note", label: `Theme ${t + 1}`, text: `${theme.name}\n${theme.about}`, color: theme.color }),
    ...Array.from({ length: WORKSHOP.cols * WORKSHOP.rows }, (_, i) =>
      placed(ws(`theme-${t + 1}-idea-${i + 1}`), {
        kind: "note",
        label: `${theme.name} · Idea ${i + 1}`,
        text: `${WORKSHOP_ACTIONS[i % WORKSHOP_ACTIONS.length]} ${theme.subjects[Math.floor(i / WORKSHOP_ACTIONS.length)]}`,
        color: theme.color,
      }),
    ),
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

/** How far from a freeform line a point is still on it, in world units, besides half its thickness. */
const PATH_REACH = 8;

/** Whether a world point is on a freeform shape as it's drawn, turned about its middle: not just in its box. */
function isOnPath({ x, y, w, h, fill, path }: Rect & { fill: string | null; path: DrawnPath }, px: number, py: number): boolean {
  const angle = (-path.rotation * Math.PI) / 180;
  const [dx, dy] = [px - (x + w / 2), py - (y + h / 2)];
  const [lx, ly] = [dx * Math.cos(angle) - dy * Math.sin(angle) + w / 2, dx * Math.sin(angle) + dy * Math.cos(angle) + h / 2];
  return onPath({ ...path, w, h, fill }, lx, ly, PATH_REACH);
}

/** The box of what shows of an item. */
export function shownBox({ x, y, w, h, within }: CanvasItem): Rect {
  if (!within) return { x, y, w, h };
  const [left, top] = [Math.max(x, within.x), Math.max(y, within.y)];
  return { x: left, y: top, w: Math.max(0, Math.min(x + w, within.x + within.w) - left), h: Math.max(0, Math.min(y + h, within.y + within.h) - top) };
}

/** The item at a world point, if any; the topmost one wins. */
export function itemAt(items: CanvasItem[], x: number, y: number): CanvasItem | undefined {
  // Not highlighter strokes: a circle drawn around something would take its comments.
  return [...items].reverse().find((i) => {
    if (i.kind === "stroke" || (i.within && !inRegion(i.within, x, y))) return false;
    if (i.kind === "shape" && i.path) return isOnPath({ ...i, path: i.path }, x, y);
    return x >= i.x && x <= i.x + i.w && y >= i.y && y <= i.y + i.h;
  });
}

/** All items, positioned in world space. Re-renders only when the settled zoom changes. */
export const ItemsLayer = memo(function ItemsLayer({ items, zoom }: { items: CanvasItem[]; zoom: number }) {
  return (
    <>
      {items.map((item) => (
        <div key={item.id} className="absolute" style={{ left: item.x, top: item.y, width: item.w, height: item.h }}>
          <div className="absolute -top-6 left-0 truncate text-xs font-medium whitespace-nowrap text-(--on-canvas,var(--muted))">{item.label}</div>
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
      return null; // drawn by ChecklistsLayer
    case "diagram":
      return null; // drawn by DiagramsLayer
    case "stroke":
      return null; // drawn by StrokesLayer
    case "widget":
      return null; // drawn by WidgetsLayer
    case "video":
      return null; // drawn by VideosLayer
    case "picture":
      return null; // drawn by ImagesLayer
    case "shape":
      return null; // drawn by ShapesLayer
    case "asset":
      return null; // drawn by ModelsLayer
  }
}
