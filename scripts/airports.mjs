// Writes src/shared/airports.ts: the airports an aircraft widget can be centred on.
//
// Usage: npm run airports. Reads OurAirports' public-domain airports.csv (https://ourairports.com/data/)
// from GitHub, keeps the airports in CODES below, and writes their names, cities, countries and
// positions. To offer another airport, add its IATA code to CODES (and a city name to CITIES if
// OurAirports' municipality isn't the city people know it by), then run this again.
import { writeFileSync } from "node:fs";

const SOURCE = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv";
const OUT = new URL("../src/shared/airports.ts", import.meta.url);

/** The busiest airports, by region, so every part of the world has a few. */
const CODES = [
  // North America
  "ATL",
  "DFW",
  "DEN",
  "ORD",
  "LAX",
  "JFK",
  "EWR",
  "LGA",
  "LAS",
  "MCO",
  "MIA",
  "FLL",
  "CLT",
  "SEA",
  "PHX",
  "SFO",
  "IAH",
  "BOS",
  "MSP",
  "DTW",
  "PHL",
  "SLC",
  "BWI",
  "DCA",
  "IAD",
  "SAN",
  "TPA",
  "AUS",
  "BNA",
  "HNL",
  "ANC",
  "YYZ",
  "YVR",
  "YUL",
  "YYC",
  "MEX",
  "CUN",
  "GDL",
  // Central and South America, the Caribbean
  "PTY",
  "BOG",
  "LIM",
  "SCL",
  "EZE",
  "GRU",
  "GIG",
  "SJU",
  // Europe
  "LHR",
  "LGW",
  "STN",
  "MAN",
  "EDI",
  "DUB",
  "CDG",
  "ORY",
  "NCE",
  "AMS",
  "BRU",
  "FRA",
  "MUC",
  "BER",
  "DUS",
  "HAM",
  "ZRH",
  "GVA",
  "VIE",
  "CPH",
  "ARN",
  "OSL",
  "HEL",
  "KEF",
  "MAD",
  "BCN",
  "PMI",
  "LIS",
  "FCO",
  "MXP",
  "ATH",
  "IST",
  "SAW",
  "WAW",
  "PRG",
  "BUD",
  "SVO",
  // Middle East and Africa
  "DXB",
  "AUH",
  "DOH",
  "RUH",
  "JED",
  "TLV",
  "CAI",
  "ADD",
  "NBO",
  "LOS",
  "JNB",
  "CPT",
  "CMN",
  // Asia
  "DEL",
  "BOM",
  "BLR",
  "HYD",
  "MAA",
  "CMB",
  "BKK",
  "DMK",
  "SIN",
  "KUL",
  "CGK",
  "DPS",
  "MNL",
  "SGN",
  "HAN",
  "HKG",
  "TPE",
  "PEK",
  "PKX",
  "PVG",
  "SHA",
  "CAN",
  "SZX",
  "CTU",
  "ICN",
  "HND",
  "NRT",
  "KIX",
  // Oceania
  "SYD",
  "MEL",
  "BNE",
  "PER",
  "AKL",
];

