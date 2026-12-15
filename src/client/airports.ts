import { type Airport, AIRPORTS } from "../shared/airports.js";

/** Lower case without accents, so "sao" finds São Paulo and "zur" Zürich. */
export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

const regionNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "region" }) : null;

/** A country's English name from its ISO 3166 code ("GB" → "United Kingdom"), or the code. */
export function countryName(code: string): string {
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** How well an airport matches a folded query: lower is better, null for no match. */
function rank(airport: Airport, query: string): number | null {
  const code = airport.code.toLowerCase();
  const city = fold(airport.city);
  const name = fold(airport.name);
  if (code === query) return 0;
  if (city.startsWith(query)) return 1;
  if (code.startsWith(query)) return 2;
  const words = `${city} ${name}`.split(/[\s/-]+/);
  if (words.some((w) => w.startsWith(query))) return 3;
  if (name.startsWith(query)) return 3;
  if (`${city} ${name}`.includes(query)) return 4;
  if (fold(countryName(airport.country)).startsWith(query) || airport.country.toLowerCase() === query) return 5;
  return null;
}

/**
 * The airports matching what was typed: a code ("JFK"), a city ("new y"), part of an airport's
 * name ("heathrow") or a country ("japan"), best first, then by city. All of them, by city, for
 * nothing typed.
 */
export function searchAirports(text: string, airports: readonly Airport[] = AIRPORTS): Airport[] {
  const query = fold(text);
  if (!query) return [...airports];
  return airports
    .map((airport, i) => ({ airport, i, r: rank(airport, query) }))
    .filter((m): m is { airport: Airport; i: number; r: number } => m.r !== null)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((m) => m.airport);
}
