import { describe, expect, it } from "vitest";
import { mapLibreZoom, styleUrl, withKey } from "./basemap.js";

describe("basemap", () => {
  it("addresses CARTO's vector styles, light or dark, with the key", () => {
    expect(styleUrl(false, "k")).toBe("https://basemaps.cartocdn.com/gl/positron-gl-style/style.json?key=k");
    expect(styleUrl(true, "a b")).toBe("https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json?key=a%20b");
  });

  it("adds the key to CARTO's requests only, once", () => {
    expect(withKey("https://tiles.basemaps.cartocdn.com/vectortiles/carto.streets/v1/3/4/2.mvt", "k")).toBe(
      "https://tiles.basemaps.cartocdn.com/vectortiles/carto.streets/v1/3/4/2.mvt?key=k",
    );
    expect(withKey("https://basemaps.cartocdn.com/gl/x/style.json?key=k", "k")).toBe("https://basemaps.cartocdn.com/gl/x/style.json?key=k");
    expect(withKey("https://basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf?v=1", "k")).toBe(
      "https://basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf?v=1&key=k",
    );
    expect(withKey("https://example.com/a.png", "k")).toBe("https://example.com/a.png");
    expect(withKey("https://evil.com/basemaps.cartocdn.com/x", "k")).toBe("https://evil.com/basemaps.cartocdn.com/x");
  });

  it("turns the app's zoom into MapLibre's", () => {
    expect(mapLibreZoom(3)).toBe(2);
  });
});
