// Where the placeholder items sit on the canvas, in world coordinates. Shared so the server
// can use it too (the test content generator pins comments onto the items).
// How each item looks is in src/client/canvas/items.tsx.

import type { CanvasTemplate } from "./protocol.js";

export interface ItemPlacement {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ITEM_PLACEMENTS = {
  knot: { id: "knot", x: -460, y: -220, w: 300, h: 300 },
  note: { id: "note", x: -110, y: -260, w: 240, h: 240 },
  image: { id: "image", x: -110, y: 10, w: 360, h: 240 },
  checklist: { id: "checklist", x: 300, y: -260, w: 280, h: 250 },
  crystal: { id: "crystal", x: 340, y: 50, w: 200, h: 200 },
} as const satisfies Record<string, ItemPlacement>;

export type ItemId = keyof typeof ITEM_PLACEMENTS;

const square = (id: string, x: number, y: number, size: number): ItemPlacement => ({ id, x, y, w: size, h: size });

/**
 * The ideas workshop: a large wall, to try the canvas with hundreds of items. An intro note, an
 * image and six 3D prototypes along the top, then a column per theme: a header, `cols` × `rows`
 * sticky notes and a checklist. Mostly 2D items on purpose: each 3D model is its own WebGL
 * context, and browsers keep only about 16 of them alive at once.
 */
export const WORKSHOP = { themes: 8, cols: 3, rows: 12, note: 160, gap: 24, columnGap: 140, prototypes: 6 } as const;

function workshopPlacements(): Record<string, ItemPlacement> {
  const { themes, cols, rows, note, gap, columnGap, prototypes } = WORKSHOP;
  const columnW = cols * note + (cols - 1) * gap;
  const step = columnW + columnGap;
  const left = -Math.round((themes * step - columnGap) / 2);
  const places: Record<string, ItemPlacement> = {};
  const add = (p: ItemPlacement) => (places[p.id] = p);

  add({ id: "intro", x: left, y: -700, w: 400, h: 260 });
  add({ id: "moodboard", x: left + 480, y: -700, w: 390, h: 260 });
  for (let i = 0; i < prototypes; i++) add(square(`prototype-${i + 1}`, left + 960 + i * 330, -700, 260));
  for (let t = 0; t < themes; t++) {
    const x = left + t * step;
    add({ id: `theme-${t + 1}`, x, y: -300, w: columnW, h: 130 });
    for (let i = 0; i < cols * rows; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      add(square(`theme-${t + 1}-idea-${i + 1}`, x + col * (note + gap), row * (note + gap), note));
    }
    add({ id: `theme-${t + 1}-picks`, x, y: rows * (note + gap) + 40, w: columnW, h: 250 });
  }
  return places;
}

/**
 * Where the items of each kind of canvas sit, by id. The client draws them (items.tsx); the
 * server's robot users move between them (robots.ts).
 */
export const TEMPLATE_PLACEMENTS = {
  blank: {},
  demo: ITEM_PLACEMENTS,
  shapes: {
    brief: { id: "brief", x: -560, y: -230, w: 220, h: 220 },
    sphere: square("sphere", -300, -240, 200),
    cube: square("cube", -60, -240, 200),
    torus: square("torus", 180, -240, 200),
    cone: square("cone", -300, 20, 200),
    cylinder: square("cylinder", -60, 20, 200),
    octahedron: square("octahedron", 180, 20, 200),
  },
  planets: {
    sun: square("sun", -640, -200, 340),
    earth: square("earth", -240, -60, 160),
    mars: square("mars", -40, -20, 120),
    saturn: square("saturn", 130, -150, 300),
    note: { id: "note", x: -240, y: -340, w: 320, h: 190 },
    facts: { id: "facts", x: 470, y: -150, w: 280, h: 250 },
  },
  ceramics: {
    "tall-vase": square("tall-vase", -400, -230, 220),
    "round-vase": square("round-vase", -140, -230, 220),
    bowl: square("bowl", 120, -230, 220),
    brief: { id: "brief", x: -400, y: 40, w: 300, h: 180 },
    "sign-off": { id: "sign-off", x: -60, y: 40, w: 400, h: 250 },
  },
  workshop: workshopPlacements(),
} as const satisfies Record<CanvasTemplate, Record<string, ItemPlacement>>;
