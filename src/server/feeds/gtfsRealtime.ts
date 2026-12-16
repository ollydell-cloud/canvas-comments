/**
 * Reading GTFS-Realtime vehicle positions (https://gtfs.org/realtime/reference/): Protocol Buffers,
 * decoded here by hand for the few fields a map needs, so the server needs no protobuf library.
 * Unknown fields are skipped, as the format requires, so feeds with extensions still read.
 */

/** One vehicle, as the feed gives it. Fields the feed leaves out are null. */
export interface GtfsVehicle {
  /** The entity's id: unique within the feed. */
  entityId: string;
  vehicleId: string | null;
  label: string | null;
  routeId: string | null;
  lat: number;
  lon: number;
  /** Degrees clockwise from north. */
  bearing: number | null;
  /** Metres per second. */
  speed: number | null;
  /** STOPPED_AT: at a stop. */
  stopped: boolean;
  /** The trip's direction_id (0 or 1). */
  directionId: 0 | 1 | null;
  /** The stop it's at (STOPPED_AT) or going to next. */
  stopId: string | null;
  /** Seconds since 1970, as the feed gives it. */
  timestamp: number | null;
}

export interface GtfsFeed {
  /** The header's time: seconds since 1970. */
  timestamp: number | null;
  vehicles: GtfsVehicle[];
}

const VARINT = 0;
const FIXED64 = 1;
const LENGTH = 2;
const FIXED32 = 5;
const STOPPED_AT = 1;

/** Raised for bytes that aren't valid Protocol Buffers. */
export class GtfsDecodeError extends Error {}

