/**
 * What the app knows about aircraft, from what their transponders send: their type (an ICAO type
 * designator, such as "B738") and their callsign ("AAL1163", whose first three letters are the
 * airline's ICAO code). Typical figures, from the makers' published specifications: a single
 * aircraft's seats depend on its airline. Shapes are for the side view in a point's summary
 * (AircraftSide.tsx) and the marker on the map (drawMap() in widgetDraw.ts).
 */

/** How the engines are placed and what they are, which decides the drawing. */
export type Engines =
  | "wing2" // two jets under the wings
  | "wing4" // four jets under the wings
  | "tail2" // two jets on the rear fuselage
  | "tail3" // three jets at the back (two on the fuselage, one in the fin)
  | "wingTail" // two under the wings and one in the fin
  | "prop2" // two propellers on the wings
  | "prop4" // four propellers on the wings
  | "nose" // one propeller at the nose
  | "rotor"; // a helicopter

export type Power = "jet" | "turboprop" | "piston" | "turboshaft";

/** A side view's proportions: the fuselage's height (m), where the wing is, the tail, the engines. */
export interface Shape {
  /** The fuselage's height, metres. */
  body: number;
  wing: "low" | "high";
  /** "t": the tailplane on top of the fin. */
  tail: "low" | "t";
  engines: Engines;
  power: Power;
  /** How far back an upper deck goes, as a share of the length: the 747's hump. */
  upper?: number;
  /** Wheels that stay down (light aircraft). */
  fixedGear?: boolean;
}

export interface AircraftType {
  maker: string;
  model: string;
  /** Overall length, metres. */
  length: number;
  /** Typical passenger seats: [fewest, most] in airlines' layouts; null for freighters and military types. */
  seats: [number, number] | null;
  /** Pilots needed. */
  pilots: number;
  /** Typical cruising speed through the air, km/h. */
  cruise: number;
  shape: Shape;
  /** How many engines, when the layout doesn't say (helicopters). */
  engineCount?: number;
}

// Shapes shared by families: fuselage heights are typical, close enough for a schematic.
const NARROW: Shape = { body: 4.1, wing: "low", tail: "low", engines: "wing2", power: "jet" };
const WIDE: Shape = { body: 5.8, wing: "low", tail: "low", engines: "wing2", power: "jet" };
const WIDE4: Shape = { ...WIDE, engines: "wing4" };
const REGIONAL: Shape = { body: 3.3, wing: "low", tail: "low", engines: "wing2", power: "jet" };
const TAILJET: Shape = { body: 2.8, wing: "low", tail: "t", engines: "tail2", power: "jet" };
const BIZJET: Shape = { body: 2.3, wing: "low", tail: "t", engines: "tail2", power: "jet" };
const BIZJET_LOW: Shape = { ...BIZJET, tail: "low" };
const TP_HIGH: Shape = { body: 2.9, wing: "high", tail: "low", engines: "prop2", power: "turboprop" };
const TP_HIGH_T: Shape = { ...TP_HIGH, tail: "t" };
const TP_LOW: Shape = { body: 1.9, wing: "low", tail: "t", engines: "prop2", power: "turboprop" };
const TP_SINGLE: Shape = { body: 1.7, wing: "low", tail: "t", engines: "nose", power: "turboprop" };
const TP_SINGLE_HIGH: Shape = { body: 1.8, wing: "high", tail: "low", engines: "nose", power: "turboprop", fixedGear: true };
const PISTON_HIGH: Shape = { body: 1.4, wing: "high", tail: "low", engines: "nose", power: "piston", fixedGear: true };
const PISTON_LOW: Shape = { body: 1.3, wing: "low", tail: "low", engines: "nose", power: "piston", fixedGear: true };
const PISTON_RETRACT: Shape = { ...PISTON_LOW, fixedGear: false };
const PISTON_TWIN: Shape = { body: 1.4, wing: "low", tail: "low", engines: "prop2", power: "piston" };
const HELI: Shape = { body: 1.8, wing: "high", tail: "low", engines: "rotor", power: "turboshaft" };
const HELI_PISTON: Shape = { ...HELI, body: 1.4, power: "piston" };

type Row = [maker: string, model: string, length: number, seats: [number, number] | null, cruise: number, shape: Shape, pilots?: number, engines?: number];

