import type { FeedEvent } from "../../shared/protocol.js";
import { aircraftType, airlineFor } from "../aircraft.js";
import { VEHICLE_NAMES } from "./markers.js";

/** Lower case, without accents or extra spaces: "Zürich " finds "zurich". */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * What a table's search looks through for one row: its key and what the row shows, and for a
 * position what its summary names too (the kind of vehicle, an aircraft's airline, type and
 * registration). "stopped" finds the stopped ones.
 */
export function searchText(event: FeedEvent): string {
  const parts: (string | null | undefined)[] = [event.key];
  switch (event.kind) {
    case "geo_point": {
      const p = event.payload;
      parts.push(p.label, p.vehicle ? VEHICLE_NAMES[p.vehicle] : null, p.speed === 0 ? "stopped" : null);
      if (p.aircraft) {
        const type = aircraftType(p.aircraft.type);
        parts.push(airlineFor(p.label)?.name, p.aircraft.type, type?.maker, type?.model, p.aircraft.reg, p.aircraft.ground ? "on the ground" : null);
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
 * The rows a search keeps, in their order. Rows with the whole query in them ("route 3" finds Route 3)
 * when there are any; otherwise rows with every word of it somewhere, in any order ("737 american"
 * finds American's Boeing 737s). An empty query keeps every row.
 */
export function searchRows<E extends FeedEvent>(events: readonly E[], query: string): E[] {
  const phrase = plain(query);
  if (!phrase) return [...events];
  const texts = events.map(searchText);
  const whole = events.filter((_, i) => texts[i]!.includes(phrase));
  if (whole.length > 0) return whole;
  const words = phrase.split(" ");
  return events.filter((_, i) => words.every((word) => texts[i]!.includes(word)));
}
