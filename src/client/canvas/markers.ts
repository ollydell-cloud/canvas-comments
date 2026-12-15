import type { GeoPoint, VehicleKind } from "../../shared/protocol.js";
import { SOME_AIRCRAFT, aircraftType, shapeForCategory } from "../aircraft.js";
import { MARKER_PATHS, type MarkerKind as AircraftKind, markerKind, markerSize } from "./aircraftShapes.js";

/**
 * Map markers: what a position looks like from above, nose (or bow) at the top of a box from -1 to
 * 1, turned to its heading when drawn. Aircraft come from their type (aircraftShapes.ts); vehicles
 * from their kind. Each is one filled outline; windows, holds and decks are cut out of it, drawn the
 * other way round so the nonzero fill rule leaves them empty.
 */
export type MarkerKind = AircraftKind | VehicleKind;

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** A rounded rectangle, clockwise; `hole` draws it anticlockwise, to cut it out of a shape around it. */
function box(x0: number, y0: number, x1: number, y1: number, r: number, hole = false): string {
  r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  const a = (x: number, y: number) => `A${n(r)},${n(r)} 0 0 ${hole ? 0 : 1} ${n(x)},${n(y)}`;
  if (!hole)
    return `M${n(x0 + r)},${n(y0)}H${n(x1 - r)}${a(x1, y0 + r)}V${n(y1 - r)}${a(x1 - r, y1)}H${n(x0 + r)}${a(x0, y1 - r)}V${n(y0 + r)}${a(x0 + r, y0)}Z`;
  return `M${n(x0 + r)},${n(y0)}${a(x0, y0 + r)}V${n(y1 - r)}${a(x0 + r, y1)}H${n(x1 - r)}${a(x1, y1 - r)}V${n(y0 + r)}${a(x1 - r, y0)}Z`;
}
/** A polygon through points given clockwise; `hole` reverses it. */
const poly = (points: [number, number][], hole = false) => `M${(hole ? [...points].reverse() : points).map(([x, y]) => `${n(x)},${n(y)}`).join("L")}Z`;

/** A hull: a pointed bow at the top, a square stern, `w` wide either side. */
const hull = (w: number, bow: number) =>
  `M0,-1C${n(w * 0.75)},${n(-1 + bow * 0.3)} ${n(w)},${n(-1 + bow * 0.7)} ${n(w)},${n(-1 + bow)}L${n(w)},0.9Q${n(w)},1 ${n(w * 0.8)},1L${n(-w * 0.8)},1Q${n(-w)},1 ${n(-w)},0.9L${n(-w)},${n(-1 + bow)}C${n(-w)},${n(-1 + bow * 0.7)} ${n(-w * 0.75)},${n(-1 + bow * 0.3)} 0,-1Z`;

