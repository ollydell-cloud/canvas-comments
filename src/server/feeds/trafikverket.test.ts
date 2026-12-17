import { describe, expect, it } from "vitest";
import { decodePolyline } from "../../shared/polyline.js";
import { TrainTimetables } from "./trainTimetables.js";
import { TRAFIKVERKET_URL, journeyQuery, parseJourney, parseStations, resultOf, stationsQuery, timetableRows, trafikverketLookup } from "./trafikverket.js";

/** TrainStation objects as Trafikverket gives them. */
const STATIONS = [
  { LocationSignature: "Ks", AdvertisedLocationName: "Karlstad C", Geometry: { WGS84: "POINT (13.50051 59.37804)" } },
  { LocationSignature: "Sle", AdvertisedLocationName: "Skåre", Geometry: { WGS84: "POINT (13.4378 59.4316)" } },
  { LocationSignature: "Kil", AdvertisedLocationName: "Kil", Geometry: { WGS84: "POINT (13.3185 59.5023)" } },
  { LocationSignature: "Fry", AdvertisedLocationName: "Fryksta", Geometry: { WGS84: "POINT (13.30 59.51)" } },
  { LocationSignature: "X", AdvertisedLocationName: "No position" },
];

/** A TrainAnnouncement object; times in Swedish time, as Trafikverket gives them. */
const ann = (sig: string, activity: "Ankomst" | "Avgang", at: string, more: Record<string, unknown> = {}) => ({
  ActivityType: activity,
  Advertised: true,
  AdvertisedTimeAtLocation: `2026-12-17T${at}:00.000+01:00`,
  LocationSignature: sig,
  TrackAtLocation: "2",
  Canceled: false,
  Deleted: false,
  ProductInformation: [{ Code: "PNA054", Description: "Värmlandstrafik" }],
  ScheduledDepartureDateTime: "2026-12-17T00:00:00.000+01:00",
  ...more,
});

/** Train 8955 from Karlstad to Fryksta, passing Skåre, and the same number the next day. */
const ANNOUNCEMENTS = [
  ann("Ks", "Avgang", "10:00", { TimeAtLocation: "2026-12-17T10:01:00.000+01:00" }),
  ann("Sle", "Avgang", "10:05", { Advertised: false, TimeAtLocation: "2026-12-17T10:07:00.000+01:00" }),
  ann("Kil", "Avgang", "10:16", { EstimatedTimeAtLocation: "2026-12-17T10:19:00.000+01:00" }),
  // Listed out of order, the departure before the arrival at the same minute.
  ann("Kil", "Ankomst", "10:15", { EstimatedTimeAtLocation: "2026-12-17T10:18:00.000+01:00", TrackAtLocation: "1" }),
  ann("Fry", "Ankomst", "10:25", { Canceled: true }),
  ann("Fry", "Ankomst", "10:26", { Deleted: true }),
  ann("Ks", "Avgang", "10:00", { AdvertisedTimeAtLocation: "2026-12-18T10:00:00.000+01:00", ScheduledDepartureDateTime: "2026-12-18T00:00:00.000+01:00" }),
];

const answer = (type: string, objects: unknown[]) => ({ RESPONSE: { RESULT: [{ [type]: objects }] } });

describe("queries", () => {
  it("puts the key in the query, escaped", () => {
    expect(stationsQuery('k"<&')).toContain('<LOGIN authenticationkey="k&quot;&lt;&amp;"/>');
    expect(stationsQuery("k")).toContain('objecttype="TrainStation"');
  });

  it("asks for the train's announcements from the day before to the day after", () => {
    const q = journeyQuery("k", "2026-12-17", "8955");
    expect(q).toContain('<EQ name="AdvertisedTrainIdent" value="8955"/>');
    expect(q).toContain('<GTE name="AdvertisedTimeAtLocation" value="2026-12-16T00:00:00"/>');
    expect(q).toContain('<LT name="AdvertisedTimeAtLocation" value="2026-12-19T00:00:00"/>');
    expect(journeyQuery("k", "2026-12-31", "1")).toContain('value="2027-01-02T00:00:00"');
  });
});

describe("resultOf", () => {
  it("gives the objects, and throws Trafikverket's message for an error", () => {
    expect(resultOf(answer("TrainStation", STATIONS), "TrainStation")).toHaveLength(5);
    expect(resultOf({ RESPONSE: { RESULT: [{}] } }, "TrainStation")).toEqual([]);
    expect(resultOf(null, "TrainStation")).toEqual([]);
    expect(() => resultOf({ RESPONSE: { RESULT: [{ ERROR: { SOURCE: "Security", MESSAGE: "Invalid authentication" } }] } }, "TrainStation")).toThrow(
      "Trafikverket: Invalid authentication",
    );
  });
});

