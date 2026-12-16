/**
 * Flat country flags, 3:2, from country-flag-icons (MIT). Each is its own file in the build
 * (`no-inline`), fetched only when shown; this map holds just their addresses.
 */
const FLAGS = import.meta.glob<string>("../../node_modules/country-flag-icons/3x2/*.svg", { query: "?url&no-inline", import: "default", eager: true });

/** The address of a country's flag, from its ISO 3166 code ("GB"), or null when there isn't one. */
export const flagUrl = (code: string): string | null => FLAGS[`../../node_modules/country-flag-icons/3x2/${code.toUpperCase()}.svg`] ?? null;
