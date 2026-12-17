import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { CityResponse } from "mmdb-lib";
import { afterEach, describe, expect, it } from "vitest";
import { IpLocator, dbipUrl, isPrivateAddress, monthBefore, monthOf, placeFrom } from "./locate.js";

// A stand-in database: a JSON file of address → record, opened instead of an MMDB file.
const open = (bytes: Buffer) => {
  const records = JSON.parse(bytes.toString("utf8")) as Record<string, CityResponse>;
  return { get: (ip: string) => records[ip] ?? null };
};
const london = {
  city: { names: { en: "London" } },
  country: { iso_code: "GB" },
  location: { latitude: 51.5085, longitude: -0.1257 },
} as unknown as CityResponse;
const paris = { city: { names: { en: "Paris" } }, country: { iso_code: "FR" }, location: { latitude: 48.8534, longitude: 2.3488 } } as unknown as CityResponse;
const database = (records: Record<string, CityResponse>) => gzipSync(JSON.stringify(records));
const DEC_2026 = Date.UTC(2026, 11, 17);

const dirs: string[] = [];
const temp = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "locate-test-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

/** A fetch that serves the given months' databases and 404 for the rest, noting what was asked. */
const serving = (months: Record<string, Buffer>) => {
  const asked: string[] = [];
  const fetch = ((url: string) => {
    asked.push(url);
    const month = Object.keys(months).find((m) => url === dbipUrl(m));
    return Promise.resolve(month ? new Response(new Uint8Array(months[month]!)) : new Response("Not found", { status: 404 }));
  }) as unknown as typeof globalThis.fetch;
  return { fetch, asked };
};

describe("IP location", () => {
  it("knows private and local addresses, which no database can place", () => {
    for (const ip of [
      "127.0.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.1.1",
      "100.64.0.1",
      "fd12::1",
      "fe80::1",
      "unknown",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["81.2.69.160", "172.32.0.1", "8.8.8.8", "::ffff:81.2.69.160", "2a00:1450:4009:81a::200e"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("reads a database record, and nothing when it has no coordinates", () => {
    expect(placeFrom(london)).toEqual({ lat: 51.5085, lon: -0.1257, city: "London", country: "GB" });
    expect(placeFrom({ location: { latitude: 10, longitude: 20 } } as unknown as CityResponse)).toEqual({ lat: 10, lon: 20, city: null, country: null });
    expect(placeFrom(null)).toBeNull();
    expect(placeFrom({ country: { iso_code: "GB" } } as unknown as CityResponse)).toBeNull();
    expect(placeFrom({ location: { latitude: 95, longitude: 0 } } as unknown as CityResponse)).toBeNull();
  });

  it("names months, and the month before", () => {
    expect(monthOf(DEC_2026)).toBe("2026-12");
    expect(monthBefore("2026-12")).toBe("2026-11");
    expect(monthBefore("2027-01")).toBe("2026-12");
    expect(dbipUrl("2026-12")).toBe("https://download.db-ip.com/free/dbip-city-lite-2026-12.mmdb.gz");
  });

  it("downloads this month's database, keeps it on disk and looks addresses up in it", async () => {
    const dir = await temp();
    const { fetch, asked } = serving({ "2026-12": database({ "81.2.69.160": london }) });
    const locator = new IpLocator({ dir, fetch, open, now: () => DEC_2026 });
    expect(locator.locate("81.2.69.160")).toBeNull(); // nothing loaded yet
    await locator.refresh();
    expect(locator.loaded).toBe("2026-12");
    expect(locator.locate("81.2.69.160")).toEqual({ lat: 51.5085, lon: -0.1257, city: "London", country: "GB" });
    expect(locator.locate("::ffff:81.2.69.160")?.city).toBe("London");
    expect(locator.locate("8.8.8.8")).toBeNull(); // not in the database
    expect(locator.locate("127.0.0.1")).toBeNull(); // private
    expect(await readdir(dir)).toEqual(["dbip-city-lite-2026-12.mmdb"]);
    expect(asked).toHaveLength(1);

    // After a restart it's read from disk, without downloading it again.
    const again = serving({});
    const restarted = new IpLocator({ dir, fetch: again.fetch, open, now: () => DEC_2026 });
    await restarted.refresh();
    expect(restarted.locate("81.2.69.160")?.city).toBe("London");
    expect(again.asked).toEqual([]);
  });

  it("uses last month's early in a month, and replaces it when the new one is out", async () => {
    const dir = await temp();
    const early = serving({ "2026-11": database({ "81.2.69.160": london }) });
    const locator = new IpLocator({ dir, fetch: early.fetch, open, now: () => DEC_2026 });
    await locator.refresh();
    expect(locator.loaded).toBe("2026-11");
    expect(early.asked).toEqual([dbipUrl("2026-12"), dbipUrl("2026-11")]);

    const later = serving({ "2026-12": database({ "81.2.69.160": paris }) });
    const next = new IpLocator({ dir, fetch: later.fetch, open, now: () => DEC_2026 });
    await next.refresh();
    expect(next.loaded).toBe("2026-12");
    expect(next.locate("81.2.69.160")?.city).toBe("Paris");
    expect(await readdir(dir)).toEqual(["dbip-city-lite-2026-12.mmdb"]); // the old one is removed
  });

  it("keeps what it has when a download fails or isn't a database, and leaves no temporary file", async () => {
    const dir = await temp();
    await writeFile(path.join(dir, "dbip-city-lite-2026-10.mmdb"), JSON.stringify({ "81.2.69.160": london }));
    const logged: string[] = [];
    const log = (message: string) => logged.push(message);
    const broken = serving({ "2026-12": Buffer.from("not gzip") });
    const locator = new IpLocator({ dir, fetch: broken.fetch, open, now: () => DEC_2026, log });
    await locator.refresh();
    expect(locator.loaded).toBe("2026-10");
    expect(locator.locate("81.2.69.160")?.city).toBe("London");
    expect(await readdir(dir)).toEqual(["dbip-city-lite-2026-10.mmdb"]);
    expect(logged).toContain("IP location database download failed");

    const down = (() => Promise.reject(new Error("offline"))) as unknown as typeof globalThis.fetch;
    const offline = new IpLocator({ dir, fetch: down, open, now: () => DEC_2026, log });
    await offline.refresh();
    expect(offline.locate("81.2.69.160")?.city).toBe("London");
  });
});
