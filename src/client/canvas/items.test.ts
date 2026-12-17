import { describe, expect, it } from "vitest";
import keys from "../../../public/templates/keys.json" with { type: "json" };
import { TEMPLATE_PLACEMENTS } from "../../shared/canvasItems.js";
import { STARTING_CHECKLISTS } from "../../shared/checklist.js";
import { CANVAS_TEMPLATES, type Checklist, type CanvasTemplate } from "../../shared/protocol.js";
import { checklistItems } from "./Checklists.js";
import { TEMPLATE_ITEMS } from "./items.js";
import { itemsKey } from "./thumbnail.js";

/** A new canvas's starting checklists as the canvas shows them (as the server seeds them: tasks t1, t2…). */
const startingItems = (template: CanvasTemplate) =>
  checklistItems(STARTING_CHECKLISTS[template].map((c) => ({ ...c, tasks: c.tasks.map((t, k) => ({ id: `t${k + 1}`, ...t })) }) as Checklist));

describe("TEMPLATE_ITEMS", () => {
  // A checklist's place is in TEMPLATE_PLACEMENTS (for pins), but it's a stored checklist, not an item.
  it.each(CANVAS_TEMPLATES)("%s puts each item at its shared placement", (template) => {
    const lists = new Set(STARTING_CHECKLISTS[template].map((c) => c.id));
    const places = Object.values(TEMPLATE_PLACEMENTS[template]).filter((p) => !lists.has(p.id));
    expect(TEMPLATE_ITEMS[template].map(({ id, x, y, w, h }) => ({ id, x, y, w, h }))).toEqual(places);
  });

  // The thumbnails in public/templates/ (npm run template-previews) are of these items: if this
  // fails, the items changed, so run it again to update the pictures and keys.json.
  // Every kind of canvas with items needs a picture for the New canvas form and for canvases
  // without a thumbnail. A new kind fails here until `npm run template-previews` has made one.
  const pictures = Object.keys(import.meta.glob("../../../public/templates/*.webp"));
  it.each(CANVAS_TEMPLATES.filter((t) => t !== "blank"))("%s has a preview picture", (template) => {
    expect(pictures).toContain(`../../../public/templates/${template}.webp`);
  });

  it.each(CANVAS_TEMPLATES.filter((t) => t !== "blank"))("%s matches its preview picture's fingerprint", (template) => {
    expect(itemsKey([...TEMPLATE_ITEMS[template], ...startingItems(template)])).toBe((keys as Record<string, string>)[template]);
  });
});
