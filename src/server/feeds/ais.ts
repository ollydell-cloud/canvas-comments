import type { VehicleKind } from "../../shared/protocol.js";

/**
 * A ship's marker from its AIS ship type (ITU-R M.1371: the first digit is the kind, 0 to 99), for
 * a shipping feed: cargo ships (70s) and others (90s) as ships, tankers (80s) as tankers, passenger
 * ships (60s) and high-speed craft (40s) as ferries, and fishing, sailing, pleasure craft, tugs,
 * pilots and the like as boats. Null when it isn't given (0) or isn't a type.
 */
export function aisShipKind(type: number | null | undefined): VehicleKind | null {
  if (type === null || type === undefined || !Number.isInteger(type) || type < 20 || type > 99) return null;
  const tens = Math.floor(type / 10);
  if (tens === 8) return "tanker";
  if (tens === 7 || tens === 9) return "ship";
  if (tens === 6 || tens === 4) return "ferry";
  return "boat"; // 20s wing in ground, 30s fishing, towing, sailing, pleasure, 50s pilot, rescue, tug
}
