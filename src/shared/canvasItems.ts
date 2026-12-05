// Where the placeholder items sit on the canvas, in world coordinates. Shared so the server
// can use it too (the test content generator pins comments onto the items).
// How each item looks is in src/client/canvas/items.tsx.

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
