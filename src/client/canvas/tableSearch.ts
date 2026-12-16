import type { FeedEvent } from "../../shared/protocol.js";
import { aircraftType, airlineFor } from "../aircraft.js";
import { groupFor } from "./markerGroups.js";
import { VEHICLE_NAMES } from "./markers.js";

/** Lower case, without accents or extra spaces: "Zürich " finds "zurich". */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * What a table's search looks through for one row: its key and what the row shows, and for a
 * position what its summary names too (the kind of vehicle, its colour group, an aircraft's airline, type,
 * registration and route). "stopped" finds the stopped ones.
 */
export function searchText(event: FeedEvent): string {
  const parts: (string | null | undefined)[] = [event.key];
  switch (event.kind) {
    case "geo_point": {
      const p = event.payload;
      parts.push(p.label, p.vehicle ? VEHICLE_NAMES[p.vehicle] : null, groupFor(event.feedId, p.label)?.name, p.speed === 0 ? "stopped" : null);
      if (p.aircraft) {
        const type = aircraftType(p.aircraft.type);
        parts.push(airlineFor(p.label)?.name, p.aircraft.type, type?.maker, type?.model, p.aircraft.reg, p.aircraft.ground ? "on the ground" : null);
        // Its route: where it's from and going, by city, airport code and name ("cairo", "CMN").
        for (const a of p.aircraft.route ?? []) parts.push(a.city, a.iata, a.code, a.name);
      }
      break;
    }
    case "counter":
      parts.push(event.payload.label);
      break;
    case "status_event":
      parts.push(event.payload.level, event.payload.text);
      break;
    case "price_tick":
      break;
  }
  // Fields apart, so a phrase is found within one ("route 3"), not across two ("bus-3-1", "Route 3").
  return parts
    .filter((part): part is string => Boolean(part))
    .map(plain)
    .join(" · ");
}

/**
 * Whether `needle` is in `text` at the start of a word: at the start, or after a character that isn't
 * a letter or digit ("bus" in "route 66 · bus", "1-3" in "bus-1-3", but not "bus" in "greenbush").
 */
export function hasAtWordStart(text: string, needle: string): boolean {
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
    if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]!)) return true;
  }
  return false;
}

/**
 * The rows a search keeps, in their order, matching at the start of words (hasAtWordStart()). Rows
 * with the whole query in them ("route 3" finds Route 3) when there are any; otherwise rows with every
 * word of it, in any order ("737 american" finds American's Boeing 737s). An empty query keeps every row.
 */
export function searchRows<E extends FeedEvent>(events: readonly E[], query: string): E[] {
  const phrase = plain(query);
  if (!phrase) return [...events];
  const texts = events.map(searchText);
  const whole = events.filter((_, i) => hasAtWordStart(texts[i]!, phrase));
  if (whole.length > 0) return whole;
  const words = phrase.split(" ");
  return events.filter((_, i) => words.every((word) => hasAtWordStart(texts[i]!, word)));
}
