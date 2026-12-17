import { describe, expect, it } from "vitest";
import { TILE, tileUrl, tileZoom, tilesFor } from "./tiles.js";

describe("map tiles", () => {
  it("addresses CARTO's tiles, light or dark, sharp", () => {
    expect(tileUrl(3, 4, 2, false, "k")).toBe("https://c.basemaps.cartocdn.com/light_all/3/4/2@2x.png?key=k");
    expect(tileUrl(3, 4, 3, true, "k")).toBe("https://d.basemaps.cartocdn.com/dark_all/3/4/3@2x.png?key=k");
    expect(tileUrl(0, 0, 0, false, "a b&c")).toMatch(/\?key=a%20b%26c$/);
  });

  it("uses the nearest whole zoom, within CARTO's", () => {
    expect(tileZoom(6.4)).toBe(6);
    expect(tileZoom(6.6)).toBe(7);
    expect(tileZoom(-1)).toBe(0);
    expect(tileZoom(25)).toBe(20);
  });

  it("covers the map exactly at a whole zoom", () => {
    // Zoom 1: the world is 512 px, four tiles; a 512 × 512 view at its centre shows all of them.
    const tiles = tilesFor({ lat: 0, lon: 0, zoom: 1 }, 512, 512, false, "k");
    expect(tiles.map((t) => [t.url.split("?")[0]!.split("/").slice(-3).join("/"), t.left, t.top, t.size])).toEqual([
      ["1/0/0@2x.png", 0, 0, TILE],
      ["1/1/0@2x.png", 256, 0, TILE],
      ["1/0/1@2x.png", 0, 256, TILE],
      ["1/1/1@2x.png", 256, 256, TILE],
    ]);
  });

  it("scales tiles to a zoom between whole ones, leaving no gaps", () => {
    const view = { lat: 51.47, lon: -0.45, zoom: 9.3 };
    const tiles = tilesFor(view, 400, 300, false, "k");
    expect(tiles.every((t) => t.url.includes("/9/"))).toBe(true);
    expect(tiles[0]!.size).toBeGreaterThanOrEqual(Math.floor(TILE * 2 ** 0.3));
    // Every pixel of the map is under a tile.
    for (const [x, y] of [
      [0, 0],
      [399, 299],
      [200, 150],
      [10, 290],
    ])
      expect(tiles.some((t) => x! >= t.left && x! < t.left + t.size && y! >= t.top && y! < t.top + t.size)).toBe(true);
  });

  it("wraps round the world, and stops at the poles", () => {
    const tiles = tilesFor({ lat: 80, lon: 179, zoom: 2 }, 600, 400, false, "k");
    const cols = new Set(tiles.map((t) => Number(t.url.split("/").at(-2))));
    expect([...cols].every((x) => x >= 0 && x < 4)).toBe(true);
    expect(cols.has(0)).toBe(true); // past 180°, the west of the world again
    expect(tiles.every((t) => !t.url.includes("/-"))).toBe(true);
  });
});
