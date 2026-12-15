import { describe, expect, it } from "vitest";
import { aisShipKind } from "./ais.js";

describe("aisShipKind", () => {
  it("reads AIS ship types as markers", () => {
    expect(aisShipKind(70)).toBe("ship"); // cargo
    expect(aisShipKind(79)).toBe("ship");
    expect(aisShipKind(84)).toBe("tanker");
    expect(aisShipKind(60)).toBe("ferry"); // passenger
    expect(aisShipKind(40)).toBe("ferry"); // high-speed craft
    expect(aisShipKind(30)).toBe("boat"); // fishing
    expect(aisShipKind(36)).toBe("boat"); // sailing
    expect(aisShipKind(52)).toBe("boat"); // tug
    expect(aisShipKind(90)).toBe("ship");
  });

  it("gives nothing for no type or a bad one", () => {
    expect(aisShipKind(0)).toBeNull();
    expect(aisShipKind(null)).toBeNull();
    expect(aisShipKind(100)).toBeNull();
    expect(aisShipKind(7.5)).toBeNull();
  });
});
