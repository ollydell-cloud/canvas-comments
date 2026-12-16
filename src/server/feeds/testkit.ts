/**
 * Helpers for the feed tests, shared between test files (importing one test file from another
 * would run its tests twice). Left out of the build by tsconfig.server.json.
 */
import type { Clock } from "./hub.js";

/** A clock whose time and timers move only when the test says. */
export function fakeClock() {
  let now = 0;
  const timers: { at: number; every: number | null; fn: () => void; live: boolean }[] = [];
  const add = (ms: number, fn: () => void, every: boolean) => {
    const timer = { at: now + ms, every: every ? ms : null, fn, live: true };
    timers.push(timer);
    return () => void (timer.live = false);
  };
  const clock: Clock = { now: () => now, every: (ms, fn) => add(ms, fn, true), after: (ms, fn) => add(ms, fn, false) };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      if (next.every) next.at += next.every;
      else next.live = false;
      next.fn();
    }
    now = end;
  };
  return { clock, advance, live: () => timers.filter((t) => t.live).length };
}

/**
 * A tiny Protocol Buffers writer: builds GTFS-Realtime messages field by field, so tests need no
 * protobuf library or copy of anyone's real feed.
 */

type Field =
  | { n: number; varint: number }
  | { n: number; float: number }
  | { n: number; double: number }
  | { n: number; string: string }
  | { n: number; message: Field[] }
  | { n: number; bytes: Uint8Array };

function varint(value: number): number[] {
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

export function encode(fields: Field[]): Uint8Array {
  const out: number[] = [];
  for (const f of fields) {
    if ("varint" in f) out.push(...varint(f.n * 8), ...varint(f.varint));
    else if ("float" in f) {
      const b = new Uint8Array(4);
      new DataView(b.buffer).setFloat32(0, f.float, true);
      out.push(...varint(f.n * 8 + 5), ...b);
    } else if ("double" in f) {
      const b = new Uint8Array(8);
      new DataView(b.buffer).setFloat64(0, f.double, true);
      out.push(...varint(f.n * 8 + 1), ...b);
    } else {
      const body = "string" in f ? new TextEncoder().encode(f.string) : "message" in f ? encode(f.message) : f.bytes;
      out.push(...varint(f.n * 8 + 2), ...varint(body.length), ...body);
    }
  }
  return new Uint8Array(out);
}

export interface TestVehicle {
  id: string;
  lat: number;
  lon: number;
  bearing?: number;
  speed?: number;
  routeId?: string;
  label?: string;
  /** 1: STOPPED_AT. */
  status?: number;
  directionId?: number;
  stopId?: string;
  timestamp?: number;
}

/** A FeedMessage with a header and one vehicle position entity per vehicle. */
export function vehicleFeed(vehicles: TestVehicle[], headerTime = 1_765_720_000): Uint8Array {
  return encode([
    {
      n: 1,
      message: [
        { n: 1, string: "2.0" },
        { n: 3, varint: headerTime },
      ],
    },
    ...vehicles.map((v): Field => ({
      n: 2,
      message: [
        { n: 1, string: v.id },
        {
          n: 4,
          message: [
            ...(v.routeId
              ? [
                  {
                    n: 1,
                    message: [
                      { n: 1, string: `trip-${v.id}` },
                      { n: 5, string: v.routeId },
                      ...(v.directionId !== undefined ? [{ n: 6, varint: v.directionId }] : []),
                    ],
                  },
                ]
              : []),
            {
              n: 2,
              message: [
                { n: 1, float: v.lat },
                { n: 2, float: v.lon },
                ...(v.bearing !== undefined ? [{ n: 3, float: v.bearing }] : []),
                ...(v.speed !== undefined ? [{ n: 5, float: v.speed }] : []),
              ],
            },
            ...(v.status !== undefined ? [{ n: 4, varint: v.status }] : []),
            ...(v.timestamp !== undefined ? [{ n: 5, varint: v.timestamp }] : []),
            ...(v.stopId !== undefined ? [{ n: 7, string: v.stopId }] : []),
            { n: 8, message: [{ n: 1, string: v.id }, ...(v.label ? [{ n: 2, string: v.label }] : [])] },
          ],
        },
      ],
    })),
  ]);
}
