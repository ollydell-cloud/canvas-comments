import { describe, expect, it } from "vitest";
import type { SocketLike } from "./coinbase.js";
import { normalize } from "./normalize.js";
import { OXYFI_URL, loggable, oxyfiEvent, oxyfiTrains } from "./oxyfi.js";
import { fakeClock } from "./testkit.js";

// Trafiklab's sample message (its checksum is wrong: it should be 76).
const SAMPLE =
  "$GPRMC,142937,A,5948.7028,N,01307.9771,E,49.53,349.7,101212,1.8,E*3A,,1421.trains.se,,8955.public.trains.se@2012-12-10;8957.public.trains.se@2012-12-10,oxyfi";

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event?: { code?: number; reason?: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  send() {}
  close() {
    this.closed = true;
  }
}

describe("oxyfiEvent", () => {
  it("reads a train's position, speed, track, time and train number", () => {
    const event = oxyfiEvent(SAMPLE + "\r\n")!;
    expect(event).toMatchObject({ key: "1421", ts: Date.UTC(2012, 11, 10, 14, 29, 37), payload: { heading: 349.7, label: "Train 8955", vehicle: "train" } });
    const p = event.payload as { lat: number; lon: number; speed: number };
    expect(p.lat).toBeCloseTo(59 + 48.7028 / 60, 6);
    expect(p.lon).toBeCloseTo(13 + 7.9771 / 60, 6);
    expect(p.speed).toBeCloseTo(91.73, 1); // 49.53 knots
    expect(normalize("oxyfi.trains", "geo_point", event, Date.UTC(2012, 11, 10, 14, 30))).not.toBeNull();
  });

  it("carries the train's journey, for its timetable, only when asked to", () => {
    expect(oxyfiEvent(SAMPLE)!.payload).not.toHaveProperty("transit");
    const event = oxyfiEvent(SAMPLE, true)!;
    expect(event.payload).toMatchObject({ transit: { route: "2012-12-10_8955", direction: null, stop: null, at: false } });
    expect(normalize("oxyfi.trains", "geo_point", event, Date.UTC(2012, 11, 10, 14, 30))?.payload).toMatchObject({ transit: { route: "2012-12-10_8955" } });
    // No date, no journey.
    expect(
      oxyfiEvent(SAMPLE.replace("8955.public.trains.se@2012-12-10;", "8955.public.trains.se;").replace(";8957.public.trains.se@2012-12-10", ""), true)!.payload,
    ).not.toHaveProperty("transit");
  });

  it("uses the public train number, and none when there's only an internal one", () => {
    const internalFirst = SAMPLE.replace("8955.public.trains.se@2012-12-10;8957.public", "8845.internal.trains.se;8957.public");
    expect(oxyfiEvent(internalFirst)!.payload).toMatchObject({ label: "Train 8957" });
    expect(oxyfiEvent(SAMPLE.replace(/,,8955.*,oxyfi$/, ",,8845.internal.trains.se,oxyfi"))!.payload).toMatchObject({ label: null });
    expect(oxyfiEvent(SAMPLE.replace(/,,8955.*,oxyfi$/, ",,,oxyfi"))!.payload).toMatchObject({ label: null });
  });

  it("reads southern and western positions, and missing speed and track as unknown", () => {
    const p = oxyfiEvent(SAMPLE.replace("5948.7028,N,01307.9771,E,49.53,349.7", "5948.7028,S,01307.9771,W,,"))!.payload;
    expect(p).toMatchObject({ speed: null, heading: null });
    expect((p as { lat: number }).lat).toBeLessThan(0);
    expect((p as { lon: number }).lon).toBeLessThan(0);
  });

  it("ignores messages without a fix, a position or a vehicle, and anything else", () => {
    expect(oxyfiEvent(SAMPLE.replace(",A,", ",V,"))).toBeNull();
    expect(oxyfiEvent(SAMPLE.replace("5948.7028", ""))).toBeNull();
    expect(oxyfiEvent(SAMPLE.replace("1421.trains.se", ""))).toBeNull();
    expect(oxyfiEvent("$GPGGA,142937,5948.7028,N*00,,1421.trains.se")).toBeNull();
    expect(oxyfiEvent("hello")).toBeNull();
  });
});

