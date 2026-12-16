import { describe, expect, it } from "vitest";
import { looksLikeFlight } from "./flightNumber.js";

describe("looksLikeFlight", () => {
  it("knows flight numbers and callsigns when it sees them", () => {
    for (const text of ["AT270", "at 270", " RAM270 ", "BAW12K", "U22101", "W6 2201", "LH400"]) expect(looksLikeFlight(text), text).toBe(true);
  });

  it("leaves other searches alone", () => {
    // Some are both: A320 is an Airbus, and Aegean (A3) flight 20; the server says which flights exist.
    for (const text of ["", "LHR", "London", "route 3", "Helsinki", "123", "12 345", "aircraft", "RAM"]) expect(looksLikeFlight(text), text).toBe(false);
  });
});
