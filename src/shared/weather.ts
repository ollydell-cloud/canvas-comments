// Weather for an aircraft feed's map and 3D view: a grid of points over its area, each with named
// values from Open-Meteo's forecast models (src/server/weather.ts), or made up for the simulated
// aircraft (simulatedWeather()). Shared by the server, which builds the grid, and the client, which
// draws it (weatherLayer.ts). See DECISIONS.md, 113 and 114.

/** A pressure level, the flight level it stands for, and its height in the standard atmosphere, metres. */
export interface WeatherLevel {
  hPa: number;
  flightLevel: number;
  altitudeM: number;
}

/** The levels winds and temperatures are given at: from where aircraft climb through to where airliners cruise. */
export const WEATHER_LEVELS: readonly WeatherLevel[] = [
  { hPa: 700, flightLevel: 100, altitudeM: 3_012 },
  { hPa: 500, flightLevel: 180, altitudeM: 5_574 },
  { hPa: 300, flightLevel: 300, altitudeM: 9_164 },
  { hPa: 250, flightLevel: 340, altitudeM: 10_363 },
  { hPa: 200, flightLevel: 390, altitudeM: 11_784 },
];

/** The level shown first: where most airliners cruise. */
export const DEFAULT_LEVEL = 250;

export const levelOf = (hPa: number): WeatherLevel | undefined => WEATHER_LEVELS.find((l) => l.hPa === hPa);

/**
 * What's fetched together, each only while a layer needs it: winds (speed and direction at every
 * level, ten variables, the most Open-Meteo counts as one call a point), the air's temperature and
 * cloud cover at every level (ten too), and the surface's precipitation and pressure. Each is one
 * request for the grid.
 */
export type WeatherSet = "winds" | "air" | "surface";
export const WEATHER_SETS: readonly WeatherSet[] = ["winds", "air", "surface"];

/** Each set's variables, by Open-Meteo's names, which are also the grid's field names. */
export const SET_VARIABLES: Record<WeatherSet, readonly string[]> = {
  winds: WEATHER_LEVELS.flatMap(({ hPa }) => [`wind_speed_${hPa}hPa`, `wind_direction_${hPa}hPa`]),
  air: WEATHER_LEVELS.flatMap(({ hPa }) => [`temperature_${hPa}hPa`, `cloud_cover_${hPa}hPa`]),
  surface: ["precipitation", "pressure_msl"],
};

export const windSpeedField = (hPa: number) => `wind_speed_${hPa}hPa`;
export const windDirectionField = (hPa: number) => `wind_direction_${hPa}hPa`;
export const temperatureField = (hPa: number) => `temperature_${hPa}hPa`;
/** The share of the sky covered by cloud at a level, %. */
export const cloudField = (hPa: number) => `cloud_cover_${hPa}hPa`;
/** The precipitation over the hour before, mm (so mm/h), and the pressure reduced to sea level, hPa. */
export const PRECIPITATION_FIELD = "precipitation";
export const PRESSURE_FIELD = "pressure_msl";

/** Points along each side of the grid: 49 in all, one Open-Meteo call each. */
export const GRID_SIDE = 7;
/** How far the grid reaches from the area's centre each way, km: at least, and at most. */
export const REACH_MIN_KM = 50;
export const REACH_MAX_KM = 2_500;
/** How far beyond the area's radius the grid reaches, so the layer covers its edge. */
const REACH_SHARE = 1.25;

/** The grid's reach for an area of `radiusKm`, rounded up to 10 km so nearby areas share one. */
export const reachKm = (radiusKm: number): number => Math.min(REACH_MAX_KM, Math.max(REACH_MIN_KM, Math.ceil((radiusKm * REACH_SHARE) / 10) * 10));

const KM_PER_DEGREE = 111.2;

/** The grid's edges, degrees: `reachKm` each way from the centre. North kept below 85°. */
export interface GridBounds {
  north: number;
  south: number;
  west: number;
  east: number;
}

