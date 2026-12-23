import type { Airport } from "../shared/airports.js";

export { countryName, fold, searchAirports } from "../shared/airportSearch.js"; // shared with the assistants' tools

/** A city with one or more airports (London's LHR, LGW and STN), and the middle of them. */
export interface City {
  id: string;
  city: string;
  country: string;
  airports: Airport[];
  lat: number;
  lon: number;
}

/**
 * The airports by city, in the order given: the airport map shows a dot per city, as a city's
 * airports are too close to tell apart on a map of the world.
 */
export function citiesOf(airports: readonly Airport[]): City[] {
  const byId = new Map<string, Airport[]>();
  for (const a of airports) {
    const id = `${a.city}|${a.country}`;
    byId.set(id, [...(byId.get(id) ?? []), a]);
  }
  return [...byId].map(([id, list]) => ({
    id,
    city: list[0]!.city,
    country: list[0]!.country,
    airports: list,
    lat: list.reduce((sum, a) => sum + a.lat, 0) / list.length,
    lon: list.reduce((sum, a) => sum + a.lon, 0) / list.length,
  }));
}

/**
 * Things on a map put into groups whose members are within `radius` of the group's first (in the
 * same units as x and y), in the order given: the airport map's dots that would overlap become one.
 */
export function groupNear<T extends { x: number; y: number }>(items: readonly T[], radius: number): T[][] {
  const groups: T[][] = [];
  for (const item of items) {
    const near = groups.find(([first]) => Math.hypot(first!.x - item.x, first!.y - item.y) < radius);
    if (near) near.push(item);
    else groups.push([item]);
  }
  return groups;
}
