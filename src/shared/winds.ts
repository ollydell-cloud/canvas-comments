// Winds aloft for an aircraft feed's 3D view: a grid of points over the scene, with each point's wind
// at a few flight levels, from Open-Meteo's forecast models (src/server/winds.ts) or made up for the
// simulated aircraft (simulatedWinds()). Shared by the server, which builds the grid, and the client,
// which draws it (flightScene.ts). See DECISIONS.md, 113.

/** A pressure level the winds are given at, the flight level it stands for, and its height in the standard atmosphere, metres. */
export interface WindLevel {
  hPa: number;
  flightLevel: number;
  altitudeM: number;
}

/**
 * The levels asked for: from where aircraft climb through to where airliners cruise. Five levels of
 * speed and direction are ten variables, the most Open-Meteo counts as one call per point.
 */
export const WIND_LEVELS: readonly WindLevel[] = [
  { hPa: 700, flightLevel: 100, altitudeM: 3_012 },
  { hPa: 500, flightLevel: 180, altitudeM: 5_574 },
  { hPa: 300, flightLevel: 300, altitudeM: 9_164 },
  { hPa: 250, flightLevel: 340, altitudeM: 10_363 },
  { hPa: 200, flightLevel: 390, altitudeM: 11_784 },
];

/** The level shown first: where most airliners cruise. */
export const DEFAULT_WIND_LEVEL = 250;

/** Points along each side of the grid: 49 in all, one Open-Meteo call each. */
export const WIND_GRID_SIDE = 7;
/** How far the grid reaches from the scene's centre each way, km: at least, and at most. */
export const WIND_REACH_MIN_KM = 50;
export const WIND_REACH_MAX_KM = 2_500;
/** How far beyond the scene's radius the grid reaches, so the slab covers the circle's corners. */
export const WIND_REACH_SHARE = 1.25;

/** The grid's reach for a scene of `radiusKm`, rounded up to 10 km so nearby scenes share one. */
export const windReachKm = (radiusKm: number): number =>
  Math.min(WIND_REACH_MAX_KM, Math.max(WIND_REACH_MIN_KM, Math.ceil((radiusKm * WIND_REACH_SHARE) / 10) * 10));

const KM_PER_DEGREE = 111.2;

/** The grid's edges, degrees: `reachKm` each way from the centre. North kept below 85°. */
export interface WindBounds {
  north: number;
  south: number;
  west: number;
  east: number;
}

export function windBounds(lat: number, lon: number, reachKm: number): WindBounds {
  const dLat = reachKm / KM_PER_DEGREE;
  const dLon = reachKm / (KM_PER_DEGREE * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  return { north: Math.min(85, lat + dLat), south: Math.max(-85, lat - dLat), west: lon - dLon, east: lon + dLon };
}

/** The grid's points, row by row from the north-west corner, `side` along each side. Longitudes may run past ±180. */
export function windGridPoints(bounds: WindBounds, side = WIND_GRID_SIDE): { lat: number; lon: number }[] {
  const points: { lat: number; lon: number }[] = [];
  for (let row = 0; row < side; row++) {
    const lat = bounds.north - ((bounds.north - bounds.south) * row) / (side - 1);
    for (let col = 0; col < side; col++) points.push({ lat, lon: bounds.west + ((bounds.east - bounds.west) * col) / (side - 1) });
  }
  return points;
}

/** One level's wind at each point, in the grid's order: speed, km/h, and the direction it blows from, degrees. */
export interface WindLevelData {
  hPa: number;
  speed: number[];
  direction: number[];
}

/** The winds over a scene: GET /api/winds. */
export interface WindGrid extends WindBounds {
  side: number;
  /** The model hour the winds are for, UTC (ISO). */
  time: string;
  levels: WindLevelData[];
  /** Made up, for the simulated aircraft: no network. */
  simulated?: boolean;
}

/** A wind as the way it blows: km/h towards the east and towards the north. "From 270°" (a westerly) blows east. */
export function windVector(speed: number, fromDegrees: number): { east: number; north: number } {
  const a = (fromDegrees * Math.PI) / 180;
  return { east: -speed * Math.sin(a), north: -speed * Math.cos(a) };
}

/**
 * The wind at `p`, between the grid's points (bilinear, on its east and north parts, so a wind
 * turning between two points doesn't average to calm), or null outside the grid.
 */
export function sampleWind(grid: WindGrid, level: WindLevelData, p: { lat: number; lon: number }): { east: number; north: number } | null {
  const fx = ((p.lon - grid.west) / (grid.east - grid.west)) * (grid.side - 1);
  const fy = ((grid.north - p.lat) / (grid.north - grid.south)) * (grid.side - 1);
  if (!(fx >= 0 && fy >= 0 && fx <= grid.side - 1 && fy <= grid.side - 1)) return null;
  const x0 = Math.min(grid.side - 2, Math.floor(fx));
  const y0 = Math.min(grid.side - 2, Math.floor(fy));
  const tx = fx - x0;
  const ty = fy - y0;
  let east = 0;
  let north = 0;
  for (const [dx, dy, w] of [
    [0, 0, (1 - tx) * (1 - ty)],
    [1, 0, tx * (1 - ty)],
    [0, 1, (1 - tx) * ty],
    [1, 1, tx * ty],
  ] as const) {
    const i = (y0 + dy) * grid.side + x0 + dx;
    const v = windVector(level.speed[i] ?? 0, level.direction[i] ?? 0);
    east += v.east * w;
    north += v.north * w;
  }
  return { east, north };
}

/**
 * Made-up winds for the simulated aircraft, the same every time for the same place: a westerly that
 * strengthens with height, and a jet stream meandering across the grid at about 50° N, up to 230 km/h
 * at FL340. Enough to show the layer's colours, from calm to fast, without the network.
 */
export function simulatedWinds(lat: number, lon: number, reachKm: number, time: string, side = WIND_GRID_SIDE): WindGrid {
  const bounds = windBounds(lat, lon, reachKm);
  const points = windGridPoints(bounds, side);
  const levels = WIND_LEVELS.map(({ hPa, flightLevel }) => {
    // Stronger with height, to the jet's core at FL340, a little weaker above it.
    const strength = flightLevel <= 340 ? flightLevel / 340 : 1 - (flightLevel - 340) / 400;
    const speed: number[] = [];
    const direction: number[] = [];
    for (const p of points) {
      const core = 50 + 3 * Math.sin((p.lon * Math.PI) / 9);
      const jet = Math.exp(-(((p.lat - core) / 3.5) ** 2));
      speed.push(Math.round((25 + 205 * jet) * strength * 10) / 10);
      // West-south-west where the core bends north, west-north-west where it bends south.
      direction.push(Math.round(270 - 25 * Math.cos((p.lon * Math.PI) / 9)));
    }
    return { hPa, speed, direction };
  });
  return { ...bounds, side, time, levels, simulated: true };
}
