/**
 * The basemap: CARTO's vector basemaps, drawn from OpenStreetMap's data, in their light (Positron)
 * and dark (Dark Matter) styles to match the app's theme, with the credit (MAP_CREDIT) shown on
 * every map. Drawn with MapLibre GL JS by one shared renderer (vectorMap.ts), each map's picture
 * copied into its own canvas (MapTiles). CARTO's key (`CARTO_API_KEY`, ClientConfig's `mapKey`) is
 * on the style's address and every request it makes. See DECISIONS.md, 94.
 */

const STYLES = { light: "positron-gl-style", dark: "dark-matter-gl-style" } as const;

/** The style's address, light or dark, with the key. */
export function styleUrl(dark: boolean, key: string): string {
  return `https://basemaps.cartocdn.com/gl/${dark ? STYLES.dark : STYLES.light}/style.json?key=${encodeURIComponent(key)}`;
}

/** CARTO's address with the key added, for the tiles, sprites and glyphs a style asks for; others as they are. */
export function withKey(url: string, key: string): string {
  if (!/^https:\/\/([a-z0-9-]+\.)*basemaps\.cartocdn\.com\//.test(url) || /[?&]key=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}`;
}

/**
 * MapLibre's zoom for the app's: the app's world is 256 pixels across at zoom 0 (MapView, as Web
 * Mercator tiles were), MapLibre's 512, so its zoom is one less for the same scale.
 */
export const mapLibreZoom = (zoom: number) => zoom - 1;

/** The credit the map's data and style need, wherever they show. */
export const MAP_CREDIT = [
  { name: "OpenStreetMap", href: "https://www.openstreetmap.org/copyright", after: " contributors" },
  { name: "CARTO", href: "https://carto.com/attributions", after: "" },
] as const;