export function gridBounds(lat: number, lon: number, reach: number): GridBounds {
  const dLat = reach / KM_PER_DEGREE;
  const dLon = reach / (KM_PER_DEGREE * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  return { north: Math.min(85, lat + dLat), south: Math.max(-85, lat - dLat), west: lon - dLon, east: lon + dLon };
}

/** The grid's points, row by row from the north-west corner, `side` along each side. Longitudes may run past ±180. */
export function gridPoints(bounds: GridBounds, side = GRID_SIDE): { lat: number; lon: number }[] {
  const points: { lat: number; lon: number }[] = [];
  for (let row = 0; row < side; row++) {
    const lat = bounds.north - ((bounds.north - bounds.south) * row) / (side - 1);
    for (let col = 0; col < side; col++) points.push({ lat, lon: bounds.west + ((bounds.east - bounds.west) * col) / (side - 1) });
  }
  return points;
}

/** One set's values over an area: GET /api/weather. Each field has a value a point, in gridPoints()'s order. */
export interface WeatherGrid extends GridBounds {
  set: WeatherSet;
  side: number;
  /** The model hour the values are for, UTC (ISO). */
  time: string;
  fields: Record<string, number[]>;
  /** Made up, for the simulated aircraft: no network. */
  simulated?: boolean;
}

/** A wind as the way it blows: km/h towards the east and towards the north. "From 270°" (a westerly) blows east. */
export function windVector(speed: number, fromDegrees: number): { east: number; north: number } {
  const a = (fromDegrees * Math.PI) / 180;
  return { east: -speed * Math.sin(a), north: -speed * Math.cos(a) };
}

/** Where `p` falls among the grid's points: its cell's corner and how far across it, or null outside the grid. */
function cellOf(grid: WeatherGrid, p: { lat: number; lon: number }) {
  const fx = ((p.lon - grid.west) / (grid.east - grid.west)) * (grid.side - 1);
  const fy = ((grid.north - p.lat) / (grid.north - grid.south)) * (grid.side - 1);
  if (!(fx >= 0 && fy >= 0 && fx <= grid.side - 1 && fy <= grid.side - 1)) return null;
  const x0 = Math.min(grid.side - 2, Math.floor(fx));
  const y0 = Math.min(grid.side - 2, Math.floor(fy));
  const tx = fx - x0;
  const ty = fy - y0;
  const i = y0 * grid.side + x0;
  return [
    [i, (1 - tx) * (1 - ty)],
    [i + 1, tx * (1 - ty)],
    [i + grid.side, (1 - tx) * ty],
    [i + grid.side + 1, tx * ty],
  ] as const;
}

/** A field's value at `p`, between the grid's points (bilinear), or null outside the grid or without the field. */
export function sampleField(grid: WeatherGrid, field: string, p: { lat: number; lon: number }): number | null {
  const values = grid.fields[field];
  const cell = values && cellOf(grid, p);
  if (!cell) return null;
  let v = 0;
  for (const [i, w] of cell) v += (values[i] ?? 0) * w;
  return v;
}

/**
 * The wind at `p` at a level, between the grid's points (bilinear, on its east and north parts, so a
 * wind turning between two points doesn't average to calm), or null outside the grid.
 */
export function sampleWind(grid: WeatherGrid, hPa: number, p: { lat: number; lon: number }): { east: number; north: number } | null {
  const speed = grid.fields[windSpeedField(hPa)];
  const direction = grid.fields[windDirectionField(hPa)];
  const cell = speed && direction && cellOf(grid, p);
  if (!cell) return null;
  let east = 0;
  let north = 0;
  for (const [i, w] of cell) {
    const v = windVector(speed[i] ?? 0, direction[i] ?? 0);
    east += v.east * w;
    north += v.north * w;
  }
  return { east, north };
}

/**
 * The wind at `p` at any height, `altitudeM`: between the two levels round it (linear, on its east and
 * north parts, so it turns with height rather than dropping), and beyond the lowest and highest level,
 * that level's. Null outside the grid.
 */
export function sampleWindAt(grid: WeatherGrid, altitudeM: number, p: { lat: number; lon: number }): { east: number; north: number } | null {
  const above = WEATHER_LEVELS.findIndex((l) => l.altitudeM >= altitudeM);
  if (above <= 0) return sampleWind(grid, WEATHER_LEVELS.at(above)!.hPa, p);
  const [low, high] = [WEATHER_LEVELS[above - 1]!, WEATHER_LEVELS[above]!];
  const a = sampleWind(grid, low.hPa, p);
  const b = sampleWind(grid, high.hPa, p);
  if (!a || !b) return null;
  const t = (altitudeM - low.altitudeM) / (high.altitudeM - low.altitudeM);
  return { east: a.east + (b.east - a.east) * t, north: a.north + (b.north - a.north) * t };
}

/**
 * The vertical wind shear at `p` at a level, in knots per 1,000 ft: how much the wind (speed and
 * direction) changes to the level above or below, whichever is more. Strong shear is what makes most
 * clear-air turbulence, so it stands in for it. Null outside the grid or at a level it doesn't have.
 */
export function windShear(grid: WeatherGrid, hPa: number, p: { lat: number; lon: number }): number | null {
  const i = WEATHER_LEVELS.findIndex((l) => l.hPa === hPa);
  const here = i >= 0 ? sampleWind(grid, hPa, p) : null;
  if (!here) return null;
  let most = 0;
  for (const other of [WEATHER_LEVELS[i - 1], WEATHER_LEVELS[i + 1]]) {
    const wind = other && sampleWind(grid, other.hPa, p);
    if (!wind) continue;
    const knots = Math.hypot(wind.east - here.east, wind.north - here.north) / KMH_PER_KNOT;
    const thousandsOfFeet = Math.abs(other.altitudeM - WEATHER_LEVELS[i]!.altitudeM) / FEET_IN_METRES / 1000;
    most = Math.max(most, knots / thousandsOfFeet);
  }
  return most;
}

const KMH_PER_KNOT = 1.852;
const FEET_IN_METRES = 0.3048;

/** The standard atmosphere's temperature at a height, °C: 15 at sea level, 6.5 less a kilometre, −56.5 above 11 km. */
export const standardTemperature = (altitudeM: number): number => Math.max(-56.5, 15 - 6.5 * (altitudeM / 1000));

const round = (v: number, step = 0.1) => Math.round(v / step) * step;

/**
 * Made-up weather for the simulated aircraft, the same every time for the same place, enough to show
 * each layer from one end of its colours to the other without the network: a westerly strengthening
 * with height, with a jet stream meandering at about 50° N; warmer air south of the jet and colder
 * north of it; cloud thick round the low and its front lower down, and thin cirrus along the jet at cruise; a deep
 * low west of Scotland and a high off Portugal; and rain along a front near the low, over Ireland and
 * Scotland.
 */
export function simulatedWeather(set: WeatherSet, lat: number, lon: number, reach: number, time: string, side = GRID_SIDE): WeatherGrid {
  const bounds = gridBounds(lat, lon, reach);
  const points = gridPoints(bounds, side);
  const fields: Record<string, number[]> = {};
  const jetCore = (p: { lon: number }) => 50 + 3 * Math.sin((p.lon * Math.PI) / 9);
  if (set === "winds")
    for (const { hPa, flightLevel } of WEATHER_LEVELS) {
      // Stronger with height, to the jet's core at FL340, a little weaker above it, and much weaker
      // just above the core (the tropopause), so a band along the core, a few grid points wide, has the
      // shear of light turbulence, moderate at the core.
      const strength = flightLevel <= 340 ? flightLevel / 340 : 1 - (flightLevel - 340) / 400;
      const aboveCore = flightLevel > 340 ? 65 : 0;
      fields[windSpeedField(hPa)] = points.map((p) => {
        const off = p.lat - jetCore(p);
        return round((25 + 205 * Math.exp(-((off / 3.5) ** 2))) * strength - aboveCore * Math.exp(-((off / 3.5) ** 2)));
      });
      // West-south-west where the core bends north, west-north-west where it bends south.
      fields[windDirectionField(hPa)] = points.map((p) => Math.round(270 - 25 * Math.cos((p.lon * Math.PI) / 9)));
    }
  if (set === "air") {
    const low = { lat: 59, lon: -12 };
    for (const { hPa, altitudeM, flightLevel } of WEATHER_LEVELS) {
      // Up to 9 °C warmer than usual south of the jet, as much colder north of it.
      fields[temperatureField(hPa)] = points.map((p) =>
        round(standardTemperature(altitudeM) + 9 * Math.tanh((jetCore(p) - p.lat) / 4) + 2 * Math.sin(p.lon / 7)),
      );
      // Low and middle cloud round the low and along its front, across Britain to the North Sea, thinning
      // with height; cirrus along the jet's north side at cruise.
      const lowCloud = Math.max(0, 1 - (flightLevel - 100) / 250);
      const cirrus = flightLevel >= 300 ? 1 : 0;
      fields[cloudField(hPa)] = points.map((p) => {
        const nearLow = Math.exp(-(((p.lat - low.lat) / 6) ** 2 + ((p.lon - low.lon) / 14) ** 2));
        const front = Math.exp(-(((p.lat - (57 - 0.45 * (p.lon + 12))) / 1.8) ** 2) - ((p.lon - 2) / 14) ** 2);
        const alongJet = Math.exp(-(((p.lat - jetCore(p) - 2) / 2) ** 2));
        return Math.round(Math.min(100, 100 * Math.max(nearLow, front) * lowCloud + 85 * alongJet * cirrus));
      });
    }
  }
  if (set === "surface") {
    const km = (p: { lat: number; lon: number }, c: { lat: number; lon: number }) =>
      Math.hypot((p.lon - c.lon) * KM_PER_DEGREE * Math.cos((((p.lat + c.lat) / 2) * Math.PI) / 180), (p.lat - c.lat) * KM_PER_DEGREE);
    const low = { lat: 59, lon: -12 };
    const high = { lat: 41, lon: -14 };
    fields[PRESSURE_FIELD] = points.map((p) => round(1013 - 32 * Math.exp(-((km(p, low) / 900) ** 2)) + 20 * Math.exp(-((km(p, high) / 1300) ** 2)), 0.1));
    fields[PRECIPITATION_FIELD] = points.map((p) => {
      // The front: a line from the low south-east across Britain to the North Sea, heaviest near the low.
      const front = 57 - 0.45 * (p.lon + 12);
      const rain = 7 * Math.exp(-(((p.lat - front) / 1.1) ** 2)) * Math.exp(-((km(p, low) / 900) ** 2));
      return rain < 0.1 ? 0 : round(rain);
    });
  }
  return { ...bounds, set, side, time, fields, simulated: true };
}