const ROWS: Record<string, Row> = {
  // Airbus
  A318: ["Airbus", "A318", 31.4, [107, 132], 830, NARROW],
  A319: ["Airbus", "A319", 33.8, [124, 156], 830, NARROW],
  A19N: ["Airbus", "A319neo", 33.8, [120, 160], 830, NARROW],
  A320: ["Airbus", "A320", 37.6, [150, 180], 830, NARROW],
  A20N: ["Airbus", "A320neo", 37.6, [150, 194], 830, NARROW],
  A321: ["Airbus", "A321", 44.5, [185, 230], 830, NARROW],
  A21N: ["Airbus", "A321neo", 44.5, [180, 244], 830, NARROW],
  BCS1: ["Airbus", "A220-100", 35.0, [100, 135], 830, { ...REGIONAL, body: 3.7 }],
  BCS3: ["Airbus", "A220-300", 38.7, [120, 160], 830, { ...REGIONAL, body: 3.7 }],
  A306: ["Airbus", "A300-600", 54.1, null, 830, { ...WIDE, body: 5.6 }],
  A310: ["Airbus", "A310", 46.7, [220, 240], 830, { ...WIDE, body: 5.6 }],
  A332: ["Airbus", "A330-200", 58.8, [247, 290], 870, { ...WIDE, body: 5.6 }],
  A333: ["Airbus", "A330-300", 63.7, [277, 300], 870, { ...WIDE, body: 5.6 }],
  A338: ["Airbus", "A330-800", 58.8, [220, 260], 870, { ...WIDE, body: 5.6 }],
  A339: ["Airbus", "A330-900", 63.7, [260, 300], 870, { ...WIDE, body: 5.6 }],
  A343: ["Airbus", "A340-300", 63.7, [250, 295], 870, { ...WIDE4, body: 5.6 }],
  A346: ["Airbus", "A340-600", 75.4, [320, 380], 870, { ...WIDE4, body: 5.6 }],
  A359: ["Airbus", "A350-900", 66.8, [300, 350], 900, { ...WIDE, body: 6.1 }],
  A35K: ["Airbus", "A350-1000", 73.8, [350, 410], 900, { ...WIDE, body: 6.1 }],
  A388: ["Airbus", "A380", 72.7, [480, 575], 900, { ...WIDE4, body: 8.4, upper: 1 }],
  A400: ["Airbus", "A400M Atlas", 45.1, null, 780, { ...TP_HIGH, body: 4.5, engines: "prop4", tail: "t" }, 2],
  // Boeing
  B712: ["Boeing", "717", 37.8, [106, 117], 810, { ...TAILJET, body: 3.6 }],
  B733: ["Boeing", "737-300", 33.4, [126, 149], 800, NARROW],
  B734: ["Boeing", "737-400", 36.4, [147, 168], 800, NARROW],
  B735: ["Boeing", "737-500", 31.0, [108, 132], 800, NARROW],
  B736: ["Boeing", "737-600", 31.2, [108, 130], 840, NARROW],
  B737: ["Boeing", "737-700", 33.6, [126, 149], 840, NARROW],
  B738: ["Boeing", "737-800", 39.5, [162, 189], 840, NARROW],
  B739: ["Boeing", "737-900", 42.1, [177, 220], 840, NARROW],
  B37M: ["Boeing", "737 MAX 7", 35.6, [138, 172], 840, NARROW],
  B38M: ["Boeing", "737 MAX 8", 39.5, [162, 210], 840, NARROW],
  B39M: ["Boeing", "737 MAX 9", 42.2, [178, 220], 840, NARROW],
  B3XM: ["Boeing", "737 MAX 10", 43.8, [188, 230], 840, NARROW],
  B752: ["Boeing", "757-200", 47.3, [200, 239], 850, NARROW],
  B753: ["Boeing", "757-300", 54.4, [243, 280], 850, NARROW],
  B762: ["Boeing", "767-200", 48.5, [181, 255], 850, { ...WIDE, body: 5.4 }],
  B763: ["Boeing", "767-300", 54.9, [218, 269], 850, { ...WIDE, body: 5.4 }],
  B764: ["Boeing", "767-400", 61.4, [245, 304], 850, { ...WIDE, body: 5.4 }],
  B744: ["Boeing", "747-400", 70.7, [416, 524], 910, { ...WIDE4, body: 6.5, upper: 0.32 }],
  B748: ["Boeing", "747-8", 76.3, [410, 467], 910, { ...WIDE4, body: 6.5, upper: 0.36 }],
  B772: ["Boeing", "777-200", 63.7, [305, 440], 900, { ...WIDE, body: 6.2 }],
  B77L: ["Boeing", "777-200LR or 777 Freighter", 63.7, null, 900, { ...WIDE, body: 6.2 }],
  B77W: ["Boeing", "777-300ER", 73.9, [350, 396], 900, { ...WIDE, body: 6.2 }],
  B778: ["Boeing", "777-8", 70.9, [384, 395], 900, { ...WIDE, body: 6.2 }],
  B779: ["Boeing", "777-9", 76.7, [426, 426], 900, { ...WIDE, body: 6.2 }],
  B788: ["Boeing", "787-8 Dreamliner", 56.7, [242, 248], 900, { ...WIDE, body: 5.9 }],
  B789: ["Boeing", "787-9 Dreamliner", 62.8, [290, 296], 900, { ...WIDE, body: 5.9 }],
  B78X: ["Boeing", "787-10 Dreamliner", 68.3, [330, 336], 900, { ...WIDE, body: 5.9 }],
  MD11: ["McDonnell Douglas", "MD-11", 61.6, null, 880, { ...WIDE, body: 6.0, engines: "wingTail" }],
  DC10: ["McDonnell Douglas", "DC-10", 55.5, null, 870, { ...WIDE, body: 6.0, engines: "wingTail" }, 3],
  MD82: ["McDonnell Douglas", "MD-82", 45.1, [155, 172], 810, { ...TAILJET, body: 3.6 }],
  MD83: ["McDonnell Douglas", "MD-83", 45.1, [155, 172], 810, { ...TAILJET, body: 3.6 }],
  MD88: ["McDonnell Douglas", "MD-88", 45.1, [155, 172], 810, { ...TAILJET, body: 3.6 }],
  // Embraer
  E135: ["Embraer", "ERJ 135", 26.3, [37, 37], 830, TAILJET],
  E145: ["Embraer", "ERJ 145", 29.9, [50, 50], 830, TAILJET],
  E170: ["Embraer", "E170", 29.9, [66, 78], 830, REGIONAL],
  E75L: ["Embraer", "E175", 31.7, [76, 88], 830, REGIONAL],
  E75S: ["Embraer", "E175", 31.7, [76, 88], 830, REGIONAL],
  E190: ["Embraer", "E190", 36.2, [96, 114], 830, REGIONAL],
  E195: ["Embraer", "E195", 38.7, [100, 124], 830, REGIONAL],
  E290: ["Embraer", "E190-E2", 36.2, [96, 114], 830, REGIONAL],
  E295: ["Embraer", "E195-E2", 41.5, [120, 146], 830, REGIONAL],
  E50P: ["Embraer", "Phenom 100", 12.8, [4, 6], 720, BIZJET_LOW, 1],
  E55P: ["Embraer", "Phenom 300", 15.9, [6, 10], 830, BIZJET, 1],
  E545: ["Embraer", "Praetor 500", 19.7, [7, 9], 860, BIZJET],
  E550: ["Embraer", "Praetor 600", 20.7, [8, 12], 860, BIZJET],
  E35L: ["Embraer", "Legacy 600", 26.3, [13, 14], 830, TAILJET],
  // Bombardier
  CRJ1: ["Bombardier", "CRJ100", 26.8, [50, 50], 810, TAILJET],
  CRJ2: ["Bombardier", "CRJ200", 26.8, [50, 50], 810, TAILJET],
  CRJ7: ["Bombardier", "CRJ700", 32.5, [66, 78], 830, TAILJET],
  CRJ9: ["Bombardier", "CRJ900", 36.2, [76, 90], 830, TAILJET],
  CRJX: ["Bombardier", "CRJ1000", 39.1, [97, 104], 830, TAILJET],
  CL30: ["Bombardier", "Challenger 300", 20.9, [8, 10], 850, BIZJET],
  CL35: ["Bombardier", "Challenger 350", 20.9, [8, 10], 850, BIZJET],
  CL60: ["Bombardier", "Challenger 600 series", 20.9, [9, 12], 850, BIZJET],
  GLEX: ["Bombardier", "Global Express", 30.3, [13, 19], 900, { ...BIZJET, body: 2.6 }],
  GL5T: ["Bombardier", "Global 5000 or 5500", 29.5, [13, 16], 900, { ...BIZJET, body: 2.6 }],
  GL7T: ["Bombardier", "Global 7500", 33.8, [14, 19], 900, { ...BIZJET, body: 2.7 }],
  LJ35: ["Learjet", "35", 14.8, [6, 8], 780, BIZJET],
  LJ45: ["Learjet", "45", 17.7, [8, 9], 800, BIZJET],
  LJ75: ["Learjet", "75", 17.7, [8, 9], 800, BIZJET],
  DH8A: ["De Havilland Canada", "Dash 8-100", 22.3, [37, 39], 500, TP_HIGH_T],
  DH8B: ["De Havilland Canada", "Dash 8-200", 22.3, [37, 39], 535, TP_HIGH_T],
  DH8C: ["De Havilland Canada", "Dash 8-300", 25.7, [50, 56], 530, TP_HIGH_T],
  DH8D: ["De Havilland Canada", "Dash 8-400", 32.8, [68, 90], 660, TP_HIGH_T],
  DHC6: ["De Havilland Canada", "Twin Otter", 15.8, [19, 19], 340, { ...TP_HIGH, body: 1.9, fixedGear: true }],
  // ATR, Saab, Dornier, Fokker
  AT43: ["ATR", "ATR 42-300", 22.7, [46, 50], 500, TP_HIGH],
  AT45: ["ATR", "ATR 42-500", 22.7, [48, 50], 550, TP_HIGH],
  AT46: ["ATR", "ATR 42-600", 22.7, [48, 50], 550, TP_HIGH],
  AT72: ["ATR", "ATR 72", 27.2, [68, 78], 510, TP_HIGH],
  AT75: ["ATR", "ATR 72-500", 27.2, [68, 78], 510, TP_HIGH],
  AT76: ["ATR", "ATR 72-600", 27.2, [68, 78], 510, TP_HIGH],
  SF34: ["Saab", "340", 19.7, [33, 36], 520, { ...TP_LOW, body: 2.3, tail: "low" }],
  SB20: ["Saab", "2000", 27.3, [50, 58], 665, { ...TP_LOW, body: 2.3, tail: "low" }],
  D228: ["Dornier", "228", 16.6, [19, 19], 410, { ...TP_HIGH, body: 1.8 }],
  D328: ["Dornier", "328", 21.3, [30, 33], 620, { ...TP_HIGH_T, body: 2.4 }],
  F100: ["Fokker", "100", 35.5, [97, 109], 840, { ...TAILJET, body: 3.3 }],
  F70: ["Fokker", "70", 30.9, [70, 80], 840, { ...TAILJET, body: 3.3 }],
  // Business jets
  GLF4: ["Gulfstream", "G-IV", 26.9, [12, 14], 850, BIZJET],
  GLF5: ["Gulfstream", "G-V or G550", 29.4, [14, 19], 900, BIZJET],
  GLF6: ["Gulfstream", "G650", 30.4, [11, 19], 900, { ...BIZJET, body: 2.5 }],
  GA5C: ["Gulfstream", "G500", 27.2, [13, 19], 900, { ...BIZJET, body: 2.5 }],
  GA6C: ["Gulfstream", "G600", 29.4, [16, 19], 900, { ...BIZJET, body: 2.5 }],
  GA7C: ["Gulfstream", "G700", 33.5, [13, 19], 900, { ...BIZJET, body: 2.5 }],
  GLF2: ["Gulfstream", "G-II", 24.4, [14, 19], 810, BIZJET],
  G280: ["Gulfstream", "G280", 20.4, [8, 10], 850, BIZJET_LOW],
  C510: ["Cessna", "Citation Mustang", 12.4, [4, 5], 630, BIZJET_LOW, 1],
  C525: ["Cessna", "Citation CJ", 13.0, [5, 6], 700, BIZJET_LOW, 1],
  C25A: ["Cessna", "Citation CJ2", 14.3, [6, 7], 740, BIZJET_LOW, 1],
  C25B: ["Cessna", "Citation CJ3", 15.6, [6, 9], 770, BIZJET_LOW, 1],
  C25C: ["Cessna", "Citation CJ4", 16.3, [7, 10], 830, BIZJET_LOW, 1],
  C560: ["Cessna", "Citation V, Ultra or Encore", 14.9, [7, 8], 790, BIZJET_LOW],
  C56X: ["Cessna", "Citation Excel or XLS", 16.0, [7, 9], 800, BIZJET],
  C68A: ["Cessna", "Citation Latitude", 19.0, [7, 9], 830, BIZJET],
  C700: ["Cessna", "Citation Longitude", 22.3, [8, 12], 880, BIZJET],
  C750: ["Cessna", "Citation X", 22.0, [8, 12], 950, BIZJET],
  F2TH: ["Dassault", "Falcon 2000", 20.2, [8, 10], 850, BIZJET_LOW],
  F900: ["Dassault", "Falcon 900", 20.2, [12, 14], 850, { ...BIZJET_LOW, engines: "tail3" }],
  FA7X: ["Dassault", "Falcon 7X", 23.4, [12, 16], 900, { ...BIZJET_LOW, engines: "tail3" }],
  FA8X: ["Dassault", "Falcon 8X", 24.5, [12, 16], 900, { ...BIZJET_LOW, engines: "tail3" }],
  BE40: ["Beechcraft", "Beechjet 400", 14.8, [7, 8], 800, BIZJET],
  H25B: ["Hawker", "800", 15.6, [8, 9], 800, BIZJET_LOW],
  PC24: ["Pilatus", "PC-24", 16.9, [6, 10], 800, BIZJET_LOW],
  HDJT: ["Honda", "HondaJet", 13.0, [4, 5], 780, { ...BIZJET, engines: "wing2" }, 1],
  // Turboprops
  B350: ["Beechcraft", "King Air 350", 14.2, [8, 11], 560, TP_LOW],
  BE20: ["Beechcraft", "King Air 200", 13.3, [7, 9], 530, TP_LOW],
  BE9L: ["Beechcraft", "King Air 90", 10.8, [5, 7], 440, { ...TP_LOW, tail: "low" }],
  BE99: ["Beechcraft", "99 Airliner", 13.6, [15, 15], 450, { ...TP_LOW, tail: "low" }],
  SW4: ["Fairchild", "Metro", 18.1, [19, 19], 500, { ...TP_LOW, tail: "low" }],
  JS41: ["BAe", "Jetstream 41", 19.3, [29, 30], 550, { ...TP_LOW, tail: "low", body: 2.1 }],
  PC12: ["Pilatus", "PC-12", 14.4, [6, 9], 520, TP_SINGLE, 1],
  TBM9: ["Daher", "TBM 900 series", 10.7, [4, 5], 610, { ...TP_SINGLE, tail: "low" }, 1],
  TBM7: ["Daher", "TBM 700", 10.7, [4, 5], 550, { ...TP_SINGLE, tail: "low" }, 1],
  P46T: ["Piper", "M500 or Meridian", 9.0, [4, 5], 480, { ...TP_SINGLE, tail: "low" }, 1],
  C208: ["Cessna", "Caravan", 11.5, [9, 13], 340, TP_SINGLE_HIGH, 1],
  C130: ["Lockheed", "C-130 Hercules", 29.8, null, 540, { ...TP_HIGH, body: 4.3, engines: "prop4" }],
  // Light aircraft
  C152: ["Cessna", "152", 7.3, [1, 1], 200, PISTON_HIGH, 1],
  C172: ["Cessna", "172 Skyhawk", 8.3, [3, 3], 230, PISTON_HIGH, 1],
  C182: ["Cessna", "182 Skylane", 8.8, [3, 3], 260, PISTON_HIGH, 1],
  C206: ["Cessna", "206 Stationair", 8.6, [5, 5], 270, PISTON_HIGH, 1],
  T206: ["Cessna", "T206 Stationair", 8.6, [5, 5], 290, PISTON_HIGH, 1],
  C210: ["Cessna", "210 Centurion", 8.6, [5, 5], 310, { ...PISTON_HIGH, fixedGear: false }, 1],
  C310: ["Cessna", "310", 9.7, [4, 5], 350, PISTON_TWIN, 1],
  C340: ["Cessna", "340", 10.5, [5, 5], 400, PISTON_TWIN, 1],
  C414: ["Cessna", "414", 11.1, [5, 7], 370, PISTON_TWIN, 1],
  P28A: ["Piper", "PA-28 Cherokee", 7.3, [3, 3], 220, PISTON_LOW, 1],
  P28R: ["Piper", "PA-28R Arrow", 7.5, [3, 3], 250, PISTON_RETRACT, 1],
  P32R: ["Piper", "PA-32R Saratoga", 8.4, [5, 6], 300, PISTON_RETRACT, 1],
  PA24: ["Piper", "PA-24 Comanche", 7.6, [3, 3], 290, PISTON_RETRACT, 1],
  PA44: ["Piper", "PA-44 Seminole", 8.4, [3, 3], 300, { ...PISTON_TWIN, tail: "t" }, 1],
  PA31: ["Piper", "PA-31 Navajo", 9.9, [6, 9], 380, PISTON_TWIN, 1],
  SR20: ["Cirrus", "SR20", 7.9, [3, 4], 280, PISTON_RETRACT, 1],
  SR22: ["Cirrus", "SR22", 7.9, [3, 4], 340, PISTON_RETRACT, 1],
  S22T: ["Cirrus", "SR22T", 7.9, [3, 4], 340, PISTON_RETRACT, 1],
  SF50: ["Cirrus", "Vision Jet", 9.4, [4, 6], 560, { ...BIZJET, body: 1.6, tail: "low" }, 1],
  DA40: ["Diamond", "DA40", 8.1, [3, 3], 260, { ...PISTON_LOW, tail: "t" }, 1],
  DA42: ["Diamond", "DA42", 8.6, [3, 3], 320, { ...PISTON_TWIN, tail: "t" }, 1],
  DA62: ["Diamond", "DA62", 9.2, [4, 6], 350, { ...PISTON_TWIN, tail: "t" }, 1],
  M20P: ["Mooney", "M20", 7.5, [3, 3], 290, PISTON_RETRACT, 1],
  BE36: ["Beechcraft", "Bonanza", 8.4, [4, 5], 320, PISTON_RETRACT, 1],
  BE58: ["Beechcraft", "Baron", 9.1, [4, 5], 370, PISTON_TWIN, 1],
  BE76: ["Beechcraft", "Duchess", 8.9, [3, 3], 300, { ...PISTON_TWIN, tail: "t" }, 1],
  // Helicopters
  AS50: ["Airbus Helicopters", "H125 (AS350)", 10.9, [5, 6], 245, HELI, 1, 1],
  AS55: ["Airbus Helicopters", "AS355 Twin Squirrel", 10.9, [5, 6], 225, HELI, 1, 2],
  EC30: ["Airbus Helicopters", "H130", 10.7, [6, 7], 240, HELI, 1, 1],
  EC35: ["Airbus Helicopters", "H135", 10.2, [6, 7], 250, HELI, 1, 2],
  EC45: ["Airbus Helicopters", "H145", 11.6, [8, 10], 245, HELI, 1, 2],
  EC55: ["Airbus Helicopters", "H155", 14.3, [12, 13], 260, HELI, 2, 2],
  EC75: ["Airbus Helicopters", "H175", 18.1, [16, 18], 280, { ...HELI, body: 2.2 }, 2, 2],
  H160: ["Airbus Helicopters", "H160", 13.7, [8, 12], 270, HELI, 1, 2],
  BK17: ["Kawasaki", "BK 117", 13.0, [7, 10], 245, HELI, 1, 2],
  A109: ["Leonardo", "AW109", 13.0, [6, 7], 285, HELI, 1, 2],
  A139: ["Leonardo", "AW139", 16.7, [12, 15], 300, { ...HELI, body: 2.2 }, 2, 2],
  A169: ["Leonardo", "AW169", 14.6, [8, 10], 270, HELI, 1, 2],
  A189: ["Leonardo", "AW189", 17.6, [16, 19], 290, { ...HELI, body: 2.2 }, 2, 2],
  S76: ["Sikorsky", "S-76", 16.0, [12, 13], 280, HELI, 2, 2],
  S92: ["Sikorsky", "S-92", 20.9, [19, 19], 280, { ...HELI, body: 2.4 }, 2, 2],
  H60: ["Sikorsky", "Black Hawk", 19.8, null, 280, { ...HELI, body: 2.2 }, 2, 2],
  B06: ["Bell", "206 JetRanger", 11.8, [4, 4], 215, HELI, 1, 1],
  B407: ["Bell", "407", 12.7, [6, 6], 245, HELI, 1, 1],
  B412: ["Bell", "412", 17.1, [13, 14], 225, HELI, 1, 2],
  B429: ["Bell", "429", 12.7, [6, 7], 270, HELI, 1, 2],
  R22: ["Robinson", "R22", 8.8, [1, 1], 175, HELI_PISTON, 1, 1],
  R44: ["Robinson", "R44", 11.7, [3, 3], 200, HELI_PISTON, 1, 1],
  R66: ["Robinson", "R66", 11.8, [4, 4], 220, HELI, 1, 1],
  // Military transports and tankers
  C17: ["Boeing", "C-17 Globemaster III", 53.0, null, 830, { ...WIDE4, body: 6.0, wing: "high", tail: "t" }, 2],
  C5M: ["Lockheed", "C-5M Super Galaxy", 75.3, null, 830, { ...WIDE4, body: 7.5, wing: "high", tail: "t" }, 2],
  K35R: ["Boeing", "KC-135 Stratotanker", 41.5, null, 850, { ...WIDE4, body: 4.0 }, 2],
  KC2: ["Kawasaki", "C-2", 43.9, null, 890, { ...WIDE, body: 5.5, wing: "high", tail: "t" }, 2],
  IL76: ["Ilyushin", "Il-76", 46.6, null, 780, { ...WIDE4, body: 4.8, wing: "high", tail: "t" }, 2],
};