class Reader {
  pos: number;
  private readonly view: DataView;
  constructor(
    readonly bytes: Uint8Array,
    start = 0,
    readonly end = bytes.length,
  ) {
    this.pos = start;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  more(): boolean {
    return this.pos < this.end;
  }

  /** A varint as a number: exact up to 2^53, which covers every field read here. */
  varint(): number {
    let result = 0;
    let scale = 1;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.end) throw new GtfsDecodeError("truncated varint");
      const b = this.bytes[this.pos++]!;
      result += (b & 0x7f) * scale;
      if (b < 0x80) return result;
      scale *= 128;
    }
    throw new GtfsDecodeError("varint too long");
  }

  float(): number {
    this.need(4);
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  double(): number {
    this.need(8);
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  /** A length-delimited field's bounds; the reader moves past it. */
  sub(): Reader {
    const length = this.varint();
    this.need(length);
    const r = new Reader(this.bytes, this.pos, this.pos + length);
    this.pos += length;
    return r;
  }

  string(): string {
    const r = this.sub();
    return new TextDecoder().decode(this.bytes.subarray(r.pos, r.end));
  }

  skip(wireType: number): void {
    if (wireType === VARINT) this.varint();
    else if (wireType === LENGTH) this.sub();
    else if (wireType === FIXED64 || wireType === FIXED32) {
      const size = wireType === FIXED64 ? 8 : 4;
      this.need(size);
      this.pos += size;
    } else throw new GtfsDecodeError(`unsupported wire type ${wireType}`);
  }

  /** Each field's number and wire type, until the end. */
  *fields(): Generator<[field: number, wireType: number]> {
    while (this.more()) {
      const tag = this.varint();
      yield [Math.floor(tag / 8), tag & 7];
    }
  }

  private need(n: number): void {
    if (this.pos + n > this.end) throw new GtfsDecodeError("truncated field");
  }
}

/** A number field of either width: feeds use float, some double. */
function number(r: Reader, wireType: number): number | null {
  if (wireType === FIXED32) return r.float();
  if (wireType === FIXED64) return r.double();
  r.skip(wireType);
  return null;
}

function stringOf(r: Reader, wireType: number): string | null {
  if (wireType === LENGTH) return r.string() || null;
  r.skip(wireType);
  return null;
}

function varintOf(r: Reader, wireType: number): number | null {
  if (wireType === VARINT) return r.varint();
  r.skip(wireType);
  return null;
}

interface Position {
  lat: number | null;
  lon: number | null;
  bearing: number | null;
  speed: number | null;
}

function readPosition(r: Reader): Position {
  const p: Position = { lat: null, lon: null, bearing: null, speed: null };
  for (const [field, type] of r.fields()) {
    if (field === 1) p.lat = number(r, type);
    else if (field === 2) p.lon = number(r, type);
    else if (field === 3) p.bearing = number(r, type);
    else if (field === 5) p.speed = number(r, type);
    else r.skip(type);
  }
  return p;
}

/** TripDescriptor's route_id (field 5) and direction_id (6). */
function readTrip(r: Reader): { routeId: string | null; directionId: 0 | 1 | null } {
  const trip = { routeId: null as string | null, directionId: null as 0 | 1 | null };
  for (const [field, type] of r.fields()) {
    if (field === 5) trip.routeId = stringOf(r, type);
    else if (field === 6) {
      const d = varintOf(r, type);
      trip.directionId = d === 0 || d === 1 ? d : null;
    } else r.skip(type);
  }
  return trip;
}

/** VehicleDescriptor's id (1) and label (2). */
function readDescriptor(r: Reader): { id: string | null; label: string | null } {
  const d = { id: null as string | null, label: null as string | null };
  for (const [field, type] of r.fields()) {
    if (field === 1) d.id = stringOf(r, type);
    else if (field === 2) d.label = stringOf(r, type);
    else r.skip(type);
  }
  return d;
}

function readVehicle(r: Reader, entityId: string): GtfsVehicle | null {
  let position: Position | null = null;
  let trip = { routeId: null as string | null, directionId: null as 0 | 1 | null };
  let stopId: string | null = null;
  let descriptor = { id: null as string | null, label: null as string | null };
  let status: number | null = null;
  let timestamp: number | null = null;
  for (const [field, type] of r.fields()) {
    if (field === 1 && type === LENGTH) trip = readTrip(r.sub());
    else if (field === 2 && type === LENGTH) position = readPosition(r.sub());
    else if (field === 4) status = varintOf(r, type);
    else if (field === 5) timestamp = varintOf(r, type);
    else if (field === 7) stopId = stringOf(r, type);
    else if (field === 8 && type === LENGTH) descriptor = readDescriptor(r.sub());
    else r.skip(type);
  }
  if (!position || position.lat === null || position.lon === null) return null;
  return {
    entityId,
    vehicleId: descriptor.id,
    label: descriptor.label,
    routeId: trip.routeId,
    lat: position.lat,
    lon: position.lon,
    bearing: position.bearing,
    speed: position.speed,
    stopped: status === STOPPED_AT,
    directionId: trip.directionId,
    stopId,
    timestamp,
  };
}

function readEntity(r: Reader): GtfsVehicle | null {
  let id = "";
  let deleted = false;
  let vehicle: Reader | null = null;
  for (const [field, type] of r.fields()) {
    if (field === 1) id = stringOf(r, type) ?? "";
    else if (field === 2) deleted = varintOf(r, type) === 1;
    else if (field === 4 && type === LENGTH) vehicle = r.sub();
    else r.skip(type);
  }
  // The entity's id may come after its vehicle, so the vehicle is read last.
  if (deleted || !vehicle) return null;
  return readVehicle(vehicle, id);
}

function readHeaderTime(r: Reader): number | null {
  let timestamp: number | null = null;
  for (const [field, type] of r.fields()) {
    if (field === 3) timestamp = varintOf(r, type);
    else r.skip(type);
  }
  return timestamp;
}

/**
 * The vehicles in a GTFS-Realtime FeedMessage. Entities without a vehicle position (trip updates,
 * alerts) or without a latitude and longitude are left out. Throws GtfsDecodeError for bytes that
 * aren't a valid message.
 */
export function decodeVehiclePositions(bytes: Uint8Array): GtfsFeed {
  const r = new Reader(bytes);
  const feed: GtfsFeed = { timestamp: null, vehicles: [] };
  for (const [field, type] of r.fields()) {
    if (field === 1 && type === LENGTH) feed.timestamp = readHeaderTime(r.sub());
    else if (field === 2 && type === LENGTH) {
      const vehicle = readEntity(r.sub());
      if (vehicle) feed.vehicles.push(vehicle);
    } else r.skip(type);
  }
  return feed;
}
