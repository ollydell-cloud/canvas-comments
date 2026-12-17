import { describe, expect, it } from "vitest";
import { decodePolyline } from "../../shared/polyline.js";
import { RATA, TimetableLookupFailed, TrainTimetables, parseStations, parseTimetable } from "./trainTimetables.js";

const STATIONS = [
  { stationShortCode: "HKI", stationName: "Helsinki asema", latitude: 60.17, longitude: 24.94 },
  { stationShortCode: "PSL", stationName: "Pasila asema", latitude: 60.2, longitude: 24.93 },
  { stationShortCode: "KHK", stationName: "Kauhakorpi", latitude: 60.25, longitude: 24.95 },
  { stationShortCode: "TKL", stationName: "Tikkurila asema", latitude: 60.29, longitude: 25.04 },
  { stationShortCode: "BAD", stationName: "No position" },
];

/** A timetable row as Digitraffic gives it. */
const row = (code: string, type: "ARRIVAL" | "DEPARTURE", scheduled: string, more: Record<string, unknown> = {}) => ({
  stationShortCode: code,
  type,
  commercialStop: true,
  scheduledTime: `2026-12-16T${scheduled}:00.000Z`,
  commercialTrack: "3",
  cancelled: false,
  ...more,
});

/** IC 27 from Helsinki to Tikkurila, passing Kauhakorpi, then back to Helsinki (a ring, to call there twice). */
function train(rows: Record<string, unknown>[]) {
  return [{ trainNumber: 27, trainType: "IC", commuterLineID: "", timeTableRows: rows }];
}
const ROWS = [
  row("HKI", "DEPARTURE", "10:00", { actualTime: "2026-12-16T10:00:20.000Z", differenceInMinutes: 0 }),
  row("PSL", "ARRIVAL", "10:05", { actualTime: "2026-12-16T10:06:00.000Z", differenceInMinutes: 1 }),
  row("PSL", "DEPARTURE", "10:06", { actualTime: "2026-12-16T10:07:00.000Z", differenceInMinutes: 1 }),
  row("KHK", "ARRIVAL", "10:10", { commercialStop: undefined }),
  row("KHK", "DEPARTURE", "10:10", { commercialStop: undefined }),
  row("TKL", "ARRIVAL", "10:15", { liveEstimateTime: "2026-12-16T10:18:00.000Z", differenceInMinutes: 3, commercialTrack: "1" }),
  row("TKL", "DEPARTURE", "10:16", { liveEstimateTime: "2026-12-16T10:19:00.000Z", differenceInMinutes: 3 }),
  row("HKI", "ARRIVAL", "10:30", { cancelled: true }),
];

describe("parseStations", () => {
  it("names stations as people say them, and skips any without a position", () => {
    const stations = parseStations(STATIONS);
    expect(stations.get("HKI")).toEqual({ name: "Helsinki", lat: 60.17, lon: 24.94 });
    expect(stations.get("KHK")?.name).toBe("Kauhakorpi");
    expect(stations.has("BAD")).toBe(false);
    expect(parseStations("nope").size).toBe(0);
  });
});

describe("parseTimetable", () => {
  const stations = parseStations(STATIONS);

  it("makes the journey a route: its path through every station, its stops with times, and where it's going next", () => {
    const route = parseTimetable("2026-12-16_27", train(ROWS), stations)!;
    expect(route).toMatchObject({ id: "2026-12-16_27", name: "IC 27", timeZone: "Europe/Helsinki", refreshMs: 60_000, next: "TKL", at: false });
    const [pattern] = route.patterns;
    // Every station on the path, the one it passes without stopping too; only stops where people get on or off as stops.
    expect(decodePolyline(pattern!.shape).length).toBe(5);
    expect(pattern!.stops).toEqual(["HKI", "PSL", "TKL", "HKI.2"]);
    expect(route.stops.PSL).toMatchObject({
      name: "Pasila",
      track: "3",
      arrival: { scheduled: "2026-12-16T10:05:00.000Z", actual: "2026-12-16T10:06:00.000Z", late: 1 },
      departure: { actual: "2026-12-16T10:07:00.000Z" },
    });
    expect(route.stops.TKL).toMatchObject({ track: "1", arrival: { estimate: "2026-12-16T10:18:00.000Z", actual: null, late: 3 } });
    expect(route.stops.HKI).toMatchObject({ arrival: null, departure: { late: 0 } });
    expect(route.stops["HKI.2"]).toMatchObject({ cancelled: true, departure: null });
  });

  it("is at a stop it has arrived at and not left, and at the first before it leaves", () => {
    const arrived = ROWS.map((r) => (r.stationShortCode === "TKL" && r.type === "ARRIVAL" ? { ...r, actualTime: "2026-12-16T10:18:00.000Z" } : r));
    expect(parseTimetable("2026-12-16_27", train(arrived), stations)).toMatchObject({ next: "TKL", at: true });
    const waiting = ROWS.map((r) => ({ ...r, actualTime: undefined }));
    expect(parseTimetable("2026-12-16_27", train(waiting), stations)).toMatchObject({ next: "HKI", at: true });
  });

  it("names commuter trains by their line, and finds no route without a train", () => {
    expect(parseTimetable("x", [{ trainNumber: 9671, trainType: "HL", commuterLineID: "A", timeTableRows: ROWS }], stations)?.name).toBe("A train");
    expect(parseTimetable("x", [], stations)).toBeNull();
    expect(parseTimetable("x", train([ROWS[0]!]), stations)).toBeNull();
  });
});

describe("TrainTimetables", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it("asks for a timetable once a minute, and for the stations once a day", async () => {
    let now = 0;
    const asked: string[] = [];
    const book = new TrainTimetables({
      now: () => now,
      fetch: (async (url: string) => {
        asked.push(url);
        return json(url === RATA.stations ? STATIONS : train(ROWS));
      }) as unknown as typeof fetch,
    });
    const [a, b] = await Promise.all([book.get("2026-12-16_27"), book.get("2026-12-16_27")]);
    expect(a?.name).toBe("IC 27");
    expect(b).toBe(a);
    expect(asked).toEqual([RATA.stations, RATA.train("2026-12-16", "27")]);
    now += 61_000;
    await book.get("2026-12-16_27");
    expect(asked).toHaveLength(3);
    expect(await book.get("not a journey")).toBeNull();
  });

  it("remembers a failure briefly, and logs it", async () => {
    let now = 0;
    const logs: string[] = [];
    const book = new TrainTimetables({ now: () => now, log: (m) => logs.push(m), fetch: (async () => json({}, 500)) as unknown as typeof fetch });
    await expect(book.get("2026-12-16_27")).rejects.toBeInstanceOf(TimetableLookupFailed);
    await expect(book.get("2026-12-16_27")).rejects.toBeInstanceOf(TimetableLookupFailed);
    expect(logs).toEqual(["Train timetables: couldn't fetch 2026-12-16_27 from Digitraffic"]);
    now += 31_000;
    await expect(book.get("2026-12-16_27")).rejects.toBeInstanceOf(TimetableLookupFailed);
    expect(logs).toHaveLength(2);
  });
});
