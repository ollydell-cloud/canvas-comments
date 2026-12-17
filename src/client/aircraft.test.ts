import { describe, expect, it } from "vitest";
import { aircraftType, airlineFor, airlinesWithTails, crewLabel, enginesLabel, flyingFor, knownTypes, seatsLabel, shapeForCategory } from "./aircraft.js";

describe("aircraft types", () => {
  it("knows the common types by their ICAO designators", () => {
    expect(aircraftType("B38M")).toMatchObject({ maker: "Boeing", model: "737 MAX 8", length: 39.5, seats: [162, 210] });
    expect(aircraftType("A388")?.shape.upper).toBe(1);
    expect(aircraftType("ZZZZ")).toBeNull();
    expect(aircraftType(null)).toBeNull();
  });

  it("has sensible figures for every type", () => {
    for (const code of knownTypes()) {
      const t = aircraftType(code)!;
      expect(code).toMatch(/^[A-Z0-9]{2,4}$/);
      expect(t.length, code).toBeGreaterThan(5);
      expect(t.length, code).toBeLessThan(80);
      expect(t.shape.body, code).toBeLessThan(t.length / 3);
      expect(t.cruise, code).toBeLessThan(1000);
      if (t.seats) expect(t.seats[0], code).toBeLessThanOrEqual(t.seats[1]);
      expect(t.pilots, code).toBeGreaterThanOrEqual(1);
    }
  });

  it("describes engines, seats and crew", () => {
    expect(enginesLabel(aircraftType("B744")!)).toBe("4 turbofans");
    expect(enginesLabel(aircraftType("C172")!)).toBe("1 piston engine");
    expect(enginesLabel(aircraftType("EC35")!)).toBe("2 turboshafts");
    expect(enginesLabel(aircraftType("MD11")!)).toBe("3 turbofans");
    expect(seatsLabel([162, 189])).toBe("162–189");
    expect(seatsLabel([3, 3])).toBe("3");
    // One cabin crew for every 50 seats, none under 20 seats.
    expect(crewLabel(aircraftType("B738")!)).toBe("2 pilots, 4 cabin crew");
    expect(crewLabel(aircraftType("A21N")!)).toBe("2 pilots, 4–5 cabin crew");
    expect(crewLabel(aircraftType("C172")!)).toBe("1 pilot");
    expect(crewLabel(aircraftType("B763")!, true)).toBe("2 pilots");
    expect(crewLabel(aircraftType("B77L")!)).toBe("2 pilots");
  });

  it("falls back on the ADS-B category", () => {
    expect(shapeForCategory("A5")?.length).toBeGreaterThan(50);
    expect(shapeForCategory("A7")?.shape.engines).toBe("rotor");
    expect(shapeForCategory("B1")).toBeNull();
    expect(shapeForCategory(null)).toBeNull();
  });
});

describe("airlineFor", () => {
  it("reads the airline from a callsign's first three letters", () => {
    expect(airlineFor("AAL1163")).toMatchObject({ code: "AAL", name: "American Airlines", country: "US", cargo: false, flies: null });
    expect(airlineFor("FDX1206")?.cargo).toBe(true);
    expect(airlineFor("BAW12K")?.name).toBe("British Airways");
  });

  it("ignores registrations, unknown codes and nothing", () => {
    expect(airlineFor("N700LE")).toBeNull();
    expect(airlineFor("GCLGA")).toBeNull();
    expect(airlineFor("XQZ123")).toBeNull();
    expect(airlineFor(null)).toBeNull();
  });
});

describe("airline tails", () => {
  it("has colours only for listed airlines, as a fin colour and up to three bands", () => {
    for (const code of airlinesWithTails()) {
      const airline = airlineFor(`${code}123`);
      expect(airline, code).not.toBeNull();
      expect(airline!.tail!.length, code).toBeGreaterThanOrEqual(1);
      expect(airline!.tail!.length, code).toBeLessThanOrEqual(4);
      for (const colour of airline!.tail!) expect(colour, code).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("gives a regional airline its partner's colours and name", () => {
    expect(airlineFor("EDV5021")).toMatchObject({ name: "Endeavor Air", flies: "Delta Connection", tail: airlineFor("DAL1")!.tail });
    expect(airlineFor("SKW3512")).toMatchObject({ tail: null, flies: expect.stringContaining("United Express") });
    expect(airlineFor("BAW12K")!.tail![0]).toBe("#ffffff");
  });
});

describe("flyingFor", () => {
  it("names the main airlines a regional one flies for, for a phone", () => {
    expect(flyingFor("American Eagle, Delta Connection and United Express")).toBe("American, Delta, United");
    expect(flyingFor("United Express, Delta Connection, American Eagle and Alaska")).toBe("United, Delta, American, Alaska");
    expect(flyingFor("Air Canada Express")).toBe("Air Canada");
    expect(flyingFor("Aeroméxico Connect")).toBe("Aeroméxico");
    expect(flyingFor("British Airways")).toBe("British Airways");
  });
});