const TYPES = new Map<string, AircraftType>(
  Object.entries(ROWS).map(([code, [maker, model, length, seats, cruise, shape, pilots = 2, engineCount]]) => [
    code,
    { maker, model, length, seats, cruise, shape, pilots, engineCount },
  ]),
);

/** A type designator's aircraft, if it's one the app knows. */
export const aircraftType = (code: string | null | undefined): AircraftType | null => (code ? (TYPES.get(code) ?? null) : null);

/** Every type designator the app knows, for tests. */
export const knownTypes = (): string[] => [...TYPES.keys()];

/**
 * A shape for an aircraft whose type isn't known, from its ADS-B category: A1 light, A2 small (up to
 * 34 t), A3 large, A4 a 757, A5 heavy, A7 a helicopter. Null for anything else (gliders, balloons).
 */
export function shapeForCategory(category: string | null | undefined): { shape: Shape; length: number } | null {
  switch (category) {
    case "A1":
      return { shape: PISTON_HIGH, length: 8.5 };
    case "A2":
      return { shape: BIZJET, length: 18 };
    case "A3":
      return { shape: NARROW, length: 38 };
    case "A4":
      return { shape: NARROW, length: 47 };
    case "A5":
      return { shape: WIDE, length: 64 };
    case "A7":
      return { shape: HELI, length: 12 };
    default:
      return null;
  }
}

