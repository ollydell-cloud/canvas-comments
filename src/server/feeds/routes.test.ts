import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RouteBook, STANDING_DATA, parseCsv, splitCallsign } from "./routes.js";

const FILES: Record<string, string> = {
  "airlines/schema-01/airlines.csv": [
    "﻿Code,Name,ICAO,IATA,PositioningFlightPattern,CharterFlightPattern",
    "RAM,Royal Air Maroc,RAM,AT,,",
    "BAW,British Airways,BAW,BA,,",
    "SHT,British Airways Shuttle,SHT,BA,,",
    '"1B","Abacus, International",,1B,,',
  ].join("\r\n"),
  "routes/schema-01/R/RAM-all.csv":
    "Callsign,Code,Number,AirlineCode,AirportCodes\nRAM270,RAM,270,RAM,GMMN-HECA\nRAM1255,RAM,1255,RAM,OERK-OEJN-GMMN\nRAM9,RAM,9,RAM,GMMN-XXXX\n",
  "routes/schema-01/B/BAW-all.csv": "Callsign,Code,Number,AirlineCode,AirportCodes\nBAW256,BAW,256,BAW,VIDP-EGLL\n",
  "routes/schema-01/S/SHT-all.csv": "Callsign,Code,Number,AirlineCode,AirportCodes\nSHT1,SHT,1,SHT,EGLL-EGPH\n",
  "airports/schema-01/G/GM.csv":
    "Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nGMMN,Mohammed V International Airport,GMMN,CMN,Casablanca,MA,33.367500,-7.589970,656\n",
  "airports/schema-01/H/HE.csv":
    "Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nHECA,Cairo International Airport,HECA,CAI,Cairo,EG,30.121901,31.405600,382\n",
  "airports/schema-01/V/VI.csv":
    "Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nVIDP,Indira Gandhi International Airport,VIDP,DEL,Delhi,IN,28.5665,77.103104,777\n",
  "airports/schema-01/E/EG.csv":
    'Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nEGLL,"London Heathrow Airport",EGLL,LHR,London,GB,51.4706,-0.461941,83\n',
};

/**
 * A fake GitHub: the files above with an ETag each (304 when asked with it), 404 for others, and a
 * record of what was asked for and how it was answered.
 */
function fakeData(fail = new Set<string>()) {
  const asked: string[] = [];
  const answers: number[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    const path = String(url).slice(STANDING_DATA.length + 1);
    asked.push(path);
    const etag = `"${path.length}"`;
    const response = fail.has(path)
      ? new Response("down", { status: 503 })
      : !(path in FILES)
        ? new Response("Not Found", { status: 404 })
        : (init?.headers as Record<string, string> | undefined)?.["If-None-Match"] === etag
          ? new Response(null, { status: 304 })
          : new Response(FILES[path], { headers: { etag } });
    answers.push(response.status);
    return response;
  }) as typeof globalThis.fetch;
  return { fetch, asked, answers };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const OVER_BALEARICS = { lat: 39.1653, lon: 2.3275 };

describe("parseCsv", () => {
  it("reads quoted fields, doubled quotes, CRLF and a byte order mark", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["1", "2"],
    ]);
  });
});

describe("splitCallsign", () => {
  it("splits ICAO and IATA codes from numbers, as the standing data does", () => {
    expect(splitCallsign("RAM270")).toEqual({ code: "RAM", number: "270" });
    expect(splitCallsign("at 270")).toEqual({ code: "AT", number: "270" });
    expect(splitCallsign("BAW012K")).toEqual({ code: "BAW", number: "12K" });
    expect(splitCallsign("U21234")).toEqual({ code: "U2", number: "1234" });
    expect(splitCallsign("BAW000")).toEqual({ code: "BAW", number: "0" });
    // A registration can look like a two-character code and a number (N7, 12AV): the search finds no such airline.
    expect(splitCallsign("N712AV")).toEqual({ code: "N7", number: "12AV" });
    for (const text of ["", "RAM", "RAM12345", "G-XWBN", "hello"]) expect(splitCallsign(text)).toBeNull();
  });
});