/** The city people know an airport by, where OurAirports' municipality is a suburb or a town nearby. */
const CITIES = {
  EWR: "New York",
  LGA: "New York",
  FLL: "Fort Lauderdale",
  IAD: "Washington",
  DCA: "Washington",
  BWI: "Baltimore",
  LGW: "London",
  STN: "London",
  ORY: "Paris",
  CDG: "Paris",
  AMS: "Amsterdam",
  ARN: "Stockholm",
  OSL: "Oslo",
  KEF: "Reykjavík",
  MXP: "Milan",
  FCO: "Rome",
  SAW: "Istanbul",
  IST: "Istanbul",
  SVO: "Moscow",
  DMK: "Bangkok",
  BKK: "Bangkok",
  CGK: "Jakarta",
  DPS: "Bali",
  PKX: "Beijing",
  PEK: "Beijing",
  PVG: "Shanghai",
  SHA: "Shanghai",
  NRT: "Tokyo",
  HND: "Tokyo",
  KIX: "Osaka",
  GRU: "São Paulo",
  GIG: "Rio de Janeiro",
  EZE: "Buenos Aires",
  SJU: "San Juan",
  CMB: "Colombo",
  ICN: "Seoul",
  MAN: "Manchester",
  DUS: "Düsseldorf",
  MUC: "Munich",
  ZRH: "Zurich",
  GVA: "Geneva",
  CPH: "Copenhagen",
  LIS: "Lisbon",
  PMI: "Palma de Mallorca",
  NCE: "Nice",
  JNB: "Johannesburg",
  CPT: "Cape Town",
  CMN: "Casablanca",
  TLV: "Tel Aviv",
  MCO: "Orlando",
  YYZ: "Toronto",
  YUL: "Montreal",
  YVR: "Vancouver",
  SYD: "Sydney",
  HAN: "Hanoi",
  SGN: "Ho Chi Minh City",
  DEL: "Delhi",
  BOM: "Mumbai",
  BLR: "Bengaluru",
  MAA: "Chennai",
  HYD: "Hyderabad",
  KUL: "Kuala Lumpur",
  TPE: "Taipei",
  CAN: "Guangzhou",
  CTU: "Chengdu",
  ATH: "Athens",
  BRU: "Brussels",
  PTY: "Panama City",
  EDI: "Edinburgh",
  HNL: "Honolulu",
  FRA: "Frankfurt",
  BOG: "Bogotá",
};

/** One CSV line into fields: quoted fields may hold commas and doubled quotes. */
function fields(line) {
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = "";
      i++;
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          value += '"';
          i += 2;
        } else if (line[i] === '"') break;
        else value += line[i++];
      }
      out.push(value);
      i += 2; // the closing quote and the comma
    } else {
      const end = line.indexOf(",", i);
      out.push(line.slice(i, end === -1 ? line.length : end));
      i = end === -1 ? line.length + 1 : end + 1;
    }
  }
  return out;
}

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`OurAirports: HTTP ${response.status}`);
const [header, ...lines] = (await response.text()).split("\n").filter(Boolean);
const names = fields(header);
const col = (name) => names.indexOf(name);
const byCode = new Map();
for (const line of lines) {
  const f = fields(line);
  const code = f[col("iata_code")];
  if (!CODES.includes(code)) continue;
  // Some codes are also on a closed or tiny field: keep the large airport.
  const rank = { large_airport: 0, medium_airport: 1 }[f[col("type")]] ?? 2;
  if (byCode.has(code) && byCode.get(code).rank <= rank) continue;
  byCode.set(code, {
    rank,
    code,
    // "London Heathrow Airport" → "London Heathrow"; keep the rest as written.
    name: f[col("name")].replace(/ (International )?Airport$/, "").trim(),
    city: CITIES[code] ?? f[col("municipality")].replace(/\s*\(.*\)\s*$/, "").trim(),
    country: f[col("iso_country")],
    lat: Math.round(Number(f[col("latitude_deg")]) * 1e4) / 1e4,
    lon: Math.round(Number(f[col("longitude_deg")]) * 1e4) / 1e4,
  });
}
const missing = CODES.filter((c) => !byCode.has(c));
if (missing.length) throw new Error(`Not in OurAirports: ${missing.join(", ")}`);
const airports = [...byCode.values()].sort((a, b) => a.city.localeCompare(b.city) || a.code.localeCompare(b.code));
for (const a of airports) if (!a.city || !Number.isFinite(a.lat) || !Number.isFinite(a.lon)) throw new Error(`Incomplete: ${a.code}`);

const rows = airports.map(({ code, name, city, country, lat, lon }) => `  ${JSON.stringify({ code, name, city, country, lat, lon })},`);
writeFileSync(
  OUT,
  `// Written by scripts/airports.mjs (npm run airports) from OurAirports (https://ourairports.com/data/, public domain). Don't edit by hand.

/** An airport an aircraft widget can be centred on: its IATA code, name, city, country (ISO 3166 code) and position. */
export interface Airport {
  code: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
}

/** Busy airports around the world, by city. */
export const AIRPORTS: readonly Airport[] = [
${rows.join("\n")}
];
`,
);
console.log(`Wrote ${airports.length} airports to src/shared/airports.ts`);