describe("parseStations", () => {
  it("reads each station's position from its WGS84 point, and skips any without one", () => {
    const stations = parseStations(STATIONS);
    expect(stations.get("Ks")).toEqual({ name: "Karlstad C", lat: 59.37804, lon: 13.50051 });
    expect(stations.has("X")).toBe(false);
  });
});

describe("timetableRows", () => {
  it("keeps the journey of that date, in order, an arrival before its departure, with how late", () => {
    const rows = timetableRows(ANNOUNCEMENTS, "2026-12-17");
    expect(rows.map((r) => `${r.stationShortCode} ${r.type}`)).toEqual(["Ks DEPARTURE", "Sle DEPARTURE", "Kil ARRIVAL", "Kil DEPARTURE", "Fry ARRIVAL"]);
    expect(rows[0]).toMatchObject({
      scheduledTime: "2026-12-17T09:00:00.000Z",
      actualTime: "2026-12-17T09:01:00.000Z",
      differenceInMinutes: 1,
      commercialStop: true,
    });
    expect(rows[1]).toMatchObject({ commercialStop: false, differenceInMinutes: 2 });
    expect(rows[2]).toMatchObject({ liveEstimateTime: "2026-12-17T09:18:00.000Z", differenceInMinutes: 3, commercialTrack: "1" });
    expect(rows[4]).toMatchObject({ cancelled: true, differenceInMinutes: undefined });
  });
});

describe("parseJourney", () => {
  it("makes the journey a route in Swedish time, named by its operator", () => {
    const route = parseJourney("2026-12-17_8955", ANNOUNCEMENTS, parseStations(STATIONS))!;
    expect(route).toMatchObject({ id: "2026-12-17_8955", name: "Värmlandstrafik 8955", timeZone: "Europe/Stockholm", next: "Kil", at: false });
    expect(route.patterns[0]!.stops).toEqual(["Ks", "Kil", "Fry"]);
    // Skåre, passed without stopping, is on the path.
    expect(decodePolyline(route.patterns[0]!.shape)).toHaveLength(4);
    expect(route.stops.Kil).toMatchObject({ name: "Kil", track: "1", arrival: { late: 3 }, departure: { late: 3 } });
    expect(route.stops.Fry).toMatchObject({ cancelled: true });
  });

  it("is Train N without a product, and none without the journey", () => {
    const plain = ANNOUNCEMENTS.map((a) => ({ ...a, ProductInformation: undefined }));
    expect(parseJourney("2026-12-17_8955", plain, parseStations(STATIONS))?.name).toBe("Train 8955");
    expect(parseJourney("2026-12-20_8955", ANNOUNCEMENTS, parseStations(STATIONS))).toBeNull();
  });
});

describe("trafikverketLookup", () => {
  it("POSTs its queries, keeps the stations a day, and fails with Trafikverket's message", async () => {
    let now = 0;
    const asked: string[] = [];
    let failing = false;
    const lookup = trafikverketLookup({
      apiKey: "key",
      now: () => now,
      fetch: (async (url: string, init: RequestInit) => {
        expect(url).toBe(TRAFIKVERKET_URL);
        expect(init.method).toBe("POST");
        const body = String(init.body);
        const type = body.includes("TrainStation") ? "TrainStation" : "TrainAnnouncement";
        asked.push(type);
        const json = failing
          ? { RESPONSE: { RESULT: [{ ERROR: { MESSAGE: "Invalid authentication" } }] } }
          : answer(type, type === "TrainStation" ? STATIONS : ANNOUNCEMENTS);
        return new Response(JSON.stringify(json), { status: failing ? 401 : 200, headers: { "content-type": "application/json" } });
      }) as unknown as typeof fetch,
    });
    expect((await lookup("2026-12-17_8955"))?.name).toBe("Värmlandstrafik 8955");
    expect(await lookup("nope")).toBeNull();
    await lookup("2026-12-17_8955");
    expect(asked).toEqual(["TrainStation", "TrainAnnouncement", "TrainAnnouncement"]);
    now += 25 * 60 * 60 * 1000;
    failing = true;
    await expect(lookup("2026-12-17_8955")).rejects.toThrow("Invalid authentication");
  });

  it("serves TrainTimetables, which shares and keeps its answers", async () => {
    let calls = 0;
    const book = new TrainTimetables({ service: "Trafikverket", lookup: async (id) => (calls++, parseJourney(id, ANNOUNCEMENTS, parseStations(STATIONS))) });
    const [a, b] = await Promise.all([book.get("2026-12-17_8955"), book.get("2026-12-17_8955")]);
    expect(a).toBe(b);
    expect(calls).toBe(1);
  });
});
