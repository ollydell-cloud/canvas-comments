import { describe, expect, it } from "vitest";
import { AIRPORTS } from "../shared/airports.js";
import { citiesOf, countryName, fold, groupNear, searchAirports } from "./airports.js";

const codes = (text: string) => searchAirports(text).map((a) => a.code);

describe("searchAirports", () => {
  it("lists every airport, by city, for nothing typed", () => {
    expect(searchAirports("  ")).toHaveLength(AIRPORTS.length);
    expect(searchAirports("")[0]).toBe(AIRPORTS[0]);
  });

  it("puts an exact code first, in any case", () => {
    expect(codes("jfk")[0]).toBe("JFK");
    expect(codes("LHR")[0]).toBe("LHR");
  });

  it("finds a city's airports by the start of its name", () => {
    const london = codes("lond");
    expect(london).toContain("LHR");
    expect(london).toContain("LGW");
    expect(codes("new y")).toContain("JFK");
  });

  it("finds an airport by a word of its name", () => {
    expect(codes("heathrow")).toEqual(["LHR"]);
    expect(codes("schiphol")).toEqual(["AMS"]);
  });

  it("ignores accents", () => {
    expect(fold("São Paulo")).toBe("sao paulo");
    expect(codes("sao paulo")).toContain("GRU");
  });

  it("finds a country's airports", () => {
    expect(countryName("JP")).toBe("Japan");
    expect(codes("japan")).toEqual(expect.arrayContaining(["HND", "NRT"]));
  });

  it("finds nothing for nonsense", () => {
    expect(codes("qqqzz")).toEqual([]);
  });
});

describe("citiesOf", () => {
  it("puts a city's airports together, at their middle", () => {
    const london = citiesOf(AIRPORTS).find((c) => c.city === "London" && c.country === "GB")!;
    expect(london.airports.map((a) => a.code).sort()).toEqual(["LGW", "LHR", "STN"]);
    expect(london.lat).toBeCloseTo(london.airports.reduce((sum, a) => sum + a.lat, 0) / 3);
    expect(london.lon).toBeCloseTo(london.airports.reduce((sum, a) => sum + a.lon, 0) / 3);
  });

  it("keeps each city once, in the order given", () => {
    const cities = citiesOf(AIRPORTS);
    expect(cities.length).toBeLessThan(AIRPORTS.length);
    expect(new Set(cities.map((c) => c.id)).size).toBe(cities.length);
    expect(cities.flatMap((c) => c.airports)).toHaveLength(AIRPORTS.length);
    expect(cities[0]!.city).toBe(AIRPORTS[0]!.city);
  });

  it("gives an airport alone its own position", () => {
    const hel = AIRPORTS.find((a) => a.code === "HEL")!;
    expect(citiesOf([hel])).toEqual([{ id: "Helsinki|FI", city: "Helsinki", country: "FI", airports: [hel], lat: hel.lat, lon: hel.lon }]);
  });
});

describe("groupNear", () => {
  it("groups what's within the radius of a group's first, in order", () => {
    const at = (id: string, x: number, y: number) => ({ id, x, y });
    const groups = groupNear([at("a", 0, 0), at("b", 30, 0), at("c", 5, 5), at("d", 33, 4), at("e", 100, 100)], 10);
    expect(groups.map((g) => g.map((i) => i.id).join(""))).toEqual(["ac", "bd", "e"]);
  });

  it("keeps things apart with no radius", () => {
    expect(
      groupNear(
        [
          { x: 1, y: 1 },
          { x: 1, y: 1 },
        ],
        0,
      ),
    ).toHaveLength(2);
  });
});
