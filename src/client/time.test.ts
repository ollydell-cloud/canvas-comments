import { describe, expect, it } from "vitest";
import { clock, clockSeconds, dateTime, duration, zoneName } from "./time.js";

describe("duration", () => {
  it("counts minutes under an hour, then hours and minutes to the nearest 5", () => {
    expect(duration(0)).toBe("1 min");
    expect(duration(45)).toBe("45 min");
    expect(duration(60)).toBe("1 h");
    expect(duration(83)).toBe("1 h 25 min");
    expect(duration(718)).toBe("12 h");
  });
});

describe("clock", () => {
  const at = Date.UTC(2026, 11, 17, 14, 5, 9);
  it("is on the 24-hour clock", () => {
    expect(clock(at, { timeZone: "UTC" })).toBe("14:05");
    expect(clockSeconds(Date.UTC(2026, 11, 17, 0, 5, 9), { timeZone: "UTC" })).toBe("00:05:09");
  });
  it("names the time zone when asked", () => {
    expect(clock(at, { timeZone: "UTC", zone: true })).toBe("14:05 UTC");
    expect(dateTime(at, "UTC")).toMatch(/14:05:09 UTC$/);
    expect(zoneName("UTC", at)).toBe("UTC");
  });
});