/** An aircraft that says neither its type nor its category: drawn as a mid-sized jet. */
export const SOME_AIRCRAFT: { shape: Shape; length: number } = { shape: REGIONAL, length: 30 };

/** "2 turbofans", "1 piston engine": how many engines, and what kind. */
export function enginesLabel(type: AircraftType): string {
  const { engines, power } = type.shape;
  const count = type.engineCount ?? { wing2: 2, wing4: 4, tail2: 2, tail3: 3, wingTail: 3, prop2: 2, prop4: 4, nose: 1, rotor: 1 }[engines];
  const kind = { jet: "turbofan", turboprop: "turboprop", piston: "piston engine", turboshaft: "turboshaft" }[power];
  return `${count} ${kind}${count === 1 ? "" : "s"}`;
}

/** "162–189", or "3" for one number. */
export const seatsLabel = (seats: [number, number]): string => (seats[0] === seats[1] ? `${seats[0]}` : `${seats[0]}–${seats[1]}`);

/**
 * Who flies it: its pilots, and for airliners the cabin crew the rules require, one for every 50
 * seats (EASA and the FAA; none under 20 seats), for its typical seats; a freighter has no cabin.
 */
export function crewLabel(type: AircraftType, freighter = false): string {
  const pilots = `${type.pilots} pilot${type.pilots === 1 ? "" : "s"}`;
  if (freighter || !type.seats || type.seats[1] < 20) return pilots;
  const fewest = Math.ceil(type.seats[0] / 50);
  const most = Math.ceil(type.seats[1] / 50);
  return `${pilots}, ${fewest === most ? fewest : `${fewest}–${most}`} cabin crew`;
}