describe("oxyfiTrains", () => {
  it("connects with its key, sends each position, and reconnects, waiting longer each time, when closed", () => {
    const { clock, advance } = fakeClock();
    const sockets: FakeSocket[] = [];
    const urls: string[] = [];
    const logged: string[] = [];
    const connect = (url: string) => {
      urls.push(url);
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    };
    const sent: string[] = [];
    const stop = oxyfiTrains({ apiKey: "k&y", connect, clock, log: (m) => logged.push(m) }).start((e) => sent.push(...e.map((x) => String(x.key))));
    expect(urls).toEqual([`${OXYFI_URL}?v=1&key=k%26y`]);
    sockets[0]!.onmessage!({ data: SAMPLE });
    sockets[0]!.onmessage!({ data: "nonsense" });
    expect(sent).toEqual(["1421"]);
    sockets[0]!.onclose!(); // another connection with the same key
    advance(5000);
    expect(urls).toHaveLength(2);
    sockets[1]!.onclose!();
    advance(5000);
    expect(urls).toHaveLength(2); // now waits 10 s
    advance(5000);
    expect(urls).toHaveLength(3);
    expect(logged.join(" ")).not.toContain("k&y");
    stop();
    expect(sockets[2]!.closed).toBe(true);
  });

  it("replaces a connection that has been silent for 10 minutes", () => {
    const { clock, advance } = fakeClock();
    const sockets: FakeSocket[] = [];
    const stop = oxyfiTrains({
      apiKey: "k",
      connect: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      clock,
    }).start(() => {});
    advance(9 * 60_000);
    expect(sockets).toHaveLength(1);
    advance(3 * 60_000 + 5000);
    expect(sockets[0]!.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    stop();
  });

  it("logs when it connects, and why Oxyfi closed the connection, never with the key", () => {
    const { clock, advance } = fakeClock();
    const sockets: FakeSocket[] = [];
    const logged: string[] = [];
    const stop = oxyfiTrains({
      apiKey: "secret-key",
      connect: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      clock,
      log: (m) => logged.push(m),
    }).start(() => {});
    sockets[0]!.onopen!();
    sockets[0]!.onmessage!({ data: "authincorrect" });
    sockets[0]!.onclose!({ code: 1006, reason: "" });
    expect(logged).toEqual(["Feed Oxyfi connected", 'Feed Oxyfi closed the connection (code 1006); Oxyfi said "authincorrect": check OXYFI_API_KEY']);
    advance(5000);
    sockets[1]!.onopen!(); // logged once per start
    sockets[1]!.onmessage!({ data: "authincorrect" });
    sockets[1]!.onclose!({ code: 1006 });
    expect(logged).toHaveLength(2); // the same reason again: not logged again
    advance(10_000);
    sockets[2]!.onclose!({ code: 1008, reason: "bad key secret-key" });
    expect(logged[2]).toBe("Feed Oxyfi closed the connection (code 1008, bad key …)");
    sockets.length = 0;
    advance(20_000);
    sockets[0]!.onmessage!({ data: SAMPLE });
    expect(logged[3]).toBe("Feed Oxyfi is working again");
    expect(logged.join(" ")).not.toContain("secret-key");
    stop();
  });

  it("logs a position it can't read once", () => {
    const { clock } = fakeClock();
    const sockets: FakeSocket[] = [];
    const logged: string[] = [];
    const stop = oxyfiTrains({
      apiKey: "k",
      connect: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      clock,
      log: (m) => logged.push(m),
    }).start(() => {});
    sockets[0]!.onmessage!({ data: "$GPRMC,142937,A,bad" });
    sockets[0]!.onmessage!({ data: "$GPRMC,142937,A,worse" });
    expect(logged).toEqual(["Feed Oxyfi sent a position it couldn't read: $GPRMC,142937,A,bad"]);
    stop();
  });
});

describe("loggable", () => {
  it("makes one short line without the key", () => {
    expect(loggable("  no\r\nkey abc123 here ", "abc123")).toBe("no key … here");
    expect(loggable("x".repeat(200), "k")).toHaveLength(120);
  });
});
