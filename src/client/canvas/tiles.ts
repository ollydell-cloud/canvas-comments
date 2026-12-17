import { type MapView, worldX, worldY } from "./widgetDraw.js";

/**
 * Map tiles: CARTO's basemaps, drawn from OpenStreetMap's data, in their light (Positron) and dark
 * (Dark Matter) styles to match the app's theme, with the credit (MAP_CREDIT) shown on every map.
 * Since 25 September 2026 CARTO serves raster tiles only with a key (`CARTO_API_KEY`, ClientConfig's
 * `mapKey`); without one it sends an "API key required" tile, so none are asked for. See DECISIONS.md, 94.
 */

/** A tile's size at its own zoom, in the world's pixels (Web Mercator, 256 across at zoom 0). */
export const TILE = 256;
/** The deepest zoom CARTO has tiles for. */
export const TILE_ZOOM_MAX = 20;
/** The credit the map's data and tiles need, wherever they show. */
export const MAP_CREDIT = [
  { name: "OpenStreetMap", href: "https://www.openstreetmap.org/copyright", after: " contributors" },
  { name: "CARTO", href: "https://carto.com/attributions", after: "" },
] as const;

export interface Tile {
  url: string;
  /** Where it goes in the map, in its pixels: whole numbers, overlapping by up to a pixel, so no seams show. */
  left: number;
  top: number;
  size: number;
}

/**
 * A tile's address: one of CARTO's four hosts by position (so a browser fetches from them at once),
 * sharp on high-density screens, with the basemaps `key` as CARTO asks (`?key=`).
 */
export function tileUrl(z: number, x: number, y: number, dark: boolean, key: string): string {
  const host = "abcd"[(x + y) % 4];
  return `https://${host}.basemaps.cartocdn.com/${dark ? "dark_all" : "light_all"}/${z}/${x}/${y}@2x.png?key=${encodeURIComponent(key)}`;
}

/** The tiles' zoom for a view's: the nearest whole one, so a tile is drawn at 71% to 141% of its size. */
export function tileZoom(zoom: number): number {
  return Math.max(0, Math.min(TILE_ZOOM_MAX, Math.round(zoom)));
}

/**
 * The tiles that cover a map of `w` × `h` pixels showing `view`, at zoom `z` (tileZoom() by
 * default), scaled to the view's zoom, which needn't be whole. Columns wrap round the world, so a
 * view across ±180° is covered; rows stop at the poles.
 */
export function tilesFor(view: MapView, w: number, h: number, dark: boolean, key: string, z = tileZoom(view.zoom)): Tile[] {
  if (w <= 0 || h <= 0) return [];
  const n = 2 ** z;
  // The map's pixels for one of the tiles' (the tiles' zoom to the view's).
  const scale = 2 ** (view.zoom - z);
  // The view's centre in the tiles' pixels.
  const cx = worldX(view.lon) * n;
  const cy = worldY(view.lat) * n;
  const x0 = Math.floor((cx - w / 2 / scale) / TILE);
  // The last tile starting before the map's far edge.
  const x1 = Math.ceil((cx + w / 2 / scale) / TILE) - 1;
  const y0 = Math.max(0, Math.floor((cy - h / 2 / scale) / TILE));
  const y1 = Math.min(n - 1, Math.ceil((cy + h / 2 / scale) / TILE) - 1);
  const tiles: Tile[] = [];
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      const left = (i * TILE - cx) * scale + w / 2;
      const top = (j * TILE - cy) * scale + h / 2;
      const l = Math.floor(left);
      const t = Math.floor(top);
      tiles.push({
        url: tileUrl(z, ((i % n) + n) % n, j, dark, key),
        left: l,
        top: t,
        size: Math.ceil(Math.max(left + TILE * scale - l, top + TILE * scale - t)),
      });
    }
  return tiles;
}