/** An airline: its name, country (ISO 3166 code), and whether it flies only freight. */
export interface Airline {
  /** Its ICAO code, the callsign's first three letters ("BAW"). */
  code: string;
  name: string;
  country: string;
  cargo: boolean;
  /**
   * Its tail's colours, for a fin drawn in them: the fin's own colour, then up to three bands
   * across it, as CSS colours. Null when not known, or when it flies in other airlines' colours.
   */
  tail: string[] | null;
  /** For a regional airline, whose flights it flies and in whose colours ("United Express"). */
  flies: string | null;
}

// By ICAO airline code, the first three letters of a flight's callsign.
const AIRLINES: Record<string, [name: string, country: string, cargo?: "cargo"]> = {
  // North America
  AAL: ["American Airlines", "US"],
  DAL: ["Delta Air Lines", "US"],
  UAL: ["United Airlines", "US"],
  SWA: ["Southwest Airlines", "US"],
  JBU: ["JetBlue", "US"],
  ASA: ["Alaska Airlines", "US"],
  HAL: ["Hawaiian Airlines", "US"],
  NKS: ["Spirit Airlines", "US"],
  FFT: ["Frontier Airlines", "US"],
  AAY: ["Allegiant Air", "US"],
  SCX: ["Sun Country Airlines", "US"],
  MXY: ["Breeze Airways", "US"],
  VXP: ["Avelo Airlines", "US"],
  RPA: ["Republic Airways", "US"],
  SKW: ["SkyWest Airlines", "US"],
  EDV: ["Endeavor Air", "US"],
  ENY: ["Envoy Air", "US"],
  PDT: ["Piedmont Airlines", "US"],
  JIA: ["PSA Airlines", "US"],
  ASH: ["Mesa Airlines", "US"],
  GJS: ["GoJet Airlines", "US"],
  QXE: ["Horizon Air", "US"],
  CPZ: ["Compass Airlines", "US"],
  JSX: ["JSX", "US"],
  EJA: ["NetJets", "US"],
  LXJ: ["Flexjet", "US"],
  FDX: ["FedEx", "US", "cargo"],
  UPS: ["UPS Airlines", "US", "cargo"],
  GTI: ["Atlas Air", "US", "cargo"],
  ABX: ["ABX Air", "US", "cargo"],
  ATN: ["Air Transport International", "US", "cargo"],
  CKS: ["Kalitta Air", "US", "cargo"],
  PAC: ["Polar Air Cargo", "US", "cargo"],
  AJT: ["Amerijet", "US", "cargo"],
  NCR: ["National Airlines", "US"],
  RCH: ["US Air Force Air Mobility Command", "US"],
  ACA: ["Air Canada", "CA"],
  JZA: ["Jazz", "CA"],
  ROU: ["Air Canada Rouge", "CA"],
  WJA: ["WestJet", "CA"],
  POE: ["Porter Airlines", "CA"],
  TSC: ["Air Transat", "CA"],
  SWG: ["Sunwing Airlines", "CA"],
  FLE: ["Flair Airlines", "CA"],
  AMX: ["Aeroméxico", "MX"],
  SLI: ["Aeroméxico Connect", "MX"],
  VOI: ["Volaris", "MX"],
  VIV: ["VivaAerobus", "MX"],
  // Central and South America, Caribbean
  CMP: ["Copa Airlines", "PA"],
  AVA: ["Avianca", "CO"],
  LAN: ["LATAM Airlines", "CL"],
  TAM: ["LATAM Airlines Brasil", "BR"],
  LPE: ["LATAM Airlines Perú", "PE"],
  ARE: ["LATAM Airlines Colombia", "CO"],
  GLO: ["Gol", "BR"],
  AZU: ["Azul", "BR"],
  ARG: ["Aerolíneas Argentinas", "AR"],
  JAT: ["JetSMART", "CL"],
  SKU: ["Sky Airline", "CL"],
  BWA: ["Caribbean Airlines", "TT"],
  // Europe
  BAW: ["British Airways", "GB"],
  VIR: ["Virgin Atlantic", "GB"],
  EZY: ["easyJet", "GB"],
  EJU: ["easyJet Europe", "AT"],
  EZS: ["easyJet Switzerland", "CH"],
  TOM: ["TUI Airways", "GB"],
  EXS: ["Jet2", "GB"],
  LOG: ["Loganair", "GB"],
  SHT: ["British Airways Shuttle", "GB"],
  CFE: ["BA CityFlyer", "GB"],
  RYR: ["Ryanair", "IE"],
  RUK: ["Ryanair UK", "GB"],
  EIN: ["Aer Lingus", "IE"],
  AFR: ["Air France", "FR"],
  HOP: ["Air France Hop", "FR"],
  TVF: ["Transavia France", "FR"],
  KLM: ["KLM", "NL"],
  KLC: ["KLM Cityhopper", "NL"],
  TRA: ["Transavia", "NL"],
  DLH: ["Lufthansa", "DE"],
  CLH: ["Lufthansa CityLine", "DE"],
  EWG: ["Eurowings", "DE"],
  CFG: ["Condor", "DE"],
  TUI: ["TUIfly", "DE"],
  BCS: ["European Air Transport (DHL)", "DE", "cargo"],
  BOX: ["AeroLogic", "DE", "cargo"],
  GEC: ["Lufthansa Cargo", "DE", "cargo"],
  DHK: ["DHL Air", "GB", "cargo"],
  CLX: ["Cargolux", "LU", "cargo"],
  SWR: ["Swiss", "CH"],
  EDW: ["Edelweiss Air", "CH"],
  AUA: ["Austrian Airlines", "AT"],
  BEL: ["Brussels Airlines", "BE"],
  SAS: ["SAS", "SE"],
  NOZ: ["Norwegian", "NO"],
  NAX: ["Norwegian", "NO"],
  FIN: ["Finnair", "FI"],
  ICE: ["Icelandair", "IS"],
  IBE: ["Iberia", "ES"],
  IBS: ["Iberia Express", "ES"],
  VLG: ["Vueling", "ES"],
  AEA: ["Air Europa", "ES"],
  ANE: ["Air Nostrum", "ES"],
  TAP: ["TAP Air Portugal", "PT"],
  ITY: ["ITA Airways", "IT"],
  WZZ: ["Wizz Air", "HU"],
  WUK: ["Wizz Air UK", "GB"],
  LOT: ["LOT Polish Airlines", "PL"],
  CSA: ["Czech Airlines", "CZ"],
  AEE: ["Aegean Airlines", "GR"],
  THY: ["Turkish Airlines", "TR"],
  PGT: ["Pegasus Airlines", "TR"],
  SXS: ["SunExpress", "TR"],
  AFL: ["Aeroflot", "RU"],
  ELY: ["El Al", "IL"],
  BTI: ["airBaltic", "LV"],
  // Middle East and Africa
  UAE: ["Emirates", "AE"],
  ETD: ["Etihad Airways", "AE"],
  FDB: ["flydubai", "AE"],
  ABY: ["Air Arabia", "AE"],
  QTR: ["Qatar Airways", "QA"],
  SVA: ["Saudia", "SA"],
  KNE: ["flynas", "SA"],
  GFA: ["Gulf Air", "BH"],
  OMA: ["Oman Air", "OM"],
  KAC: ["Kuwait Airways", "KW"],
  RJA: ["Royal Jordanian", "JO"],
  MEA: ["Middle East Airlines", "LB"],
  MSR: ["EgyptAir", "EG"],
  RAM: ["Royal Air Maroc", "MA"],
  ETH: ["Ethiopian Airlines", "ET"],
  KQA: ["Kenya Airways", "KE"],
  SAA: ["South African Airways", "ZA"],
  // Asia and the Pacific
  ANA: ["All Nippon Airways", "JP"],
  JAL: ["Japan Airlines", "JP"],
  SKY: ["Skymark Airlines", "JP"],
  APJ: ["Peach", "JP"],
  JJP: ["Jetstar Japan", "JP"],
  SFJ: ["StarFlyer", "JP"],
  ADO: ["Air Do", "JP"],
  SNJ: ["Solaseed Air", "JP"],
  JTA: ["Japan Transocean Air", "JP"],
  KAL: ["Korean Air", "KR"],
  AAR: ["Asiana Airlines", "KR"],
  JNA: ["Jin Air", "KR"],
  TWB: ["T'way Air", "KR"],
  CCA: ["Air China", "CN"],
  CES: ["China Eastern Airlines", "CN"],
  CSN: ["China Southern Airlines", "CN"],
  CHH: ["Hainan Airlines", "CN"],
  CXA: ["Xiamen Airlines", "CN"],
  CSZ: ["Shenzhen Airlines", "CN"],
  CSC: ["Sichuan Airlines", "CN"],
  CQH: ["Spring Airlines", "CN"],
  CPA: ["Cathay Pacific", "HK"],
  HKE: ["HK Express", "HK"],
  CAL: ["China Airlines", "TW"],
  EVA: ["EVA Air", "TW"],
  SJX: ["Starlux Airlines", "TW"],
  SIA: ["Singapore Airlines", "SG"],
  TGW: ["Scoot", "SG"],
  MAS: ["Malaysia Airlines", "MY"],
  AXM: ["AirAsia", "MY"],
  THA: ["Thai Airways", "TH"],
  AIQ: ["Thai AirAsia", "TH"],
  BKP: ["Bangkok Airways", "TH"],
  HVN: ["Vietnam Airlines", "VN"],
  VJC: ["VietJet Air", "VN"],
  PAL: ["Philippine Airlines", "PH"],
  CEB: ["Cebu Pacific", "PH"],
  GIA: ["Garuda Indonesia", "ID"],
  LNI: ["Lion Air", "ID"],
  AIC: ["Air India", "IN"],
  AXB: ["Air India Express", "IN"],
  IGO: ["IndiGo", "IN"],
  SEJ: ["SpiceJet", "IN"],
  AKJ: ["Akasa Air", "IN"],
  ALK: ["SriLankan Airlines", "LK"],
  PIA: ["Pakistan International Airlines", "PK"],
  QFA: ["Qantas", "AU"],
  QLK: ["QantasLink", "AU"],
  JST: ["Jetstar", "AU"],
  VOZ: ["Virgin Australia", "AU"],
  RXA: ["Rex Airlines", "AU"],
  ANZ: ["Air New Zealand", "NZ"],
  FJI: ["Fiji Airways", "FJ"],
};

