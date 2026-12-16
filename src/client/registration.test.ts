import { describe, expect, it } from "vitest";
import { flagUrl } from "./flags.js";
import { MARKS, registrationCountry } from "./registration.js";

describe("registrationCountry", () => {
  it("reads the nationality mark before the dash", () => {
    expect(registrationCountry("G-XWBN")).toBe("GB");
    expect(registrationCountry("HA-LYG")).toBe("HU");
    expect(registrationCountry("D-AIMA")).toBe("DE");
    expect(registrationCountry("9H-AEO")).toBe("MT");
    expect(registrationCountry("A6-EDA")).toBe("AE");
    expect(registrationCountry("A9C-FA")).toBe("BH");
    expect(registrationCountry("ei-dcl")).toBe("IE");
  });

  it("knows the marks written without a dash", () => {
    expect(registrationCountry("N712AV")).toBe("US");
    expect(registrationCountry("JA873A")).toBe("JP");
    expect(registrationCountry("HL8001")).toBe("KR");
  });

  it("tells China, Hong Kong, Macau and Taiwan apart", () => {
    expect(registrationCountry("B-1234")).toBe("CN");
    expect(registrationCountry("B-HNR")).toBe("HK");
    expect(registrationCountry("B-MAG")).toBe("MO");
    expect(registrationCountry("B-18901")).toBe("TW");
  });

  it("knows Bermuda's and the Cayman Islands' marks", () => {
    expect(registrationCountry("VP-BKA")).toBe("BM");
    expect(registrationCountry("VQ-BIL")).toBe("BM");
    expect(registrationCountry("VP-CAL")).toBe("KY");
  });

  it("is null for what isn't a known registration", () => {
    for (const reg of [null, "", "MM62293", "11+22", "QQ-ABC", "NOREG"]) expect(registrationCountry(reg)).toBeNull();
  });

  it("makes every listed country a real region, with a flag", () => {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    expect(names.of(registrationCountry("ZS-SNA")!)).toBe("South Africa");
    // An unknown code comes back as itself.
    for (const country of MARKS.values()) expect(names.of(country), country).not.toBe(country);
    for (const country of [...MARKS.values(), "US", "JP", "KR", "CN", "HK", "MO", "TW", "BM", "KY"]) expect(flagUrl(country), country).toMatch(/\.svg\b/);
  });
});