const VEHICLE_PATHS: Record<VehicleKind, string> = {
  // Body, windscreen and rear window.
  car:
    box(-0.46, -1, 0.46, 1, 0.32) +
    poly(
      [
        [-0.36, -0.4],
        [0.36, -0.4],
        [0.3, -0.12],
        [-0.3, -0.12],
      ],
      true,
    ) +
    poly(
      [
        [-0.3, 0.5],
        [0.3, 0.5],
        [0.34, 0.72],
        [-0.34, 0.72],
      ],
      true,
    ),
  // Cab with its windscreen, a gap, and a longer, wider trailer.
  truck: box(-0.4, -1, 0.4, -0.58, 0.12) + box(-0.3, -0.92, 0.3, -0.82, 0.03, true) + box(-0.36, -0.6, 0.36, -0.48, 0) + box(-0.46, -0.5, 0.46, 1, 0.05),
  // A long box with its windscreen and a roof hatch.
  bus: box(-0.36, -1, 0.36, 1, 0.14) + box(-0.27, -0.94, 0.27, -0.84, 0.03, true) + box(-0.14, 0.1, 0.14, 0.3, 0.03, true),
  // Three short sections, joined, rounded at both ends.
  tram:
    box(-0.3, -1, 0.3, -0.38, 0.24) +
    box(-0.18, -0.42, 0.18, -0.26, 0) +
    box(-0.3, -0.3, 0.3, 0.3, 0.06) +
    box(-0.18, 0.26, 0.18, 0.42, 0) +
    box(-0.3, 0.38, 0.3, 1, 0.24) +
    box(-0.2, -0.92, 0.2, -0.82, 0.03, true),
  // Three blunt cars.
  subway:
    box(-0.3, -1, 0.3, -0.36, 0.08) +
    box(-0.16, -0.38, 0.16, -0.3, 0) +
    box(-0.3, -0.32, 0.3, 0.32, 0.04) +
    box(-0.16, 0.3, 0.16, 0.38, 0) +
    box(-0.3, 0.36, 0.3, 1, 0.08) +
    box(-0.22, -0.94, 0.22, -0.86, 0.02, true),
  // A locomotive with a rounded nose, and two coaches.
  train:
    box(-0.3, -1, 0.3, -0.4, 0.28) +
    box(-0.16, -0.42, 0.16, -0.34, 0) +
    box(-0.3, -0.36, 0.3, 0.3, 0.04) +
    box(-0.16, 0.28, 0.16, 0.36, 0) +
    box(-0.3, 0.34, 0.3, 1, 0.04) +
    box(-0.16, -0.86, 0.16, -0.7, 0.04, true),
  // A small hull with an open cockpit.
  boat: hull(0.44, 0.75) + box(-0.24, 0.15, 0.24, 0.72, 0.1, true),
  // A wide hull with its passenger deck.
  ferry: hull(0.44, 0.6) + box(-0.27, -0.28, 0.27, 0.68, 0.1, true),
  // A long hull with rows of containers, and the bridge at the stern.
  ship:
    hull(0.32, 0.42) +
    box(-0.22, -0.52, 0.22, -0.32, 0.02, true) +
    box(-0.22, -0.26, 0.22, -0.06, 0.02, true) +
    box(-0.22, 0, 0.22, 0.2, 0.02, true) +
    box(-0.22, 0.26, 0.22, 0.46, 0.02, true),
  // A long hull with a pipe deck down the middle, and the bridge at the stern.
  tanker: hull(0.34, 0.42) + box(-0.06, -0.62, 0.06, 0.58, 0.03, true) + box(-0.22, 0.7, 0.22, 0.86, 0.04, true),
};

export const MARKERS: Record<MarkerKind, string> = { ...MARKER_PATHS, ...VEHICLE_PATHS };

/** How long each vehicle's marker is on screen, pixels: bigger vehicles bigger, all easy to tap. */
const VEHICLE_SIZES: Record<VehicleKind, number> = {
  car: 13,
  truck: 16,
  bus: 16,
  tram: 18,
  subway: 20,
  train: 22,
  boat: 13,
  ferry: 17,
  ship: 22,
  tanker: 22,
};

/** What people call each kind, for a point's summary ("Tram 3650"). */
export const VEHICLE_NAMES: Record<VehicleKind, string> = {
  car: "car",
  truck: "truck",
  bus: "bus",
  tram: "tram",
  subway: "subway train",
  train: "train",
  boat: "boat",
  ferry: "ferry",
  ship: "ship",
  tanker: "tanker",
};

/**
 * A position's marker: an aircraft's from its type (else its ADS-B category), a vehicle's from its
 * kind. Null for a position that says neither, which is drawn as a dot.
 */
export function markerFor(p: GeoPoint): { kind: MarkerKind; size: number } | null {
  if (p.aircraft) {
    const known = aircraftType(p.aircraft.type) ?? shapeForCategory(p.aircraft.category) ?? SOME_AIRCRAFT;
    return { kind: markerKind(known.shape), size: markerSize(known.length) };
  }
  if (p.vehicle) return { kind: p.vehicle, size: VEHICLE_SIZES[p.vehicle] };
  return null;
}