// Approximate tail colours by ICAO code: the fin's colour, then the bands across it, written by
// hand from each airline's current livery. Colours, not logos: logos are their owners' trademarks.
const AA = "#1f3a60 #c8102e #ffffff";
const DELTA = "#0b2a5b #c8102e";
const UNITED = "#05164d #0a5bd6";
const ALASKA = "#01426a #64ccc9";
const AIR_CANADA = "#000000 #d22630";
const AEROMEXICO = "#0b2343 #c0c6cc";
const LATAM = "#1b0088 #e8114b";
const BA = "#ffffff #cc142b #1b2a5c";
const EASYJET = "#ff6600 #ffffff";
const RYANAIR = "#073590 #f1c933";
const AIR_FRANCE = "#ffffff #002157 #e01e2c";
const KLM_BLUE = "#00a1e4 #ffffff";
const TRANSAVIA = "#00d26a #ffffff";
const LUFTHANSA = "#05164d #ffffff";
const DHL = "#ffcc00 #d40511";
const SWISS = "#e30613 #ffffff";
const IBERIA = "#d7192d #ffc72c";
const WIZZ = "#c6007e #2a2a6d";
const JETSTAR = "#ff5a00 #ffffff";
const AIRASIA = "#ff0000 #ffffff";
const QANTAS = "#e40000 #ffffff";
const TUI_BLUE = "#70cbf4 #d40e14";
const NORWEGIAN = "#d81939 #ffffff";

