import { describe, expect, it } from "vitest";
import { AIRPORTS } from "../shared/airports.js";
import { countryName, fold, searchAirports } from "./airports.js";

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