describe("RouteBook", () => {
  it("answers routes once their files are fetched, and only when they fit where the aircraft is", async () => {
    const { fetch, asked } = fakeData();
    const book = new RouteBook({ fetch });
    expect(book.routeNow("RAM270", OVER_BALEARICS)).toBeUndefined();
    // Its airline's routes, then its airports straight after, without being asked again.
    for (let i = 0; i < 4; i++) await settle();
    const route = book.routeNow("RAM270", OVER_BALEARICS)!;
    expect(route.map((a) => a.iata)).toEqual(["CMN", "CAI"]);
    expect(route[0]).toEqual({
      code: "GMMN",
      iata: "CMN",
      name: "Mohammed V International Airport",
      city: "Casablanca",
      country: "MA",
      lat: 33.3675,
      lon: -7.58997,
    });
    // Over Delhi, RAM270 isn't flying Casablanca to Cairo.
    expect(book.routeNow("RAM270", { lat: 28.5, lon: 77 })).toBeNull();
    // Nor over the Balearics heading west, back towards Casablanca; heading east it is.
    expect(book.routeNow("RAM270", { ...OVER_BALEARICS, heading: 270 })).toBeNull();
    expect(book.routeNow("RAM270", { ...OVER_BALEARICS, heading: 95 })).not.toBeNull();
    // Unknown callsigns, an airport the data doesn't have, registrations: none.
    expect(book.routeNow("RAM271", OVER_BALEARICS)).toBeNull();
    book.routeNow("RAM9", OVER_BALEARICS); // fetches its airports' files: XXXX isn't in them
    await settle();
    await settle();
    expect(book.routeNow("RAM9", OVER_BALEARICS)).toBeNull();
    expect(book.routeNow("N712AV", OVER_BALEARICS)).toBeNull();
    // Each file once.
    expect(asked.filter((p) => p.includes("RAM-all"))).toHaveLength(1);
  });

  it("turns a flight number into a callsign, choosing among airlines that share an IATA code", async () => {
    const { fetch } = fakeData();
    const book = new RouteBook({ fetch });
    const at = await book.resolve("AT 270");
    expect(at?.callsign).toBe("RAM270");
    expect(at?.airline).toEqual({ icao: "RAM", iata: "AT", name: "Royal Air Maroc" });
    expect(at?.route?.map((a) => a.city)).toEqual(["Casablanca", "Cairo"]);
    // BA is British Airways and its Shuttle: BA256 is British Airways', BA1 the Shuttle's.
    expect((await book.resolve("ba256"))?.callsign).toBe("BAW256");
    expect((await book.resolve("BA1"))?.callsign).toBe("SHT1");
    // A number with no route: the first airline, without a route.
    expect(await book.resolve("BA9999")).toEqual({ callsign: "BAW9999", airline: { icao: "BAW", iata: "BA", name: "British Airways" }, route: null });
    // An ICAO callsign works as it is.
    expect((await book.resolve("BAW256"))?.route?.map((a) => a.iata)).toEqual(["DEL", "LHR"]);
    // Not flight numbers, or an unknown IATA code.
    expect(await book.resolve("hello")).toBeNull();
    expect(await book.resolve("ZZ123")).toBeNull();
    expect(await book.resolve("N712AV")).toBeNull();
  });

  it("tries a file that failed again later, and keeps the rest", async () => {
    let now = 0;
    const fail = new Set(["routes/schema-01/R/RAM-all.csv"]);
    const { fetch, asked } = fakeData(fail);
    const errors: string[] = [];
    const book = new RouteBook({ fetch, now: () => now, log: (m) => errors.push(m) });
    expect((await book.resolve("AT270"))?.route).toBeNull();
    expect(errors).toEqual(["Routes: couldn't fetch routes/schema-01/R/RAM-all.csv"]);
    fail.clear();
    book.routeNow("RAM270", OVER_BALEARICS);
    await settle();
    expect(asked.filter((p) => p.includes("RAM-all"))).toHaveLength(1); // not yet
    now += 31 * 60_000;
    expect((await book.resolve("AT270"))?.route?.map((a) => a.iata)).toEqual(["CMN", "CAI"]);
  });

  describe("kept on disk", () => {
    const dirs: string[] = [];
    const tempDir = () => {
      const dir = mkdtempSync(join(tmpdir(), "routes-"));
      dirs.push(dir);
      return dir;
    };
    afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
    const DAY = 24 * 60 * 60 * 1000;

    it("reads the files back after a restart instead of fetching them", async () => {
      const dir = tempDir();
      const first = fakeData();
      expect((await new RouteBook({ fetch: first.fetch, dir }).resolve("AT270"))?.route?.map((a) => a.iata)).toEqual(["CMN", "CAI"]);
      expect(first.asked.length).toBeGreaterThan(0);
      const second = fakeData();
      expect((await new RouteBook({ fetch: second.fetch, dir }).resolve("AT270"))?.route?.map((a) => a.iata)).toEqual(["CMN", "CAI"]);
      expect(second.asked).toEqual([]);
    });

    it("asks with the ETag after a day, and keeps an unchanged file without downloading it", async () => {
      const dir = tempDir();
      let now = 1_000_000;
      await new RouteBook({ fetch: fakeData().fetch, now: () => now, dir }).resolve("AT270");
      now += DAY + 1;
      const later = fakeData();
      const book = new RouteBook({ fetch: later.fetch, now: () => now, dir });
      expect((await book.resolve("AT270"))?.route?.map((a) => a.iata)).toEqual(["CMN", "CAI"]);
      // The files that exist come back unchanged; the 404s are asked again.
      expect(later.answers.filter((a) => a !== 404).every((a) => a === 304)).toBe(true);
      expect(later.answers).toContain(304);
      // And that counts as fetched: the next restart asks nothing.
      const next = fakeData();
      await new RouteBook({ fetch: next.fetch, now: () => now, dir }).resolve("AT270");
      expect(next.asked).toEqual([]);
    });

    it("uses an old copy when GitHub can't be reached", async () => {
      const dir = tempDir();
      let now = 1_000_000;
      await new RouteBook({ fetch: fakeData().fetch, now: () => now, dir }).resolve("AT270");
      now += 3 * DAY;
      const down = fakeData(new Set(Object.keys(FILES)));
      const errors: string[] = [];
      const book = new RouteBook({ fetch: down.fetch, now: () => now, dir, log: (m) => errors.push(m) });
      expect((await book.resolve("AT270"))?.route?.map((a) => a.iata)).toEqual(["CMN", "CAI"]);
      expect(errors.length).toBeGreaterThan(0);
    });
  });
});