const TAILS: Record<string, string> = {
  AAL: AA,
  DAL: DELTA,
  UAL: UNITED,
  SWA: "#304cb2 #e31837 #ffbf27",
  JBU: "#00205b #0057b8",
  ASA: ALASKA,
  QXE: ALASKA,
  HAL: "#413691 #d6246e",
  NKS: "#ffec00 #231f20",
  FFT: "#006747 #ffffff",
  AAY: "#00467f #f7a800",
  SCX: "#1b2a4a #f46a25",
  MXY: "#002b5c #00a3e0",
  VXP: "#3e2a72 #ffc72c",
  EDV: DELTA,
  ENY: AA,
  PDT: AA,
  JIA: AA,
  ASH: UNITED,
  GJS: UNITED,
  FDX: "#4d148c #ff6600",
  UPS: "#351c15 #ffb500",
  RCH: "#8a8f96",
  ACA: AIR_CANADA,
  JZA: AIR_CANADA,
  ROU: AIR_CANADA,
  WJA: "#00a3ad #0b2341",
  POE: "#00264d #ffffff",
  AMX: AEROMEXICO,
  SLI: AEROMEXICO,
  VOI: "#8e2a87 #ffffff",
  VIV: "#00a94f #ffffff",
  CMP: "#00205b #c9a227",
  AVA: "#e4002b #ffffff",
  LAN: LATAM,
  TAM: LATAM,
  LPE: LATAM,
  ARE: LATAM,
  GLO: "#ff7020 #ffffff",
  AZU: "#0a2a5c #00a3e0",
  JAT: "#1b1464 #e30613",
  BAW: BA,
  SHT: BA,
  CFE: BA,
  VIR: "#da291c #ffffff",
  EZY: EASYJET,
  EJU: EASYJET,
  EZS: EASYJET,
  TOM: TUI_BLUE,
  TUI: TUI_BLUE,
  EXS: "#e0001b #ffffff",
  RYR: RYANAIR,
  RUK: RYANAIR,
  EIN: "#00575c #78be20",
  AFR: AIR_FRANCE,
  HOP: AIR_FRANCE,
  TVF: TRANSAVIA,
  TRA: TRANSAVIA,
  KLM: KLM_BLUE,
  KLC: KLM_BLUE,
  DLH: LUFTHANSA,
  CLH: LUFTHANSA,
  GEC: LUFTHANSA,
  BCS: DHL,
  BOX: DHL,
  DHK: DHL,
  SWR: SWISS,
  EDW: SWISS,
  AUA: "#e30613 #ffffff #e30613",
  SAS: "#00008b #ffffff",
  NOZ: NORWEGIAN,
  NAX: NORWEGIAN,
  FIN: "#ffffff #0b1560",
  ICE: "#002e6d #ffbf00",
  IBE: IBERIA,
  IBS: IBERIA,
  ANE: IBERIA,
  VLG: "#ffcc00 #5b5b5b",
  TAP: "#007b3e #e2001a",
  WZZ: WIZZ,
  WUK: WIZZ,
  LOT: "#11397e #ffffff",
  AEE: "#002c5b #62b5e5",
  THY: "#c70a0c #ffffff",
  AFL: "#ffffff #0039a6 #d52b1e",
  BTI: "#c3d600 #ffffff",
  UAE: "#ffffff #d71921 #00732f #000000",
  FDB: "#1a2a5b #f26522",
  ABY: "#e31b23 #ffffff",
  QTR: "#5c0632 #ffffff",
  OMA: "#00797a #c6a15b",
  RJA: "#1a1a1a #c8a24a",
  MSR: "#002f6c #c9a227",
  RAM: "#c1272d #006233",
  ETH: "#078930 #fcdd09 #da121a",
  SAA: "#002395 #de3831 #007a4d #ffb612",
  ANA: "#13448f #00a3d9",
  JAL: "#ffffff #cc0000",
  APJ: "#e4007f #ffffff",
  JJP: JETSTAR,
  JST: JETSTAR,
  SFJ: "#000000 #ffffff",
  KAL: "#ffffff #00256c #c60c30",
  TWB: "#d0021b #ffffff",
  CCA: "#ffffff #c8102e",
  CES: "#ffffff #c8102e #1a3c7a",
  CSN: "#0067b1 #e60012",
  CHH: "#c8102e #f0b323",
  CPA: "#006564 #ffffff",
  CAL: "#ffffff #e4007f",
  EVA: "#006747 #f7a600",
  SIA: "#00266b #f2a900",
  TGW: "#ffd200 #000000",
  MAS: "#ffffff #cc0000 #003399",
  AXM: AIRASIA,
  AIQ: AIRASIA,
  THA: "#5c2d91 #e4007f #f0b323",
  VJC: "#ed1c24 #ffd400",
  PAL: "#ffffff #0038a8 #ce1126 #fcd116",
  LNI: "#ffffff #e30613",
  SEJ: "#e31837 #ffd200",
  AKJ: "#ff6d38 #ffffff",
  QFA: QANTAS,
  QLK: QANTAS,
  ANZ: "#000000 #ffffff",
};

