import { describe, expect, it } from "vitest";
import keys from "../../../public/templates/keys.json" with { type: "json" };
import { TEMPLATE_PLACEMENTS } from "../../shared/canvasItems.js";
import { CANVAS_TEMPLATES } from "../../shared/protocol.js";
import { TEMPLATE_ITEMS } from "./items.js";
import { itemsKey } from "./thumbnail.js";

describe("TEMPLATE_ITEMS", () => {
  it.each(CANVAS_TEMPLATES)("%s puts each item at its shared placement", (template) => {
    const places = Object.values(TEMPLATE_PLACEMENTS[template]);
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
    expect(itemsKey(TEMPLATE_ITEMS[template])).toBe((keys as Record<string, string>)[template]);
  });
});