/** Regional airlines that fly other airlines' flights, in their colours. */
const FLIES_AS: Record<string, string> = {
  RPA: "American Eagle, Delta Connection and United Express",
  SKW: "United Express, Delta Connection, American Eagle and Alaska",
  EDV: "Delta Connection",
  ENY: "American Eagle",
  PDT: "American Eagle",
  JIA: "American Eagle",
  ASH: "United Express",
  GJS: "United Express",
  QXE: "Alaska Airlines",
  JZA: "Air Canada Express",
  SLI: "Aeroméxico Connect",
  CFE: "British Airways",
  SHT: "British Airways",
  KLC: "KLM",
  CLH: "Lufthansa",
  ANE: "Iberia Regional",
  HOP: "Air France",
  QLK: "Qantas",
  BOX: "DHL",
  BCS: "DHL",
  DHK: "DHL",
};

/** Every airline code with tail colours, for tests. */
export const airlinesWithTails = (): string[] => Object.keys(TAILS);

/**
 * The airline flying a callsign, from its first three letters when a flight number follows
 * ("AAL1163", "BAW12K"). Null for callsigns that are registrations ("N700LE") or unknown codes.
 */
export function airlineFor(callsign: string | null | undefined): Airline | null {
  const code = callsign ? /^([A-Z]{3})\d/.exec(callsign)?.[1] : undefined;
  const row = code ? AIRLINES[code] : undefined;
  if (!code || !row) return null;
  return { code, name: row[0], country: row[1], cargo: row[2] === "cargo", tail: TAILS[code]?.split(" ") ?? null, flies: FLIES_AS[code] ?? null };
}

/**
 * Whom a regional airline flies for, by the main airlines' names, for a phone: "American Eagle,
 * Delta Connection and United Express" is "American, Delta, United".
 */
export function flyingFor(flies: string): string {
  return flies
    .split(/, | and /)
    .map((brand) => brand.replace(/ (Eagle|Connection|Express|Connect|Regional)$/, ""))
    .join(", ");
}
